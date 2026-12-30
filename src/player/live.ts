/**
 * The player as an app inside a chat (MCP Apps, or ChatGPT's Apps SDK). The MCP server checks the script and
 * sends what `prepare` needs in the tool result's `_meta.drawcast`; this page plays it on a canvas with the
 * narration as captions, and drawcast.me/speech says it (speech.ts).
 *
 * The drawing is there first: its cover shows while the voice is made, with how far that is. Each step then lasts as
 * long as its sound, which plays through a pitch-preserving `<audio>` element, so the speed can change without
 * changing the voice. Where the browser lets the frame make sound before anyone has clicked it, the video starts by
 * itself; where it does not, as in most chats, it waits behind its play button. Without a voice it plays with captions,
 * timed by estimate, and says so. There is no mute.
 *
 * The download button opens drawcast.me/export in a new tab with the script in the link, and that page saves it as
 * an MP4 (src/player/export.ts): a chat's frame is not allowed to save files itself. How it looks is in
 * src/mcp/page.ts.
 */
import "./main.ts";
import { captionCues, captionPages, type CaptionCue, type CaptionPage } from "./captions.ts";
import { estimateNarration } from "./timing.ts";
import { drawHeading, hasScenes, headingBackground, scriptHeading } from "./heading.ts";
import { EXPORT_PAGE, MAX_LINK, packRequest, type LiveRequest } from "./share.ts";
import {
  activeTranscriptPosition,
  adjacentStepTime,
  buildTranscript,
  filterTranscriptSteps,
  formatSpeed,
  nextPlaybackSpeed,
  normalizeSpeed,
  stepPlaybackSpeed,
  type TranscriptCue,
  type TranscriptStep,
} from "./transcript.ts";
import { hasSpeech, speakScript, type Spoken } from "./speech.ts";
import { encodeWav, layTrack } from "./voice.ts";
import type { PlayerApi } from "./main.ts";

declare const drawcast: PlayerApi;

const PROTOCOL_VERSION = "2026-01-26";
/** Keys that scroll the transcript list when it, or something in it, has focus. */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);

const icon = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const ICONS = {
  play: icon('<path d="M8 5.3v13.4a.8.8 0 0 0 1.2.7l10.6-6.7a.8.8 0 0 0 0-1.4L9.2 4.6a.8.8 0 0 0-1.2.7z" fill="currentColor" stroke="none"/>'),
  pause: icon('<rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor" stroke="none"/>'),
  replay: icon('<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4.2 4v4.2h4.2"/>'),
  transcript: icon('<path d="M4 6.5h16M4 12h16M4 17.5h10"/>'),
  download: icon('<path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 19.5h14"/>'),
  expand: icon('<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>'),
};

const root = document.getElementById("drawcast") ?? document.body;
root.innerHTML = `
  <p class="dc-status dc-export" hidden></p>
  <div class="dc-card">
    <div class="dc-board">
      <canvas class="dc-board-title" role="img" hidden></canvas>
      <div class="dc-board-inset"></div>
      <div class="dc-stage"><p class="dc-status">Waiting for the script…</p></div>
      <div class="dc-caption-strip" hidden><p class="dc-caption"></p></div>
    </div>
    <div class="dc-controls" hidden>
      <div class="dc-scrub">
        <div class="dc-chapters" aria-hidden="true"></div>
        <input class="dc-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
        <div class="dc-tip" aria-hidden="true" hidden><b></b><span></span></div>
      </div>
      <button class="dc-play" type="button" aria-label="Play">${ICONS.play}</button>
      <span class="dc-time">0:00 / 0:00</span>
      <button class="dc-speed" type="button" data-speed="1" aria-label="Playback speed: 1×" title="Playback speed ([ and ])">1×</button>
      <button class="dc-icon dc-transcript-toggle" type="button" aria-expanded="false" aria-controls="dc-transcript" aria-label="Show transcript" title="Transcript (T)">${ICONS.transcript}</button>
      <button class="dc-icon dc-download" type="button" aria-label="Download as a video" title="Save as an MP4 video, made in a new tab">${ICONS.download}</button>
      <button class="dc-icon dc-full" type="button" aria-label="Full screen" title="Full screen (F)" hidden>${ICONS.expand}</button>
    </div>
    <p class="dc-note" role="status" hidden><span></span> <button type="button" hidden>Try again</button></p>
    <section id="dc-transcript" class="dc-transcript" aria-label="Interactive transcript" hidden>
      <div class="dc-transcript-head">
        <input class="dc-transcript-filter" type="search" placeholder="Search the transcript" aria-label="Search the transcript">
        <span class="dc-transcript-count" hidden></span>
        <button class="dc-transcript-follow" type="button" hidden>Back to current</button>
      </div>
      <div class="dc-transcript-list" role="region" aria-label="Transcript steps" tabindex="0"></div>
      <p class="dc-transcript-empty" hidden>No matching lines.</p>
      <p class="dc-transcript-keys"><kbd>Space</kbd> play · <kbd>←</kbd><kbd>→</kbd> 5 s · <kbd>↑</kbd><kbd>↓</kbd> step · <kbd>[</kbd><kbd>]</kbd> speed · <kbd>T</kbd> transcript · <kbd>/</kbd> search</p>
    </section>
  </div>`;
