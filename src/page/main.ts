/**
 * The interactive page. The whiteboard is drawn live from the script, with the same timeline and drawing
 * code as the video, so any moment can be shown, scrubbed to, zoomed into or linked to.
 *
 * Three ways through it share one board:
 * - Play: the narration plays and the board follows it; the text scrolls along with the spoken sentence marked.
 * - Scroll: each step that reaches the reading line draws in its changes, condensed and silent. While the
 *   narration plays, scrolling to a step moves the narration there.
 * - Point: a phrase in the narration shows what it refers to and replays its moment; anything on the board
 *   tells where it is explained, and opens its link.
 */
import { type BoardAssets, drawBoard, drawPointer, prepareBoard } from "../player/board.ts";
import { type Frame, type Schedule, type Timeline, timeline } from "../player/compile.ts";
import * as E from "../player/elements.ts";
import type { Rect } from "../player/elements.ts";
import { actionIds } from "../shared/actions.ts";
import type { Action, ElementSpec } from "../shared/types.ts";
import type { PageData } from "./html.ts";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const data: PageData = JSON.parse($("dc-data").textContent!);
const script = { ...data.script, captions: false };
const steps = script.steps;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const body = document.body;

const stage = $("dc-stage");
const canvas = $<HTMLCanvasElement>("dc-canvas");
const cc = $("dc-cc");
const card = $("dc-card");
const wrap = $("dc-stagewrap");
const stageCol = wrap.parentElement!;
const scrub = $("dc-scrub");
const fill = $("dc-fill");
const head = $("dc-head");
const tip = $("dc-tip");
const timeLabel = $("dc-time");
const followButton = $("dc-follow");
const zoomReset = $("dc-zoom-reset");
const items = [...document.querySelectorAll<HTMLLIElement>("li.step")];
const ticks = [...scrub.querySelectorAll<HTMLElement>(".tick")];
const canvasSize = { width: script.canvas?.width ?? 1280, height: script.canvas?.height ?? 720 };
wrap.style.setProperty("--ratio", String(canvasSize.width / canvasSize.height));

// ---------------------------------------------------------------- what the script says about each element

const list = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const specs = new Map<string, ElementSpec>();
/** every step that acts on an element, with how */
const mentions = new Map<string, { step: number; verb: string }[]>();
const verbOf = (a: Action) => (["add", "update", "remove", "point", "send", "pulse", "camera"] as const).find((v) => a[v] !== undefined) ?? "do";
steps.forEach((step, i) => {
  for (const action of step.do ?? []) {
    for (const spec of list(action.add)) specs.set(spec.id, spec);
    const verb = verbOf(action);
    if (verb === "camera") continue;
    for (const id of actionIds(action)) {
      const seen = mentions.get(id) ?? [];
      if (!seen.some((m) => m.step === i && m.verb === verb)) seen.push({ step: i, verb });
      mentions.set(id, seen);
    }
  }
});
const ownerOf = (el: Record<string, any>): string | null => {
  const id = String(el.containerId ?? el.sliceId ?? el.id).split("/segment-")[0];
  return specs.has(id) ? id : null;
};
const nameOf = (id: string) => {
  const spec = specs.get(id);
  const words = (spec?.label ?? spec?.text ?? "").replace(/\s+/g, " ").trim();
  if (words) return words;
  if (spec?.type === "math") return "Formula";
  return id.replace(/[-_]+/g, " ");
};

// ---------------------------------------------------------------- state

let board: BoardAssets;
let line: Timeline;
let sched: Schedule;
/** What the board shows: a moment, and the last step whose actions count. */
let show = { t: 0, upTo: Infinity };
type Mode = "still" | "play" | "preview" | "scrub";
let mode: Mode = "still";
/** where Play starts when pressed */
let resumeAt = 0;
let active = -1;
let rate = 1;
let captionsOn = false;
/** element ids marked on the board, by a hovered phrase or the pointer */
let marked: string[] = [];
let cardFor: { id: string; pinned: boolean } | null = null;
/** the reader's own zoom into the camera's view: k times, centred at (cx, cy) as fractions of it */
let zoom = { k: 1, cx: 0.5, cy: 0.5 };
let lastFrame: Frame | null = null;
let lastView: Rect = { x: 0, y: 0, w: canvasSize.width, h: canvasSize.height };

// ---------------------------------------------------------------- audio and clock

const audioScript = document.getElementById("dc-audio");
let audio: HTMLAudioElement | null = null;
if (audioScript?.textContent) {
  const raw = atob(audioScript.textContent.trim());
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  audio = new Audio(URL.createObjectURL(new Blob([bytes], { type: audioScript.dataset.type || "audio/mp4" })));
  audio.preload = "auto";
}
/** the clock for a page without sound, or when the browser will not play it */
let silent: { t: number; at: number } | null = null;

function clockNow(): number {
  if (audio && !silent) return audio.currentTime;
  if (!silent) return show.t;
  return silent.t + ((performance.now() - silent.at) / 1000) * rate;
}

