/**
 * Plays a live stream in a browser. The server reads the stream file whenever it changes, checks the steps
 * added to it, makes them ready to draw (their timing, images and formulas), and sends them to every page
 * that is watching over Server-Sent Events. A stream that was rewritten rather than added to starts a new
 * session, and the pages watching it start again.
 */
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { check } from "../format/check.ts";
import { expand, type ResolvedGeometry } from "../format/expand.ts";
import { decodeAudio, pcm16 } from "../narration/audio.ts";
import { estimateStep, SAMPLE_RATE } from "../narration/timing.ts";
import { requireFfmpeg } from "../render/encode.ts";
import { playerFile } from "../render/player.ts";
import { drawingAssets } from "../render/render.ts";
import type { LiveMessage, LiveStep } from "../shared/live.ts";
import type { Formula, Script } from "../shared/types.ts";
import { missingRecordings, parseStream, recording, type Stream, streamScript } from "./stream.ts";

/** How often the stream file is looked at, in milliseconds. */
const POLL = 200;
/** A comment sent this often keeps idle connections from being closed along the way. */
const HEARTBEAT = 15_000;
export const DEFAULT_PORT = 4747;

export interface LiveOptions {
  /** the port to listen on; when it is taken, any free one. 0 for any free port. */
  port?: number;
  signal?: AbortSignal;
  log: (line: string) => void;
}

interface Session {
  id: string;
  headerLine: string | null;
  header: LiveMessage["header"];
  /** the lines of the steps sent so far, as written */
  lines: string[];
  steps: LiveStep[];
  /** each sent step's recording, resolved */
  recordings: (string | null)[];
  images: Record<string, string>;
  math: Record<string, Formula>;
  problem: string | null;
}

