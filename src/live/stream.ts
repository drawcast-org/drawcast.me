/**
 * A live stream: a script written one step at a time, while it is being watched, as JSON Lines. The first
 * line may be a header, holding the script's own properties without `steps`. Every other line is a step,
 * which may name a recording of its `say` in `audio`. Lines are only ever added, so a viewer who has seen
 * a stream so far never has to see it again.
 */
import { statSync } from "node:fs";
import path from "node:path";
import { type Audio, decodeAudio } from "../narration/audio.ts";
import { type Narration, recordedStep, SAMPLE_RATE } from "../narration/timing.ts";
import type { Step, StepAudio } from "../shared/types.ts";

/** A stream is told from a script by its name: `status.drawcast.jsonl`. */
export const isStream = (file: string) => /\.jsonl$/i.test(file);

export interface Stream {
  /** the header's properties; null when the stream has none */
  header: Record<string, unknown> | null;
  /** the header's line as written */
  headerLine: string | null;
  /** each step as written, without its `audio` */
  steps: unknown[];
  /** each step's recording as written, relative to the stream's folder */
  audio: (string | undefined)[];
  /** each step's line as written, to tell a stream that grew from one that was rewritten */
  lines: string[];
  /** what is wrong with the first line that could not be read; the stream is read up to it */
  error: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseStream(text: string): Stream {
  const out: Stream = { header: null, headerLine: null, steps: [], audio: [], lines: [], error: null };
  for (const [i, row] of text.replace(/^﻿/, "").split(/\r?\n/).entries()) {
    if (!row.trim()) continue;
    const line = `line ${i + 1}`;
    let value: unknown;
    try {
      value = JSON.parse(row);
    } catch (e) {
      const { message } = e as Error;
      const hint = /escape/i.test(message) ? ` In JSON a backslash is written twice: "\\\\alpha", not "\\alpha".` : "";
      out.error = `${line}: this is not JSON (${message}).${hint} Each step is one line of JSON.`;
      return out;
    }
    if (isObject(value) && "drawcast" in value) {
      if (out.headerLine !== null || out.steps.length) {
        out.error = `${line}: a header, with "drawcast": 1, can only be the first line of a stream.`;
        return out;
      }
      if ("steps" in value) {
        out.error = `${line}: a stream's header has no "steps". Put each step on a line of its own after it.`;
        return out;
      }
      out.header = value;
      out.headerLine = row;
      continue;
    }
    const where = `step ${out.steps.length + 1} (${line})`;
    let audio: string | undefined;
    if (isObject(value) && "audio" in value) {
      const { audio: file, ...step } = value;
      if (typeof file !== "string" || !file.trim()) {
        out.error = `${where}: "audio" must name a recording of the step's "say".`;
        return out;
      }
      if (typeof step.say !== "string") {
        out.error = `${where}: "audio" is a recording of "say", and this step has none.`;
        return out;
      }
      audio = file;
      value = step;
    }
    out.steps.push(value);
    out.audio.push(audio);
    out.lines.push(row);
  }
  return out;
}

/** The stream as a script, for the checker. */
export const streamScript = (stream: Pick<Stream, "header" | "steps">) => ({ drawcast: 1, ...stream.header, steps: stream.steps });

/** A message for each recording that is not there. Steps before `from` (0-based) are left alone. */
export function missingRecordings(stream: Stream, baseDir: string, from = 0): string[] {
  return stream.audio.flatMap((file, i) => {
    if (!file || i < from) return [];
    try {
      if (statSync(path.resolve(baseDir, file)).isFile()) return [];
    } catch {
      // reported below
    }
    return [`step ${i + 1}: "audio" names ${JSON.stringify(file)}, which is not a file beside the stream.`];
  });
}

/** A step's recording, decoded, and the timing it gives the step. */
export async function recording(say: string, file: string, ffmpeg: string, signal?: AbortSignal): Promise<{ timing: StepAudio; clip: Audio }> {
  const clip = await decodeAudio(ffmpeg, file, SAMPLE_RATE, signal);
  if (!clip.samples.length) throw new Error(`${file} holds no sound.`);
  return { timing: recordedStep(say, clip.samples.length / SAMPLE_RATE), clip };
}

/** The narration of a stream whose spoken steps each carry a recording, as `render` needs it. */
export async function streamNarration(steps: Step[], audio: (string | undefined)[], baseDir: string, ffmpeg: string, signal?: AbortSignal): Promise<Narration & { inputs: string[] }> {
  const out: Narration & { inputs: string[] } = { steps: [], clips: [], inputs: [] };
  for (const [i, step] of steps.entries()) {
    const file = audio[i];
    if (!file) {
      if (step.say?.trim()) {
        throw new Error(`Step ${i + 1} of the stream is spoken but has no "audio". Give every spoken step a recording, or render with --narration result.json (see drawcast guide narration).`);
      }
      out.steps.push(null);
      out.clips.push(null);
      continue;
    }
    const source = path.resolve(baseDir, file);
    const { timing, clip } = await recording(step.say!, source, ffmpeg, signal);
    out.steps.push(timing);
    out.clips.push(clip);
    out.inputs.push(source);
  }
  return out;
}
