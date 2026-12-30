/**
 * The player as an app inside a chat (MCP Apps, or ChatGPT's Apps SDK). The MCP server checks the script and
 * sends what `prepare` needs in the tool result's `_meta.drawcast`; this page plays it on a canvas with the
 * narration as captions. When the result brings recordings (`voice`, one link per step, from a text-to-speech tool
 * by way of the relay in src/mcp/relay.ts), each step lasts as long as its recording and plays it through a
 * pitch-preserving `<audio>` element, so playback speed changes keep voices natural and frame-locked.
 * A Chinese or English script without them is said by the player's own voices (speech.ts), which play in the same way.
 * Otherwise each sentence is timed by estimate, the browser's own speech synthesis reads each sentence as it
 * starts, and the picture waits at a sentence's end until the voice has finished it.
 * While the voice loads, the cover and transcript are ready to read and the viewer can play without sound.
 * Left alone, the video starts with sound when allowed, or waits for a click. Once the viewer plays or seeks
 * without sound, only the viewer can turn it on, even if the voice arrives in the middle of a sentence.
 * The download button opens drawcast.me/export in a new tab with the script in the link, and that page saves it as
 * an MP4 (src/player/export.ts): a chat's frame is not allowed to save files itself.
 */
import "./main.ts";
import { captionCues, captionPages, type CaptionCue, type CaptionPage } from "./captions.ts";
import { estimateNarration, fitStep } from "./timing.ts";
import { drawHeading, headingBackground, scriptHeading } from "./heading.ts";
import { EXPORT_PAGE, MAX_LINK, packRequest, type LiveRequest } from "./share.ts";
import {
  activeTranscriptPosition,
  adjacentStepTime,
  buildTranscript,
  filterTranscriptSteps,
  formatSpeed,
  nextPlaybackSpeed,
  normalizeSpeed,
  retimePosition,
  stepPlaybackSpeed,
  type TranscriptCue,
  type TranscriptStep,
} from "./transcript.ts";
import { speakScript, spokenLanguage } from "./speech.ts";
import { encodeWav, fetchRecordings, layTrack } from "./voice.ts";
import type { StepAudio } from "../shared/types.ts";
import type { PlayerApi } from "./main.ts";

declare const drawcast: PlayerApi;

const PROTOCOL_VERSION = "2026-01-26";
/** Keys that scroll the transcript list when it, or something in it, has focus. */
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);

const root = document.getElementById("drawcast") ?? document.body;
root.innerHTML = `
  <p class="dc-status dc-export" hidden></p>
  <div class="dc-stage"><p class="dc-status">Waiting for the script…</p></div>
  <div class="dc-controls" hidden>
    <button class="dc-play" type="button" aria-label="Pause">❚❚</button>
    <input class="dc-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
    <span class="dc-time">0:00 / 0:00</span>
    <button class="dc-speed" type="button" data-speed="1" aria-label="Playback speed: 1×" title="Playback speed ([ and ])">1×</button>
    <button class="dc-transcript-toggle" type="button" aria-expanded="false" aria-controls="dc-transcript" aria-label="Show transcript" title="Transcript (T)"><svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h7"/></svg></button>
    <button class="dc-download" type="button" aria-label="Download as a video" title="Save as an MP4 video, made in a new tab">⬇</button>
  </div>
  <div class="dc-voice" hidden>
    <span><span class="dc-voice-status" role="status"></span> <span class="dc-voice-progress" aria-hidden="true"></span></span>
    <button class="dc-silent" type="button" hidden></button>
    <button class="dc-enable-voice" type="button" hidden></button>
  </div>
  <p class="dc-note" role="status" hidden></p>
  <section id="dc-transcript" class="dc-transcript" aria-label="Interactive transcript" hidden>
    <div class="dc-transcript-head">
      <input class="dc-transcript-filter" type="search" placeholder="Search the transcript" aria-label="Search the transcript">
      <span class="dc-transcript-count" hidden></span>
      <button class="dc-transcript-follow" type="button" hidden>Back to current</button>
    </div>
    <div class="dc-transcript-list" role="region" aria-label="Transcript steps" tabindex="0"></div>
    <p class="dc-transcript-empty" hidden>No matching lines.</p>
    <p class="dc-transcript-keys"><kbd>Space</kbd> play · <kbd>←</kbd><kbd>→</kbd> 5 s · <kbd>↑</kbd><kbd>↓</kbd> step · <kbd>[</kbd><kbd>]</kbd> speed · <kbd>T</kbd> transcript · <kbd>/</kbd> search</p>
  </section>`;