/** A mono 16-bit WAV, which every browser plays. */
function wav(samples: Float32Array, rate: number): Buffer {
  const data = pcm16(samples);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

const short = (text: string, length = 72) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

/** The number of the first step (1-based) that a message is about, or 0 for the stream as a whole. */
const stepOf = (message: string) => Number(/^step (\d+)/.exec(message)?.[1] ?? 0);

export async function serveLive(file: string, o: LiveOptions): Promise<{ url: string; done: Promise<void> }> {
  const { log, signal } = o;
  signal?.throwIfAborted();
  if (!(await playerFile("/live.html"))) throw new Error("The live page is not built. Run npm run build.");
  const baseDir = path.dirname(path.resolve(file));
  const name = path.basename(file);
  const clients = new Set<ServerResponse>();
  let ffmpeg: string | undefined;

  const fresh = (headerLine: string | null, header: Record<string, unknown> | null): Session => ({
    id: randomUUID(),
    headerLine,
    header: { title: header?.title as string | undefined, canvas: header?.canvas as Script["canvas"], captions: header?.captions as boolean | undefined },
    lines: [],
    steps: [],
    recordings: [],
    images: {},
    math: {},
    problem: null,
  });
  let session = fresh(null, null);

  const message = (from: number, steps: LiveStep[], images: Record<string, string>, math: Record<string, Formula>): LiveMessage =>
    ({ session: session.id, name, header: session.header, from, steps, images, math, problem: session.problem });
  const send = (res: ServerResponse, m: LiveMessage) => res.write(`data: ${JSON.stringify(m)}\n\n`);
  const broadcast = (m: LiveMessage) => { for (const res of clients) send(res, m); };
  /** Everything so far, for a page that has just come. */
  const everything = () => message(0, session.steps, session.images, session.math);

  const setProblem = (problem: string | null) => {
    if (problem === session.problem) return false;
    session.problem = problem;
    log(problem ? `waiting: ${problem}` : "the stream goes on");
    return true;
  };

  /** Takes in what was added to the stream. Steps are sent once they check out, in order. */
  async function update(text: string | null) {
    // a line still being written waits for its end
    const stream: Stream = parseStream(text === null ? "" : text.slice(0, text.lastIndexOf("\n") + 1));
    const grown = stream.headerLine === session.headerLine && session.lines.every((line, i) => stream.lines[i] === line);
    if (!grown) {
      const before = session;
      session = fresh(stream.headerLine, stream.header);
      if (before.lines.length) log(text === null ? "the stream is gone; waiting for it to start again" : "the stream was rewritten; starting over");
      broadcast(everything());
    }
    const sent = session.lines.length;
    const problems: string[] = stream.error ? [stream.error] : [];
    let playable = stream.steps.length;
    let geometry: ResolvedGeometry = new WeakMap();
    if (playable > sent) {
      const report = await check(streamScript(stream), baseDir, geometry);
      const errors = [...report.errors, ...missingRecordings(stream, baseDir, sent)];
      if (errors.length) {
        // a step is played only after every one before it; the first that cannot be holds the rest back
        const first = Math.min(...errors.map(stepOf));
        playable = Math.max(0, first - 1);
        problems.unshift(...errors.filter((e) => stepOf(e) === first));
        if (playable > sent) {
          geometry = new WeakMap();
          await check(streamScript({ header: stream.header, steps: stream.steps.slice(0, playable) }), baseDir, geometry);
        }
      }
    }
    const added: LiveStep[] = [];
    const recordings: (string | null)[] = [];
    let images: Record<string, string> = {};
    let math: Record<string, Formula> = {};
    if (playable > sent) {
      const script = expand(streamScript({ header: stream.header, steps: stream.steps.slice(0, playable) }) as Script, geometry);
      for (let i = sent; i < playable; i++) {
        const step = script.steps[i];
        const audio = stream.audio[i] && path.resolve(baseDir, stream.audio[i]!);
        let timing = estimateStep(step.say);
        if (audio) {
          try {
            timing = (await recording(step.say!, audio, (ffmpeg ??= requireFfmpeg()), signal)).timing;
          } catch (error) {
            signal?.throwIfAborted();
            problems.unshift(`step ${i + 1}: "audio" ${JSON.stringify(stream.audio[i])} could not be read: ${(error as Error).message}`);
            break;
          }
        }
        added.push({ step, timing, sound: audio ? `/sound/${session.id}/${i}` : null });
        recordings.push(audio || null);
      }
      if (added.length) ({ images, math } = await drawingAssets(added.map((s) => s.step), baseDir, signal));
    }
    const changed = setProblem(problems.length ? problems.join("\n") : null);
    if (!added.length) {
      if (changed) broadcast(message(sent, [], {}, {}));
      return;
    }
    session.lines.push(...stream.lines.slice(sent, sent + added.length));
    session.steps.push(...added);
    session.recordings.push(...recordings);
    Object.assign(session.images, images);
    Object.assign(session.math, math);
    for (const [k, { step }] of added.entries()) log(`step ${sent + k + 1}${step.say ? `: ${short(step.say)}` : ""}`);
    broadcast(message(sent, added, images, math));
  }

  /** Looks at the stream file until the server is stopped, and takes in each change. */
  async function watch() {
    let seen = "";
    while (!signal?.aborted) {
      try {
        const info = await stat(file).catch((e) => (e.code === "ENOENT" ? null : Promise.reject(e)));
        const key = info ? `${info.mtimeMs}:${info.size}` : "none";
        if (key !== seen) {
          seen = key;
          await update(info ? await readFile(file, "utf8") : null);
        }
      } catch (error) {
        if (signal?.aborted) break;
        setProblem(`the stream could not be read: ${(error as Error).message}`);
        broadcast(message(session.steps.length, [], {}, {}));
      }
      await delay(POLL, undefined, { signal }).catch(() => {});
    }
  }

  async function serveSound(res: ServerResponse, id: string, index: number) {
    const audio = id === session.id ? session.recordings[index] : null;
    if (!audio) return res.writeHead(404).end();
    try {
      const clip = await decodeAudio((ffmpeg ??= requireFfmpeg()), audio, SAMPLE_RATE, signal);
      res.writeHead(200, { "content-type": "audio/wav", "cache-control": "no-store" }).end(wav(clip.samples, SAMPLE_RATE));
    } catch (error) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }).end((error as Error).message);
    }
  }

  let port = 0;
  async function handle(req: IncomingMessage, res: ServerResponse) {
    // Only this computer's own pages may read the stream: a site elsewhere could otherwise reach it
    // through a name it points at this computer.
    const host = req.headers.host ?? "";
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host)) return res.writeHead(403).end();
    if (req.method !== "GET") return res.writeHead(405).end();
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === "/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      clients.add(res);
      req.on("close", () => clients.delete(res));
      send(res, everything());
      return;
    }
    const sound = /^\/sound\/([\w-]+)\/(\d+)$/.exec(pathname);
    if (sound) return serveSound(res, sound[1], Number(sound[2]));
    const found = await playerFile(pathname, "live.html");
    if (!found) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": found.type, "cache-control": "no-store" }).end(found.body);
  }

  const server: Server = createServer((req, res) => void handle(req, res).catch(() => res.destroy()));
  const listen = (p: number) => new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(p, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const wanted = o.port ?? DEFAULT_PORT;
  try {
    await listen(wanted);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || wanted === 0 || o.port !== undefined) throw error;
    await listen(0);
  }
  port = (server.address() as AddressInfo).port;

  const heartbeat = setInterval(() => { for (const res of clients) res.write(": \n\n"); }, HEARTBEAT);
  const done = watch().finally(async () => {
    clearInterval(heartbeat);
    for (const res of clients) res.end();
    clients.clear();
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    // a browser keeps its connections open in case it asks again
    server.closeAllConnections();
    await closed;
  });
  return { url: `http://127.0.0.1:${port}/`, done };
}
