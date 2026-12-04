/**
 * The page at drawcast.me/export, which saves a whiteboard as an MP4. The chat player's download button opens it in
 * a new tab with the script packed in the link's fragment (src/player/share.ts), because a chat's frame may not save
 * files. Everything happens on this device: the drawing page paints each frame with its caption, the browser's own
 * H.264 encoder takes it from the canvas, and Mediabunny puts the frames and any recorded narration in an MP4.
 *
 * Narration the browser read aloud cannot be recorded, so without recordings the video has captions and no sound.
 */
import "./main.ts";
import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo, getFirstEncodableAudioCodec } from "mediabunny";
import { estimateNarration, fitStep } from "./timing.ts";
import { unpackRequest, videoFileName, type LiveRequest } from "./share.ts";
import { fetchRecordings, layTrack } from "./voice.ts";
import type { StepAudio } from "../shared/types.ts";
import type { PlayerApi } from "./main.ts";

declare const drawcast: PlayerApi;

/** As wide as a 1080p video; the height follows the canvas. */
const VIDEO_WIDTH = 1920;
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
  const height = even((width * request.output.height) / request.output.width);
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
  const [voice] = await Promise.all([recordedTrack(request), drawcast.prepare({ ...request, output: { width, height } })]);
  const recorded = typeof voice === "string" ? null : voice;
  if (!recorded) {
    soundNote.textContent = voice as string;
    soundNote.hidden = false;
  }

  // timed exactly as the chat player times it
  const narration: (StepAudio | null)[] = recorded
    ? request.script.steps.map((step, i) => (recorded.clips[i] ? fitStep(step.say ?? "", recorded.clips[i]!.duration) : null))
    : estimateNarration(request.script).steps;
  const captions = request.script.captions !== false;
  const schedule = drawcast.load(narration.map((step) => step && (captions ? step : { ...step, captions: [] })));
  const frames = Math.max(1, Math.ceil(schedule.duration * FPS));

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
  const video = new CanvasSource(drawcast.canvas(), { codec: "avc", quality: QUALITY_HIGH, hardwareAcceleration });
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
      await drawcast.videoFrame(i / FPS, i === 0 ? cover : undefined);
      await video.add(i / FPS, 1 / FPS);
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
  if (request.script.title) $("title").textContent = request.script.title;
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