const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const exportStatus = find<HTMLParagraphElement>(".dc-export");
const card = find<HTMLDivElement>(".dc-card");
const board = find<HTMLDivElement>(".dc-board");
const boardTitle = find<HTMLCanvasElement>(".dc-board-title");
const stage = find<HTMLDivElement>(".dc-stage");
const captionStrip = find<HTMLDivElement>(".dc-caption-strip");
const caption = find<HTMLParagraphElement>(".dc-caption");
const status = stage.querySelector<HTMLParagraphElement>(".dc-status")!;
const controls = find<HTMLDivElement>(".dc-controls");
const playButton = find<HTMLButtonElement>(".dc-play");
const chapters = find<HTMLDivElement>(".dc-chapters");
const seek = find<HTMLInputElement>(".dc-seek");
const tip = find<HTMLDivElement>(".dc-tip");
const time = find<HTMLSpanElement>(".dc-time");
const speedButton = find<HTMLButtonElement>(".dc-speed");
const transcriptToggle = find<HTMLButtonElement>(".dc-transcript-toggle");
const downloadButton = find<HTMLButtonElement>(".dc-download");
const fullButton = find<HTMLButtonElement>(".dc-full");
const note = find<HTMLParagraphElement>(".dc-note");
const noteText = note.querySelector("span")!;
const noteRetry = note.querySelector("button")!;
const transcriptPanel = find<HTMLElement>(".dc-transcript");
const transcriptFilter = find<HTMLInputElement>(".dc-transcript-filter");
const transcriptCount = find<HTMLSpanElement>(".dc-transcript-count");
const transcriptFollow = find<HTMLButtonElement>(".dc-transcript-follow");
const transcriptList = find<HTMLDivElement>(".dc-transcript-list");
const transcriptEmpty = find<HTMLParagraphElement>(".dc-transcript-empty");
/** Over the cover, while the voice is made and while the browser will not let the video start with sound by itself. */
const startButton = document.createElement("button");
startButton.className = "dc-start";
startButton.type = "button";
startButton.innerHTML = `<span class="dc-start-icon">${ICONS.play}</span><span class="dc-start-label"></span>`;
startButton.hidden = true;
const startLabel = startButton.querySelector<HTMLSpanElement>(".dc-start-label")!;
/** Shows for a moment what a press on the picture did. */
const flash = document.createElement("span");
flash.className = "dc-flash";
flash.setAttribute("aria-hidden", "true");

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// ---- playback ----

let duration = 0;
/** Where playback is, in seconds of the script. */
let position = 0;
/** Playback speed multiplier (0.25..4, default 1). */
let playbackSpeed = 1;
/** Wall-clock anchor while playing; null while paused. */
let clockAnchor: { wall: number; at: number } | null = null;
let painting = false;
/** A frame asked for while one was being painted. */
let wanted: number | null = null;
let loaded: string | null = null;
/** Whether a script is loaded, with its voice or for good without one, and can be played. */
let ready = false;
/** Whether the cover shows, which it does until the video is first played or moved. */
let covered = false;
/** Whether the viewer pressed play while the voice was still being made. */
let startWanted = false;
/** The request being played, which the download button sends on. */
let current: LiveRequest | null = null;
/** Start time (seconds) of each step in the loaded schedule. */
let stepStarts: number[] = [];
let lines: CaptionCue[] = [];

const captionMeasure = document.createElement("canvas").getContext("2d")!;
let captionWidth = 0;
let captionLayouts = new WeakMap<CaptionCue, CaptionPage[]>();

function currentScriptTime(now: number): number {
  if (clockAnchor === null) return position;
  return clockAnchor.at + ((now - clockAnchor.wall) / 1000) * playbackSpeed;
}

function measureCaptions() {
  captionLayouts = new WeakMap();
  const style = getComputedStyle(caption);
  captionWidth = captionStrip.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  captionMeasure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
}

function fitCaption(text: string, t: number): string {
  const cue = lines.find((line) => t >= line.t0 && t < line.t1);
  if (!cue || !(captionWidth > 0)) return text;
  let pages = captionLayouts.get(cue);
  if (!pages) {
    pages = captionPages(cue, captionWidth, (value) => captionMeasure.measureText(value).width);
    captionLayouts.set(cue, pages);
  }
  return pages.find((page) => t >= page.t0 && t < page.t1)?.text ?? text;
}

async function paintAt(t: number) {
  if (painting) {
    wanted = t;
    return;
  }
  painting = true;
  try {
    const cover = current?.script.cover ?? 1;
    let text: string | null = null;
    if (covered && cover !== false) await drawcast.videoFrame(0, cover, false);
    else text = (await drawcast.show(t)) ?? lines.find((cue) => t >= cue.t0 && t < cue.t1)?.text ?? null;
    const line = text ? fitCaption(text, t) : "";
    if (caption.textContent !== line) caption.textContent = line;
    caption.hidden = !text;
  } catch (e) {
    wanted = null;
    setPlaying(false);
    console.error("drawcast: could not draw the frame at", t, e);
  } finally {
    painting = false;
  }
  if (wanted !== null) {
    const next = wanted;
    wanted = null;
    void paintAt(next);
  }
}

// ---- voice ----

interface PitchAudioElement extends HTMLAudioElement {
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
}

interface RecordedTrack {
  context: AudioContext;
  track: AudioBuffer;
  audio: PitchAudioElement | null;
  url: string | null;
}

/** The sound of every step laid end to end on the script's clock, with silence where no one speaks. */
let recorded: RecordedTrack | null = null;
let recordedSource: AudioBufferSourceNode | null = null;
// one for the page: browsers allow only a few, and a chat may replace the script many times
let audioContext: AudioContext | null = null;

function setPreservesPitch(audio: PitchAudioElement, on: boolean) {
  audio.preservesPitch = on;
  audio.mozPreservesPitch = on;
  audio.webkitPreservesPitch = on;
}

