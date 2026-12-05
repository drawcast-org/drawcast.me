/**
 * The page at drawcast.me/export, which saves a whiteboard as an MP4. The chat player's download button opens it in
 * a new tab with the script packed in the link's fragment (src/player/share.ts), because a chat's frame may not save
 * files. Everything happens on this device: the drawing page paints each frame with its caption, the browser's own
 * H.264 encoder takes it from the canvas, and Mediabunny puts the frames and any recorded narration in an MP4.
 *
 * Narration the browser read aloud cannot be recorded, so without recordings the video has captions and no sound.
 */
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo, getFirstEncodableAudioCodec } from "mediabunny";
import { captionCues, captionPages } from "./captions.ts";
import { drawHeading, headingBackground, scriptHeading } from "./heading.ts";
import { CAPTION_FONT, type PlayerApi } from "./main.ts";
import { estimateNarration, fitStep } from "./timing.ts";
import { unpackRequest, videoFileName, type LiveRequest } from "./share.ts";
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

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** H.264 needs even sides. */
const even = (n: number) => Math.max(2, 2 * Math.round(n / 2));

function say(text: string) {
  status.textContent = text;
}

/** The recordings laid on the script's clock, or why there are none. */
async function recordedTrack(request: LiveRequest): Promise<{ clips: (AudioBuffer | null)[]; context: OfflineAudioContext } | string> {
  if (!request.voice?.some(Boolean)) return "The chat read this whiteboard aloud with your browser's voice, which can't be recorded, so the video has captions and no sound.";
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  try {
    return { context, clips: await fetchRecordings(request.voice, context) };
  } catch (e) {
    console.warn("drawcast: saving without the recorded voice:", e);
    return "The recorded voice could not be loaded (its links expire after a few hours), so the video has captions and no sound.";
  }
}

async function render(request: LiveRequest): Promise<{ blob: Blob; name: string }> {
  const width = VIDEO_WIDTH;
  const boardHeight = even((width * request.output.height) / request.output.width);
  const title = scriptHeading(request.script);
  const headingHeight = title ? HEADING_HEIGHT * HEADING_SCALE : 0;
  const boardTop = headingHeight + BOARD_INSET;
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
  if (!hardwareAcceleration) throw new Error("this browser has no H.264 video encoder. Try the latest Chrome, Edge or Safari");

  say(request.voice?.some(Boolean) ? "Loading the drawing and the recorded voice…" : "Loading the drawing…");
  const [voice] = await Promise.all([recordedTrack(request), drawcast.prepare({ ...request, output: { width, height: boardHeight } }, title)]);
  const recorded = typeof voice === "string" ? null : voice;
  if (!recorded) {
    soundNote.textContent = voice as string;
    soundNote.hidden = false;
  }

  // timed exactly as the chat player times it
  const narration: (StepAudio | null)[] = recorded
    ? request.script.steps.map((step, i) => (recorded.clips[i] ? fitStep(step.say ?? "", recorded.clips[i]!.duration) : null))
    : estimateNarration(request.script).steps;
  const schedule = drawcast.load(narration.map((step) => step && (captions ? step : { ...step, captions: [] })));
  const frames = Math.max(1, Math.ceil(schedule.duration * FPS));

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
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
  const captionFont = `500 ${CAPTION_SIZE}px ${CAPTION_FONT}`;
  pen.font = captionFont;
  const pages = captions ? captionCues(narration, schedule.stepStarts).flatMap((cue) =>
    captionPages(cue, width - 2 * (CAPTION_PAD + CAPTION_MARGIN), (text) => pen.measureText(text).width)) : [];
  const video = new CanvasSource(frame, { codec: "avc", quality: QUALITY_HIGH, hardwareAcceleration });
  output.addVideoTrack(video, { frameRate: FPS });
  let audio: { source: AudioBufferSource; track: AudioBuffer } | null = null;
  if (recorded) {
    const codec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 1, sampleRate: SAMPLE_RATE });
    if (codec) {
      const source = new AudioBufferSource({ codec, quality: QUALITY_HIGH });
      output.addAudioTrack(source);
      audio = { source, track: layTrack(recorded.context, recorded.clips, schedule.stepStarts, schedule.duration) };
    } else {
      soundNote.textContent = "This browser can't encode sound, so the video has captions and no sound.";
      soundNote.hidden = false;
    }
  }

  try {
    await output.start();
    progress.max = frames;
    // the first frame is the cover, as players show it before the video starts, unless the script turns it off
    const cover = request.script.cover === false ? undefined : request.script.cover ?? 1;
    let shown = -1;
    for (let i = 0; i < frames; i++) {
      const time = i / FPS;
      const coverFrame = i === 0 && cover !== undefined;
      await drawcast.videoFrame(time, coverFrame ? cover : undefined, false);
      pen.drawImage(board, 0, boardTop);
      if (captions) {
        pen.fillStyle = "#fff";
        pen.fillRect(0, captionTop, width, captionHeight);
        const page = coverFrame ? undefined : pages.find(({ t0, t1 }) => t0 <= time && time < t1);
        if (page) {
          pen.font = captionFont;
          const boxWidth = pen.measureText(page.text).width + 2 * CAPTION_PAD;
          const boxHeight = CAPTION_SIZE * 1.9;
          const center = captionTop + captionHeight / 2;
          pen.fillStyle = "rgba(20,20,24,.82)";
          pen.beginPath();
          pen.roundRect((width - boxWidth) / 2, center - boxHeight / 2, boxWidth, boxHeight, CAPTION_SIZE * 0.45);
          pen.fill();
          pen.fillStyle = "#fff";
          pen.textAlign = "center";
          pen.textBaseline = "middle";
          pen.fillText(page.text, width / 2, center);
        }
      }
      await video.add(time, 1 / FPS);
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
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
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
  try {
    const { blob, name } = await render(request);
    const url = URL.createObjectURL(blob);
    save.href = url;
    save.download = name;
    preview.src = url;
    progress.hidden = true;
    done.hidden = false;
    document.title = "Video ready | Drawcast";
    say(`The video is ready: ${name}, ${(blob.size / 1e6).toFixed(1)} MB.`);
    // most browsers save it straight away; the button is there if this one asks first
    save.click();
  } catch (e) {
    progress.hidden = true;
    document.title = "Could not save the video | Drawcast";
    say(`Could not make the video: ${(e as Error)?.message ?? e}.`);
    console.error("drawcast:", e);
  }
}

// a link to another whiteboard that lands on this tab changes only the fragment, which does not load the page again
addEventListener("hashchange", () => location.reload());
void main();