const clock = (s: number) => {
  const total = Math.max(0, Math.round(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const stepAt = (t: number) => {
  let i = 0;
  while (i + 1 < sched.stepStarts.length && sched.stepStarts[i + 1] <= t + 1e-6) i++;
  return i;
};

// ---------------------------------------------------------------- drawing

let rendering = false;
let again = false;
let cached: { board: HTMLCanvasElement; elements: unknown[]; view: Rect; w: number; h: number } | null = null;

function zoomed(view: Rect): Rect {
  if (zoom.k <= 1) return view;
  const w = view.w / zoom.k;
  const h = view.h / zoom.k;
  return { x: view.x + zoom.cx * view.w - w / 2, y: view.y + zoom.cy * view.h - h / 2, w, h };
}

const sameView = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const sameElements = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((el, i) => el === b[i] || JSON.stringify(el) === JSON.stringify(b[i]));

async function render(): Promise<void> {
  if (!line) return;
  if (rendering) return void (again = true);
  rendering = true;
  try {
    do {
      again = false;
      const f = line.frameAt(show.t, show.upTo);
      const view = zoomed(f.view);
      const { width: w, height: h } = canvas;
      if (!cached || cached.w !== w || cached.h !== h || !sameView(cached.view, view) || !sameElements(cached.elements, f.elements)) {
        cached = { board: await drawBoard(board, f.elements, view, { width: w, height: h }), elements: f.elements, view, w, h };
      }
      const g = canvas.getContext("2d", { alpha: false })!;
      g.drawImage(cached.board, 0, 0);
      for (const p of f.pointers) drawPointer(g, p, view);
      lastFrame = f;
      lastView = view;
      drawMarks(g, f, view);
      const caption = captionsOn || document.fullscreenElement === wrap || wrap.classList.contains("theater") ? f.caption : null;
      cc.hidden = !caption;
      if (caption && cc.textContent !== caption) cc.textContent = caption;
      if (!stage.classList.contains("ready")) stage.classList.add("ready");
    } while (again);
  } finally {
    rendering = false;
  }
}


const MARK = "#1971c2";

function screenBox(el: Record<string, any>, view: Rect): Rect {
  const b = E.bbox(el);
  const k = canvas.width / view.w;
  return { x: (b.x - view.x) * k, y: (b.y - view.y) * k, w: b.w * k, h: b.h * k };
}

/** Marked elements get an outline; elements with a link get a small badge, as links do on a page. */
function drawMarks(g: CanvasRenderingContext2D, f: Frame, view: Rect) {
  const dpr = canvas.width / Math.max(1, canvas.clientWidth);
  const k = canvas.width / view.w;
  const want = new Set(marked);
  g.save();
  for (const el of f.elements) {
    const owner = ownerOf(el);
    if (!owner || !want.has(owner) || el.containerId || el.sliceId) continue;
    const pts = el.points && el.type !== "image" ? E.scenePoints(el) : null;
    g.strokeStyle = MARK;
    g.fillStyle = "rgba(25, 113, 194, 0.10)";
    if (pts && !(el.backgroundColor && el.backgroundColor !== "transparent")) {
      g.lineWidth = Math.max(6 * dpr, (el.strokeWidth ?? 2) * k * 3);
      g.globalAlpha = 0.28;
      g.lineCap = g.lineJoin = "round";
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, (p.x - view.x) * k, (p.y - view.y) * k));
      g.stroke();
      g.globalAlpha = 1;
    } else {
      const b = screenBox(el, view);
      const pad = 6 * dpr;
      g.lineWidth = 2 * dpr;
      g.beginPath();
      g.roundRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2, 8 * dpr);
      g.fill();
      g.stroke();
    }
  }
  // link badges
  for (const el of f.elements) {
    const owner = ownerOf(el);
    if (!owner || el.containerId || el.sliceId || !specs.get(owner)?.link || (el.opacity ?? 100) < 30) continue;
    const b = screenBox(el, view);
    const r = 9 * dpr;
    const x = b.x + b.w + r * 0.2;
    const y = b.y - r * 0.2;
    g.fillStyle = MARK;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = "#ffffff";
    g.lineWidth = 1.8 * dpr;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(x - r * 0.35, y + r * 0.35);
    g.lineTo(x + r * 0.38, y - r * 0.38);
    g.moveTo(x - r * 0.05, y - r * 0.38);
    g.lineTo(x + r * 0.38, y - r * 0.38);
    g.lineTo(x + r * 0.38, y + r * 0.05);
    g.stroke();
  }
  g.restore();
}

let raf = 0;
function wake() {
  if (!raf) raf = requestAnimationFrame(tick);
}

function tick() {
  raf = 0;
  if (!sched) return;
  if (mode === "play") {
    const t = clockNow();
    if (t >= sched.duration || (audio && !silent && audio.ended)) {
      stop(sched.duration);
    } else {
      show = { t, upTo: Infinity };
      const i = stepAt(t);
      if (i !== active) setActive(i, "playback");
      markSentence(t);
    }
  } else if (mode === "preview" && preview) {
    advancePreview();
  }
  updateTransport();
  void render();
  if (mode === "play" || mode === "preview") wake();
}