const exportStatus = root.querySelector<HTMLParagraphElement>(".dc-export")!;
const stage = root.querySelector<HTMLDivElement>(".dc-stage")!;
const board = document.createElement("div");
board.className = "dc-board";
const boardTitle = document.createElement("canvas");
boardTitle.className = "dc-board-title";
boardTitle.setAttribute("role", "img");
boardTitle.hidden = true;
const inset = document.createElement("div");
inset.className = "dc-board-inset";
stage.before(board);
board.append(boardTitle, inset, stage);
const captionStrip = document.createElement("div");
captionStrip.className = "dc-caption-strip";
captionStrip.hidden = true;
const caption = document.createElement("p");
caption.className = "dc-caption";
captionStrip.append(caption);
board.append(captionStrip);
const status = stage.querySelector<HTMLParagraphElement>(".dc-status")!;
const controls = root.querySelector<HTMLDivElement>(".dc-controls")!;
const playButton = root.querySelector<HTMLButtonElement>(".dc-play")!;
const seek = root.querySelector<HTMLInputElement>(".dc-seek")!;
const time = root.querySelector<HTMLSpanElement>(".dc-time")!;
const speedButton = root.querySelector<HTMLButtonElement>(".dc-speed")!;
const transcriptToggle = root.querySelector<HTMLButtonElement>(".dc-transcript-toggle")!;
const downloadButton = root.querySelector<HTMLButtonElement>(".dc-download")!;
const voicePanel = root.querySelector<HTMLDivElement>(".dc-voice")!;
const voiceStatus = root.querySelector<HTMLSpanElement>(".dc-voice-status")!;
const voiceProgress = root.querySelector<HTMLSpanElement>(".dc-voice-progress")!;
const silentButton = root.querySelector<HTMLButtonElement>(".dc-silent")!;
const enableButton = root.querySelector<HTMLButtonElement>(".dc-enable-voice")!;
const note = root.querySelector<HTMLParagraphElement>(".dc-note")!;
const transcriptPanel = root.querySelector<HTMLElement>(".dc-transcript")!;
const transcriptFilter = root.querySelector<HTMLInputElement>(".dc-transcript-filter")!;
const transcriptCount = root.querySelector<HTMLSpanElement>(".dc-transcript-count")!;
const transcriptFollow = root.querySelector<HTMLButtonElement>(".dc-transcript-follow")!;
const transcriptList = root.querySelector<HTMLDivElement>(".dc-transcript-list")!;
const transcriptEmpty = root.querySelector<HTMLParagraphElement>(".dc-transcript-empty")!;
/** Over the first frame, while the browser will not let the video start with sound by itself. */
const startButton = document.createElement("button");
startButton.className = "dc-start";
startButton.type = "button";
startButton.hidden = true;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// ---- playback ----

let duration = 0;
/** Where playback is, in seconds of the script. */
let position = 0;
/** Playback speed multiplier (0.25..4, default 1). */
let playbackSpeed = 1;
/** Wall-clock anchor while playing; null while paused. */
let clockAnchor: { wall: number; at: number } | null = null;
let frameId = 0;
let painting = false;
/** A frame asked for while one was being painted. */
let wanted: number | null = null;
let loaded: string | null = null;
/** Whether a script is loaded and can be played. */
let ready = false;
/** Still showing the cover. A play or seek during loading opts into silent playback for this script. */
let preview = false;
/** Both recorded sound and browser speech stay off until the voice is accepted. */
let soundOn = false;
/** The request being played, which the download button sends on. */
let current: LiveRequest | null = null;
/** Start time (seconds) of each step in the loaded schedule. */
let stepStarts: number[] = [];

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
  const { signal } = voicing;
  try {
    const cover = current?.script.cover ?? 1;
    let text: string | null;
    if (preview && cover !== false) {
      await drawcast.videoFrame(0, cover, false);
      const first = transcriptSteps[cover - 1]?.cues[0];
      text = first?.text ?? null;
      t = first?.t0 ?? 0;
    } else {
      text = await drawcast.show(t);
    }
    if (signal.aborted) return;
    const line = text ? fitCaption(text, t) : "";
    if (caption.textContent !== line) caption.textContent = line;
    caption.hidden = !text;
  } catch (e) {
    if (signal.aborted) return;
    wanted = null;
    setPlaying(false);
    console.error("drawcast: could not draw the frame at", t, e);
  } finally {
    painting = false;
    if (wanted !== null) {
      const next = wanted;
      wanted = null;
      void paintAt(next);
    }
  }
}