function buildRecordedTrack(context: AudioContext, track: AudioBuffer): RecordedTrack {
  if (typeof Audio !== "undefined" && typeof URL.createObjectURL === "function") {
    try {
      const url = URL.createObjectURL(encodeWav(track));
      const audio = new Audio(url) as PitchAudioElement;
      audio.preload = "auto";
      setPreservesPitch(audio, true);
      audio.playbackRate = playbackSpeed;
      return { context, track, audio, url };
    } catch {
      // Fall back to AudioBufferSourceNode in environments without HTMLAudioElement/Blob URLs.
    }
  }
  return { context, track, audio: null, url: null };
}

function stopRecorded() {
  if (recorded?.audio) {
    recorded.audio.pause();
  }
  if (!recordedSource) return;
  recordedSource.onended = null;
  try {
    recordedSource.stop();
  } catch {
    // already stopped
  }
  recordedSource.disconnect();
  recordedSource = null;
}

function disposeRecorded() {
  stopRecorded();
  if (recorded?.audio) {
    recorded.audio.removeAttribute("src");
    recorded.audio.load();
  }
  if (recorded?.url) URL.revokeObjectURL(recorded.url);
  recorded = null;
}

window.addEventListener("pagehide", disposeRecorded);

/** Plays the track from the playhead, keeping natural vocal pitch across playback speeds. */
function startRecorded() {
  stopRecorded();
  if (!recorded || position >= duration) return;
  const { context, track, audio } = recorded;
  if (audio) {
    setPreservesPitch(audio, true);
    audio.playbackRate = playbackSpeed;
    try {
      audio.currentTime = Math.min(position, track.duration);
    } catch {
      // Metadata not yet loaded; retry once loadedmetadata fires.
      audio.addEventListener("loadedmetadata", () => {
        if (recorded?.audio === audio && clockAnchor !== null) {
          audio.currentTime = Math.min(position, track.duration);
        }
      }, { once: true });
    }
    void audio.play().catch(() => {});
    return;
  }
  void context.resume();
  recordedSource = context.createBufferSource();
  recordedSource.buffer = track;
  recordedSource.playbackRate.value = playbackSpeed;
  recordedSource.connect(context.destination);
  recordedSource.start(0, Math.min(position, track.duration));
}

/** The sound follows the playhead: it starts again from there, or stops. */
function restartVoice() {
  if (clockAnchor !== null) startRecorded();
  else stopRecorded();
}

function syncSpeedButton() {
  const label = formatSpeed(playbackSpeed);
  speedButton.textContent = label;
  speedButton.dataset.speed = String(playbackSpeed);
  speedButton.setAttribute("aria-label", `Playback speed: ${label}`);
}

function setSpeed(next: number) {
  const normalized = normalizeSpeed(next);
  if (Math.abs(normalized - playbackSpeed) < 1e-6) {
    syncSpeedButton();
    return;
  }
  const now = performance.now();
  if (clockAnchor !== null) {
    position = Math.max(0, Math.min(duration, currentScriptTime(now)));
    clockAnchor = { wall: now, at: position };
  }
  playbackSpeed = normalized;
  syncSpeedButton();
  if (recorded?.audio) {
    setPreservesPitch(recorded.audio, true);
    recorded.audio.playbackRate = playbackSpeed;
  } else if (recordedSource) {
    recordedSource.playbackRate.value = playbackSpeed;
  }
}

speedButton.addEventListener("click", () => setSpeed(nextPlaybackSpeed(playbackSpeed)));

// ---- interactive transcript rail ----

let transcriptSteps: TranscriptStep[] = [];
let transcriptOpen = false;
/** Whether the list keeps the current sentence in view. Scrolling it by hand turns this off until "Back to current". */
let autoFollow = true;
let lastActiveStep = -1;
let lastActiveCueId: string | null = null;
let lastActiveToken = -1;
let lastScrolledCueId: string | null = null;
let stepElements = new Map<number, HTMLElement>();
let cueElements = new Map<string, HTMLElement>();
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

function syncFollowButton() {
  transcriptFollow.hidden = !transcriptOpen || autoFollow || !transcriptSteps.length || Boolean(transcriptFilter.value.trim());
}

function scrollToActiveTranscriptItem(force = false) {
  if (!transcriptOpen || (!autoFollow && !force)) return;
  if (transcriptFilter.value.trim()) return;
  const target = (lastActiveCueId && cueElements.get(lastActiveCueId))
    || (lastActiveStep >= 0 ? stepElements.get(lastActiveStep) : undefined);
  if (!target || target.hidden) return;
  if (!force && lastActiveCueId && lastActiveCueId === lastScrolledCueId) return;
  lastScrolledCueId = lastActiveCueId;
  const listRect = transcriptList.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  // Keep the current sentence a third of the way down, so the one before it stays in view for context.
  const top = transcriptList.scrollTop + (targetRect.top - listRect.top) - Math.max(0, (listRect.height - targetRect.height) / 3);
  transcriptList.scrollTo({ top: Math.max(0, top), behavior: reducedMotion?.matches ? "auto" : "smooth" });
}

function matchRanges(text: string, query: string): [number, number][] {
  if (!query) return [];
  const lower = text.toLowerCase();
  const ranges: [number, number][] = [];
  let at = 0;
  while (at < lower.length) {
    const found = lower.indexOf(query, at);
    if (found < 0) break;
    ranges.push([found, found + query.length]);
    at = found + query.length;
  }
  return ranges;
}

function appendSliceWithRanges(parent: HTMLElement, text: string, start: number, end: number, ranges: readonly [number, number][]) {
  if (end <= start) return;
  if (!ranges.length) {
    parent.append(text.slice(start, end));
    return;
  }
  let cursor = start;
  for (const [rStart, rEnd] of ranges) {
    if (rEnd <= cursor) continue;
    if (rStart >= end) break;
    const hitStart = Math.max(cursor, rStart);
    const hitEnd = Math.min(end, rEnd);
    if (hitStart > cursor) parent.append(text.slice(cursor, hitStart));
    const mark = document.createElement("mark");
    mark.className = "dc-match";
    mark.textContent = text.slice(hitStart, hitEnd);
    parent.append(mark);
    cursor = hitEnd;
  }
  if (cursor < end) parent.append(text.slice(cursor, end));
}

