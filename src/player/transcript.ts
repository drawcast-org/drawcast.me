/**
 * Pure playback speed, step-navigation, and interactive transcript helpers for the chat player.
 * Resolves each step's spoken sentences, character-aligned words, and `do[].at` action phrases
 * onto the exact same timeline clocks that `compile.ts` uses so clicking any step, sentence,
 * or highlighted action keyword lands on the exact animation moment.
 */
import { findPhrase, tokens } from "../shared/text.ts";
import type { Script, Step, StepAudio } from "../shared/types.ts";
import type { Schedule } from "./compile.ts";

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export const MIN_PLAYBACK_SPEED = 0.25;
export const MAX_PLAYBACK_SPEED = 4;

/** How far past a step's start "previous step" restarts the current step instead of stepping further back. */
const PREV_STEP_RESTART_THRESHOLD = 0.8;

const CJK = "\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff";
const TOKEN_SPAN_RE = new RegExp(`[${CJK}]|[a-z0-9]+(?:'[a-z]+)?`, "gi");

/** Clamps an arbitrary speed value into the supported playback range, defaulting to 1x. */
export function normalizeSpeed(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  const clamped = Math.min(MAX_PLAYBACK_SPEED, Math.max(MIN_PLAYBACK_SPEED, value));
  return Math.round(clamped * 100) / 100;
}

/** Advances through the preset speeds (0.75x -> 1x -> 1.25x -> 1.5x -> 2x -> 0.75x). */
export function nextPlaybackSpeed(current: number): number {
  const index = PLAYBACK_SPEEDS.findIndex((preset) => preset > current + 1e-6);
  return index >= 0 ? PLAYBACK_SPEEDS[index] : PLAYBACK_SPEEDS[0];
}

/** Steps one preset slower (-1) or faster (+1), clamped to the preset endpoints. */
export function stepPlaybackSpeed(current: number, delta: -1 | 1): number {
  if (delta > 0) {
    const higher = PLAYBACK_SPEEDS.find((preset) => preset > current + 1e-6);
    return higher ?? PLAYBACK_SPEEDS[PLAYBACK_SPEEDS.length - 1];
  }
  for (let i = PLAYBACK_SPEEDS.length - 1; i >= 0; i--) {
    if (PLAYBACK_SPEEDS[i] < current - 1e-6) return PLAYBACK_SPEEDS[i];
  }
  return PLAYBACK_SPEEDS[0];
}

/** Compact label for the speed button, e.g. "1×", "1.25×", "0.75×". */
export function formatSpeed(speed: number): string {
  const normalized = normalizeSpeed(speed);
  return `${Number(normalized.toFixed(2))}×`;
}

/** Target timestamp for previous (-1) or next (+1) step navigation. */
export function adjacentStepTime(stepStarts: readonly number[], currentTime: number, direction: -1 | 1): number {
  if (!stepStarts.length) return 0;
  if (direction > 0) {
    const next = stepStarts.find((start) => start > currentTime + 0.05);
    return next ?? stepStarts[stepStarts.length - 1];
  }
  let currentIndex = 0;
  for (let i = 0; i < stepStarts.length; i++) {
    if (stepStarts[i] <= currentTime + 0.05) currentIndex = i;
    else break;
  }
  if (currentTime - stepStarts[currentIndex] > PREV_STEP_RESTART_THRESHOLD) {
    return stepStarts[currentIndex];
  }
  return stepStarts[Math.max(0, currentIndex - 1)];
}

export interface TranscriptToken {
  /** Normalized token matching `shared/text.ts`. */
  token: string;
  /** Original substring inside the cue text. */
  text: string;
  /** UTF-16 character range inside `TranscriptCue.text`. */
  startChar: number;
  endChar: number;
  /** Absolute timeline timestamp (seconds) when this word starts and ends. */
  t: number;
  tEnd: number;
  /** Set when this word belongs to a `do[].at` action phrase. */
  anchorTime?: number;
  anchorPhrase?: string;
}

export interface TranscriptAnchor {
  phrase: string;
  /** Absolute timeline timestamp (seconds) where the action starts. */
  t: number;
  tokenStart: number;
  tokenEnd: number;
  cueIndex: number;
}

export interface TranscriptCue {
  id: string;
  stepIndex: number;
  cueIndex: number;
  text: string;
  t0: number;
  t1: number;
  tokens: TranscriptToken[];
}

export interface TranscriptStep {
  index: number;
  number: number;
  start: number;
  end: number;
  cues: TranscriptCue[];
  anchors: TranscriptAnchor[];
  /** Concise fallback label when a step has visual actions without spoken `say` text. */
  silentLabel?: string;
}

export interface ActiveTranscriptPosition {
  stepIndex: number;
  cueId: string | null;
  tokenIndex: number;
  anchorIndex: number;
}

