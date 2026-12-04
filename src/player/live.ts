/**
 * The player as an app inside a chat (MCP Apps, or ChatGPT's Apps SDK). The MCP server checks the script and
 * sends what `prepare` needs in the tool result's `_meta.drawcast`; this page plays it on a canvas with the
 * narration as captions. When the result brings recordings (`voice`, one link per step, from a text-to-speech tool
 * by way of the relay in src/mcp/relay.ts), each step lasts as long as its recording and sound on plays them.
 * Otherwise each sentence is timed by estimate; with sound on, the browser's own speech synthesis reads each
 * sentence as it starts, and the picture waits at a sentence's end until the voice has finished it.
 */
import "./main.ts";
import { estimateNarration, fitStep } from "./timing.ts";
import type { StepAudio } from "../shared/types.ts";
import type { PlayerApi, PrepareRequest } from "./main.ts";

declare const drawcast: PlayerApi;

/** What show_drawcast sends: with `voice`, the address of each step's recording, or null for a silent step. */
type LiveRequest = PrepareRequest & { voice?: (string | null)[] };

const PROTOCOL_VERSION = "2026-01-26";

const root = document.getElementById("drawcast") ?? document.body;
root.innerHTML = `
  <div class="dc-stage"><p class="dc-status">Waiting for the script…</p></div>
  <div class="dc-controls" hidden>
    <button class="dc-play" type="button" aria-label="Pause">❚❚</button>
    <input class="dc-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
    <span class="dc-time">0:00 / 0:00</span>
    <button class="dc-sound" type="button" aria-label="Turn sound on" title="Read the narration aloud">🔇</button>
  </div>`;
const stage = root.querySelector<HTMLDivElement>(".dc-stage")!;
const caption = document.createElement("p");
caption.className = "dc-caption";
const status = root.querySelector<HTMLParagraphElement>(".dc-status")!;
const controls = root.querySelector<HTMLDivElement>(".dc-controls")!;
const playButton = root.querySelector<HTMLButtonElement>(".dc-play")!;
const seek = root.querySelector<HTMLInputElement>(".dc-seek")!;
const time = root.querySelector<HTMLSpanElement>(".dc-time")!;
const soundButton = root.querySelector<HTMLButtonElement>(".dc-sound")!;

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// ---- playback ----

let duration = 0;
/** Where playback is, in seconds of the script. */
let position = 0;
/** performance.now() at which position 0 would have been, while playing; null while paused. */
let startedAt: number | null = null;
let painting = false;
/** A frame asked for while one was being painted. */
let wanted: number | null = null;
let loaded: string | null = null;
/** Whether a script is loaded and can be played. */
let ready = false;