function appendHighlightedText(parent: HTMLElement, text: string, query: string) {
  appendSliceWithRanges(parent, text, 0, text.length, matchRanges(text, query));
}

/**
 * Fills a sentence with one span per word, so the word being said can be marked. The words of an `at` phrase sit
 * together in one button that jumps to the moment its drawing starts.
 */
function buildCueContent(parent: HTMLElement, cue: TranscriptCue, query: string) {
  parent.replaceChildren();
  const text = cue.text;
  const ranges = matchRanges(text, query);
  let cursor = 0;
  let anchor: HTMLButtonElement | null = null;
  for (let i = 0; i < cue.tokens.length; i++) {
    const tok = cue.tokens[i];
    const continues = anchor !== null && tok.anchorTime !== undefined && anchor.dataset.anchorSeek === String(tok.anchorTime);
    if (!continues) anchor = null;
    if (tok.startChar > cursor) appendSliceWithRanges(anchor ?? parent, text, cursor, tok.startChar, ranges);
    if (!anchor && tok.anchorTime !== undefined) {
      anchor = document.createElement("button");
      anchor.type = "button";
      anchor.className = "dc-anchor";
      anchor.dataset.anchorSeek = String(tok.anchorTime);
      anchor.title = `Jump to where this is drawn (${clock(tok.anchorTime)})`;
      parent.append(anchor);
    }
    const span = document.createElement("span");
    span.className = "dc-word";
    span.dataset.word = String(i);
    appendSliceWithRanges(span, text, tok.startChar, tok.endChar, ranges);
    (anchor ?? parent).append(span);
    cursor = tok.endChar;
  }
  if (cursor < text.length) appendSliceWithRanges(parent, text, cursor, text.length, ranges);
}

function renderTranscript() {
  const query = transcriptFilter.value.trim().toLowerCase();
  const filtered = filterTranscriptSteps(transcriptSteps, query);
  stepElements = new Map();
  cueElements = new Map();
  lastActiveStep = -1;
  lastActiveCueId = null;
  lastActiveToken = -1;
  lastScrolledCueId = null;

  const fragment = document.createDocumentFragment();
  for (const step of transcriptSteps) {
    if (!filtered.stepIndices.has(step.index)) continue;
    const item = document.createElement("div");
    item.className = "dc-step-item";
    item.dataset.step = String(step.index);

    const head = document.createElement("button");
    head.type = "button";
    head.className = "dc-step-head";
    head.dataset.seek = String(step.start);
    head.title = `Jump to step ${step.number} (${clock(step.start)})`;
    const badge = document.createElement("span");
    badge.className = "dc-step-badge";
    badge.textContent = `Step ${step.number}`;
    head.append(badge);
    if (!step.cues.length) {
      // A step with nothing said shows its time here, since it has no sentences to carry one.
      const stamp = document.createElement("span");
      stamp.className = "dc-step-time";
      stamp.textContent = clock(step.start);
      const silent = document.createElement("span");
      silent.className = "dc-step-silent";
      appendHighlightedText(silent, step.silentLabel ?? "Drawing only", query);
      head.append(stamp, silent);
    }
    item.append(head);

    for (const cue of step.cues) {
      if (!filtered.cueIds.has(cue.id)) continue;
      const row = document.createElement("div");
      row.className = "dc-cue";
      row.dataset.cue = cue.id;
      row.dataset.seek = String(cue.t0);
      row.dataset.end = String(cue.t1);
      const stamp = document.createElement("button");
      stamp.type = "button";
      stamp.className = "dc-cue-time";
      stamp.dataset.seek = String(cue.t0);
      stamp.textContent = clock(cue.t0);
      stamp.setAttribute("aria-label", `Play from ${clock(cue.t0)}`);
      const words = document.createElement("span");
      words.className = "dc-cue-text";
      buildCueContent(words, cue, query);
      row.append(stamp, words);
      cueElements.set(cue.id, row);
      item.append(row);
    }

    stepElements.set(step.index, item);
    fragment.append(item);
  }

  transcriptList.replaceChildren(fragment);
  transcriptCount.hidden = !query;
  if (query) {
    transcriptCount.textContent = `${filtered.matchCount} match${filtered.matchCount === 1 ? "" : "es"}`;
  }
  const empty = Boolean(query) && filtered.stepIndices.size === 0;
  transcriptEmpty.hidden = !empty;
  transcriptList.hidden = empty;
  syncFollowButton();
  updateTranscriptActive(position, false);
  reportSize();
}

/** Greys out the sentences already said, so what is left to hear stands out. */
function markPastCues(t: number) {
  for (const [id, el] of cueElements) {
    el.classList.toggle("is-past", id !== lastActiveCueId && Number(el.dataset.end) <= t + 1e-4);
  }
}

