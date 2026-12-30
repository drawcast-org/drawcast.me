/**
 * The page at drawcast.me/export, which saves a whiteboard as an MP4. The chat player's download button opens it in
 * a new tab with the script packed in the link's fragment (src/player/share.ts), because a chat's frame may not save
 * files. Everything happens on this device: the drawing page paints each frame with its caption, the browser's own
 * H.264 encoder takes it from the canvas, and Mediabunny puts the frames and any recorded narration in an MP4.
 *
 * A Chinese or English whiteboard without recordings is said again by the player's own voices (speech.ts). Narration the browser's
 * voice read aloud cannot be recorded, so then the video has captions and no sound.
 */
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo, getFirstEncodableAudioCodec } from "mediabunny";
import { captionCues, captionPages } from "./captions.ts";
import { SCENE_STRIP, drawHeading, hasScenes, headingBackground, scriptHeading } from "./heading.ts";
import { CAPTION_FONT, type PlayerApi } from "./main.ts";
import { estimateNarration, fitStep } from "./timing.ts";
import { unpackRequest, videoFileName, type LiveRequest } from "./share.ts";
import { speakScript } from "./speech.ts";
import { fetchRecordings, layTrack } from "./voice.ts";
import type { StepAudio } from "../shared/types.ts";

declare const drawcast: PlayerApi;

/** As wide as a 1080p video; the height follows the canvas. */
const VIDEO_WIDTH = 1920;
// Match the chat layout at its 960px maximum width, rendered at double resolution.
const HEADING_SCALE = 2;
const HEADING_HEIGHT = 52;
const BOARD_INSET = 12 * HEADING_SCALE;
// The caption strip uses the same proportions as a 960 CSS-pixel chat board.
const CAPTION_HEIGHT = 152;
const CAPTION_SIZE = 44;
/** Under scenes the captions are larger and need no box. */
const SCENE_CAPTION_SIZE = 56;
const CAPTION_PAD = 0.8 * CAPTION_SIZE;
const CAPTION_MARGIN = 16;
const FPS = 30;
const SAMPLE_RATE = 48_000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>("status");
const progress = $<HTMLProgressElement>("progress");
const soundNote = $<HTMLParagraphElement>("sound");
const done = $<HTMLDivElement>("done");
const save = $<HTMLAnchorElement>("save");
const preview = $<HTMLVideoElement>("preview");
const cancelButton = $<HTMLButtonElement>("cancel");
const retryButton = $<HTMLButtonElement>("retry");

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** H.264 needs even sides. */
const even = (n: number) => Math.max(2, 2 * Math.round(n / 2));

function say(text: string) {
  status.textContent = text;
}

/** The recordings laid on the script's clock, or why there are none. */
function checkCancelled(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException("The export was cancelled.", "AbortError");
}

function withCancellation<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException("The export was cancelled.", "AbortError"));
  return new Promise((resolve, reject) => {
    const aborted = () => reject(new DOMException("The export was cancelled.", "AbortError"));
    signal.addEventListener("abort", aborted, { once: true });
    operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", aborted));
  });
}

