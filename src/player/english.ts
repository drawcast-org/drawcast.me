/** Says English with Darian (voice/darian), in the worker of speech-worker.ts: 24 kHz sound from plain text. */
import { Engine } from "../../voice/darian/engine.mjs";
import { English, words } from "../../voice/darian/language.mjs";

export const ENGLISH_RATE = 24_000;

export interface EnglishFiles {
  wasm: ArrayBuffer;
  voice: ArrayBuffer;
  lexicon: ArrayBuffer;
  config: ArrayBuffer;
}

const UNITS: Record<string, string> = {
  ms: "millisecond", s: "second", min: "minute", h: "hour", kb: "kilobyte", mb: "megabyte", gb: "gigabyte", tb: "terabyte",
  hz: "hertz", khz: "kilohertz", mhz: "megahertz", ghz: "gigahertz", mm: "millimeter", cm: "centimeter", km: "kilometer", kg: "kilogram", px: "pixel",
};
const SIGNS: [RegExp, string][] = [
  [/\s*(?:→|⇒|->|=>)\s*/g, ", "], [/\s*(?:!=|≠)\s*/g, " is not "], [/\s*(?:<=|≤)\s*/g, " is at most "], [/\s*(?:>=|≥)\s*/g, " is at least "],
  [/\s*=+\s*/g, " equals "], [/\s*≈\s*/g, " is about "], [/\s*×\s*/g, " times "], [/\s*÷\s*/g, " divided by "], [/\s+<\s+/g, " is less than "], [/\s+>\s+/g, " is more than "],
  [/²/g, " squared"], [/³/g, " cubed"], [/°\s*C\b/g, " degrees Celsius"], [/°\s*F\b/g, " degrees Fahrenheit"], [/°/g, " degrees"], [/π/g, " pi "],
];

/** Names the voice gets wrong, written as they sound. */
const NAMES: Record<string, string> = {
  kubernetes: "koober netties", postgresql: "post gress", mysql: "my sequel", sqlite: "sequel light", nginx: "engine x", github: "git hub", redis: "reddis",
  ios: "i o s", macos: "mac o s", oauth: "oh auth", wasm: "wozzum", csv: "c s v", async: "a sink", numpy: "num pie", pytorch: "pie torch", vercel: "versell",
};

/** `text` with what the voice has no reading for written as words: units, signs, and names made of several words. */
export function plainEnglish(text: string): string {
  // 1,250 would be read as a year
  const numbers = text.replace(/\b1,(\d{3})\b(?![,\d])/g, (_, rest: string) => `1 thousand${Number(rest) ? ` ${Number(rest)}` : ""}`);
  let out = numbers.replace(/[A-Za-z]+/g, (word) => NAMES[word.toLowerCase()] ?? word).replace(/(\d(?:[\d,]*\d)?(?:\.\d+)?)\s*(ms|min|kb|mb|gb|tb|k?hz|mhz|ghz|mm|cm|km|kg|px|s|h)\b(\.(?=\s|$))?/gi, (all, n: string, unit: string, stop = "") => {
    const word = UNITS[unit.toLowerCase()];
    // 5S or 3H is a name, not a length of time
    if (!word || (unit.length === 1 && unit !== unit.toLowerCase())) return all;
    return `${n} ${word}${n === "1" || word === "hertz" || word.endsWith("hertz") ? "" : "s"}${stop}`;
  });
  for (const [sign, word] of SIGNS) out = out.replace(sign, word);
  // useState, WebAssembly, PostgreSQL: as people say them
  return out.replace(/([a-z])([A-Z])/g, "$1 $2")
    // letters that make no word, such as npm: the voice spells them when they are capitals
    .replace(/\b(?!(?:mr|mrs|dr|ms|jr|sr|st|vs|hmm?|sh+|th|nd|rd)\b)[b-df-hj-np-tv-xz]{2,5}\b/g, (word) => word.toUpperCase())
    .replace(/([A-Za-z])[_/](?=[A-Za-z])/g, "$1 ").replace(/([A-Za-z])\.(?=[a-z]{2,}\b)/g, "$1 dot ");
}

/** The most words, and the most sounds, that are said in one go. */
const WORDS = 27;
const SOUNDS = 174;
const mark = (word: string | undefined) => word !== undefined && /^[,.?!;:]$/.test(word);

export async function openEnglish(files: EnglishFiles): Promise<(text: string) => Float32Array> {
  const { voice, language } = JSON.parse(new TextDecoder().decode(files.config));
  const engine = new Engine(new Uint8Array(files.wasm), { peaks: voice.peaks });
  const english = await English.open(engine, new Uint8Array(files.lexicon), language);
  engine.weights(new Uint8Array(files.voice), voice.bits, voice.layout);
  engine.info = voice;

  return (text) => {
    let queue: string[];
    try {
      queue = words(plainEnglish(text));
    } catch {
      return new Float32Array(0); // nothing in it to read
    }
    const tokens = (n: number) => {
      const part = queue.slice(0, n);
      if (n < queue.length && !mark(part.at(-1))) part.push(",");
      return english.tokens(part);
    };
    const parts: Float32Array[] = [];
    while (queue.length) {
      let cut = queue.length;
      if (cut > WORDS) {
        cut = 24;
        for (let i = WORDS - 1; i >= 9; i--) {
          if (mark(queue[i])) {
            cut = i + 1;
            break;
          }
        }
      }
      let pair = tokens(cut);
      while (cut > 1 && pair[0].length > SOUNDS) pair = tokens(cut = Math.ceil(cut / 2));
      const segment = queue.splice(0, cut);
      if (segment.every(mark)) continue;
      parts.push(engine.render(...pair, { profile: voice.profiles.neutral, style: voice.styles.indexOf("neutral"), seed: 73 + 17 * parts.length }));
    }
    const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    const peak = out.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
    if (peak > 0.0001) for (let i = 0; i < out.length; i++) out[i] *= 0.85 / Math.max(0.1, peak);
    return out;
  };
}
