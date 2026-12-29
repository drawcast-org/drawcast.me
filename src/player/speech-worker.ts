/**
 * Says Chinese sentences with mili-tts (voice/), away from the page's own thread. scripts/build.mjs makes one classic
 * script of it, which speech.ts starts from a blob: a chat's frame may not start a worker from another site.
 * It gets the files and the sentences in one message, answers with the sound of each, and is then thrown away.
 */
import { initSync, Mili, reserve, wasm_memory } from "../../voice/mili.js";

export interface SpeechJob {
  wasm: ArrayBuffer;
  yomi: ArrayBuffer;
  voice: ArrayBuffer;
  sentences: string[];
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

scope.onmessage = ({ data }) => {
  try {
    initSync({ module: data.wasm });
    const mili = new Mili();
    mili.load_yomi(new Uint8Array(data.yomi));
    const at = reserve(data.voice.byteLength);
    new Uint8Array((wasm_memory() as WebAssembly.Memory).buffer, at, data.voice.byteLength).set(new Uint8Array(data.voice));
    const model = mili.load_voice();
    const sampleRate = mili.sample_rate();
    data.sentences.forEach((sentence, index) => {
      const read = JSON.parse(mili.read(sentence)) as { symbols: string[]; tones: number[] }[];
      const audio = join(read.map(({ symbols, tones }) => {
        const speech = mili.speak(symbols, Uint8Array.from(tones), model, 0, 1, 0, 0);
        const sound = speech.audio();
        speech.free();
        return sound;
      }));
      scope.postMessage({ index, audio, sampleRate }, [audio.buffer]);
    });
  } catch (e) {
    scope.postMessage({ error: (e as Error)?.message ?? String(e) });
  }
};