// ---- voice ----

const synth: SpeechSynthesis | null = "speechSynthesis" in window ? window.speechSynthesis : null;
let lines: CaptionCue[] = [];
let lang = "en-US";
/**
 * The line whose utterance was started last, until it ends. The utterance is kept here too: Chrome can collect
 * one nothing refers to, and then never reports its end.
 */
let speaking: { index: number; ended: boolean; at: number; utterance: SpeechSynthesisUtterance } | null = null;
/** A voice may run this many times the estimate before the picture stops waiting for it. */
const HOLD_LIMIT = 2.5;
/** How far before a sentence's end the picture waits for the voice, in seconds. */
const HOLD_MARGIN = 0.001;
/** A line reached later than this, after the clock jumped, is skipped rather than read behind the picture. */
const LATE = 1;
/** The first line not yet spoken. */
let nextLine = 0;

/** A voice for the script's language, preferring the better-sounding ones systems ship. */
function pickVoice(): SpeechSynthesisVoice | null {
  const base = lang.slice(0, 2);
  const voices = (synth?.getVoices() ?? []).filter((v) => v.localService && v.lang.replace("_", "-").toLowerCase().startsWith(base));
  const good = /natural|neural|premium|enhanced|siri|google/i;
  return voices.find((v) => good.test(v.name)) ?? voices.find((v) => v.default) ?? voices[0] ?? null;
}

function stopSpeech() {
  synth?.cancel();
  speaking = null;
}

/**
 * Lines restart from the playhead. With `rewind`, a sentence the playhead is in the middle of is said again
 * from its start, and the playhead goes back to it.
 */
function resync(rewind: boolean) {
  stopSpeech();
  const inside = rewind ? lines.findIndex((l) => l.t0 < position && position < l.t1) : -1;
  if (inside >= 0) {
    position = lines[inside].t0;
    nextLine = inside;
    return;
  }
  nextLine = lines.findIndex((l) => l.t0 >= position - 0.05);
  if (nextLine < 0) nextLine = lines.length;
}

function speak(index: number) {
  const voice = pickVoice();
  if (!synth || !voice) return;
  const utterance = new SpeechSynthesisUtterance(lines[index].text);
  utterance.lang = lang;
  utterance.voice = voice;
  utterance.rate = playbackSpeed;
  const entry = { index, ended: false, at: performance.now(), utterance };
  utterance.onend = utterance.onerror = () => {
    entry.ended = true;
  };
  speaking = entry;
  synth.speak(utterance);
}

/**
 * Where the clock may be at `t`: held at the end of a line the voice is still saying. A voice that never reports
 * its end (some stop after about 15 seconds without saying so) is given up on, so the picture never stalls.
 */
function voiceTime(t: number, now: number): number {
  if (!synth || !speaking || speaking.ended) return t;
  const line = lines[speaking.index];
  // Just short of the end: the next sentence starts where this one ends, and its caption and drawing must not
  // begin, nor the voice be asked for it, until this one has been said.
  const limit = line.t1 - HOLD_MARGIN;
  if (t <= limit) return t;
  const expectedMs = ((line.t1 - line.t0) / playbackSpeed) * HOLD_LIMIT * 1000;
  if (now - speaking.at > Math.max(1500, expectedMs)) {
    stopSpeech();
    return t;
  }
  return limit;
}

// ---- recorded voice ----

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

/** The recordings of every step laid end to end on the script's clock, with silence where no one speaks. */
let recorded: RecordedTrack | null = null;
let recordedSource: AudioBufferSourceNode | null = null;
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

/** Sound follows the playhead: whichever voice this script has starts again from it, or stops. */
function restartVoice(rewind: boolean) {
  if (!soundOn) return;
  if (recorded) {
    if (clockAnchor !== null) startRecorded();
    else stopRecorded();
  } else resync(rewind);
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
  } else if (clockAnchor !== null && speaking && !speaking.ended) {
    resync(true);
    clockAnchor = { wall: performance.now(), at: position };
  }
}