async function paintAt(t: number) {
  if (painting) {
    wanted = t;
    return;
  }
  painting = true;
  try {
    const text = await drawcast.show(t);
    caption.textContent = text ?? "";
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

interface Line {
  text: string;
  /** when the sentence starts, in seconds of the script */
  t0: number;
  /** when the estimate has it over, pause included: the picture waits here for a slower voice */
  t1: number;
}

const synth: SpeechSynthesis | null = "speechSynthesis" in window ? window.speechSynthesis : null;
let lines: Line[] = [];
let lang = "en-US";
let soundOn = false;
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
  if (!soundOn || !synth || !speaking || speaking.ended) return t;
  const line = lines[speaking.index];
  // Just short of the end: the next sentence starts where this one ends, and its caption and drawing must not
  // begin, nor the voice be asked for it, until this one has been said.
  const limit = line.t1 - HOLD_MARGIN;
  if (t <= limit) return t;
  if (now - speaking.at > (line.t1 - line.t0) * HOLD_LIMIT * 1000) {
    stopSpeech();
    return t;
  }
  return limit;
}

// ---- recorded voice ----

/** How long the player waits for the recordings before it draws with the browser's voice instead. */
const RECORDING_TIMEOUT = 15_000;

/** The recordings of every step laid end to end on the script's clock, with silence where no one speaks. */
let recorded: { context: AudioContext; track: AudioBuffer } | null = null;
let recordedSource: AudioBufferSourceNode | null = null;
let audioContext: AudioContext | null = null;

/** Each step's recording, decoded; throws if any is missing, so the player can fall back as a whole. */
async function fetchRecordings(voice: (string | null)[], context: AudioContext): Promise<(AudioBuffer | null)[]> {
  const signal = AbortSignal.timeout(RECORDING_TIMEOUT);
  return Promise.all(voice.map(async (src) => {
    if (!src) return null;
    const response = await fetch(src, { signal });
    if (!response.ok) throw new Error(`${response.status} ${await response.text().catch(() => "")}`.trim());
    return context.decodeAudioData(await response.arrayBuffer());
  }));
}

/** One mono track as long as the script, each step's recording starting where its step starts. */
function layTrack(context: AudioContext, clips: (AudioBuffer | null)[], stepStarts: number[], length: number): AudioBuffer {
  const rate = context.sampleRate;
  const track = context.createBuffer(1, Math.max(1, Math.ceil(length * rate)), rate);
  const out = track.getChannelData(0);
  clips.forEach((clip, i) => {
    if (!clip) return;
    const at = Math.round(stepStarts[i] * rate);
    const channels = Array.from({ length: clip.numberOfChannels }, (_, c) => clip.getChannelData(c));
    for (let j = 0; j < clip.length && at + j < out.length; j++) {
      let sum = 0;
      for (const data of channels) sum += data[j];
      out[at + j] = sum / channels.length;
    }
  });
  return track;
}

function stopRecorded() {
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

/** Plays the track from the playhead. */
function startRecorded() {
  stopRecorded();
  if (!recorded || position >= duration) return;
  const { context, track } = recorded;
  void context.resume();
  recordedSource = context.createBufferSource();
  recordedSource.buffer = track;
  recordedSource.connect(context.destination);
  recordedSource.start(0, Math.min(position, track.duration));
}

/** Sound follows the playhead: whichever voice this script has starts again from it, or stops. */
function restartVoice(rewind: boolean) {
  if (recorded) {
    if (soundOn && startedAt !== null) startRecorded();
    else stopRecorded();
  } else if (soundOn) resync(rewind);
}

function setSound(on: boolean) {
  soundOn = on && (!!recorded || !!synth);
  soundButton.textContent = soundOn ? "🔊" : "🔇";
  soundButton.setAttribute("aria-label", soundOn ? "Turn sound off" : "Turn sound on");
  if (!soundOn) {
    stopRecorded();
    return stopSpeech();
  }
  if (!recorded) resync(true);
  if (startedAt === null) setPlaying(true);
  else {
    startedAt = performance.now() - position * 1000;
    restartVoice(true);
  }
}

soundButton.addEventListener("click", () => setSound(!soundOn));

function updateSoundButton() {
  soundButton.hidden = !lines.length || (!recorded && !pickVoice());
  if (soundButton.hidden && soundOn) setSound(false);
}

synth?.addEventListener("voiceschanged", updateSoundButton);

function setPlaying(playing: boolean) {
  if (playing && !ready) return;
  if (playing && position >= duration) position = 0;
  if (soundOn && !recorded) {
    if (playing) resync(true);
    else stopSpeech();
  }
  startedAt = playing ? performance.now() - position * 1000 : null;
  if (recorded) restartVoice(false);
  playButton.textContent = playing ? "❚❚" : "▶";
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
  if (playing) requestAnimationFrame(tick);
}

function showPosition() {
  seek.value = String(duration ? Math.round((position / duration) * 1000) : 0);
  const label = `${clock(position)} / ${clock(duration)}`;
  time.textContent = label;
  seek.setAttribute("aria-valuetext", label);
}

/** How far an arrow key on the seek bar moves, in seconds. Page keys move at least this far, or 10% of the video. */
const SEEK_ARROW = 5;

function seekTo(t: number) {
  if (!ready) return;
  position = Math.min(duration, Math.max(0, t));
  if (startedAt !== null) startedAt = performance.now() - position * 1000;
  restartVoice(false);
  showPosition();
  void paintAt(position);
}

function tick(now: number) {
  if (startedAt === null) return;
  // a frame's timestamp can come from just before play was pressed
  const t = voiceTime(Math.max(0, Math.min(duration, (now - startedAt) / 1000)), now);
  if (t < (now - startedAt) / 1000) startedAt = now - t * 1000;
  position = t;
  if (soundOn && !recorded) {
    // After a jump (a background tab pauses frames) several lines are due: say none of the passed ones.
    let due = -1;
    while (nextLine < lines.length && lines[nextLine].t0 <= position) due = nextLine++;
    if (due >= 0 && position - lines[due].t0 < LATE) speak(due);
  }
  showPosition();
  if (!painting) void paintAt(position);
  if (position >= duration && !(soundOn && speaking && !speaking.ended)) setPlaying(false);
  else requestAnimationFrame(tick);
}

playButton.addEventListener("click", () => setPlaying(startedAt === null));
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
document.addEventListener("keydown", (e) => {
  if (e.key === " " && e.target === document.body) {
    e.preventDefault();
    playButton.click();
  }
});

/** The recordings for `request`, or null to time the script by estimate (none sent, or one could not be had). */
async function recordings(request: LiveRequest): Promise<{ context: AudioContext; clips: (AudioBuffer | null)[] } | null> {
  if (!request.voice?.some(Boolean) || typeof AudioContext === "undefined") return null;
  // one for the page: browsers allow only a few, and a chat may replace the script many times
  const context = (audioContext ??= new AudioContext());
  try {
    return { context, clips: await fetchRecordings(request.voice, context) };
  } catch (e) {
    console.warn("drawcast: playing with the browser's voice, since a recording could not be loaded:", e);
    return null;
  }
}

async function play(request: LiveRequest) {
  const key = JSON.stringify(request);
  if (key === loaded) return;
  loaded = key;
  setPlaying(false);
  ready = false;
  stopRecorded();
  recorded = null;
  status.textContent = request.voice?.some(Boolean) ? "Loading the voice…" : "Drawing…";
  try {
    const [voice] = await Promise.all([recordings(request), drawcast.prepare(request)]);
    const narration: (StepAudio | null)[] = voice
      ? request.script.steps.map((step, i) => (voice.clips[i] ? fitStep(step.say ?? "", voice.clips[i]!.duration) : null))
      : estimateNarration(request.script).steps;
    const captions = request.script.captions !== false;
    const schedule = drawcast.load(narration.map((step) => step && (captions ? step : { ...step, captions: [] })));
    duration = schedule.duration;
    if (voice) recorded = { context: voice.context, track: layTrack(voice.context, voice.clips, schedule.stepStarts, duration) };
    lines = narration.flatMap((step, i) => (step?.captions ?? []).map((c) => ({ text: c.text, t0: schedule.stepStarts[i] + c.t0, t1: schedule.stepStarts[i] + c.t1 })));
    lang = /[\u3400-\u9fff]/.test(lines.map((l) => l.text).join("")) ? "zh-CN" : "en-US";
    updateSoundButton();
    const canvas = drawcast.canvas();
    canvas.className = "dc-canvas";
    // the stage takes the canvas's shape, so captions sit on the picture and are sized by its height, as in the video
    stage.style.aspectRatio = `${request.output.width} / ${request.output.height}`;
    stage.replaceChildren(canvas, caption);
    controls.hidden = false;
    position = 0;
    showPosition();
    ready = true;
    await paintAt(0);
    setPlaying(true);
  } catch (e) {
    loaded = null;
    stage.replaceChildren(status);
    status.textContent = `Could not draw this script: ${(e as Error)?.message ?? e}`;
  }
  reportSize();
}

/** The payload in a tool result, wherever the host put it. */
function payload(result: unknown): LiveRequest | null {
  const r = result as { _meta?: { drawcast?: LiveRequest }; drawcast?: LiveRequest } | null | undefined;
  return r?._meta?.drawcast ?? r?.drawcast ?? null;
}

// ---- ChatGPT (window.openai) ----

interface OpenAiGlobals {
  toolResponseMetadata?: { drawcast?: LiveRequest } | null;
}
const openai = () => (window as unknown as { openai?: OpenAiGlobals }).openai;

function fromOpenAi() {
  const request = openai()?.toolResponseMetadata?.drawcast;
  if (request) void play(request);
}
window.addEventListener("openai:set_globals", fromOpenAi);

// ---- MCP Apps (JSON-RPC over postMessage with the host) ----

let nextId = 1;
const pending = new Map<number, (result: unknown) => void>();

function send(message: object) {
  window.parent.postMessage({ jsonrpc: "2.0", ...message }, "*");
}

function request(method: string, params: object): Promise<unknown> {
  const id = nextId++;
  send({ id, method, params });
  return new Promise((resolve) => pending.set(id, resolve));
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const m = event.data as { jsonrpc?: string; id?: number; method?: string; params?: unknown; result?: unknown; error?: unknown };
  if (m?.jsonrpc !== "2.0") return;
  if (m.method === undefined && m.id !== undefined) {
    pending.get(m.id)?.(m.result ?? m.error);
    pending.delete(m.id);
    return;
  }
  if (m.method === "ui/notifications/tool-result") {
    const request = payload(m.params);
    if (request) void play(request);
    return;
  }
  // requests from the host get an empty answer: teardown needs no cleanup, and a ping only wants a reply
  if (m.id !== undefined && m.method) send({ id: m.id, result: {} });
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
  }).then(() => send({ method: "ui/notifications/initialized", params: {} }));
}