// ---------------------------------------------------------------- the condensed draw-in

/**
 * Scrolling into a step shows its changes being made without the narration: the stretches in which its
 * actions animate, back to back and somewhat faster, leaving out the waits between phrases.
 */
let preview: { step: number; spans: [number, number][]; at: number; total: number; speed: number; last: number } | null = null;

function startPreview(i: number) {
  const done = sched.stepDone[i];
  const begin = Math.min(done, Math.max(sched.stepStarts[i], i > 0 ? sched.stepDone[i - 1] : 0));
  const raw = sched.cues.filter((c) => c.step === i && c.t1 > c.t0).map((c) => [Math.max(begin, c.t0), Math.min(done, c.t1 + 0.2)] as [number, number]).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const spans: [number, number][] = [];
  for (const s of raw) {
    const prev = spans.at(-1);
    if (prev && s[0] <= prev[1] + 0.05) prev[1] = Math.max(prev[1], s[1]);
    else spans.push([s[0], s[1]]);
  }
  const total = spans.reduce((n, [a, b]) => n + b - a, 0);
  if (reduceMotion || !spans.length || total < 0.05) {
    showStill(i);
    return;
  }
  // about one and a half times as fast, and never more than two and a half seconds in all
  const speed = Math.max(1.5, total / 2.5);
  preview = { step: i, spans, at: 0, total, speed, last: performance.now() };
  mode = "preview";
  show = { t: spans[0][0], upTo: i };
  wake();
}

function advancePreview() {
  const p = preview!;
  const now = performance.now();
  p.at += ((now - p.last) / 1000) * p.speed;
  p.last = now;
  if (p.at >= p.total) {
    preview = null;
    mode = "still";
    show = { t: sched.stepDone[p.step], upTo: p.step };
    return;
  }
  let left = p.at;
  for (const [a, b] of p.spans) {
    if (left <= b - a) {
      show = { t: a + left, upTo: p.step };
      return;
    }
    left -= b - a;
  }
}

function showStill(i: number) {
  preview = null;
  if (mode !== "play") mode = "still";
  show = { t: sched.stepDone[i], upTo: i };
  wake();
}

// ---------------------------------------------------------------- playing

function playing() {
  return mode === "play";
}

async function play(from = resumeAt) {
  if (from >= sched.duration - 0.05) from = 0;
  preview = null;
  if (cardFor && !cardFor.pinned) closeCard();
  mode = "play";
  body.classList.add("playing");
  silent = null;
  show = { t: from, upTo: Infinity };
  if (audio) {
    audio.playbackRate = rate;
    try {
      if (audio.readyState < 1) await new Promise((resolve) => audio!.addEventListener("loadedmetadata", resolve, { once: true }));
      audio.currentTime = from;
      await audio.play();
    } catch {
      silent = { t: from, at: performance.now() };
    }
  } else silent = { t: from, at: performance.now() };
  wake();
}

function pause() {
  if (mode !== "play") return;
  resumeAt = clockNow();
  show = { t: resumeAt, upTo: Infinity };
  mode = "still";
  audio?.pause();
  silent = null;
  body.classList.remove("playing");
  wake();
}

function stop(at: number) {
  audio?.pause();
  silent = null;
  mode = "still";
  body.classList.remove("playing");
  show = { t: at, upTo: Infinity };
  resumeAt = 0;
  markSentence(null);
}

/** Move the narration while it plays, or the still picture while it does not. */
function seek(t: number) {
  t = Math.min(Math.max(0, t), sched.duration);
  if (mode === "play") {
    if (audio && !silent) audio.currentTime = t;
    else silent = { t, at: performance.now() };
    show = { t, upTo: Infinity };
  } else {
    show = { t, upTo: Infinity };
    resumeAt = t;
  }
  wake();
}

// ---------------------------------------------------------------- steps and scrolling

let autoScrolling = 0;
let lastUserScroll = -Infinity;

function setActive(i: number, why: "playback" | "navigate" | "scroll") {
  if (i === active) return;
  const before = active;
  active = i;
  items.forEach((li, k) => li.classList.toggle("active", k === i));
  ticks.forEach((tick, k) => tick.classList.toggle("on", k === i));
  if (i >= 0) {
    try {
      history.replaceState(null, "", `#step-${i + 1}`);
    } catch {}
  }
  if (why !== "playback") markSentence(null);
  if (why === "playback" && before !== -1) follow(i);
}

function readingLine(): number {
  if (matchMedia("(min-width: 960px)").matches) return innerHeight * 0.4;
  const bottom = Math.max(0, stageCol.getBoundingClientRect().bottom);
  return bottom + (innerHeight - bottom) * 0.3;
}

function focusedStep(): number {
  const lineY = readingLine();
  let found = -1;
  for (const [i, li] of items.entries()) {
    if (li.getBoundingClientRect().top <= lineY) found = i;
    else break;
  }
  return found;
}

