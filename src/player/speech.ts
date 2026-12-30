/**
 * The voice. drawcast.me/speech (site/api/speech.py) says each step of a script, in any language it has, and tells when
 * each word is said. So a step lasts as long as its sound, a drawing starts on its word, and a saved video has the same
 * voice. The steps are asked for in order, many at a time, and a video can start before the last one is here.
 */
import { sentences } from "../shared/text.ts";
import type { Script, StepAudio } from "../shared/types.ts";
import { stepAudio, type SpokenWord } from "./timing.ts";

/** Where the voice answers, on the site the player's own folder (`/player/`) is on. */
export const SPEECH = "/speech";
/** Steps asked for at the same time. */
const AT_ONCE = 12;
/** How long to go without another step, in milliseconds, before the video goes on without the rest. */
const PATIENCE = 60_000;
const ATTEMPTS = 3;

/** What /speech answers: an MP3 in base64, and the length and the words of each sentence. */
interface Speech {
  audio: string;
  sentences: { seconds: number; words: SpokenWord[] }[];
}

export interface Spoken {
  /** Per step: its sound, or null for a silent step. */
  clips: (AudioBuffer | null)[];
  /** Per step: when each sentence and word is said. */
  steps: (StepAudio | null)[];
  /** The spoken steps that are not here yet, first to last. */
  missing: number[];
}

export const hasSpeech = (script: Script): boolean => script.steps.some((step) => !!step.say?.trim());

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const stop = () => {
    clearTimeout(timer);
    reject(reasonOf(signal));
  };
  const timer = setTimeout(() => {
    signal.removeEventListener("abort", stop);
    resolve();
  }, ms);
  signal.addEventListener("abort", stop, { once: true });
});

async function ask(url: URL, lines: string[], sample: string, signal: AbortSignal): Promise<Speech> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let final = attempt >= ATTEMPTS;
    try {
      // sent as plain text, so that the browser need not ask first whether the frame may send JSON
      const response = await fetch(url, { method: "POST", body: JSON.stringify({ sentences: lines, sample }), signal });
      if (response.ok) return await response.json() as Speech;
      problem = `${response.status} ${(await response.text()).slice(0, 200)}`;
      // a text it refused, it refuses again
      final ||= response.status < 500 && response.status !== 429;
    } catch (e) {
      if (signal.aborted) throw reasonOf(signal);
      problem = (e as Error)?.message ?? String(e);
    }
    if (final) throw new Error(`the voice answered: ${problem}`);
    await pause(attempt * 800, signal);
  }
}

const bytes = (base64: string): ArrayBuffer => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;

const reasonOf = (signal: AbortSignal): unknown => signal.reason ?? new DOMException("The voice was stopped.", "AbortError");

/** Decodes with a callback, the only way older Safari has. */
const decode = (context: BaseAudioContext, sound: ArrayBuffer) => new Promise<AudioBuffer>((resolve, reject) => {
  void (context.decodeAudioData(sound, resolve, reject) as Promise<AudioBuffer> | undefined)?.catch(reject);
});

/**
 * `script` said aloud, decoded for `context`. Throws when a step could not be had, since a voice that comes and goes is
 * worse than none. `arrived` gets all there is so far, each time another step is here.
 */
export async function speakScript(
  script: Script,
  context: BaseAudioContext,
  { base, signal, arrived }: { base: string; signal?: AbortSignal; arrived?: (spoken: Spoken) => void },
): Promise<Spoken> {
  const url = new URL(SPEECH, new URL(base, location.href));
  const perStep = script.steps.map((step) => (step.say?.trim() ? sentences(step.say) : []));
  // tells the language, which one short step may not
  const sample = perStep.flat().join(" ").slice(0, 600);
  const waiting = perStep.flatMap((lines, i) => (lines.length ? [i] : []));
  const spoken: Spoken = { clips: script.steps.map(() => null), steps: script.steps.map(() => null), missing: [...waiting] };
  // one step that fails stops the others, and so do the caller and a long silence. Safari has AbortSignal.any since 17.4
  const stop = new AbortController();
  const stopped = () => stop.abort(reasonOf(signal!));
  if (signal?.aborted) stopped();
  signal?.addEventListener("abort", stopped, { once: true });
  let patience: ReturnType<typeof setTimeout>;
  const wait = () => {
    clearTimeout(patience);
    patience = setTimeout(() => stop.abort(new DOMException("The voice took too long.", "TimeoutError")), PATIENCE);
  };
  wait();
  try {
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, waiting.length) }, async () => {
      for (let i = waiting.shift(); i !== undefined; i = waiting.shift()) {
        const step = i;
        const said = await ask(url, perStep[step], sample, stop.signal);
        if (said.sentences?.length !== perStep[step].length) throw new Error("the voice left out a sentence");
        const clip = await decode(context, bytes(said.audio));
        if (stop.signal.aborted) throw reasonOf(stop.signal);
        spoken.clips[step] = clip;
        spoken.steps[step] = stepAudio(perStep[step].map((sentence, k) => ({ sentence, ...said.sentences[k] })));
        spoken.missing = spoken.missing.filter((other) => other !== step);
        wait();
        arrived?.(spoken);
      }
    }));
  } catch (e) {
    stop.abort(e);
    throw e;
  } finally {
    clearTimeout(patience!);
    signal?.removeEventListener("abort", stopped);
  }
  return spoken;
}