async function recordedTrack(request: LiveRequest, signal: AbortSignal): Promise<{ clips: (AudioBuffer | null)[]; steps?: (StepAudio | null)[]; context: OfflineAudioContext } | string> {
  checkCancelled(signal);
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const ownVoice = async () => {
    const base = (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH ?? location.href;
    const spoken = await speakScript(request.script, context, { base, hurry: false, signal });
    checkCancelled(signal);
    return spoken && { context, ...spoken };
  };
  if (!request.voice?.some(Boolean)) {
    return await ownVoice() ?? "The chat read this whiteboard aloud with your browser's voice, which can't be recorded, so the video has captions and no sound.";
  }
  try {
    const clips = await fetchRecordings(request.voice, context, signal);
    checkCancelled(signal);
    return { context, clips };
  } catch (e) {
    if (signal.aborted) throw e;
    console.warn("drawcast: saving without the recorded voice:", e);
    return await ownVoice() ?? "The recorded voice could not be loaded (its links expire after a few hours), so the video has captions and no sound.";
  }
}

async function render(request: LiveRequest, signal: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const width = VIDEO_WIDTH;
  const boardHeight = even((width * request.output.height) / request.output.width);
  const title = scriptHeading(request.script);
  const headingHeight = title ? HEADING_HEIGHT * HEADING_SCALE : 0;
  const scenes = hasScenes(request.script);
  const boardTop = headingHeight + (scenes ? 0 : BOARD_INSET);
  const captions = request.script.captions !== false && request.script.steps.some((step) => !!step.say?.trim());
  const captionHeight = captions ? CAPTION_HEIGHT : 0;
  const captionTop = boardTop + boardHeight;
  const height = captionTop + captionHeight;
  // Chrome's own software encoder first, as in main.ts: it is the same in every Chrome, where a platform's encoder
  // (Media Foundation on Windows, most often) can stall or store colours differently
  let hardwareAcceleration: "prefer-software" | "no-preference" | null = null;
  if (typeof VideoEncoder !== "undefined") {
    for (const choice of ["prefer-software", "no-preference"] as const) {
      if (await canEncodeVideo("avc", { width, height, frameRate: FPS, hardwareAcceleration: choice })) {
        hardwareAcceleration = choice;
        break;
      }
    }
  }
  checkCancelled(signal);
  if (!hardwareAcceleration) throw new Error("this browser has no H.264 video encoder. Try the latest Chrome, Edge or Safari");

  say(request.voice?.some(Boolean) ? "Loading the drawing and the recorded voice…" : "Loading the drawing…");
  const [voice] = await Promise.all([
    withCancellation(recordedTrack(request, signal), signal),
    withCancellation(drawcast.prepare({ ...request, output: { width, height: boardHeight } }, title), signal),
  ]);
  checkCancelled(signal);
  const recorded = typeof voice === "string" ? null : voice;
  if (!recorded) {
    soundNote.textContent = voice as string;
    soundNote.hidden = false;
  }

  // timed exactly as the chat player times it
  const narration: (StepAudio | null)[] = recorded?.steps ? recorded.steps : recorded
    ? request.script.steps.map((step, i) => (recorded.clips[i] ? fitStep(step.say ?? "", recorded.clips[i]!.duration) : null))
    : estimateNarration(request.script).steps;
  const schedule = drawcast.load(narration.map((step) => step && (captions ? step : { ...step, captions: [] })));
  const frames = Math.max(1, Math.ceil(schedule.duration * FPS));

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  let video: CanvasSource | undefined;
  let audio: { source: AudioBufferSource; track: AudioBuffer } | null = null;
  let outputStarted = false;
  let outputFinalized = false;
  let cancellation: Promise<void> | undefined;
  const cancelOutput = () => {
    if (output.state === "finalized" || output.state === "canceled") return Promise.resolve();
    if (cancellation) return cancellation;
    try {
      cancellation = Promise.resolve(output.cancel());
    } catch (e) {
      cancellation = Promise.reject(e);
    }
    return cancellation;
  };
  const abortOutput = () => { void cancelOutput().catch(() => {}); };
  signal.addEventListener("abort", abortOutput, { once: true });
  if (signal.aborted) abortOutput();

  try {
    checkCancelled(signal);
    const board = drawcast.canvas();
    const frame = document.createElement("canvas");
    frame.width = width;
    frame.height = height;
    const pen = frame.getContext("2d", { alpha: false })!;
    const background = headingBackground(request.script.canvas?.background);
    pen.fillStyle = "#fff";
    pen.fillRect(0, headingHeight, width, BOARD_INSET);
    pen.fillStyle = background;
    pen.fillRect(0, headingHeight, width, BOARD_INSET);
    if (title) {
      pen.save();
      pen.scale(HEADING_SCALE, HEADING_SCALE);
      drawHeading(pen, title, background, width / HEADING_SCALE, HEADING_HEIGHT);
      pen.restore();
    }
    // after the heading, which sets its own font
    const captionSize = scenes ? SCENE_CAPTION_SIZE : CAPTION_SIZE;
    const captionFont = `${scenes ? 700 : 500} ${captionSize}px ${CAPTION_FONT}`;
    pen.font = captionFont;
    const pages = captions ? captionCues(narration, schedule.stepStarts, scenes).flatMap((cue) =>
      captionPages(cue, width - 2 * (CAPTION_PAD + CAPTION_MARGIN), (text) => pen.measureText(text).width)) : [];
    video = new CanvasSource(frame, { codec: "avc", quality: QUALITY_HIGH, hardwareAcceleration });
    output.addVideoTrack(video, { frameRate: FPS });

    if (recorded) {
      checkCancelled(signal);
      const codec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 1, sampleRate: SAMPLE_RATE });
      checkCancelled(signal);
      if (codec) {
        const track = layTrack(recorded.context, recorded.clips, schedule.stepStarts, schedule.duration);
        const source = new AudioBufferSource({ codec, quality: QUALITY_HIGH });
        audio = { source, track };
        output.addAudioTrack(source);
      } else {
        soundNote.textContent = "This browser can't encode sound, so the video has captions and no sound.";
        soundNote.hidden = false;
      }
    }

    await output.start();
    outputStarted = true;
    checkCancelled(signal);
    progress.max = frames;
    // the first frame is the cover, as players show it before the video starts, unless the script turns it off
    const cover = request.script.cover === false ? undefined : request.script.cover ?? 1;
    let shown = -1;
    for (let i = 0; i < frames; i++) {
      checkCancelled(signal);
      const time = i / FPS;
      const coverFrame = i === 0 && cover !== undefined;
      await drawcast.videoFrame(time, coverFrame ? cover : undefined, false);
      checkCancelled(signal);
      pen.drawImage(board, 0, boardTop);
      if (captions) {
        pen.fillStyle = scenes ? SCENE_STRIP : "#fff";
        pen.fillRect(0, captionTop, width, captionHeight);
        const page = coverFrame ? undefined : pages.find(({ t0, t1 }) => t0 <= time && time < t1);
        if (page) {
          pen.font = captionFont;
          const boxWidth = pen.measureText(page.text).width + 2 * CAPTION_PAD;
          const boxHeight = CAPTION_SIZE * 1.9;
          const center = captionTop + captionHeight / 2;
          if (!scenes) {
            pen.fillStyle = "rgba(20,20,24,.82)";
            pen.beginPath();
            pen.roundRect((width - boxWidth) / 2, center - boxHeight / 2, boxWidth, boxHeight, CAPTION_SIZE * 0.45);
            pen.fill();
          }
          pen.fillStyle = "#fff";
          pen.textAlign = "center";
          pen.textBaseline = "middle";
          pen.fillText(page.text, width / 2, center);
        }
      }
      await video.add(time, 1 / FPS);
      checkCancelled(signal);
      progress.value = i + 1;
      const percent = Math.floor(((i + 1) / frames) * 100);
      if (percent !== shown) {
        shown = percent;
        // in steps of ten for the status a screen reader reads; every percent in the tab's title
        if (percent % 10 === 0 || i === 0) say(`Drawing the video: ${percent}% of ${clock(schedule.duration)}.`);
        document.title = `${percent}% · Saving the video | Drawcast`;
      }
    }
    if (audio) {
      say("Adding the voice…");
      await audio.source.add(audio.track);
      checkCancelled(signal);
    }
    await output.finalize();
    outputFinalized = true;
    checkCancelled(signal);
  } catch (e) {
    throw e;
  } finally {
    signal.removeEventListener("abort", abortOutput);
    try { video?.close(); } catch { /* preserve the export's outcome */ }
    try { audio?.source.close(); } catch { /* preserve the export's outcome */ }
    if (!outputFinalized && (outputStarted || output.state === "pending")) {
      try { await cancelOutput(); } catch { /* cleanup must not replace an export error */ }
    }
  }
  checkCancelled(signal);
  return { blob: new Blob([target.buffer!], { type: "video/mp4" }), name: videoFileName(request.script.title) };
}