function scrollToStep(i: number, smooth = !reduceMotion) {
  const li = items[i];
  if (!li) return;
  const target = scrollY + li.getBoundingClientRect().top - readingLine() + 8;
  autoScrolling = performance.now();
  scrollTo({ top: Math.max(0, target), behavior: smooth ? "smooth" : "auto" });
}

/** Keep the narrated step in view, unless the reader is busy reading or scrolling elsewhere. */
function follow(i: number) {
  const reading = performance.now() - lastUserScroll < 2500 || (getSelection()?.toString().length ?? 0) > 0 || !!document.querySelector(".script .detail:hover");
  if (reading) {
    followButton.hidden = false;
    followButton.textContent = `Narration is on step ${i + 1} · Follow`;
    return;
  }
  followButton.hidden = true;
  scrollToStep(i);
}

let scrollTimer = 0;
function onScroll() {
  if (!sched) return;
  if (autoScrolling) {
    if (performance.now() - lastUserScroll < 150) autoScrolling = 0;
    else {
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => (autoScrolling = 0), 160);
      return;
    }
  }
  const f = focusedStep();
  if (f === active || f < 0) return;
  if (playing()) {
    // let the reader settle on a step before the narration jumps there
    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => {
      const g = focusedStep();
      if (g >= 0 && g !== active && playing()) {
        setActive(g, "scroll");
        followButton.hidden = true;
        seek(sched.stepStarts[g]);
      }
    }, 280);
    return;
  }
  const forward = f > active;
  setActive(f, "scroll");
  resumeAt = sched.stepStarts[f];
  if (forward) startPreview(f);
  else showStill(f);
}

/** Go to a step: the narration moves there if it is playing; otherwise the step draws in. */
function goToStep(i: number, scroll = true) {
  i = Math.min(Math.max(0, i), steps.length - 1);
  if (playing()) {
    setActive(i, "navigate");
    seek(sched.stepStarts[i]);
  } else {
    const forward = i > active;
    setActive(i, "navigate");
    resumeAt = sched.stepStarts[i];
    if (forward) startPreview(i);
    else showStill(i);
  }
  followButton.hidden = true;
  if (scroll) scrollToStep(i);
}

function step(delta: number) {
  if (playing() && delta < 0 && active >= 0 && clockNow() - sched.stepStarts[active] > 1.5) return goToStep(active);
  goToStep(active < 0 ? 0 : active + delta);
}

// ---------------------------------------------------------------- the spoken sentence

let lit: Element | null = null;
function markSentence(t: number | null) {
  let next: Element | null = null;
  if (t !== null && active >= 0) {
    const timing = data.audio[active];
    const start = sched.stepStarts[active];
    const k = timing?.captions.findIndex((c) => t >= start + c.t0 && t < start + c.t1) ?? -1;
    if (k >= 0) next = items[active].querySelector(`.sentence[data-sentence="${k}"]`);
  }
  if (next === lit) return;
  lit?.classList.remove("now");
  next?.classList.add("now");
  lit = next;
}

// ---------------------------------------------------------------- transport

function updateTransport() {
  const t = mode === "play" ? clockNow() : show.t;
  const fraction = sched.duration ? Math.min(1, Math.max(0, t / sched.duration)) : 0;
  fill.style.width = `${fraction * 100}%`;
  head.style.left = `${fraction * 100}%`;
  scrub.setAttribute("aria-valuenow", t.toFixed(1));
  scrub.setAttribute("aria-valuetext", `${clock(t)}, step ${stepAt(t) + 1}`);
  const text = `${clock(t)} / ${clock(sched.duration)}`;
  if (timeLabel.textContent !== text) timeLabel.textContent = text;
}

const scrubTime = (clientX: number) => {
  const r = scrub.getBoundingClientRect();
  return Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * sched.duration;
};

let scrubbing: { wasPlaying: boolean } | null = null;
scrub.addEventListener("pointerdown", (e) => {
  if (!sched) return;
  scrub.setPointerCapture(e.pointerId);
  scrubbing = { wasPlaying: playing() };
  if (playing()) {
    audio?.pause();
    silent = null;
  }
  preview = null;
  mode = "scrub";
  show = { t: scrubTime(e.clientX), upTo: Infinity };
  wake();
});
scrub.addEventListener("pointermove", (e) => {
  if (!sched) return;
  const t = scrubTime(e.clientX);
  const i = stepAt(t);
  tip.hidden = false;
  tip.textContent = `${i + 1} · ${data.labels[i]} · ${clock(t)}`;
  const r = scrub.getBoundingClientRect();
  tip.style.left = `${Math.min(Math.max(e.clientX - r.left, 60), r.width - 60)}px`;
  if (scrubbing) {
    show = { t, upTo: Infinity };
    wake();
  }
});
scrub.addEventListener("pointerleave", () => (tip.hidden = true));
const endScrub = (e: PointerEvent) => {
  if (!scrubbing) return;
  const t = scrubTime(e.clientX);
  const { wasPlaying } = scrubbing;
  scrubbing = null;
  mode = "still";
  setActive(stepAt(t), "navigate");
  scrollToStep(stepAt(t));
  if (wasPlaying) void play(t);
  else {
    show = { t, upTo: Infinity };
    resumeAt = t;
    wake();
  }
};
scrub.addEventListener("pointerup", endScrub);
scrub.addEventListener("pointercancel", endScrub);
scrub.addEventListener("keydown", (e) => {
  const now = mode === "play" ? clockNow() : show.t;
  const to = e.key === "ArrowLeft" ? now - 5 : e.key === "ArrowRight" ? now + 5 : e.key === "Home" ? 0 : e.key === "End" ? sched.duration : null;
  if (to === null) return;
  e.preventDefault();
  e.stopPropagation();
  seek(to);
  setActive(stepAt(to), "navigate");
});