export interface TranscriptFilterResult {
  query: string;
  stepIndices: Set<number>;
  cueIds: Set<string>;
  matchCount: number;
}

function tokenSpans(text: string): { token: string; text: string; startChar: number; endChar: number }[] {
  const normalized = text.replace(/[‘’]/g, "'");
  const spans: { token: string; text: string; startChar: number; endChar: number }[] = [];
  TOKEN_SPAN_RE.lastIndex = 0;
  for (let m = TOKEN_SPAN_RE.exec(normalized); m; m = TOKEN_SPAN_RE.exec(normalized)) {
    spans.push({
      token: m[0].toLowerCase(),
      text: text.slice(m.index, m.index + m[0].length),
      startChar: m.index,
      endChar: m.index + m[0].length,
    });
  }
  return spans;
}

function silentStepSummary(step: Step): string | undefined {
  const labels: string[] = [];
  for (const action of step.do ?? []) {
    const added = action.add ? (Array.isArray(action.add) ? action.add : [action.add]) : [];
    for (const el of added) {
      const label = (el.label ?? el.text ?? "").replace(/\s+/g, " ").trim();
      if (label && !labels.includes(label)) labels.push(label);
      if (labels.length >= 2) break;
    }
    if (labels.length >= 2) break;
  }
  return labels.length ? labels.join(" · ") : undefined;
}

/**
 * Builds the interactive transcript outline for a loaded script using the exact same
 * `findPhrase` cursor progression as `compile.ts` so `at` action keywords match frame-for-frame.
 */