function updateTranscriptActive(t: number, allowScroll = true) {
  if (!transcriptSteps.length) return;
  const active = activeTranscriptPosition(transcriptSteps, t);

  if (active.stepIndex !== lastActiveStep) {
    if (lastActiveStep >= 0) stepElements.get(lastActiveStep)?.classList.remove("is-active");
    if (active.stepIndex >= 0) stepElements.get(active.stepIndex)?.classList.add("is-active");
    lastActiveStep = active.stepIndex;
  }

  if (active.cueId !== lastActiveCueId || active.tokenIndex !== lastActiveToken) {
    const cueChanged = active.cueId !== lastActiveCueId;
    if (lastActiveCueId && cueChanged) {
      const prevCue = cueElements.get(lastActiveCueId);
      if (prevCue) {
        prevCue.classList.remove("is-active");
        prevCue.querySelector(".dc-word.is-current")?.classList.remove("is-current");
      }
    }
    const nextCue = active.cueId ? cueElements.get(active.cueId) : undefined;
    if (nextCue) {
      nextCue.classList.add("is-active");
      nextCue.querySelectorAll<HTMLSpanElement>(".dc-word").forEach((word, index) => {
        word.classList.toggle("is-current", index === active.tokenIndex);
      });
    }
    lastActiveCueId = active.cueId;
    lastActiveToken = active.tokenIndex;
    if (cueChanged) markPastCues(t);
    if (allowScroll) scrollToActiveTranscriptItem(false);
  }
}

function setTranscriptOpen(open: boolean) {
  transcriptOpen = open && transcriptSteps.length > 0;
  transcriptPanel.hidden = !transcriptOpen;
  transcriptToggle.setAttribute("aria-expanded", String(transcriptOpen));
  transcriptToggle.setAttribute("aria-label", transcriptOpen ? "Hide transcript" : "Show transcript");
  syncFollowButton();
  if (transcriptOpen) {
    updateTranscriptActive(position, false);
    if (autoFollow) scrollToActiveTranscriptItem(true);
  }
  reportSize();
}

transcriptToggle.addEventListener("click", () => setTranscriptOpen(!transcriptOpen));

transcriptFilter.addEventListener("input", () => renderTranscript());
transcriptFilter.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  if (transcriptFilter.value) {
    transcriptFilter.value = "";
    renderTranscript();
  } else {
    transcriptFilter.blur();
  }
});

transcriptList.addEventListener("click", (e) => {
  if (!(e.target instanceof Element)) return;
  const jumpEl = e.target.closest<HTMLElement>("[data-anchor-seek], [data-seek]");
  if (!jumpEl) return;
  const targetTime = Number(jumpEl.dataset.anchorSeek ?? jumpEl.dataset.seek);
  if (Number.isFinite(targetTime)) seekTo(targetTime, { fromTranscript: true });
});

// Only the reader scrolling by hand stops the list following the voice. The list's own smooth scrolling fires
// scroll events too, for as long as it runs, so a scroll event can't tell the two apart.
function releaseFollow() {
  if (!autoFollow) return;
  autoFollow = false;
  syncFollowButton();
}
transcriptList.addEventListener("wheel", releaseFollow, { passive: true });
transcriptList.addEventListener("touchmove", releaseFollow, { passive: true });
transcriptList.addEventListener("keydown", (e) => {
  if (SCROLL_KEYS.has(e.key) && e.target === transcriptList) releaseFollow();
});
// A press on the list itself, not on a line in it, is a press on its scroll bar.
transcriptList.addEventListener("pointerdown", (e) => {
  if (e.target === transcriptList) releaseFollow();
});

transcriptFollow.addEventListener("click", () => {
  autoFollow = true;
  lastScrolledCueId = null;
  syncFollowButton();
  scrollToActiveTranscriptItem(true);
});

// ---- transport ----

/**
 * Whether the browser lets this frame make sound now. Until someone has clicked it, a chat's frame mostly may not:
 * the page's AudioContext then waits suspended.
 */
