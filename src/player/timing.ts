import { sentences, tokenLength, tokens } from "../shared/text.ts";
import type { Script, StepAudio, TimedToken } from "../shared/types.ts";

/** Silence between two sentences of a step, as site/api/speech.py leaves it. */
export const SENTENCE_GAP = 0.28;
/** A comma is worth about this many syllables of pause. */
const COMMA = 1.2;

export interface Narration {
  /** per step: the timing the player needs, or null for a silent step */
  steps: (StepAudio | null)[];
}

/** Rough timing for a sentence that has no sound (yet). */
const SYLLABLES_PER_SECOND = 4.2;
export const estimateSeconds = (sentence: string) => 0.3 + tokens(sentence).reduce((n, t) => n + tokenLength(t), 0) / SYLLABLES_PER_SECOND;

/** About when each token of a sentence lasting `duration` starts, going by their lengths. */
export function timeTokens(sentence: string, duration: number): TimedToken[] {
  const pieces = sentence.toLowerCase().replace(/[‘’]/g, "'").split(/([,;:，；：、—]+)/);
  const marks: { token: string; at: number }[] = [];
  let length = 0;
  pieces.forEach((piece, i) => {
    if (i % 2) {
      length += COMMA;
      return;
    }
    for (const token of tokens(piece)) {
      marks.push({ token, at: length });
      length += tokenLength(token);
    }
  });
  return marks.map((m) => ({ token: m.token, t: length ? (m.at / length) * duration : 0 }));
}

/** A word the voice said: where it begins and ends in its sentence, in code points, and when it starts, in seconds. */
export type SpokenWord = readonly [first: number, end: number, start: number];

/**
 * When each token of a sentence lasting `duration` was said, going by the voice's own `words`. A word can hold several
 * tokens, as a Chinese one of two characters does: they share the time until the next word.
 */
export function wordTokens(sentence: string, words: readonly SpokenWord[], duration: number): TimedToken[] {
  // JavaScript counts an emoji as two
  const units = [0];
  for (const char of sentence) units.push(units[units.length - 1] + char.length);
  const spans = words.map(([first, end, start], i) => ({
    first: units[first] ?? sentence.length, end: units[end] ?? sentence.length, start, next: words[i + 1]?.[2] ?? duration,
  }));
  const text = sentence.toLowerCase().replace(/[‘’]/g, "'");
  let from = 0;
  let last = 0;
  return tokens(sentence).map((token) => {
    const at = Math.max(from, text.indexOf(token, from));
    from = at + token.length;
    // the word it is in, or the next one where the voice reports none for it
    const word = spans.find((span) => span.end > at);
    const t = word ? word.start + (Math.max(0, at - word.first) / Math.max(1, word.end - word.first)) * (word.next - word.start) : duration;
    last = Math.max(last, Math.min(duration, t));
    return { token, t: last };
  });
}

/** Timing for sentences whose lengths are known, with the usual silence between them. */
export function stepAudio(spoken: { sentence: string; seconds: number; words?: readonly SpokenWord[] }[]): StepAudio {
  const out: StepAudio = { duration: 0, tokens: [], captions: [] };
  let at = 0;
  for (const { sentence, seconds, words } of spoken) {
    const timed = words?.length ? wordTokens(sentence, words, seconds) : timeTokens(sentence, seconds);
    out.tokens.push(...timed.map((w) => ({ token: w.token, t: at + w.t })));
    out.captions.push({ text: sentence, t0: at, t1: at + seconds + SENTENCE_GAP });
    at += seconds + SENTENCE_GAP;
  }
  out.duration = Math.max(0, at - SENTENCE_GAP);
  return out;
}

/** Timing without a voice: every sentence is assumed to take as long as its syllables suggest. */
export function estimateNarration(script: Script): Narration {
  const steps = script.steps.map((step) => (step.say?.trim() ? stepAudio(sentences(step.say).map((sentence) => ({ sentence, seconds: estimateSeconds(sentence) }))) : null));
  return { steps };
}
