/**
 * The interactive page: one self-contained HTML file. Its text is written here, so the page reads
 * completely before any script runs. The bundled player then draws the whiteboard live, plays the
 * narration and links the two together.
 */
import type { Schedule } from "../player/compile.ts";
import { sentences } from "../shared/text.ts";
import type { Formula, Script, StepAudio } from "../shared/types.ts";
import { escapeHtml, renderInline, renderMarkdown } from "./markdown.ts";
import { narrationHtml } from "./narration.ts";

/** What the page's script reads from the document. */
export interface PageData {
  version: string;
  script: Script;
  images: Record<string, string>;
  math: Record<string, Formula>;
  /** each step's narration timing; null for a silent step */
  audio: (StepAudio | null)[];
  /** whether the page carries a recording; without one, the timing is estimated and playback is silent */
  voiced: boolean;
  /** a short name for each step, for the timeline and element cards */
  labels: string[];
  /** element id -> its note, as HTML */
  notes: Record<string, string>;
}

export interface PageInput {
  data: PageData;
  schedule: Schedule;
  /** the player bundle, with the fonts it needs inlined */
  bundle: string;
  css: string;
  /** m4a narration */
  audio?: Buffer;
  /** the cover picture, as a data URL */
  poster?: string;
}

export const clock = (s: number) => {
  const total = Math.max(0, Math.round(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

/** A short name for a step: its title, or its first sentence. */
export function stepLabel(step: Script["steps"][number], index: number): string {
  if (step.title?.trim()) return step.title.trim();
  const first = sentences(step.say ?? "")[0];
  if (!first) return `Step ${index + 1}`;
  return first.length > 64 ? `${first.slice(0, 61).replace(/\s+\S*$/, "")}…` : first;
}

/** Element notes, rendered for the page. */
export function elementNotes(script: Script): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const step of script.steps) for (const action of step.do ?? []) {
    for (const el of [action.add ?? []].flat()) if (el.note) notes[el.id] = renderInline(el.note, { source: script.source });
  }
  return notes;
}

/** JSON that can sit inside a script element. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** JavaScript that can sit inside a script element. */
export function inlineScript(js: string): string {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\u0021--");
}

const icon = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1"/><rect x="13.5" y="5" width="4" height="14" rx="1"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5v13M18 6l-8.5 6 8.5 6z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 5.5v13M6 6l8.5 6L6 18z" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="currentColor"/></svg>',
  full: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  link: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
};