function soundAllowed(): boolean {
  if ((navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) return true;
  if (typeof AudioContext === "undefined") return true;
  return (audioContext ??= new AudioContext()).state === "running";
}

function setPlaying(playing: boolean) {
  if (playing && !ready) return;
  if (playing) {
    startButton.hidden = true;
    covered = false;
    if (position >= duration) position = 0;
  }
  clockAnchor = playing ? { wall: performance.now(), at: position } : null;
  restartVoice();
  const over = !playing && duration > 0 && position >= duration;
  playButton.innerHTML = playing ? ICONS.pause : over ? ICONS.replay : ICONS.play;
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  playButton.title = playing ? "Pause (Space)" : over ? "Play again (Space)" : "Play (Space)";
  card.dataset.state = playing ? "playing" : over ? "over" : "paused";
  if (playing) requestAnimationFrame(tick);
}

/** One bar for each step, as long as the step is. */
function buildChapters() {
  chapters.replaceChildren(...stepStarts.map((start, i) => {
    // the pause before the first step belongs to it
    const from = i ? start : 0;
    const bar = document.createElement("span");
    bar.style.flexGrow = String(Math.max(0.01, (stepStarts[i + 1] ?? duration) - from));
    return bar;
  }));
}

function showPosition() {
  seek.value = String(duration ? Math.round((position / duration) * 1000) : 0);
  const label = `${clock(position)} / ${clock(duration)}`;
  time.textContent = label;
  seek.setAttribute("aria-valuetext", label);
  Array.from(chapters.children as HTMLCollectionOf<HTMLElement>).forEach((bar, i) => {
    const from = i ? stepStarts[i] : 0;
    const share = (position - from) / Math.max(0.01, (stepStarts[i + 1] ?? duration) - from);
    bar.style.setProperty("--done", String(Math.min(1, Math.max(0, share))));
  });
}

/** How far an arrow key on the seek bar moves, in seconds. Page keys move at least this far, or 10% of the video. */
const SEEK_ARROW = 5;

function seekTo(t: number, { fromTranscript = false } = {}) {
  if (!ready) return;
  covered = false;
  startButton.hidden = true;
  position = Math.min(duration, Math.max(0, t));
  if (clockAnchor !== null) {
    clockAnchor = { wall: performance.now(), at: position };
    startRecorded();
  } else setPlaying(false);
  showPosition();
  updateTranscriptActive(position, !fromTranscript);
  if (fromTranscript) lastScrolledCueId = lastActiveCueId;
  void paintAt(position);
}

function tick(now: number) {
  if (clockAnchor === null) return;
  const media = recorded?.audio;
  if (media && !media.paused && !media.ended && media.readyState >= 2) {
    position = Math.max(0, Math.min(duration, media.currentTime));
    clockAnchor = { wall: now, at: position };
  } else {
    // a frame's timestamp can come from just before play was pressed
    position = Math.max(0, Math.min(duration, currentScriptTime(now)));
  }
  showPosition();
  updateTranscriptActive(position, true);
  if (!painting) void paintAt(position);
  if (position >= duration) setPlaying(false);
  else requestAnimationFrame(tick);
}

const toggle = () => setPlaying(clockAnchor === null);
playButton.addEventListener("click", toggle);
startButton.addEventListener("click", (e) => {
  // the picture under it answers clicks too
  e.stopPropagation();
  if (ready) {
    setPlaying(true);
    playButton.focus({ preventScroll: true });
    return;
  }
  startWanted = !startWanted;
  showPreparing();
});
stage.addEventListener("click", () => {
  if (!ready) return;
  toggle();
  if (reducedMotion?.matches) return;
  flash.innerHTML = clockAnchor === null ? ICONS.pause : ICONS.play;
  flash.getAnimations().forEach((animation) => animation.cancel());
  flash.animate([{ opacity: 0.95, scale: 0.8 }, { opacity: 0, scale: 1.35 }], { duration: 480, easing: "cubic-bezier(.2,.7,.3,1)" });
});
seek.addEventListener("input", () => {
  seekTo((Number(seek.value) / 1000) * duration);
});
seek.addEventListener("keydown", (e) => {
  const page = Math.max(SEEK_ARROW, duration * 0.1);
  const jump =
    e.key === "ArrowRight" || e.key === "ArrowUp" ? SEEK_ARROW :
    e.key === "ArrowLeft" || e.key === "ArrowDown" ? -SEEK_ARROW :
    e.key === "PageUp" ? page :
    e.key === "PageDown" ? -page :
    e.key === "Home" ? -position :
    e.key === "End" ? duration - position :
    null;
  if (jump === null) return;
  e.preventDefault();
  seekTo(position + jump);
});

/** Over the seek bar: the time there, and what is said then. */
seek.addEventListener("pointermove", (e) => {
  if (e.pointerType === "touch" || !ready || !duration) return;
  const box = seek.getBoundingClientRect();
  const share = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
  const t = share * duration;
  const cue = lines.find((line) => t < line.t1) ?? lines[lines.length - 1];
  tip.querySelector("b")!.textContent = clock(t);
  tip.querySelector("span")!.textContent = cue?.text ?? "";
  tip.hidden = false;
  const half = tip.offsetWidth / 2;
  tip.style.left = `${Math.min(box.width - half, Math.max(half, share * box.width))}px`;
});
seek.addEventListener("pointerleave", () => { tip.hidden = true; });

fullButton.hidden = !document.fullscreenEnabled;
function toggleFullScreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void card.requestFullscreen().catch(() => { fullButton.hidden = true; });
}
fullButton.addEventListener("click", toggleFullScreen);
document.addEventListener("fullscreenchange", () => {
  fullButton.setAttribute("aria-label", document.fullscreenElement ? "Leave full screen" : "Full screen");
});

function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
}

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (isTextInput(e.target)) return;
  // Keys on a button, a link or the transcript list keep their own meaning there, such as scrolling the list.
  const onControl = e.target instanceof Element && Boolean(e.target.closest("button, a[href], .dc-transcript-list"));

  if (!onControl) {
    if (e.key === " ") {
      if (!ready) return;
      e.preventDefault();
      playButton.click();
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (!ready) return;
      e.preventDefault();
      seekTo(position + (e.key === "ArrowRight" ? SEEK_ARROW : -SEEK_ARROW));
      return;
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      if (!ready || !stepStarts.length) return;
      e.preventDefault();
      seekTo(adjacentStepTime(stepStarts, position, e.key === "ArrowDown" ? 1 : -1));
      return;
    }
  }

  if (!ready) return;
  const lower = e.key.toLowerCase();
  if (lower === "k") {
    e.preventDefault();
    playButton.click();
  } else if (e.key === "[") {
    e.preventDefault();
    setSpeed(stepPlaybackSpeed(playbackSpeed, -1));
  } else if (e.key === "]") {
    e.preventDefault();
    setSpeed(stepPlaybackSpeed(playbackSpeed, 1));
  } else if (lower === "f") {
    if (fullButton.hidden) return;
    e.preventDefault();
    toggleFullScreen();
  } else if (lower === "t") {
    if (transcriptToggle.hidden) return;
    e.preventDefault();
    setTranscriptOpen(!transcriptOpen);
  } else if (e.key === "/") {
    if (transcriptToggle.hidden) return;
    e.preventDefault();
    if (!transcriptOpen) setTranscriptOpen(true);
    transcriptFilter.focus({ preventScroll: true });
    transcriptFilter.select();
  }
});

