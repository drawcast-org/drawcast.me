/**
 * The player's own voices, for scripts that come without recordings: mili-tts for Chinese and Darian for English
 * (voice/). They run in the viewer's browser and the text is sent nowhere. Unlike the browser's speech synthesis they
 * give the sound itself, so the drawing keeps to its real length, a saved video has it too, and there is a voice where a
 * page has no speech synthesis, as in an Android app's web view, or a device has none for the language. The files are
 * fetched the first time, 1 MB for English and 10 MB for Chinese, and then kept by the browser.
 */
import { sentences } from "../shared/text.ts";
import type { Script, StepAudio } from "../shared/types.ts";
import type { Piece, SpeechAnswer, SpeechJob } from "./speech-worker.ts";
import { SENTENCE_GAP, stepAudio } from "./timing.ts";
import { encodeWav } from "./voice.ts";
import WORDS from "../../voice/mili/words.json" with { type: "json" };

/** How long the voice may take before the browser's own is used instead, and how long when there is no other. */
const PATIENCE = 20_000;
const PATIENCE_ALONE = 60_000;

/** Where scripts/build.mjs put a file, from the player's folder, and its size in bytes. */
type VoiceFile = [name: string, size: number];
interface VoiceFiles {
  worker: VoiceFile;
  chinese: Record<"wasm" | "yomi" | "voice", VoiceFile>;
  english: Record<"wasm" | "voice" | "lexicon" | "config", VoiceFile>;
}

export interface Spoken {
  /** Per step: its sound, or null for a silent step. */
  clips: (AudioBuffer | null)[];
  /** Per step: when each sentence and word is said. */
  steps: (StepAudio | null)[];
}

/** The language the player's own voices read `script` in, or null when they have none for it. */
export function spokenLanguage(script: Script): Piece["language"] | null {
  const said = script.steps.map((step) => step.say ?? "").join("\n");
  // Japanese shares the Chinese characters
  if (/[\u3040-\u30ff]/.test(said)) return null;
  if (/[\u3400-\u9fff]/.test(said)) return "chinese";
  const letters = said.match(/\p{L}/gu) ?? [];
  const foreign = letters.filter((letter) => letter > "\x7f").length;
  return letters.length && foreign <= letters.length * 0.01 ? "english" : null;
}

const readable = new Set(WORDS);

/**
 * Whether the Chinese voice would spell `word` letter by letter. It has readings for some words, and spelling is right
 * for a letter by itself and for capitals, such as DNS.
 */
function spelled(word: string): boolean {
  return word.length > 1 && !readable.has(word.toLowerCase()) && !/^[A-Z]{2,6}s?$/.test(word);
}