async function main() {
  const packed = location.hash.slice(1);
  if (!packed) {
    progress.hidden = true;
    say("There is no whiteboard to save here. Open this page with the download button under a whiteboard in your chat.");
    return;
  }
  let request: LiveRequest;
  try {
    request = await unpackRequest(packed);
  } catch (e) {
    progress.hidden = true;
    say(`This link does not hold a whiteboard: ${(e as Error)?.message ?? e}. Try the download button in your chat again.`);
    return;
  }
  const title = scriptHeading(request.script);
  if (title) $("title").textContent = title;
  const controller = new AbortController();
  let active = true;
  let objectUrl: string | undefined;
  const releaseUrl = () => {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  };
  const cancel = () => {
    if (!active || controller.signal.aborted) return;
    cancelButton.disabled = true;
    say("Cancelling the export…");
    controller.abort();
  };
  const onAbort = () => {
    if (!active) return;
    progress.hidden = true;
    cancelButton.hidden = true;
    document.title = "Export cancelled | Drawcast";
    say("Export cancelled.");
    retryButton.hidden = false;
  };
  controller.signal.addEventListener("abort", onAbort, { once: true });
  cancelButton.addEventListener("click", cancel);
  const onPageHide = (event: PageTransitionEvent) => {
    cancel();
    if (!event.persisted) releaseUrl();
  };
  addEventListener("pagehide", onPageHide);
  preview.addEventListener("emptied", releaseUrl);
  try {
    const { blob, name } = await render(request, controller.signal);
    checkCancelled(controller.signal);
    objectUrl = URL.createObjectURL(blob);
    save.href = objectUrl;
    save.download = name;
    preview.src = objectUrl;
    progress.hidden = true;
    cancelButton.hidden = true;
    done.hidden = false;
    document.title = "Video ready | Drawcast";
    say(`The video is ready: ${name}, ${(blob.size / 1e6).toFixed(1)} MB.`);
    save.click();
  } catch (e) {
    progress.hidden = true;
    cancelButton.hidden = true;
    if (controller.signal.aborted || (e as Error)?.name === "AbortError") {
      document.title = "Export cancelled | Drawcast";
      say("Export cancelled.");
      retryButton.hidden = false;
    } else {
      document.title = "Could not save the video | Drawcast";
      say(`Could not make the video: ${(e as Error)?.message ?? e}.`);
      console.error("drawcast:", e);
    }
  } finally {
    active = false;
    controller.signal.removeEventListener("abort", onAbort);
    cancelButton.removeEventListener("click", cancel);
  }
}

// a link to another whiteboard that lands on this tab changes only the fragment, which does not load the page again
addEventListener("hashchange", () => location.reload());
retryButton.addEventListener("click", () => location.reload());
void main();
