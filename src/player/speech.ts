/**
 * A Chinese voice of the player's own, for scripts that come without recordings. mili-tts (voice/) runs in the
 * viewer's browser and the text is sent nowhere. Unlike the browser's speech synthesis it gives the sound itself, so the
 * drawing keeps to its real length, a saved video has it too, and it works where a page has no speech synthesis at
 * all, as in an Android app's web view. The files, about 10 MB, are fetched the first time and then kept by the browser.
 */
import { sentences } from "../shared/text.ts";
import type { Script, StepAudio } from "../shared/types.ts";
import type { SpeechAnswer, SpeechJob } from "./speech-worker.ts";
import { SENTENCE_GAP, stepAudio } from "./timing.ts";
import { encodeWav } from "./voice.ts";
import WORDS from "../../voice/words.json" with { type: "json" };

/** How long the voice may take before the browser's own is used instead, and how long when there is no other. */
const PATIENCE = 20_000;
const PATIENCE_ALONE = 60_000;

/** Where scripts/build.mjs put each file, from the player's folder. */
interface VoiceFiles {
  worker: string;
  wasm: string;
  yomi: string;
  voice: string;
}

export interface Spoken {
  /** Per step: its sound, or null for a silent step. */
  clips: (AudioBuffer | null)[];
  /** Per step: when each sentence and word is said. */
  steps: (StepAudio | null)[];
}

const readable = new Set(WORDS);

/** Chinese, and not Japanese, which shares its characters. */
export function isChinese(text: string): boolean {
  return /[\u3400-\u9fff]/.test(text) && !/[\u3040-\u30ff]/.test(text);
}

/**
 * The English words in `text` that the voice would spell letter by letter. It has readings for some words, and
 * spelling is right for a letter by itself and for capitals, such as DNS.
 */