speedButton.addEventListener("click", () => setSpeed(nextPlaybackSpeed(playbackSpeed)));

// ---- interactive transcript rail ----

let transcriptSteps: TranscriptStep[] = [];
let transcriptOpen = false;
/** An explicit choice wins over automatically showing the transcript on a slow load. */
let transcriptPreference: boolean | undefined;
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

function setTranscriptOpen(open: boolean, remember = true) {
  if (remember) transcriptPreference = open;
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
 * the page's AudioContext then waits suspended, and Chrome refuses speech synthesis by the same rule.
 */
function soundAllowed(): boolean {
  if ((navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) return true;
  if (typeof AudioContext === "undefined") return true;
  try {
    return (audioContext ??= new AudioContext()).state === "running";
  } catch {
    return false;
  }
}

function leavePreview() {
  if (preview && !soundOn) root.dataset.voice = "silent";
  preview = false;
  startButton.hidden = true;
  silentButton.hidden = true;
}

function setPlaying(playing: boolean) {
  if (playing && !ready) return;
  if (playing) leavePreview();
  if (playing && position >= duration) position = 0;
  if (soundOn && !recorded) {
    if (playing) resync(true);
    else stopSpeech();
  }
  clockAnchor = playing ? { wall: performance.now(), at: position } : null;
  if (recorded) restartVoice(false);
  playButton.textContent = playing ? "❚❚" : "▶";
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  cancelAnimationFrame(frameId);
  if (playing) frameId = requestAnimationFrame(tick);
}

function showPosition() {
  seek.value = String(duration ? Math.round((position / duration) * 1000) : 0);
  const label = `${clock(position)} / ${clock(duration)}`;
  time.textContent = label;
  seek.setAttribute("aria-valuetext", label);
}

/** How far an arrow key on the seek bar moves, in seconds. Page keys move at least this far, or 10% of the video. */
const SEEK_ARROW = 5;

function seekTo(t: number, { fromTranscript = false } = {}) {
  if (!ready) return;
  leavePreview();
  position = Math.min(duration, Math.max(0, t));
  if (clockAnchor !== null) clockAnchor = { wall: performance.now(), at: position };
  restartVoice(false);
  showPosition();
  updateTranscriptActive(position, !fromTranscript);
  if (fromTranscript) lastScrolledCueId = lastActiveCueId;
  void paintAt(position);
}

function tick(now: number) {
  if (clockAnchor === null) return;
  let raw: number;
  const media = recorded?.audio;
  if (media && !media.paused && !media.ended && media.readyState >= 2) {
    raw = Math.max(0, Math.min(duration, media.currentTime));
    clockAnchor = { wall: now, at: raw };
  } else {
    // a frame's timestamp can come from just before play was pressed
    raw = Math.max(0, Math.min(duration, currentScriptTime(now)));
  }
  const t = voiceTime(raw, now);
  if (t < raw) clockAnchor = { wall: now, at: t };
  position = t;
  if (soundOn && !recorded) {
    // After a jump (a background tab pauses frames) several lines are due: say none of the passed ones.
    let due = -1;
    while (nextLine < lines.length && lines[nextLine].t0 <= position) due = nextLine++;
    if (due >= 0 && position - lines[due].t0 < LATE) speak(due);
  }
  showPosition();
  updateTranscriptActive(position, true);
  if (!painting) void paintAt(position);
  if (position >= duration && !(speaking && !speaking.ended)) setPlaying(false);
  else frameId = requestAnimationFrame(tick);
}

playButton.addEventListener("click", () => setPlaying(clockAnchor === null));
startButton.addEventListener("click", () => setPlaying(true));
silentButton.addEventListener("click", () => {
  setPlaying(true);
  playButton.focus({ preventScroll: true });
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

/** Where the player's own files are: its fonts, its voice and, beside its folder, the export page. */
const assetBase = () => (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH ?? location.href;

/** The sound of each step, and when its words are said where that is known. */
interface Voiced {
  context: AudioContext;
  clips: (AudioBuffer | null)[];
  steps?: (StepAudio | null)[];
}

/**
 * The recordings for `request`, else the player's own voice where it has one for the language, or null to time the script by
 * estimate and leave it to the browser's voice.
 */
async function recordings(request: LiveRequest, signal: AbortSignal): Promise<Voiced | null> {
  if (typeof AudioContext === "undefined") return null;
  // one for the page: browsers allow only a few, and a chat may replace the script many times
  const context = () => (audioContext ??= new AudioContext());
  if (request.voice?.some(Boolean)) {
    try {
      return { context: context(), clips: await fetchRecordings(request.voice, context(), signal) };
    } catch (e) {
      console.warn("drawcast: playing without the recordings, since one could not be loaded:", e);
    }
  }
  if (signal.aborted || !spokenLanguage(request.script)) return null;
  const spoken = await speakScript(request.script, context(), {
    base: assetBase(), hurry: true, signal,
    progress: (done) => {
      const percent = done < 1 ? `${Math.floor(done * 100)}%` : "";
      if (!signal.aborted && voiceProgress.textContent !== percent) voiceProgress.textContent = percent;
    },
  });
  return spoken && { context: context(), ...spoken };
}

/** Stops getting the voice for a script that another one has replaced. */
let voicing = new AbortController();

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

/** A replacement script or link must not inherit the first one's controls or pending voice. */
function resetPlayer() {
  voicing.abort();
  wanted = null;
  setPlaying(false);
  disposeRecorded();
  ready = false;
  soundOn = false;
  current = null;
  loaded = null;
  position = 0;
  delete root.dataset.voice;
  voicePanel.hidden = controls.hidden = transcriptPanel.hidden = true;
  enableButton.hidden = silentButton.hidden = true;
  boardTitle.hidden = captionStrip.hidden = startButton.hidden = true;
  enableButton.onclick = null;
  voiceProgress.textContent = "";
  showNote("");
}

/** Use estimated timings immediately. Only switch clocks when the viewer actually uses the audio. */
function loadTimeline(request: LiveRequest, voice: Voiced | null) {
  const narration = voice?.steps ?? (voice
    ? request.script.steps.map((step, i) => (voice.clips[i] ? fitStep(step.say ?? "", voice.clips[i]!.duration) : null))
    : estimateNarration(request.script).steps);
  const captions = request.script.captions !== false;
  const schedule = drawcast.load(narration.map((step) => step && (captions ? step : { ...step, captions: [] })));
  duration = schedule.duration;
  stepStarts = schedule.stepStarts;
  if (voice) {
    const track = layTrack(voice.context, voice.clips, stepStarts, duration);
    recorded = buildRecordedTrack(voice.context, track);
  }
  lines = captionCues(narration, stepStarts);
  captionStrip.hidden = !captions || lines.length === 0;
  lang = /[\u3400-\u9fff]/.test(lines.map((l) => l.text).join("")) ? "zh-CN" : "en-US";
  const steps = buildTranscript(request.script, narration, schedule);
  if (position > 0) position = retimePosition(transcriptSteps, steps, position);
  transcriptSteps = steps;
  transcriptToggle.hidden = transcriptSteps.length === 0;
  renderTranscript();
  showPosition();
  measureCaptions();
}

function enableSound(request: LiveRequest, voice: Voiced | null) {
  if (voice) {
    try {
      loadTimeline(request, voice);
    } catch (e) {
      console.warn("drawcast: could not assemble the voice track:", e);
      disposeRecorded();
      voice = null;
      loadTimeline(request, null);
    }
  }
  soundOn = true;
  voicePanel.hidden = silentButton.hidden = enableButton.hidden = true;
  enableButton.onclick = null;
  // The voice demo page also reads this attribute.
  root.dataset.voice = voice?.steps ? `own-${spokenLanguage(request.script)}` : voice ? "recorded" : "browser";
}

/** Late audio must not interrupt playback, undo a seek, or start a paused or finished board. */
function offerVoice(request: LiveRequest, voice: Voiced | null, chinese: boolean) {
  root.dataset.voice = "silent";
  voiceProgress.hidden = true;
  if (!voice && !pickVoice()) {
    voiceStatus.textContent = chinese ? "语音不可用，可继续无声播放" : "Voice unavailable. You can keep watching without sound.";
    silentButton.textContent = chinese ? "无声播放" : "Play without sound";
    return;
  }
  voiceStatus.textContent = chinese ? "语音已就绪" : "Voice ready";
  silentButton.hidden = true;
  enableButton.hidden = false;
  enableButton.onclick = () => {
    enableSound(request, voice);
    if (clockAnchor !== null) {
      restartVoice(true);
      clockAnchor = { wall: performance.now(), at: position };
    }
    void paintAt(position);
    playButton.focus({ preventScroll: true });
  };
}

async function play(request: LiveRequest) {
  const key = JSON.stringify(request);
  if (key === loaded) return;
  resetPlayer();
  loaded = key;
  current = request;
  exportStatus.hidden = true;
  board.hidden = false;
  const { signal } = (voicing = new AbortController());
  if (typeof request.speed === "number") playbackSpeed = normalizeSpeed(request.speed);
  syncSpeedButton();
  const language = spokenLanguage(request.script);
  const chinese = language === "chinese";
  const title = scriptHeading(request.script);
  stage.replaceChildren(status);
  status.textContent = chinese ? "正在绘制白板…" : "Drawing…";
  voiceStatus.textContent = chinese ? "正在准备语音…" : "Loading voice…";
  silentButton.textContent = chinese ? "先无声播放" : "Play without sound";
  enableButton.textContent = chinese ? "开启声音" : "Turn on sound";
  startButton.textContent = chinese ? "▶ 有声播放" : "▶ Play, with sound";
  try {
    // Let the fonts and images use the connection before a cold voice download competes for it.
    await drawcast.prepare(request, title);
    if (signal.aborted) return;
    heading = title;
    headingFill = headingBackground(request.script.canvas?.background);
    board.style.setProperty("--dc-canvas-background", headingFill);
    boardTitle.hidden = !heading;
    boardTitle.setAttribute("aria-label", heading);
    paintHeading();
    transcriptFilter.value = "";
    autoFollow = true;
    loadTimeline(request, null);
    setTranscriptOpen(transcriptPreference ?? false, false);
    const canvas = drawcast.canvas();
    canvas.className = "dc-canvas";
    stage.style.aspectRatio = `${request.output.width} / ${request.output.height}`;
    stage.replaceChildren(canvas, startButton);
    controls.hidden = false;
    const autoplay = soundAllowed();
    preview = true;
    ready = true;
    let voice: Voiced | null = null;
    if (typeof AudioContext !== "undefined" && (language || request.voice?.some(Boolean))) {
      voicePanel.hidden = voiceProgress.hidden = silentButton.hidden = false;
      void paintAt(0);
      reportSize();
      // Don't flash a tall transcript for a fast voice or override a reader's explicit choice.
      const expand = setTimeout(() => {
        if (!signal.aborted && preview && transcriptPreference === undefined) setTranscriptOpen(true, false);
      }, 500);
      voice = await recordings(request, signal).catch((e) => {
        if (!signal.aborted) console.warn("drawcast: could not prepare the voice:", e);
        return null;
      });
      clearTimeout(expand);
      if (signal.aborted) return;
      const reading = !autoFollow || transcriptPanel.contains(document.activeElement) || !!transcriptFilter.value;
      if (!preview || reading || (!autoplay && !voice && !pickVoice())) {
        offerVoice(request, voice, chinese);
        return;
      }
      if (transcriptPreference === undefined) setTranscriptOpen(false, false);
    }
    enableSound(request, voice);
    if (autoplay) setPlaying(true);
    else {
      startButton.hidden = false;
      void paintAt(0);
    }
  } catch (e) {
    if (signal.aborted) return;
    resetPlayer();
    stage.replaceChildren(status);
    status.textContent = `Could not draw this script: ${(e as Error)?.message ?? e}`;
  }
  reportSize();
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
  resetPlayer();
  board.hidden = true;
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
  toolResponseMetadata?: DrawcastMetadata | null;
  openExternal?: (options: { href: string }) => unknown;
}
const openai = () => (window as unknown as { openai?: OpenAiGlobals }).openai;

function fromOpenAi() {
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
  // requests from the host get an empty answer: teardown needs no cleanup, and a ping only wants a reply
  if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
});

// ---- download ----

function showNote(text: string) {
  note.textContent = text;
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
    hostCapabilities = (result as { hostCapabilities?: typeof hostCapabilities } | undefined)?.hostCapabilities ?? {};
    send({ method: "ui/notifications/initialized", params: {} });
  });
}
