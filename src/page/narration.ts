/**
 * A step's narration as page markup: one span per spoken sentence, and each `at` phrase as a link to the
 * moment it is spoken and the elements its action draws or changes. Phrases are found the way the
 * timeline finds them, so a link plays exactly the moment its action starts.
 */
import { actionIds } from "../shared/actions.ts";
import { findPhrase, sentences, tokens } from "../shared/text.ts";
import type { Step } from "../shared/types.ts";
import { escapeHtml } from "./markdown.ts";

const TOKEN = /[㐀-䶿一-鿿豈-﫿]|[a-z0-9]+(?:'[a-z]+)?/gi;

/** Where each token of `text` is, matching `tokens(text)` one for one, or null if they do not line up. */
export function tokenSpans(text: string): { start: number; end: number }[] | null {
  const same = text.replace(/[‘’]/g, "'");
  const spans = [...same.matchAll(TOKEN)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }));
  const expected = tokens(text);
  if (spans.length !== expected.length || spans.some((s, i) => same.slice(s.start, s.end).toLowerCase() !== expected[i])) return null;
  return spans;
}

/** For each action of a spoken step: the first token its `at` phrase matched, as the timeline matches it. */
export function cueTokens(step: Step): (number | null)[] {
  const said = tokens(step.say ?? "");
  let from = 0;
  return (step.do ?? []).map((action) => {
    if (typeof action.at !== "string" || !said.length) return null;
    const phrase = tokens(action.at);
    const index = findPhrase(phrase, said, from);
    const found = index >= 0 ? index : findPhrase(phrase, said);
    if (found < 0) return null;
    from = found;
    return found;
  });
}

interface Link {
  start: number;
  end: number;
  actions: number[];
  ids: string[];
}

/** The narration of step `index` (0-based) as HTML, and the text of each sentence in order. */
export function narrationHtml(step: Step, index: number): string {
  const say = step.say ?? "";
  if (!say.trim()) return "";
  const spans = tokenSpans(say);
  const pieces = sentences(say);
  // a sentence begins at its first token; whatever precedes that token belongs to the sentence before
  const starts: number[] = [];
  if (spans) {
    let at = 0;
    for (const piece of pieces) {
      starts.push(spans[at]?.start ?? say.length);
      at += tokens(piece).length;
    }
    starts[0] = 0;
  }
  const links: Link[] = [];
  if (spans) {
    const firsts = cueTokens(step);
    (step.do ?? []).forEach((action, ai) => {
      const first = firsts[ai];
      if (first === null || typeof action.at !== "string") return;
      const length = tokens(action.at).length;
      const start = spans[first].start;
      const end = spans[first + length - 1].end;
      const same = links.find((l) => l.start === start && l.end === end);
      if (same) {
        same.actions.push(ai);
        same.ids.push(...actionIds(action));
      } else if (!links.some((l) => start < l.end && l.start < end)) links.push({ start, end, actions: [ai], ids: actionIds(action) });
    });
    links.sort((a, b) => a.start - b.start);
  }
  const boundaries = spans ? starts.map((s, i) => [s, starts[i + 1] ?? say.length] as const) : [[0, say.length] as const];
  // a link that would cross into the next sentence is left as plain text
  const out: string[] = [];
  boundaries.forEach(([from, to], si) => {
    let html = "";
    let at = from;
    for (const link of links) {
      if (link.start < from || link.end > to) continue;
      html += escapeHtml(say.slice(at, link.start));
      const ids = [...new Set(link.ids)].join(" ");
      html += `<a class="cue" href="#step-${index + 1}" data-step="${index}" data-actions="${link.actions.join(" ")}" data-ids="${escapeHtml(ids)}">${escapeHtml(say.slice(link.start, link.end))}</a>`;
      at = link.end;
    }
    html += escapeHtml(say.slice(at, to));
    out.push(`<span class="sentence" data-sentence="${si}">${html}</span>`);
  });
  return out.join("");
}