export function spelledWords(text: string): string[] {
  return (text.match(/[A-Za-z][A-Za-z'-]*/g) ?? []).filter((word) => {
    if (readable.has(word.toLowerCase()) || word.length === 1) return false;
    return !/^[A-Z]{2,6}s?$/.test(word);
  });
}

/** Whether the browser itself has a Chinese voice on this device. Chrome lists its voices a moment after it is first asked. */
export async function hasChineseBrowserVoice(): Promise<boolean> {
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  if (!synth) return false;
  const there = () => synth.getVoices().some((v) => v.localService && /^zh\b/i.test(v.lang.replace("_", "-")));
  if (synth.getVoices().length === 0) {
    await new Promise<void>((resolve) => {
      synth.addEventListener("voiceschanged", () => resolve(), { once: true });
      setTimeout(resolve, 500);
    });
  }
  return there();
}

/** Units such as ms belong to their number, and the voice reads them. */
const withoutUnits = (text: string) => text.replace(/\d\s*[A-Za-z]{1,4}(?![A-Za-z])/g, " ");

/**
 * Whether the voice should read `script`. It is meant for Chinese. One with English words it would spell is left to the
 * browser's voice, unless there is none: spelled words are better than silence.
 */
export function suits(script: Script, browserVoice: boolean): boolean {
  const said = script.steps.map((step) => step.say ?? "").join("\n");
  return isChinese(said) && (!browserVoice || spelledWords(withoutUnits(said)).length === 0);
}

async function bytes(url: URL, signal: AbortSignal, received: (length: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url.pathname}: ${response.status}`);
  if (!response.body) return response.arrayBuffer();
  const counted = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received(chunk.byteLength);
      controller.enqueue(chunk);
    },
  }));
  return new Response(counted).arrayBuffer();
}

/** Runs the job in a worker of its own and gives the sound of each sentence. */
function say(code: ArrayBuffer, job: SpeechJob, signal: AbortSignal): Promise<{ audio: Float32Array; sampleRate: number }[]> {
  const address = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  return new Promise<{ audio: Float32Array; sampleRate: number }[]>((resolve, reject) => {
    const worker = new Worker(address);
    const done = (finish: () => void) => {
      signal.removeEventListener("abort", stop);
      worker.terminate();
      finish();
    };
    const stop = () => done(() => reject(signal.reason));
    const out: { audio: Float32Array; sampleRate: number }[] = [];
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = (e) => done(() => reject(new Error(e.message || "the voice could not be started")));
    worker.onmessage = ({ data }: MessageEvent<SpeechAnswer>) => {
      if ("error" in data) return done(() => reject(new Error(data.error)));
      out[data.index] = { audio: data.audio, sampleRate: data.sampleRate };
      if (data.index === job.sentences.length - 1) done(() => resolve(out));
    };
    if (signal.aborted) return stop();
    worker.postMessage(job, [job.wasm, job.yomi, job.voice]);
  }).finally(() => URL.revokeObjectURL(address));
}

/**
 * `script` said by the voice, decoded for `context`; null when it is not one for this voice, or when the voice could not
 * be had, so that the caller does without. In a `hurry` a slow one is given up for the browser's voice. `progress` hears how much of the files is here, from 0 to 1.
 */
export async function speakScript(
  script: Script,
  context: BaseAudioContext,
  { base, hurry, signal, progress }: { base: string; hurry: boolean; signal?: AbortSignal; progress?: (done: number) => void },
): Promise<Spoken | null> {
  if (!suits(script, false) || typeof Worker === "undefined" || typeof WebAssembly === "undefined") return null;
  const browserVoice = await hasChineseBrowserVoice();
  if (!suits(script, browserVoice) || signal?.aborted) return null;
  const limit = AbortSignal.timeout(hurry && browserVoice ? PATIENCE : PATIENCE_ALONE);
  const either = signal ? AbortSignal.any([signal, limit]) : limit;
  try {
    const folder = new URL(base, location.href);
    const listed = await fetch(new URL("voice.json", folder), { signal: either });
    if (!listed.ok) throw new Error(`voice.json: ${listed.status}`);
    const { files, size } = await listed.json() as { files: VoiceFiles; size: number };
    let here = 0;
    const get = (name: string) => bytes(new URL(name, folder), either, (length) => progress?.(Math.min(1, (here += length) / size)));
    const [code, wasm, yomi, voice] = await Promise.all([get(files.worker), get(files.wasm), get(files.yomi), get(files.voice)]);

    const perStep = script.steps.map((step) => (step.say?.trim() ? sentences(step.say) : []));
    const said = await say(code, { wasm, yomi, voice, sentences: perStep.flat() }, either);
    if (!said.some(({ audio }) => audio.length)) throw new Error("the voice said nothing");

    let next = 0;
    const steps: (StepAudio | null)[] = [];
    const clips: (AudioBuffer | null)[] = [];
    for (const lines of perStep) {
      if (!lines.length) {
        steps.push(null);
        clips.push(null);
        continue;
      }
      const spoken = lines.map((sentence) => ({ sentence, ...said[next++] }));
      const { sampleRate } = spoken[0];
      const timing = stepAudio(spoken.map(({ sentence, audio }) => ({ sentence, seconds: audio.length / sampleRate })));
      const sound = new Float32Array(Math.ceil(timing.duration * sampleRate));
      let at = 0;
      for (const { audio } of spoken) {
        sound.set(audio.subarray(0, Math.max(0, sound.length - at)), at);
        at += audio.length + Math.round(SENTENCE_GAP * sampleRate);
      }
      steps.push(timing);
      // through a WAV, since decoding also brings it to the context's sample rate
      clips.push(await context.decodeAudioData(await encodeWav({ sampleRate, length: sound.length, getChannelData: () => sound }).arrayBuffer()));
    }
    either.throwIfAborted();
    return { clips, steps };
  } catch (e) {
    if (!signal?.aborted) console.warn("drawcast: going on without the player's own Chinese voice:", e);
    return null;
  }
}