$("dc-play").addEventListener("click", () => (playing() ? pause() : void play()));
$("dc-prev").addEventListener("click", () => step(-1));
$("dc-next").addEventListener("click", () => step(1));
$("dc-start").addEventListener("click", () => {
  setActive(0, "navigate");
  scrollToStep(0);
  void play(0);
});
const rates = [1, 1.25, 1.5, 2, 0.75];
$("dc-rate").addEventListener("click", (e) => {
  const now = clockNow();
  rate = rates[(rates.indexOf(rate) + 1) % rates.length];
  (e.currentTarget as HTMLElement).textContent = `${rate}×`;
  if (audio) audio.playbackRate = rate;
  if (silent) silent = { t: now, at: performance.now() };
});
const ccButton = $("dc-ccbtn");
ccButton.addEventListener("click", () => {
  captionsOn = !captionsOn;
  ccButton.setAttribute("aria-pressed", String(captionsOn));
  wake();
});
function toggleFullscreen() {
  if (document.fullscreenElement) return void document.exitFullscreen();
  if (wrap.classList.contains("theater")) return void wrap.classList.remove("theater");
  const request = wrap.requestFullscreen?.bind(wrap);
  if (request) request().catch(() => wrap.classList.add("theater"));
  else wrap.classList.add("theater");
}
$("dc-full").addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", () => wake());
followButton.addEventListener("click", () => {
  followButton.hidden = true;
  lastUserScroll = -Infinity;
  scrollToStep(active);
});

const brief = document.getElementById("dc-brief");
const setBrief = (on: boolean) => {
  body.classList.toggle("brief", on);
  brief?.setAttribute("aria-pressed", String(on));
  if (brief) brief.textContent = on ? "Show details" : "Hide details";
};
try {
  if (localStorage.getItem("drawcast:brief") === "1") setBrief(true);
} catch {}
brief?.addEventListener("click", () => {
  const on = !body.classList.contains("brief");
  const anchor = active >= 0 ? items[active].getBoundingClientRect().top : null;
  setBrief(on);
  // keep the step being read where it was
  if (anchor !== null) scrollTo({ top: scrollY + items[active].getBoundingClientRect().top - anchor });
  try {
    localStorage.setItem("drawcast:brief", on ? "1" : "0");
  } catch {}
});

// ---------------------------------------------------------------- the narration links to the board

for (const cue of document.querySelectorAll<HTMLAnchorElement>("a.cue")) {
  const ids = (cue.dataset.ids ?? "").split(" ").filter(Boolean);
  cue.addEventListener("pointerenter", () => mark(ids));
  cue.addEventListener("pointerleave", () => mark([]));
  cue.addEventListener("focus", () => mark(ids));
  cue.addEventListener("blur", () => mark([]));
  cue.addEventListener("click", (e) => {
    e.preventDefault();
    if (!sched) return;
    const stepIndex = Number(cue.dataset.step);
    const actions = (cue.dataset.actions ?? "").split(" ").map(Number);
    const cues = sched.cues.filter((c) => c.step === stepIndex && actions.includes(c.action));
    const at = Math.min(...cues.map((c) => c.t0));
    setActive(stepIndex, "navigate");
    void play(Math.max(sched.stepStarts[stepIndex], at - 0.35));
  });
}

function mark(ids: string[]) {
  marked = ids;
  for (const el of document.querySelectorAll(".cue.linked")) el.classList.remove("linked");
  wake();
}

document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.("a[href^='#step-']");
  if (!a || a.classList.contains("cue")) return;
  const n = Number(/^#step-(\d+)$/.exec(a.getAttribute("href") ?? "")?.[1]);
  if (!n || !sched) return;
  e.preventDefault();
  goToStep(n - 1);
});

for (const button of document.querySelectorAll<HTMLButtonElement>(".step-play")) {
  button.addEventListener("click", () => {
    const i = Number(button.dataset.step);
    setActive(i, "navigate");
    void play(sched.stepStarts[i]);
  });
}

// ---------------------------------------------------------------- the board links to the narration

/** Where a point on the stage is on the canvas. */
function scenePoint(clientX: number, clientY: number) {
  const r = canvas.getBoundingClientRect();
  return { x: lastView.x + ((clientX - r.left) / r.width) * lastView.w, y: lastView.y + ((clientY - r.top) / r.height) * lastView.h, fx: (clientX - r.left) / r.width, fy: (clientY - r.top) / r.height };
}

