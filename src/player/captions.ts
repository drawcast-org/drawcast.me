import { spokenLength, tokens } from "../shared/text.ts";
import type { StepAudio, TimedToken } from "../shared/types.ts";

export interface CaptionPage {
  text: string;
  t0: number;
  t1: number;
}

export interface CaptionCue extends CaptionPage {
  /** Token timings on the cue's absolute clock, whether measured or estimated. */
  words: TimedToken[];
}

/** With `hold`, a line stays until the next one, over the pauses while the picture moves on. */
export function captionCues(audio: (StepAudio | null)[], stepStarts: number[], hold = false): CaptionCue[] {
  if (hold) {
    const cues = captionCues(audio, stepStarts);
    return cues.map((cue, i) => ({ ...cue, t1: Math.max(cue.t1, Math.min(cues[i + 1]?.t0 ?? cue.t1 + 1, cue.t1 + 4)) }));
  }
  return audio.flatMap((step, i) => {
    if (!step) return [];
    const start = stepStarts[i];
    let index = 0;
    return step.captions.map(({ text, t0, t1 }) => {
      const end = index + tokens(text).length;
      const words = step.tokens.slice(index, end).map(({ token, t }) => ({ token, t: start + t }));
      index = end;
      return { text, t0: start + t0, t1: start + t1, words };
    });
  });
}

interface Piece {
  segment: string;
  isWordLike?: boolean;
}
/** The browser's own way to tell words and characters apart, or a plain one where it has none (Firefox before 125). */
function segmenter(granularity: "word" | "grapheme"): { segment(text: string): Iterable<Piece> } {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) return new Intl.Segmenter(undefined, { granularity });
  const parts = granularity === "word" ? /[\u3040-\u30ff\u3400-\u9fff]|[\p{L}\p{M}\p{N}'’]+|\s+|[^]/gu : /\P{M}\p{M}*|\p{M}+/gu;
  return { segment: (text) => (text.match(parts) ?? []).map((segment) => ({ segment, isWordLike: /[\p{L}\p{N}]/u.test(segment) })) };
}
const words = segmenter("word");
const graphemes = segmenter("grapheme");
const clauseEnd = /[,;:，；：、—]$/u;
const opening = /[\p{Ps}\p{Pi}]$/u;
const closing = /^[,.;:!?%。，；：、！？…\p{Pe}\p{Pf}]/u;

/** Fit one caption page at a time, preferring a nearby phrase break to splitting a phrase. */
function lines(text: string, width: number, measure: (text: string) => number): string[] {
  if (measure(text) <= width) return [text];
  const groups: string[] = [];
  for (const { segment } of words.segment(text)) {
    const previous = groups.at(-1);
    if (previous && (!segment.trim() || closing.test(segment) || opening.test(previous.trimEnd()))) {
      groups[groups.length - 1] += segment;
    } else groups.push(segment);
  }
  const boundaries = new Set<number>();
  const pieces: string[] = [];
  for (const group of groups) {
    boundaries.add(pieces.length);
    if (measure(group.trim()) > width) pieces.push(...[...graphemes.segment(group)].map(({ segment }) => segment));
    else pieces.push(group);
  }
  const ranges: { start: number; end: number }[] = [];
  const line = (start: number, end: number) => pieces.slice(start, end).join("").trim();
  let start = 0;
  while (start < pieces.length) {
    let end = start;
    let phraseEnd = start;
    let fitted = "";
    while (end < pieces.length) {
      const candidate = (fitted + pieces[end]).trimStart();
      const lineWidth = measure(candidate.trimEnd());
      if (end > start && lineWidth > width) break;
      fitted = candidate;
      end++;
      if (clauseEnd.test(fitted.trimEnd()) && lineWidth >= width * 0.7) phraseEnd = end;
    }
    const cut = end < pieces.length && phraseEnd > start ? phraseEnd : end;
    if (line(start, cut)) ranges.push({ start, end: cut });
    start = cut;
  }

  const wordCount = (text: string) => [...words.segment(text)].filter((part) => part.isWordLike).length;
  // A generated one-word page borrows from a neighbour when two readable lines can fit.
  for (const [i, page] of ranges.entries()) {
    if (wordCount(line(page.start, page.end)) !== 1) continue;
    for (const [left, right] of [[ranges[i - 1], page], [page, ranges[i + 1]]]) {
      if (!left || !right) continue;
      const from = left.end;
      const borrowFromLeft = right === page;
      for (let split = from + (borrowFromLeft ? -1 : 1); split > left.start && split < right.end; split += borrowFromLeft ? -1 : 1) {
        if (!boundaries.has(split)) continue;
        const a = line(left.start, split);
        const b = line(split, right.end);
        if (measure(borrowFromLeft ? b : a) > width) break;
        if (wordCount(a) < 2 || wordCount(b) < 2) continue;
        left.end = right.start = split;
        break;
      }
      if (left.end !== from) break;
    }
  }
  return ranges.map(({ start, end }) => line(start, end));
}

/** Page changes use existing speech timing; a split inside a long word uses a proportional estimate. */
export function captionPages(cue: CaptionCue, width: number, measure: (text: string) => number): CaptionPage[] {
  const text = cue.text.trim().replace(/\s+/gu, " ");
  const pages = lines(text, width, measure);
  if (pages.length < 2) return [{ text, t0: cue.t0, t1: cue.t1 }];

  const pageTokens = pages.map(tokens);
  const useTimings = cue.words.length > 0 && pageTokens.every((part) => part.length > 0) &&
    pageTokens.flat().every((token, index) => token === cue.words[index]?.token) &&
    pageTokens.reduce((count, part) => count + part.length, 0) === cue.words.length;
  const weights = pages.map(page => Math.max(1, spokenLength(page)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let index = 0, elapsed = 0, start = cue.t0;
  return pages.map((page, i) => {
    index += pageTokens[i].length;
    elapsed += weights[i];
    const end = i === pages.length - 1 ? cue.t1
      : useTimings ? cue.words[index].t : cue.t0 + (cue.t1 - cue.t0) * elapsed / total;
    const result = { text: page, t0: start, t1: end };
    start = end;
    return result;
  });
}
