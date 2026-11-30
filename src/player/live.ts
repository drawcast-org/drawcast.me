/**
 * The live page: plays a stream while an agent writes it. The server sends each step as it is pushed,
 * with its timing and pictures. The page starts it no sooner than it arrived and no sooner than the steps
 * before it have, and paints the timeline at the time on the clock: the board shows what the agent has
 * reported so far, drawn as it is said. A page opened partway through shows the board as it stands.
 */
import type { LiveMessage } from "../shared/live.ts";
import { DEFAULT_CANVAS, OUTPUT_SCALE, type Script } from "../shared/types.ts";
import { Assets, boardDrawer, type DrawBoard, loadFonts, paintFrame, surface, type Surface } from "./board.ts";
import { type GrowingTimeline, growingTimeline, type Timeline } from "./compile.ts";

/** A step starts this long after it arrives, so that it is drawn from its beginning. */
const LEAD = 0.3;

const $ = (id: string) => document.getElementById(id)!;

let session: string | null = null;
let script: Script = { drawcast: 1, steps: [] };
const assets = new Assets();
let stage: Surface | null = null;
let drawBoard: DrawBoard;
/** The stream so far, which grows as steps arrive; `line` is what it is now. */
let growing: GrowingTimeline;
let line: Timeline | null = null;
let problem: string | null = null;
let connected = false;
/** when the last step arrived, by `performance.now()` */
let lastArrival = 0;
let painted = 0;

/** The page's clock, in seconds of the timeline. A page that joins late moves it to the end of what it missed. */
let origin = performance.now();
const clock = () => (performance.now() - origin) / 1000;

function setup(m: LiveMessage) {
  script = { drawcast: 1, ...m.header, steps: [] };
  const canvas = { ...DEFAULT_CANVAS, ...script.canvas };
  const output = { width: Math.round(canvas.width * OUTPUT_SCALE), height: Math.round(canvas.height * OUTPUT_SCALE) };
  stage = surface(output);
  $("screen").prepend(stage.stage);
  drawBoard = boardDrawer(assets, canvas.background, output);
  // captions are kept clear of from the start, since a step still to come may speak
  growing = growingTimeline(script, assets.images, assets.formula, script.captions !== false);
  line = growing.current();
  const title = m.header.title?.trim() || m.name;
  $("title").textContent = title;
  document.title = `${title} · drawcast live`;
}

function showProblem(text: string | null) {
  problem = text;
  const box = $("problem");
  box.hidden = !text;
  box.textContent = text ?? "";
}

// ---------------------------------------------------------------- sound

/**
 * Recordings play on the page's own clock. A browser plays sound only once someone has used the page, so
 * until then the page shows a button for it; a recording whose step is under way then joins in its middle.
 */
const audio = new AudioContext();
interface Sound {
  step: number;
  buffer: AudioBuffer | null;
  played: boolean;
}
const sounds: Sound[] = [];

function fetchSound(step: number, url: string, played: boolean) {
  const sound: Sound = { step, buffer: null, played };
  sounds.push(sound);
  if (played) return;
  fetch(url)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`${res.status} ${res.statusText}`))))
    .then((data) => audio.decodeAudioData(data))
    .then((buffer) => { sound.buffer = buffer; })
    .catch((error) => {
      sound.played = true;
      console.warn(`The recording of step ${step + 1} could not be played:`, error);
    });
}

function playSounds(t: number) {
  if (audio.state !== "running" || !line) return;
  for (const sound of sounds) {
    if (sound.played || !sound.buffer) continue;
    const start = line.schedule.stepStarts[sound.step];
    if (t < start - 0.25) continue;
    sound.played = true;
    if (t >= start + sound.buffer.duration) continue;
    const node = audio.createBufferSource();
    node.buffer = sound.buffer;
    node.connect(audio.destination);
    node.start(audio.currentTime + Math.max(0, start - t), Math.max(0, t - start));
  }
}