export function pageHtml(input: PageInput): string {
  const { data, schedule } = input;
  const { script } = data;
  const md = (text: string) => renderMarkdown(text, { source: script.source });
  const title = script.title?.trim() || "Drawcast";
  const voiced = data.voiced;
  const steps = script.steps.map((step, i) => {
    const say = narrationHtml(step, i);
    // an untitled step is named by its narration, which follows at once; say only which step it is
    const heading = step.title?.trim() ? `<h2 class="step-title">${escapeHtml(step.title.trim())}</h2>` : `<h2 class="step-title untitled">Step ${i + 1}</h2>`;
    return `<li class="step" id="step-${i + 1}" data-step="${i}">
<div class="step-head"><a class="step-num" href="#step-${i + 1}" aria-label="Step ${i + 1}">${i + 1}</a>${heading}<button class="step-play" type="button" data-step="${i}" aria-label="Play step ${i + 1}">${icon.play}<span class="step-time">${clock(schedule.stepStarts[i])}</span></button></div>
${say ? `<p class="say">${say}</p>` : ""}${step.detail ? `<div class="detail">${md(step.detail)}</div>` : ""}
</li>`;
  }).join("\n");
  const ticks = schedule.stepStarts.map((t, i) => `<span class="tick" style="left:${((t / schedule.duration) * 100).toFixed(3)}%" data-step="${i}"></span>`).join("");
  const first = sentences(script.steps.find((s) => s.say?.trim())?.say ?? "")[0] ?? "";
  const description = script.summary ? script.summary.replace(/[#*_`>\[\]()]/g, "").replace(/\s+/g, " ").trim().slice(0, 200) : first;
  const canvas = { width: script.canvas?.width ?? 1280, height: script.canvas?.height ?? 720 };
  const hasDetail = script.steps.some((s) => s.detail);
  const meta = [`${script.steps.length} step${script.steps.length === 1 ? "" : "s"}`, `${clock(schedule.duration)}${voiced ? " narrated" : ""}`].join(" · ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="description" content="${escapeHtml(description)}">
<meta name="generator" content="drawcast ${escapeHtml(data.version)}">
<style>${input.css}</style>
</head>
<body class="dc-page${voiced ? " voiced" : ""}">
<main class="dc">
<header class="masthead">
<p class="eyebrow">Whiteboard walkthrough · ${escapeHtml(meta)}</p>
<h1>${escapeHtml(title)}</h1>
${script.summary ? `<div class="summary">${md(script.summary)}</div>` : ""}
<div class="mast-actions">
<button class="start" id="dc-start" type="button">${icon.play}<span>${voiced ? "Play the narration" : "Play the animation"}</span><span class="dur">${clock(schedule.duration)}</span></button>
${hasDetail ? `<button class="toggle" id="dc-brief" type="button" aria-pressed="false">Hide details</button>` : ""}
</div>
<p class="hint">Scroll to step through the board. Click a <span class="cue-sample">highlighted phrase</span> to replay its moment, or click anything on the board to see where it is explained.</p>
</header>
<aside class="stage-col" aria-label="Whiteboard">
<div class="stage-wrap" id="dc-stagewrap" style="--ratio:${(canvas.width / canvas.height).toFixed(4)}">
<div class="stage" id="dc-stage" style="aspect-ratio:${canvas.width} / ${canvas.height}">
${input.poster ? `<img class="poster" src="${input.poster}" alt="${escapeHtml(`The whiteboard for ${title}`)}">` : ""}
<canvas id="dc-canvas" aria-hidden="true"></canvas>
<div class="cc" id="dc-cc" hidden></div>
<div class="card" id="dc-card" role="dialog" aria-live="polite" hidden></div>
<button class="zoom-reset" id="dc-zoom-reset" type="button" hidden>Reset zoom</button>
</div>
<div class="transport" id="dc-transport">
<button class="t-btn t-play" id="dc-play" type="button" aria-label="Play (Space)" title="Play (Space)">${icon.play}${icon.pause}</button>
<button class="t-btn" id="dc-prev" type="button" aria-label="Previous step (←)" title="Previous step (←)">${icon.prev}</button>
<button class="t-btn" id="dc-next" type="button" aria-label="Next step (→)" title="Next step (→)">${icon.next}</button>
<div class="scrub" id="dc-scrub" role="slider" tabindex="0" aria-label="Position" aria-valuemin="0" aria-valuemax="${schedule.duration.toFixed(1)}" aria-valuenow="0">
<div class="track"><div class="fill" id="dc-fill"></div>${ticks}<div class="head" id="dc-head"></div></div>
<div class="scrub-tip" id="dc-tip" hidden></div>
</div>
<span class="t-time" id="dc-time">0:00 / ${clock(schedule.duration)}</span>
<button class="t-btn t-text" id="dc-rate" type="button" title="Playback speed">1×</button>
<button class="t-btn t-text" id="dc-ccbtn" type="button" aria-pressed="false" title="Captions on the board (C)">CC</button>
<button class="t-btn" id="dc-full" type="button" aria-label="Full screen (F)" title="Full screen (F)">${icon.full}</button>
</div>
<button class="follow" id="dc-follow" type="button" hidden></button>
</div>
</aside>
<section class="script" aria-label="Steps">
<ol class="steps">
${steps}
</ol>
<footer class="colophon">
<p><kbd>Space</kbd> play or pause · <kbd>←</kbd> <kbd>→</kbd> previous or next step · <kbd>F</kbd> full screen · <kbd>C</kbd> captions · <kbd>Ctrl</kbd> + scroll, a pinch or a double-click zooms the board, and dragging moves it</p>
<p>Made with <a href="https://drawcast.me" target="_blank" rel="noopener">Drawcast</a> ${escapeHtml(data.version)}.</p>
</footer>
</section>
</main>
<noscript><style>.stage canvas,.transport{display:none}</style></noscript>
<script type="application/json" id="dc-data">${scriptJson(data)}</script>
${input.audio ? `<script type="text/plain" id="dc-audio" data-type="audio/mp4">${input.audio.toString("base64")}</script>` : ""}
<script type="module">${inlineScript(input.bundle)}</script>
</body>
</html>
`;
}

export { icon };