function distance(p: { x: number; y: number }, pts: { x: number; y: number }[]): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const u = dx || dy ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy));
  }
  return best;
}

function insidePolygon(p: { x: number; y: number }, pts: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The element under a point of the canvas: a line close by first, then the smallest shape around it. */
function hitTest(p: { x: number; y: number }): string | null {
  if (!lastFrame) return null;
  const tolerance = (10 * lastView.w) / Math.max(1, canvas.clientWidth);
  let best: string | null = null;
  let score = Infinity;
  for (const el of lastFrame.elements) {
    if ((el.opacity ?? 100) < 8) continue;
    const owner = ownerOf(el);
    if (!owner) continue;
    let s: number;
    const filled = el.backgroundColor && el.backgroundColor !== "transparent";
    if (el.points && el.type !== "image") {
      const pts = E.scenePoints(el);
      if (filled && pts.length > 2 && insidePolygon(p, pts)) s = E.bbox(el).w * E.bbox(el).h;
      else {
        const d = distance(p, pts);
        if (d > tolerance + (el.strokeWidth ?? 2)) continue;
        s = d;
      }
    } else {
      const b = E.bbox(el);
      if (p.x < b.x - tolerance || p.x > b.x + b.w + tolerance || p.y < b.y - tolerance || p.y > b.y + b.h + tolerance) continue;
      s = Math.max(1, b.w * b.h);
    }
    if (s < score) {
      score = s;
      best = owner;
    }
  }
  return best;
}

/** A link as a reader recognises it: a file and line in a repository, or a host and path. */
function prettyUrl(url: string): string {
  const github = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/([0-9a-f]{7,40})\/([^#]+)(?:#L(\d+)(?:-L(\d+))?)?$/.exec(url);
  if (github) {
    const [, , sha, file, a, b] = github;
    return `${decodeURIComponent(file)}${a ? `:${a}${b ? `-${b}` : ""}` : ""} @ ${sha.slice(0, 7)}`;
  }
  const issue = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)/.exec(url);
  if (issue) return `${issue[1]}#${issue[3]}`;
  const plain = url.replace(/^https?:\/\//, "").replace(/^mailto:/, "");
  return plain.length > 60 ? `${plain.slice(0, 57)}…` : plain;
}

const sentenceEnd = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function openCard(id: string, pinned: boolean) {
  if (cardFor?.id === id && cardFor.pinned && !pinned) return;
  cardFor = { id, pinned };
  const spec = specs.get(id);
  const seen = mentions.get(id) ?? [];
  const drawn = seen.find((m) => m.verb === "add");
  const others = [...new Set(seen.filter((m) => m !== drawn && m.verb !== "remove").map((m) => m.step))].filter((s) => s !== drawn?.step);
  const stepButton = (s: number) => `<button type="button" data-goto="${s}">step ${s + 1}</button>`;
  let html = `<h3>${escape(nameOf(id))}</h3>`;
  if (data.notes[id]) html += `<p class="note">${data.notes[id]}</p>`;
  const link = spec?.link;
  if (link) {
    const step = /^#step-(\d+)$/.exec(link);
    html += step
      ? `<p class="where"><button type="button" data-goto="${Number(step[1]) - 1}">Go to step ${step[1]}: ${escape(data.labels[Number(step[1]) - 1] ?? "")}</button></p>`
      : `<a class="open" href="${escape(link)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg><span>${escape(prettyUrl(link))}</span></a>`;
  }
  if (drawn) html += `<p class="where">Explained in ${stepButton(drawn.step)}: ${escape(sentenceEnd(data.labels[drawn.step]))}${others.length ? ` Also in ${others.map(stepButton).join(", ")}.` : ""}</p>`;
  else if (others.length) html += `<p class="where">In ${others.map(stepButton).join(", ")}.</p>`;
  if (!pinned) html += `<p class="tap">Click to keep this open.</p>`;
  card.innerHTML = html;
  card.classList.toggle("pinned", pinned);
  card.hidden = false;
  placeCard(id);
}

function placeCard(id: string) {
  if (!lastFrame) return;
  const el = lastFrame.elements.find((e) => ownerOf(e) === id && !e.containerId && !e.sliceId);
  const sw = stage.clientWidth, sh = stage.clientHeight;
  const cw = card.offsetWidth, ch = card.offsetHeight;
  let x = (sw - cw) / 2, y = 10;
  if (el) {
    const b = E.bbox(el);
    const k = sw / lastView.w;
    const box = { x: (b.x - lastView.x) * k, y: (b.y - lastView.y) * k, w: b.w * k, h: b.h * k };
    x = box.x + box.w / 2 - cw / 2;
    y = box.y + box.h + 12 + ch <= sh ? box.y + box.h + 12 : box.y - ch - 12;
    if (y < 8) y = Math.min(sh - ch - 8, box.y + box.h + 12);
  }
  card.style.left = `${Math.min(Math.max(8, x), Math.max(8, sw - cw - 8))}px`;
  card.style.top = `${Math.min(Math.max(8, y), Math.max(8, sh - ch - 8))}px`;
}

function closeCard() {
  cardFor = null;
  card.hidden = true;
  mark([]);
}

card.addEventListener("click", (e) => {
  const target = (e.target as Element).closest("button[data-goto]") as HTMLElement | null;
  if (!target) return;
  e.stopPropagation();
  const i = Number(target.dataset.goto);
  closeCard();
  goToStep(i);
});

let hoverId: string | null = null;
let drag: { x: number; y: number; cx: number; cy: number; moved: boolean; id: number } | null = null;

canvas.addEventListener("pointermove", (e) => {
  if (!lastFrame) return;
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size === 2) {
    const s = spread();
    const p = scenePoint(s.x, s.y);
    zoomAt((pinch.k * s.d) / Math.max(1, pinch.d), p.fx, p.fy);
    return;
  }
  if (drag && drag.id === e.pointerId && zoom.k > 1) {
    const r = canvas.getBoundingClientRect();
    const dx = (e.clientX - drag.x) / r.width, dy = (e.clientY - drag.y) / r.height;
    if (Math.abs(dx) + Math.abs(dy) > 0.004) drag.moved = true;
    if (drag.moved) {
      stage.classList.add("panning");
      setZoom(zoom.k, drag.cx - dx / zoom.k, drag.cy - dy / zoom.k);
      return;
    }
  }
  if (e.pointerType === "touch") return;
  const id = hitTest(scenePoint(e.clientX, e.clientY));
  stage.classList.toggle("pointing", !!id && zoom.k <= 1);
  if (id === hoverId) return;
  hoverId = id;
  if (cardFor?.pinned) return;
  if (id) {
    marked = [id];
    for (const el of document.querySelectorAll(".cue.linked")) el.classList.remove("linked");
    for (const el of document.querySelectorAll<HTMLElement>(".cue")) if ((el.dataset.ids ?? "").split(" ").includes(id)) el.classList.add("linked");
    openCard(id, false);
  } else closeCard();
  wake();
});
canvas.addEventListener("pointerleave", () => {
  hoverId = null;
  stage.classList.remove("pointing");
  if (!cardFor?.pinned) closeCard();
});
// two fingers pinch the board; while it is zoomed, one finger moves it
const touches = new Map<number, { x: number; y: number }>();
let pinch: { d: number; k: number } | null = null;
const spread = () => {
  const [a, b] = [...touches.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
};
canvas.addEventListener("pointerdown", (e) => {
  if (e.pointerType === "touch") {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      for (const id of touches.keys()) canvas.setPointerCapture(id);
      pinch = { d: spread().d, k: zoom.k };
      drag = null;
      return;
    }
  }
  drag = { x: e.clientX, y: e.clientY, cx: zoom.cx, cy: zoom.cy, moved: false, id: e.pointerId };
  if (zoom.k > 1) canvas.setPointerCapture(e.pointerId);
});
const lift = (e: PointerEvent) => {
  touches.delete(e.pointerId);
  if (touches.size < 2) pinch = null;
};
canvas.addEventListener("pointercancel", lift);
canvas.addEventListener("pointerup", (e) => {
  const wasPinch = !!pinch;
  lift(e);
  if (wasPinch || touches.size) return void (drag = null);
  const wasDrag = drag?.moved;
  drag = null;
  stage.classList.remove("panning");
  if (wasDrag) return;
  const id = hitTest(scenePoint(e.clientX, e.clientY));
  if (id) {
    marked = [id];
    openCard(id, true);
    wake();
  } else if (cardFor) closeCard();
});
canvas.addEventListener("dblclick", (e) => {
  const p = scenePoint(e.clientX, e.clientY);
  if (zoom.k > 1) setZoom(1, 0.5, 0.5);
  else zoomAt(2.5, p.fx, p.fy);
});
canvas.addEventListener("wheel", (e) => {
  if (!e.ctrlKey && zoom.k <= 1) return;
  e.preventDefault();
  const p = scenePoint(e.clientX, e.clientY);
  if (e.ctrlKey) zoomAt(zoom.k * Math.exp(-e.deltaY * 0.01), p.fx, p.fy);
  else {
    const r = canvas.getBoundingClientRect();
    setZoom(zoom.k, zoom.cx + e.deltaX / r.width / zoom.k, zoom.cy + e.deltaY / r.height / zoom.k);
  }
}, { passive: false });
document.addEventListener("click", (e) => {
  if (!cardFor?.pinned) return;
  if (!stage.contains(e.target as Node)) closeCard();
});

function zoomAt(k: number, fx: number, fy: number) {
  k = Math.min(8, Math.max(1, k));
  // keep the point under the pointer where it is
  const q = { x: zoom.cx - 0.5 / zoom.k + fx / zoom.k, y: zoom.cy - 0.5 / zoom.k + fy / zoom.k };
  setZoom(k, q.x + 0.5 / k - fx / k, q.y + 0.5 / k - fy / k);
}

function setZoom(k: number, cx: number, cy: number) {
  const half = 0.5 / k;
  zoom = { k, cx: Math.min(1 - half, Math.max(half, cx)), cy: Math.min(1 - half, Math.max(half, cy)) };
  if (k <= 1.001) zoom = { k: 1, cx: 0.5, cy: 0.5 };
  stage.classList.toggle("zoomed", zoom.k > 1);
  zoomReset.hidden = zoom.k <= 1;
  if (cardFor) closeCard();
  wake();
}
zoomReset.addEventListener("click", () => setZoom(1, 0.5, 0.5));

// ---------------------------------------------------------------- keys

document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target as HTMLElement;
  if (target.closest("input, textarea, select, [contenteditable]")) return;
  // Space presses a focused button; on a link or anywhere else it plays and pauses
  const onButton = !!target.closest("button, [role='slider']");
  switch (e.key) {
    case " ":
    case "k":
      if (onButton && e.key === " ") return;
      e.preventDefault();
      if (!sched) return;
      if (playing()) pause();
      else void play();
      return;
    case "ArrowRight":
    case "ArrowLeft":
      if (!sched || target.closest(".scrub")) return;
      e.preventDefault();
      step(e.key === "ArrowRight" ? 1 : -1);
      return;
    case "f":
      toggleFullscreen();
      return;
    case "c":
      ccButton.click();
      return;
    case "m":
      if (audio) audio.muted = !audio.muted;
      return;
    case "Escape":
      if (cardFor) closeCard();
      else if (zoom.k > 1) setZoom(1, 0.5, 0.5);
      else if (wrap.classList.contains("theater")) wrap.classList.remove("theater");
      return;
  }
});

