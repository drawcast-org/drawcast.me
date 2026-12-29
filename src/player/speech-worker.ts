/**
 * Says sentences with the voices in voice/, away from the page's own thread: Chinese with mili-tts and English with
 * Darian. scripts/build.mjs makes one classic script of it, which speech.ts starts from a blob: a chat's frame may not
 * start a worker from another site. It gets the files and the sentences in one message, answers with the sound of each,
 * and is then thrown away.
 */
import { initSync, Mili, reserve, wasm_memory } from "../../voice/mili/mili.js";
import { ENGLISH_RATE, openEnglish, type EnglishFiles } from "./english.ts";

/** A stretch of a sentence in one language. */
export interface Piece {
  language: "chinese" | "english";
  text: string;
}
export interface ChineseFiles {
  wasm: ArrayBuffer;
  yomi: ArrayBuffer;
  voice: ArrayBuffer;
}
export interface SpeechJob {
  chinese?: ChineseFiles;
  english?: EnglishFiles;
  sentences: Piece[][];
}
export type SpeechAnswer = { index: number; audio: Float32Array; sampleRate: number } | { error: string };

const scope = self as unknown as { onmessage: ((event: MessageEvent<SpeechJob>) => void) | null; postMessage(answer: SpeechAnswer, transfer?: Transferable[]): void };

function join(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function openChinese(files: ChineseFiles): (text: string) => Float32Array {
  initSync({ module: files.wasm });
  const mili = new Mili();
  mili.load_yomi(new Uint8Array(files.yomi));
  const at = reserve(files.voice.byteLength);
  new Uint8Array((wasm_memory() as WebAssembly.Memory).buffer, at, files.voice.byteLength).set(new Uint8Array(files.voice));
  const model = mili.load_voice();
  if (mili.sample_rate() !== ENGLISH_RATE) throw new Error("the two voices have different sample rates");
  return (text) => join((JSON.parse(mili.read(text)) as { symbols: string[]; tones: number[] }[]).map(({ symbols, tones }) => {
    const speech = mili.speak(symbols, Uint8Array.from(tones), model, 0, 1, 0, 0);
    const sound = speech.audio();
    speech.free();
    return sound;
  }));
}

/** How loud the spoken part of `sound` is. */
function loudness(sound: Float32Array): number {
  let sum = 0, n = 0;
  for (const v of sound) {
    if (Math.abs(v) < 0.02) continue;
    sum += v * v;
    n++;
  }
  return n ? Math.sqrt(sum / n) : 0;
}

/** Silence left where one voice takes over from the other within a sentence. */
const HANDOVER = Math.round(0.045 * ENGLISH_RATE);

/** The pieces of a sentence as one sound: no pause where the voice changes, and both equally loud. */
function sentence(sounds: { sound: Float32Array; language: Piece["language"] }[]): Float32Array {
  if (sounds.length === 1) return sounds[0].sound;
  const level = Math.max(...sounds.filter((s) => s.language === "chinese").map((s) => loudness(s.sound)), 0) || 0.15;
  return join(sounds.map(({ sound, language }, i) => {
    let from = 0, to = sound.length;
    if (i > 0) {
      while (from < to && Math.abs(sound[from]) < 0.02) from++;
      from = Math.max(0, from - HANDOVER);
    }
    if (i < sounds.length - 1) {
      while (to > from && Math.abs(sound[to - 1]) < 0.02) to--;
      to = Math.min(sound.length, to + HANDOVER);
    }
    const own = loudness(sound);
    const gain = language === "english" && own ? Math.min(3, level / own) : 1;
    return sound.slice(from, to).map((v) => Math.max(-1, Math.min(1, v * gain)));
  }));
}

scope.onmessage = async ({ data }) => {
  try {
    const say = {
      chinese: data.chinese ? openChinese(data.chinese) : undefined,
      english: data.english ? await openEnglish(data.english) : undefined,
    };
    data.sentences.forEach((pieces, index) => {
      const sounds = pieces.map(({ language, text }) => ({ language, sound: say[language]!(text) })).filter(({ sound }) => sound.length);
      const audio = sounds.length ? sentence(sounds) : new Float32Array(0);
      scope.postMessage({ index, audio, sampleRate: ENGLISH_RATE }, [audio.buffer as ArrayBuffer]);
    });
  } catch (e) {
    scope.postMessage({ error: (e as Error)?.message ?? String(e) });
  }
};
