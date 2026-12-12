/**
 * Pure, zero-dependency timeline, `fitStepTiming`, `at`-keyword cue resolver,
 * and interactive transcript search utilities shared by tests and `player-ui.mjs`.
 */

export const SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 2];

export function clampSpeed(raw) {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 1;
  return Math.min(4, Math.max(0.25, Math.round(raw * 100) / 100));
}

export function stepSpeed(current, direction) {
  const cur = clampSpeed(current);
  if (direction > 0) {
    const next = SPEED_PRESETS.find((v) => v > cur + 0.001);
    return next ?? SPEED_PRESETS[SPEED_PRESETS.length - 1];
  }
  const prev = [...SPEED_PRESETS].reverse().find((v) => v < cur - 0.001);
  return prev ?? SPEED_PRESETS[0];
}

export function cycleSpeed(current) {
  const cur = clampSpeed(current);
  const idx = SPEED_PRESETS.findIndex((v) => Math.abs(v - cur) < 0.02);
  if (idx >= 0) return SPEED_PRESETS[(idx + 1) % SPEED_PRESETS.length];
  const next = SPEED_PRESETS.find((v) => v > cur);
  return next ?? SPEED_PRESETS[0];
}

const CJK_RE = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
const TOKEN_RE = /[a-z0-9']+|[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/gi;
const SENTENCE_SPLIT_RE = /([.!?。！？…]+["'”’)）]*)(\s+|$)|([。！？…]+["”’）]*)|\n+/g;
const CLAUSE_SPLIT_RE = /(?:(?<!\d)[,:]|[,:](?!\d)|[;，；：、—])+\s*/g;

export function tokenizeText(text) {
  return String(text ?? "").toLowerCase().replace(/[‘’]/g, "'").match(TOKEN_RE) ?? [];
}

function tokenWeight(tok) {
  if (CJK_RE.test(tok)) return 1;
  if (/^\d+$/.test(tok)) return tok.length * 1.6;
  const cleaned = tok.replace(/e$/, "");
  const groups = cleaned.match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

function splitByRegex(text, re) {
  const out = [];
  let last = 0;
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(text)) !== null) {
    const end = m.index + m[0].length;
    out.push(text.slice(last, end));
    last = end;
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.map((s) => s.trim()).filter(Boolean);
}

export function splitSentences(say, maxSyllables = 55) {
  const text = String(say ?? "").trim();
  if (!text) return [];
  const weightOf = (s) => tokenizeText(s).reduce((sum, t) => sum + tokenWeight(t), 0);
  const result = [];
  for (const sent of splitByRegex(text, SENTENCE_SPLIT_RE)) {
    if (weightOf(sent) <= maxSyllables) {
      result.push(sent);
      continue;
    }
    let acc = "";
    for (const clause of splitByRegex(sent, CLAUSE_SPLIT_RE)) {
      const joined = acc ? `${acc} ${clause}` : clause;
      if (acc && weightOf(joined) > maxSyllables) {
        result.push(acc);
        acc = clause;
      } else {
        acc = joined;
      }
    }
    if (acc) result.push(acc);
  }
  return result;
}

function estimateSentenceSeconds(sentence) {
  const toks = tokenizeText(sentence);
  const syllables = toks.reduce((sum, t) => sum + tokenWeight(t), 0);
  return Math.max(0.55, syllables * 0.24 + 0.25);
}

function distributeTokens(sentence, duration) {
  const toks = tokenizeText(sentence);
  if (!toks.length) return [];
  const weights = toks.map(tokenWeight);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let elapsed = 0;
  return toks.map((token, idx) => {
    const t = (elapsed / total) * duration;
    elapsed += weights[idx];
    return { token, t };
  });
}

/**
 * Produces a `window.drawcast.load(...)`-compatible step audio timing object.
 * When `audioDurationSec` is provided, scales sentence and token timestamps proportionally.
 */
export function fitStepTiming(say, audioDurationSec = null) {
  const sentences = splitSentences(say);
  if (!sentences.length) return null;
  const est = sentences.map((s) => ({ sentence: s, weight: estimateSentenceSeconds(s) }));
  const totalWeight = est.reduce((sum, item) => sum + item.weight, 0);
  const duration =
    typeof audioDurationSec === "number" && Number.isFinite(audioDurationSec) && audioDurationSec > 0
      ? audioDurationSec
      : totalWeight;

  const tokens = [];
  const captions = [];
  let offset = 0;
  for (const { sentence, weight } of est) {
    const segDur = totalWeight > 0 ? (weight / totalWeight) * duration : 0;
    for (const tk of distributeTokens(sentence, segDur)) {
      tokens.push({ token: tk.token, t: offset + tk.t });
    }
    captions.push({ text: sentence, t0: offset, t1: offset + segDur });
    offset += segDur;
  }
  return { duration, tokens, captions };
}

function findSubsequenceIndex(needle, haystack, startFrom = 0) {
  if (!needle.length) return -1;
  for (let i = startFrom; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

function summarizeActionKind(action) {
  if (!action || typeof action !== "object") return "action";
  if (action.add) return "add";
  if (action.update) return "update";
  if (action.remove) return "remove";
  if (action.send) return "send";
  if (action.pulse) return "pulse";
  if (action.point) return "point";
  if (action.camera) return "camera";
  return "action";
}

/**
 * Builds the 3-level interactive transcript model (steps -> sentences/words -> `at` cues).
 */
export function buildTranscriptTimeline(script, stepAudios, schedule) {
  const rawSteps = Array.isArray(script?.steps) ? script.steps : [];
  const stepStarts = Array.isArray(schedule?.stepStarts) ? schedule.stepStarts : [];
  const stepEnds = Array.isArray(schedule?.stepEnds) ? schedule.stepEnds : [];
  const totalDuration = typeof schedule?.duration === "number" ? schedule.duration : 0;

  return rawSteps.map((step, idx) => {
    const audio = stepAudios?.[idx] ?? null;
    const t0 = typeof stepStarts[idx] === "number" ? stepStarts[idx] : 0;
    const t1 =
      typeof stepEnds[idx] === "number"
        ? stepEnds[idx]
        : typeof stepStarts[idx + 1] === "number"
          ? stepStarts[idx + 1]
          : totalDuration;

    const words = (audio?.tokens ?? []).map((tk) => ({
      token: tk.token,
      t: t0 + tk.t,
    }));

    let wordCursor = 0;
    const sentences = (audio?.captions ?? []).map((cap, sIdx) => {
      const count = tokenizeText(cap.text).length;
      const segWords = words.slice(wordCursor, wordCursor + count);
      wordCursor += count;
      return {
        id: `s-${idx}-${sIdx}`,
        stepIndex: idx,
        sentenceIndex: sIdx,
        text: cap.text,
        t0: t0 + cap.t0,
        t1: t0 + cap.t1,
        words: segWords,
      };
    });

    const tokenStrings = (audio?.tokens ?? []).map((tk) => tk.token);
    let searchCursor = 0;
    const cues = [];
    const seenKeys = new Set();

    for (const action of Array.isArray(step?.do) ? step.do : []) {
      if (!action || typeof action !== "object" || action.at === undefined || action.at === null) continue;
      const kind = summarizeActionKind(action);
      if (typeof action.at === "number" && Number.isFinite(action.at)) {
        const absT = Math.max(t0, Math.min(t1, t0 + action.at));
        const label = `@${action.at.toFixed(1)}s`;
        const dedup = `${label}|${absT.toFixed(2)}`;
        if (!seenKeys.has(dedup)) {
          seenKeys.add(dedup);
          cues.push({ label, kind, t: absT, isPhrase: false });
        }
      } else if (typeof action.at === "string" && action.at.trim()) {
        const phrase = action.at.trim();
        const needle = tokenizeText(phrase);
        let matchIdx = findSubsequenceIndex(needle, tokenStrings, searchCursor);
        if (matchIdx < 0) matchIdx = findSubsequenceIndex(needle, tokenStrings, 0);
        if (matchIdx >= 0 && audio?.tokens?.[matchIdx]) {
          searchCursor = matchIdx;
          const absT = t0 + audio.tokens[matchIdx].t;
          const dedup = `${phrase.toLowerCase()}|${absT.toFixed(2)}`;
          if (!seenKeys.has(dedup)) {
            seenKeys.add(dedup);
            cues.push({ label: phrase, kind, t: absT, isPhrase: true });
          }
        }
      }
    }

    return {
      index: idx,
      number: idx + 1,
      t0,
      t1,
      say: typeof step?.say === "string" ? step.say.trim() : "",
      sentences,
      cues,
    };
  });
}

export function findActiveTranscriptPosition(timeline, t) {
  let stepIndex = -1;
  let sentenceId = null;
  let wordIndex = -1;

  for (let i = 0; i < timeline.length; i++) {
    const step = timeline[i];
    if (t >= step.t0 - 0.005 && (t < step.t1 || (i === timeline.length - 1 && t <= step.t1 + 0.05))) {
      stepIndex = i;
      for (let j = 0; j < step.sentences.length; j++) {
        const s = step.sentences[j];
        if (t >= s.t0 - 0.005 && (t < s.t1 || j === step.sentences.length - 1)) {
          sentenceId = s.id;
          for (let w = s.words.length - 1; w >= 0; w--) {
            if (t >= s.words[w].t - 0.02) {
              wordIndex = w;
              break;
            }
          }
          break;
        }
      }
      break;
    }
  }
  return { stepIndex, sentenceId, wordIndex };
}

export function filterTranscript(timeline, rawQuery) {
  const q = String(rawQuery ?? "").trim().toLowerCase();
  if (!q) return timeline;
  return timeline.filter((step) => {
    if (step.say.toLowerCase().includes(q)) return true;
    if (step.sentences.some((s) => s.text.toLowerCase().includes(q))) return true;
    if (step.cues.some((c) => c.label.toLowerCase().includes(q) || c.kind.toLowerCase().includes(q))) return true;
    return false;
  });
}