/** Where the player's own files are: its fonts and, beside its folder, the voice and the export page. */
const assetBase = () => (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH ?? location.href;

/** Stops what is being got for a script that another one has replaced. */
let loading = new AbortController();

let heading = "";
let headingFill = headingBackground();

function paintHeading() {
  if (!heading) return;
  const width = boardTitle.clientWidth;
  const height = boardTitle.clientHeight;
  if (!width || !height) return;
  const scale = window.devicePixelRatio || 1;
  boardTitle.width = Math.round(width * scale);
  boardTitle.height = Math.round(height * scale);
  const pen = boardTitle.getContext("2d")!;
  pen.scale(scale, scale);
  drawHeading(pen, heading, headingFill, width, height);
}

new ResizeObserver(paintHeading).observe(board);

function refreshCaptionLayout() {
  measureCaptions();
  if (ready) void paintAt(position);
}

new ResizeObserver(refreshCaptionLayout).observe(board);
document.fonts.addEventListener("loadingdone", refreshCaptionLayout);

/** Lays the script out in time: by its sound, or by estimate while there is none. */
function layOut(request: LiveRequest, voice: { context: AudioContext; spoken: Spoken } | null) {
  const narration = voice?.spoken.steps ?? estimateNarration(request.script).steps;
  const captions = request.script.captions !== false;
  const schedule = drawcast.load(narration.map((step) => step && (captions ? step : { ...step, captions: [] })));
  duration = schedule.duration;
  stepStarts = schedule.stepStarts;
  if (voice) recorded = buildRecordedTrack(voice.context, layTrack(voice.context, voice.spoken.clips, stepStarts, duration));
  lines = captionCues(narration, stepStarts, hasScenes(request.script));
  captionStrip.hidden = !captions || lines.length === 0;
  transcriptSteps = buildTranscript(request.script, narration, schedule);
  transcriptToggle.hidden = transcriptSteps.length === 0;
  buildChapters();
  renderTranscript();
  showPosition();
  measureCaptions();
}

/** How much of the voice is here, from 0 to 1, while it is made. */
let prepared = 0;

function showPreparing() {
  startButton.classList.add("is-preparing");
  startButton.style.setProperty("--done", String(prepared));
  startLabel.textContent = startWanted ? "Starting in a moment…" : "Preparing the voice…";
  startButton.setAttribute("aria-label", startWanted ? "Starting when the voice is ready. Press to wait instead." : "Play when the voice is ready");
  startButton.hidden = false;
}

function showStart() {
  startButton.classList.remove("is-preparing");
  startLabel.textContent = `Play · ${clock(duration)}`;
  startButton.setAttribute("aria-label", recorded ? "Play, with sound" : "Play");
  startButton.hidden = false;
}

/** Gets the voice for the script on the board, then lets it play. */
async function addVoice(request: LiveRequest, signal: AbortSignal) {
  let voice: { context: AudioContext; spoken: Spoken } | null = null;
  showNote("");
  if (hasSpeech(request.script) && typeof AudioContext !== "undefined") {
    prepared = 0;
    showPreparing();
    try {
      const context = (audioContext ??= new AudioContext());
      const spoken = await speakScript(request.script, context, {
        base: assetBase(), signal,
        progress: (done, all) => {
          if (signal.aborted) return;
          prepared = done / all;
          showPreparing();
        },
      });
      voice = { context, spoken };
    } catch (e) {
      if (signal.aborted) return;
      console.warn("drawcast: playing without a voice:", e);
    }
    if (signal.aborted) return;
    if (voice) layOut(request, voice);
    else showNote("The voice can't be reached right now, so this plays with captions only.", () => {
      setPlaying(false);
      ready = false;
      controls.hidden = true;
      position = 0;
      covered = true;
      startWanted = true;
      void paintAt(0);
      void addVoice(request, signal);
    });
  }
  // for the page at drawcast.me/voice and the tests
  root.dataset.voice = voice ? "speech" : "none";
  ready = true;
  controls.hidden = false;
  setPlaying(false);
  updateTranscriptActive(0, false);
  if (startWanted || soundAllowed()) setPlaying(true);
  else showStart();
  startWanted = false;
  reportSize();
}

async function play(request: LiveRequest) {
  exportStatus.hidden = true;
  card.hidden = false;
  const key = JSON.stringify(request);
  if (key === loaded) return;
  loaded = key;
  loading.abort();
  const { signal } = (loading = new AbortController());
  setPlaying(false);
  ready = startWanted = false;
  startButton.hidden = controls.hidden = captionStrip.hidden = true;
  current = request;
  position = 0;
  showNote("");
  disposeRecorded();
  delete root.dataset.voice;
  if (typeof request.speed === "number") playbackSpeed = normalizeSpeed(request.speed);
  syncSpeedButton();
  stage.replaceChildren(status);
  stage.classList.add("is-loading");
  status.textContent = "Drawing…";
  const title = scriptHeading(request.script);
  const scenes = hasScenes(request.script);
  try {
    await drawcast.prepare(request, title);
    if (signal.aborted) return;
    heading = title;
    headingFill = headingBackground(request.script.canvas?.background);
    board.style.setProperty("--dc-canvas-background", headingFill);
    boardTitle.hidden = !heading;
    card.classList.toggle("dc-scenes", scenes);
    boardTitle.setAttribute("aria-label", heading);
    paintHeading();
    transcriptFilter.value = "";
    autoFollow = true;
    layOut(request, null);
    setTranscriptOpen(transcriptOpen);
    const canvas = drawcast.canvas();
    canvas.className = "dc-canvas";
    // The drawing keeps the canvas aspect ratio, and the captions use a separate row.
    stage.style.aspectRatio = `${request.output.width} / ${request.output.height}`;
    card.style.setProperty("--ratio", String(request.output.width / request.output.height));
    stage.classList.remove("is-loading");
    stage.replaceChildren(canvas, flash, startButton);
    covered = true;
    await paintAt(0);
    reportSize();
    if (!signal.aborted) await addVoice(request, signal);
  } catch (e) {
    if (signal.aborted) return;
    loaded = null;
    stage.classList.remove("is-loading");
    stage.replaceChildren(status);
    status.textContent = `Could not draw this script: ${(e as Error)?.message ?? e}`;
    reportSize();
  }
}

type ExportResult = { exportUrl: string } | { message: string };
interface DrawcastMetadata {
  drawcast?: LiveRequest;
  drawcastExport?: ExportResult;
}

/** A host may mount the player resource even for a link-only tool result. */
function showResult(metadata: DrawcastMetadata | null | undefined) {
  if (metadata?.drawcast) {
    void play(metadata.drawcast);
    return;
  }
  const result = metadata?.drawcastExport;
  if (!result) return;
  loading.abort();
  setPlaying(false);
  loaded = null;
  ready = false;
  current = null;
  card.hidden = true;
  showNote("");
  if ("exportUrl" in result && /^https?:\/\//i.test(result.exportUrl)) {
    const link = document.createElement("a");
    link.textContent = "Open MP4 export";
    link.href = result.exportUrl;
    link.target = "_blank";
    link.rel = "noopener";
    link.addEventListener("click", async (event) => {
      if (!openai()?.openExternal && !hostCapabilities.openLinks) return;
      event.preventDefault();
      const problem = await openTab(link.href);
      if (problem) showNote(`Could not open the page that saves the video: ${problem}.`);
    });
    exportStatus.replaceChildren(link);
  } else {
    exportStatus.textContent = "message" in result ? result.message : "The MP4 export link is invalid.";
  }
  exportStatus.hidden = false;
  reportSize();
}

// ---- ChatGPT (window.openai) ----

interface OpenAiGlobals {
  theme?: unknown;
  toolResponseMetadata?: DrawcastMetadata | null;
  openExternal?: (options: { href: string }) => unknown;
}
const openai = () => (window as unknown as { openai?: OpenAiGlobals }).openai;

/** The chat's own theme, which need not be the device's. */
function setTheme(theme: unknown) {
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
}

function fromOpenAi() {
  setTheme(openai()?.theme);
  showResult(openai()?.toolResponseMetadata);
}
window.addEventListener("openai:set_globals", fromOpenAi);

// ---- MCP Apps (JSON-RPC over postMessage with the host) ----

let nextId = 1;
/** What the host answered: its result, or its error. */
interface Answer {
  result?: unknown;
  error?: { message?: string };
}
const pending = new Map<number, (answer: Answer) => void>();
/** What the host said it can do, in its answer to ui/initialize. */
let hostCapabilities: { openLinks?: unknown } = {};

function send(message: object) {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

function request(method: string, params: object): Promise<Answer> {
  const id = nextId++;
  send({ id, method, params });
  return new Promise((resolve) => pending.set(id, resolve));
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const m = event.data as { jsonrpc?: string; id?: number; method?: string; params?: unknown; result?: unknown; error?: Answer["error"] };
  if (m?.jsonrpc !== "2.0") return;
  if (m.method === undefined && m.id !== undefined) {
    pending.get(m.id)?.({ result: m.result, error: m.error });
    pending.delete(m.id);
    return;
  }
  if (m.method === "ui/notifications/tool-result") {
    const result = m.params as (DrawcastMetadata & { _meta?: DrawcastMetadata }) | null | undefined;
    showResult(result?._meta?.drawcast || result?._meta?.drawcastExport ? result._meta : result);
    return;
  }
  if (m.method === "ui/notifications/host-context-changed") {
    setTheme((m.params as { theme?: unknown } | undefined)?.theme);
    return;
  }
  // requests from the host get an empty answer: teardown needs no cleanup, and a ping only wants a reply
  if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
});

// ---- download ----

function showNote(text: string, retry?: () => void) {
  noteText.textContent = text;
  noteRetry.hidden = !retry;
  noteRetry.onclick = retry ?? null;
  note.hidden = !text;
}

/** The page that saves `request` as a video, with the script in the link's fragment. */
async function exportLink(request: LiveRequest): Promise<string> {
  const url = new URL(EXPORT_PAGE, assetBase());
  url.hash = await packRequest(request);
  return url.href;
}

/**
 * Opens `url` in a new tab: through the host, which a chat's frame needs, or the browser when there is no host
 * that offers it. Returns why it could not, or null.
 */
async function openTab(url: string): Promise<string | null> {
  const chatgpt = openai();
  if (chatgpt?.openExternal) {
    try {
      await chatgpt.openExternal({ href: url });
      return null;
    } catch (e) {
      return (e as Error)?.message || String(e);
    }
  }
  if (!chatgpt && hostCapabilities.openLinks) {
    const { error } = await request("ui/open-link", { url });
    return error ? error.message || "the chat app refused" : null;
  }
  return window.open(url, "_blank", "noopener") ? null : "the browser blocked the new tab";
}

downloadButton.addEventListener("click", async () => {
  if (!current || downloadButton.disabled) return;
  downloadButton.disabled = true;
  showNote("");
  try {
    const url = await exportLink(current);
    if (url.length > MAX_LINK) throw new Error("this script is too large to send to a new tab");
    const problem = await openTab(url);
    if (problem) throw new Error(problem);
  } catch (e) {
    showNote(`Could not open the page that saves the video: ${(e as Error)?.message ?? e}.`);
  } finally {
    downloadButton.disabled = false;
  }
});

let lastHeight = 0;
function reportSize() {
  const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
  if (height === lastHeight) return;
  lastHeight = height;
  send({ method: "ui/notifications/size-changed", params: { height } });
}
new ResizeObserver(reportSize).observe(document.documentElement);

if (openai()) fromOpenAi();
else {
  void request("ui/initialize", {
    protocolVersion: PROTOCOL_VERSION,
    appInfo: { name: "drawcast", version: "1" },
    appCapabilities: {},
  }).then(({ result }) => {
    const host = result as { hostCapabilities?: typeof hostCapabilities; hostContext?: { theme?: unknown } } | undefined;
    hostCapabilities = host?.hostCapabilities ?? {};
    setTheme(host?.hostContext?.theme);
    send({ method: "ui/notifications/initialized", params: {} });
  });
}