/** `sentence` of a Chinese script, with the English that the Chinese voice would spell set apart for the English one. */
export function pieces(sentence: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  const chinese = (to: number) => {
    const text = sentence.slice(from, to);
    // marks alone are a pause, which the change of voice brings anyway
    if (/[\p{L}\p{N}]/u.test(text)) out.push({ language: "chinese", text });
  };
  for (const match of sentence.matchAll(/(?<![\d.]\s*)[A-Za-z][\w'’+#./-]*(?:\s+[A-Za-z][\w'’+#./-]*)*/g)) {
    const text = match[0].replace(/[./-]+$/, "");
    if (!(text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) ?? []).some(spelled)) continue;
    chinese(match.index);
    // a comma, so that it does not sound like the end of a sentence
    const ends = /^[\s"”’）)】》]*[。！？.!?]?\s*$/.test(sentence.slice(match.index + text.length));
    out.push({ language: "english", text: ends ? text : `${text},` });
    from = match.index + text.length;
  }
  chinese(sentence.length);
  return out;
}

/** Whether the browser has a voice for `language` on this device. Chrome lists its voices a moment after it is first asked. */
async function hasBrowserVoice(language: Piece["language"]): Promise<boolean> {
  const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
  if (!synth) return false;
  if (synth.getVoices().length === 0) {
    await new Promise<void>((resolve) => {
      synth.addEventListener("voiceschanged", () => resolve(), { once: true });
      setTimeout(resolve, 500);
    });
  }
  const tag = language === "chinese" ? /^zh\b/i : /^en\b/i;
  return synth.getVoices().some((v) => v.localService && tag.test(v.lang.replace("_", "-")));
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

type Sound = { audio: Float32Array; sampleRate: number };

/** Runs the job in a worker of its own and gives the sound of each sentence. */
function say(code: ArrayBuffer, job: SpeechJob, signal: AbortSignal): Promise<Sound[]> {
  const address = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  return new Promise<Sound[]>((resolve, reject) => {
    const worker = new Worker(address);
    const done = (finish: () => void) => {
      signal.removeEventListener("abort", stop);
      worker.terminate();
      finish();
    };
    const stop = () => done(() => reject(signal.reason));
    const out: Sound[] = [];
    signal.addEventListener("abort", stop, { once: true });
    worker.onerror = (e) => done(() => reject(new Error(e.message || "the voice could not be started")));
    worker.onmessage = ({ data }: MessageEvent<SpeechAnswer>) => {
      if ("error" in data) return done(() => reject(new Error(data.error)));
      out[data.index] = { audio: data.audio, sampleRate: data.sampleRate };
      if (data.index === job.sentences.length - 1) done(() => resolve(out));
    };
    if (signal.aborted) return stop();
    worker.postMessage(job, [...Object.values(job.chinese ?? {}), ...Object.values(job.english ?? {})]);
  }).finally(() => URL.revokeObjectURL(address));
}

/**
 * `script` said by the player's own voices, decoded for `context`; null when they have none for its language or could
 * not be had, so that the caller does without. In a `hurry` a slow one is given up for the browser's voice, if it has
 * one. `progress` hears how much of the files is here, from 0 to 1.
 */
export async function speakScript(
  script: Script,
  context: BaseAudioContext,
  { base, hurry, signal, progress }: { base: string; hurry: boolean; signal?: AbortSignal; progress?: (done: number) => void },
): Promise<Spoken | null> {
  const language = spokenLanguage(script);
  if (!language || typeof Worker === "undefined" || typeof WebAssembly === "undefined") return null;
  const late = new AbortController();
  const giveUp = () => late.abort(new DOMException("The voice took too long.", "TimeoutError"));
  const timers = [setTimeout(giveUp, PATIENCE_ALONE)];
  if (hurry) void hasBrowserVoice(language).then((other) => { if (other) timers.push(setTimeout(giveUp, PATIENCE)); });
  const either = signal ? AbortSignal.any([signal, late.signal]) : late.signal;
  try {
    const perStep = script.steps.map((step) => (step.say?.trim() ? sentences(step.say) : []));
    const said = perStep.flat().map((text): Piece[] => (language === "chinese" ? pieces(text) : [{ language, text }]));
    const uses = (wanted: Piece["language"]) => said.some((parts) => parts.some((part) => part.language === wanted));

    const folder = new URL(base, location.href);
    const listed = await fetch(new URL("voice.json", folder), { signal: either });
    if (!listed.ok) throw new Error(`voice.json: ${listed.status}`);
    const files = await listed.json() as VoiceFiles;
    let here = 0, size = 0;
    const get = ([name, length]: VoiceFile) => {
      size += length;
      return bytes(new URL(name, folder), either, (more) => progress?.(Math.min(1, (here += more) / size)));
    };
    const all = async <K extends string>(wanted: Record<K, VoiceFile>) => {
      const names = Object.keys(wanted) as K[];
      const got = await Promise.all(names.map((name) => get(wanted[name])));
      return Object.fromEntries(names.map((name, i) => [name, got[i]])) as Record<K, ArrayBuffer>;
    };
    const [code, chinese, english] = await Promise.all([
      get(files.worker), uses("chinese") ? all(files.chinese) : undefined, uses("english") ? all(files.english) : undefined,
    ]);
    const sounds = await say(code, { chinese, english, sentences: said }, either);
    if (!sounds.some(({ audio }) => audio.length)) throw new Error("the voice said nothing");

    let next = 0;
    const steps: (StepAudio | null)[] = [];
    const clips: (AudioBuffer | null)[] = [];
    for (const lines of perStep) {
      if (!lines.length) {
        steps.push(null);
        clips.push(null);
        continue;
      }
      const spoken = lines.map((sentence) => ({ sentence, ...sounds[next++] }));
      const { sampleRate } = spoken[0];
      const timing = stepAudio(spoken.map(({ sentence, audio }) => ({ sentence, seconds: audio.length / sampleRate })));
      const sound = new Float32Array(Math.max(1, Math.ceil(timing.duration * sampleRate)));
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
    if (!signal?.aborted) console.warn("drawcast: going on without the player's own voice:", e);
    return null;
  } finally {
    timers.forEach(clearTimeout);
  }
}