export function buildTranscript(
  script: Script,
  narration: readonly (StepAudio | null)[],
  schedule: Pick<Schedule, "stepStarts" | "stepEnds" | "duration">,
): TranscriptStep[] {
  return script.steps.map((step, stepIndex) => {
    const start = schedule.stepStarts[stepIndex] ?? 0;
    const end = schedule.stepEnds[stepIndex] ?? schedule.stepStarts[stepIndex + 1] ?? schedule.duration;
    const audio = narration[stepIndex] ?? null;

    if (!audio || !audio.captions.length) {
      return {
        index: stepIndex,
        number: stepIndex + 1,
        start,
        end,
        cues: [],
        anchors: [],
        silentLabel: silentStepSummary(step),
      };
    }

    const said = audio.tokens.map((w) => w.token);
    const tokenToCue: { cueIndex: number; localIndex: number }[] = [];
    const cues: TranscriptCue[] = [];
    let stepTokenCursor = 0;

    for (let cueIndex = 0; cueIndex < audio.captions.length; cueIndex++) {
      const caption = audio.captions[cueIndex];
      const spans = tokenSpans(caption.text);
      const count = spans.length;
      const cueT0 = start + caption.t0;
      const cueT1 = start + caption.t1;
      const cueTokens: TranscriptToken[] = [];

      for (let localIndex = 0; localIndex < count; localIndex++) {
        const span = spans[localIndex];
        const timed = audio.tokens[stepTokenCursor + localIndex];
        const nextTimed = localIndex + 1 < count ? audio.tokens[stepTokenCursor + localIndex + 1] : undefined;
        const t = timed ? start + timed.t : cueT0;
        const tEnd = nextTimed ? Math.max(t, start + nextTimed.t) : cueT1;
        cueTokens.push({
          token: span.token,
          text: span.text,
          startChar: span.startChar,
          endChar: span.endChar,
          t,
          tEnd,
        });
        tokenToCue[stepTokenCursor + localIndex] = { cueIndex, localIndex };
      }

      stepTokenCursor += count;
      cues.push({
        id: `s${stepIndex}-c${cueIndex}`,
        stepIndex,
        cueIndex,
        text: caption.text,
        t0: cueT0,
        t1: cueT1,
        tokens: cueTokens,
      });
    }

    // Resolve `do[].at` string phrases with the same running cursor as `compile.ts:spokenAt`.
    const anchors: TranscriptAnchor[] = [];
    const seen = new Set<string>();
    let from = 0;
    for (const action of step.do ?? []) {
      if (typeof action.at !== "string") continue;
      const phraseText = action.at.trim();
      const phraseTokens = tokens(phraseText);
      if (!phraseTokens.length) continue;
      const index = findPhrase(phraseTokens, said, from);
      const found = index >= 0 ? index : findPhrase(phraseTokens, said);
      if (found < 0 || !audio.tokens[found]) continue;
      from = found;
      const anchorTime = start + audio.tokens[found].t;
      const tokenEnd = Math.min(said.length, found + phraseTokens.length);
      const dedupeKey = `${phraseTokens.join(" ")}@${Math.round(anchorTime * 100)}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        const owner = tokenToCue[found];
        anchors.push({
          phrase: phraseText,
          t: anchorTime,
          tokenStart: found,
          tokenEnd,
          cueIndex: owner?.cueIndex ?? 0,
        });
      }
      for (let idx = found; idx < tokenEnd; idx++) {
        const mapped = tokenToCue[idx];
        if (!mapped) continue;
        const tok = cues[mapped.cueIndex]?.tokens[mapped.localIndex];
        if (tok && tok.anchorTime === undefined) {
          tok.anchorTime = anchorTime;
          tok.anchorPhrase = phraseText;
        }
      }
    }

    return {
      index: stepIndex,
      number: stepIndex + 1,
      start,
      end,
      cues,
      anchors,
    };
  });
}

/** Keep the same fraction of the current sentence (or pause) when estimates give way to real audio. */
export function retimePosition(before: readonly TranscriptStep[], after: readonly TranscriptStep[], t: number): number {
  const index = before.findLastIndex((step) => step.start <= t);
  if (index < 0) return t; // the lead-in
  const from = before[index], to = after[index];
  let start = from.start, target = to.start;
  const between = (end: number, next: number) =>
    end > start ? target + (next - target) * ((t - start) / (end - start)) : target;
  for (const cue of from.cues) {
    const match = to.cues[cue.cueIndex];
    if (!match) break;
    if (t < cue.t0) return between(cue.t0, match.t0);
    start = cue.t0;
    target = match.t0;
    if (t < cue.t1) return between(cue.t1, match.t1);
    start = cue.t1;
    target = match.t1;
  }
  // This also covers drawing-only steps and the tail after the last sentence.
  const end = before[index + 1]?.start ?? from.end;
  const next = after[index + 1]?.start ?? to.end;
  return t >= end ? next : between(end, next);
}

/** Finds the active step, sentence cue, word token, and action anchor for timeline position `t`. */
export function activeTranscriptPosition(steps: readonly TranscriptStep[], t: number): ActiveTranscriptPosition {
  if (!steps.length) return { stepIndex: -1, cueId: null, tokenIndex: -1, anchorIndex: -1 };

  let stepIndex = 0;
  for (let i = 0; i < steps.length; i++) {
    if (t >= steps[i].start - 1e-4) stepIndex = i;
    else break;
  }

  const step = steps[stepIndex];
  let cueId: string | null = null;
  let tokenIndex = -1;

  for (const cue of step.cues) {
    if (t >= cue.t0 - 1e-4 && t < cue.t1) {
      cueId = cue.id;
      for (let k = 0; k < cue.tokens.length; k++) {
        if (t >= cue.tokens[k].t - 1e-4) tokenIndex = k;
        else break;
      }
      break;
    }
  }
  if (!cueId && step.cues.length) {
    const started = step.cues.filter((cue) => t >= cue.t0 - 1e-4);
    if (started.length) {
      const last = started[started.length - 1];
      cueId = last.id;
      tokenIndex = last.tokens.length - 1;
    }
  }

  let anchorIndex = -1;
  for (let i = 0; i < step.anchors.length; i++) {
    const a = step.anchors[i];
    const nextT = step.anchors[i + 1]?.t ?? step.end;
    if (t >= a.t - 1e-4 && t < Math.max(a.t + 1.2, nextT)) {
      anchorIndex = i;
    }
  }

  return { stepIndex, cueId, tokenIndex, anchorIndex };
}

/** Filters transcript steps & cues by a case-insensitive substring query. */
export function filterTranscriptSteps(steps: readonly TranscriptStep[], rawQuery: string): TranscriptFilterResult {
  const query = rawQuery.trim().toLowerCase();
  const stepIndices = new Set<number>();
  const cueIds = new Set<string>();
  let matchCount = 0;

  if (!query) {
    for (const step of steps) {
      stepIndices.add(step.index);
      for (const cue of step.cues) cueIds.add(cue.id);
    }
    return { query: "", stepIndices, cueIds, matchCount: steps.length };
  }

  for (const step of steps) {
    const stepTag = `step ${step.number} #${step.number}`;
    const stepHeaderMatch = stepTag.includes(query) || (step.silentLabel?.toLowerCase().includes(query) ?? false);
    const anchorMatch = step.anchors.some((a) => a.phrase.toLowerCase().includes(query));
    let matchedCueInStep = false;
    for (const cue of step.cues) {
      if (cue.text.toLowerCase().includes(query)) {
        cueIds.add(cue.id);
        matchedCueInStep = true;
        matchCount++;
      }
    }
    if (matchedCueInStep || anchorMatch || stepHeaderMatch) {
      stepIndices.add(step.index);
      if (!matchedCueInStep) {
        matchCount++;
        for (const cue of step.cues) cueIds.add(cue.id);
      }
    }
  }

  return { query, stepIndices, cueIds, matchCount };
}