const turnOnSound = () => void audio.resume();
$("sound").addEventListener("click", turnOnSound);
document.addEventListener("pointerdown", turnOnSound);
document.addEventListener("keydown", turnOnSound);

// ---------------------------------------------------------------- the stream

async function receive(m: LiveMessage) {
  // the stream started over: so does the page
  if (session !== null && m.session !== session) return location.reload();
  const joining = session === null;
  if (joining) {
    session = m.session;
    setup(m);
  }
  showProblem(m.problem);
  const have = script.steps.length;
  if (m.from > have) return location.reload();
  const steps = m.steps.slice(have - m.from);
  if (!steps.length) return;
  assets.addMath(m.math);
  await Promise.all([assets.addImages(m.images, steps.map((s) => s.step)), loadFonts(steps.map((s) => s.step))]);
  // steps that were over before the page opened are shown done; the rest start as they come
  const at = clock() + LEAD;
  for (const s of steps) {
    const index = script.steps.length;
    script.steps.push(s.step);
    growing.add(s.step, s.timing, joining ? 0 : at);
    if (s.sound) fetchSound(index, s.sound, joining);
  }
  line = growing.current();
  if (joining) origin = performance.now() - (line!.schedule.stepDone.at(-1) ?? 0) * 1000;
  lastArrival = performance.now();
}

let queue = Promise.resolve();
const events = new EventSource("/events");
events.onopen = () => { connected = true; };
// EventSource tries again by itself
events.onerror = () => { connected = false; };
events.onmessage = (e) => {
  connected = true;
  const m: LiveMessage = JSON.parse(e.data);
  queue = queue.then(() => receive(m)).catch((error) => showProblem(`This page could not take in the stream: ${error?.message ?? error}`));
};

// ---------------------------------------------------------------- what the page shows

function ago(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

function status(t: number): string {
  const n = script.steps.length;
  if (!connected) return "Reconnecting…";
  if (!n || !line) return "Waiting for the first update";
  const { stepStarts, stepDone } = line.schedule;
  let current = -1;
  while (current + 1 < n && stepStarts[current + 1] <= t) current++;
  const queued = n - 1 - current;
  const more = queued ? ` · ${queued} queued` : "";
  if (current >= 0 && t < stepDone[current]) return `Update ${current + 1} of ${n}${more}`;
  if (queued) return `${queued} queued`;
  return `Up to date · last update ${ago(performance.now() - lastArrival)}`;
}

const shown: Record<string, string | boolean> = {};
/** Changes the page only where it differs from what it shows. */
function show(key: string, value: string | boolean, apply: () => void) {
  if (shown[key] === value) return;
  shown[key] = value;
  apply();
}

function chrome(t: number) {
  const text = status(t);
  show("status", text, () => { $("status").textContent = text; });
  show("live", connected, () => {
    $("badge").classList.toggle("on", connected);
    $("badge").textContent = connected ? "LIVE" : "OFFLINE";
  });
  show("waiting", connected && !script.steps.length, () => { $("waiting").hidden = !(connected && !script.steps.length); });
  const mute = audio.state !== "running" && sounds.length > 0;
  show("mute", mute, () => { $("sound").hidden = !mute; });
}

async function run() {
  for (;;) {
    await new Promise(requestAnimationFrame);
    const t = clock();
    if (line && stage) {
      try {
        if (await paintFrame(stage, line.frameAt(t), drawBoard)) painted++;
      } catch (error) {
        console.error(error);
      }
    }
    playSounds(t);
    chrome(t);
  }
}
void run();

/** For tests and for a look from the console: where the page is. */
(window as any).drawcastLive = {
  state: () => {
    const t = clock();
    return {
      session,
      connected,
      steps: script.steps.length,
      clock: t,
      schedule: line?.schedule ?? null,
      elements: line ? line.frameAt(t).elements.map((el) => el.id) : [],
      caption: line?.frameAt(t).caption ?? null,
      problem,
      painted,
      audio: audio.state,
      sounds: sounds.map((s) => ({ step: s.step, ready: !!s.buffer, played: s.played })),
      status: status(t),
    };
  },
};
