/**
 * Adding steps to a live stream. A step is checked against the whole stream before it is written, the way
 * `check` checks a script, so what the player reads is always a stream it can play.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { check } from "../format/check.ts";
import { requireFfmpeg } from "../render/encode.ts";
import { ScriptError } from "../render/render.ts";
import { missingRecordings, parseStream, recording, streamScript } from "./stream.ts";

export interface Pushed {
  /** the numbers (1-based) of the steps added */
  steps: number[];
  /** whether the stream's header was written */
  header: boolean;
  /** what the checker would change about the steps added */
  warnings: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * What to push: one step, a list of them, or one to a line. A header goes first, and a whole script
 * stands for its header followed by its steps.
 */
function entries(input: string): unknown[] {
  const text = input.replace(/^﻿/, "").trim();
  if (!text) throw new Error("Nothing to push. Give a step as JSON, such as {\"say\": \"...\", \"do\": [...]}.");
  let values: unknown[];
  try {
    const value = JSON.parse(text);
    values = Array.isArray(value) ? value : [value];
  } catch (error) {
    const rows = text.split(/\r?\n/).filter((row) => row.trim());
    try {
      if (rows.length < 2) throw error;
      values = rows.map((row) => JSON.parse(row));
    } catch {
      const { message } = error as Error;
      const hint = /escape/i.test(message) ? ` In JSON a backslash is written twice: "\\\\alpha", not "\\alpha".` : "";
      throw new Error(`What was given to push is not JSON: ${message}.${hint}`);
    }
  }
  if (!values.length) throw new Error("Nothing to push: the list is empty.");
  return values.flatMap((value) => {
    if (!isObject(value) || !("drawcast" in value) || !Array.isArray(value.steps)) return [value];
    const { steps, ...header } = value;
    return [header, ...steps];
  });
}

/** Messages about step `from` (1-based) and later, and about the header when it is new. */
function about(messages: string[], from: number, header: boolean): string[] {
  return messages.filter((m) => {
    const step = /^step (\d+)/.exec(m);
    if (step) return Number(step[1]) >= from;
    // a stream still being written has not drawn everything it will
    return header && !m.startsWith("script: nothing is ever drawn");
  });
}

export async function push(file: string, input: string, signal?: AbortSignal): Promise<Pushed> {
  const values = entries(input);
  const baseDir = path.dirname(path.resolve(file));
  let before = "";
  try {
    before = await readFile(file, { encoding: "utf8", signal });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const existing = parseStream(before);
  if (existing.error) throw new ScriptError({ errors: [`${existing.error} Fix ${file} there before pushing more.`], warnings: [] });

  const headers = values.map((v, i) => (isObject(v) && "drawcast" in v ? i : -1)).filter((i) => i >= 0);
  if (headers.some((i) => i > 0)) throw new ScriptError({ errors: [`A header, with "drawcast": 1, goes before the steps.`], warnings: [] });
  if (headers.length && (existing.headerLine !== null || existing.steps.length)) {
    throw new ScriptError({ errors: [`${file} has started already, and a header can only be its first line. Push steps, or delete the file to start over.`], warnings: [] });
  }
  const header = headers.length > 0;
  const lines = values.map((v) => JSON.stringify(v)).join("\n") + "\n";
  const added = before && !before.endsWith("\n") ? `\n${lines}` : lines;
  const stream = parseStream(before + added);
  const first = existing.steps.length + 1;
  const steps = Array.from({ length: stream.steps.length - existing.steps.length }, (_, i) => first + i);
  if (stream.error) throw new ScriptError({ errors: [stream.error], warnings: [] });

  // the checker wants a step, and a header can be pushed before the first one
  const report = await check(stream.steps.length ? streamScript(stream) : { ...streamScript(stream), steps: [{ duration: 1 }] }, baseDir);
  signal?.throwIfAborted();
  const errors = [...report.errors, ...missingRecordings(stream, baseDir, first - 1)];
  if (!errors.length) {
    // a recording is read now, so that one ffmpeg cannot decode is turned away before it is played
    const ffmpeg = steps.some((n) => stream.audio[n - 1]) ? requireFfmpeg() : "";
    for (const n of steps) {
      const audio = stream.audio[n - 1];
      if (!audio) continue;
      try {
        // the stream only takes a recording on a step with `say`
        await recording((stream.steps[n - 1] as { say: string }).say, path.resolve(baseDir, audio), ffmpeg, signal);
      } catch (error) {
        signal?.throwIfAborted();
        errors.push(`step ${n}: "audio" ${JSON.stringify(audio)} could not be read: ${(error as Error).message}`);
      }
    }
  }
  if (errors.length) throw new ScriptError({ errors, warnings: about(report.warnings, first, header) });

  await mkdir(baseDir, { recursive: true });
  await appendFile(file, added);
  return { steps, header, warnings: about(report.warnings, first, header) };
}