const noteUserScroll = () => (lastUserScroll = performance.now());
addEventListener("wheel", noteUserScroll, { passive: true });
addEventListener("touchmove", noteUserScroll, { passive: true });
addEventListener("keydown", (e) => {
  if (["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) noteUserScroll();
});
let scrollQueued = false;
addEventListener("scroll", () => {
  if (scrollQueued) return;
  scrollQueued = true;
  requestAnimationFrame(() => {
    scrollQueued = false;
    onScroll();
  });
}, { passive: true });

// ---------------------------------------------------------------- sizing

function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.max(1, Math.round(Math.min(2560, stage.clientWidth * dpr)));
  const h = Math.max(1, Math.round((w * canvasSize.height) / canvasSize.width));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    wake();
  }
  if (cardFor) placeCard(cardFor.id);
}
new ResizeObserver(resize).observe(stage);

// ---------------------------------------------------------------- start

async function start() {
  board = await prepareBoard(script, data.images, data.math, false);
  line = timeline(script, board.images, board.formula, data.audio);
  sched = line.schedule;
  items.forEach((li, i) => {
    const label = li.querySelector(".step-time");
    if (label) label.textContent = clock(sched.stepStarts[i]);
  });
  ticks.forEach((tick, i) => (tick.style.left = `${(sched.stepStarts[i] / sched.duration) * 100}%`));
  scrub.setAttribute("aria-valuemax", sched.duration.toFixed(1));

  const fromHash = /^#step-(\d+)$/.exec(location.hash);
  const linked = fromHash ? Math.min(steps.length, Math.max(1, Number(fromHash[1]))) - 1 : -1;
  const cover = script.cover === false ? 0 : Math.min(steps.length, Math.max(1, script.cover ?? 1)) - 1;
  if (linked >= 0) {
    setActive(linked, "navigate");
    show = { t: sched.stepDone[linked], upTo: linked };
    resumeAt = sched.stepStarts[linked];
    scrollToStep(linked, false);
  } else {
    show = { t: sched.stepDone[cover], upTo: cover };
    const f = focusedStep();
    if (f >= 0) {
      setActive(f, "navigate");
      show = { t: sched.stepDone[f], upTo: f };
      resumeAt = sched.stepStarts[f];
    }
  }
  resize();
  wake();
  addEventListener("hashchange", () => {
    const m = /^#step-(\d+)$/.exec(location.hash);
    if (m && Number(m[1]) - 1 !== active) goToStep(Number(m[1]) - 1);
  });
  if (audio) audio.addEventListener("ended", () => playing() && stop(sched.duration));
  (window as any).drawcastPage = { get state() { return { mode, active, t: show.t, upTo: show.upTo, zoom, rate, duration: sched.duration }; }, schedule: sched, goToStep, play, pause, seek,
    /** where an element is on screen, for tests and tools that drive the page */
    box(id: string) {
      const el = lastFrame?.elements.find((e) => ownerOf(e) === id && !e.containerId && !e.sliceId);
      if (!el) return null;
      const b = E.bbox(el), r = canvas.getBoundingClientRect(), k = r.width / lastView.w;
      return { x: r.left + (b.x - lastView.x) * k, y: r.top + (b.y - lastView.y) * k, width: b.w * k, height: b.h * k };
    } };
}

start().catch((e) => {
  console.error(e);
  stage.classList.add("failed");
});
