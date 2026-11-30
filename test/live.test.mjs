import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { push } from "../src/live/push.ts";
import { serveLive } from "../src/live/server.ts";
import { parseStream } from "../src/live/stream.ts";
import { recordedStep, SENTENCE_GAP } from "../src/narration/timing.ts";
import { findBrowser, launchBrowser } from "../src/render/browser.ts";
import { findFfmpeg } from "../src/render/encode.ts";
import { loadScript } from "../src/render/render.ts";

const root = path.join(import.meta.dirname, "..");
const cli = path.join(root, "src/cli.ts");
const built = existsSync(path.join(root, "dist/player/live.html"));

function folder(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "drawcast-live-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A second of a tone, as a mono 16-bit WAV. */
function tone(file, seconds = 1, sampleRate = 16000) {
  const samples = Math.round(seconds * sampleRate);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin(i / 6) * 0.6 * 32767), i * 2);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(data.length, 40);
  writeFileSync(file, Buffer.concat([header, data]));
}

const box = (id, x, label = id, extra = {}) => ({ id, type: "rectangle", x, y: 100, width: 200, height: 80, label, ...extra });
const say = (text, add) => ({ say: text, do: add ? [{ add }] : undefined });

test("a stream is an optional header followed by one step to a line", () => {
  const text = '﻿{"drawcast":1,"title":"Work"}\n\n{"say":"Hello there, world.","audio":"a.wav"}\r\n{"duration":1}\n';
  const stream = parseStream(text);
  assert.equal(stream.error, null);
  assert.deepEqual(stream.header, { drawcast: 1, title: "Work" });
  assert.deepEqual(stream.steps, [{ say: "Hello there, world." }, { duration: 1 }]);
  assert.deepEqual(stream.audio, ["a.wav", undefined]);
  assert.deepEqual(stream.lines, ['{"say":"Hello there, world.","audio":"a.wav"}', '{"duration":1}']);
  assert.deepEqual(parseStream('{"duration":1}\n').header, null);

  for (const [bad, error] of [
    ['{"duration":1}\n{"say": oops}\n', /line 2: this is not JSON/],
    ['{"duration":1}\n{"drawcast":1}\n', /line 2: a header.*first line/],
    ['{"drawcast":1,"steps":[]}\n', /line 1: a stream's header has no "steps"/],
    ['{"duration":1,"audio":"a.wav"}\n', /step 1 \(line 1\): "audio" is a recording of "say"/],
    ['{"say":"Hi there you.","audio":""}\n', /step 1 \(line 1\): "audio" must name/],
  ]) {
    const stream = parseStream(bad);
    assert.match(stream.error, error);
    // the stream is read up to the line that cannot be
    assert.equal(stream.steps.length, bad.startsWith('{"duration":1}\n') ? 1 : 0);
  }
});

test("one recording of a step is shared by its sentences, in proportion to their length", () => {
  const timing = recordedStep("The handler reads the token. Then it compares the expiry with the clock on the server.", 6);
  assert.equal(timing.duration, 6);
  const [first, second] = timing.captions;
  assert.equal(first.t0, 0);
  assert.equal(first.t1, second.t0);
  assert.ok(first.t1 > 0.5 && first.t1 < 2.5, `the short sentence ends at ${first.t1}`);
  assert.ok(Math.abs(second.t1 - (6 + SENTENCE_GAP)) < 1e-9);
  assert.deepEqual(timing.tokens.map((w) => w.token).slice(4, 6), ["token", "then"]);
  assert.equal(timing.tokens[5].t, first.t1);
});

test("push checks each step against the whole stream and writes only what checks out", async (t) => {
  const dir = folder(t);
  const file = path.join(dir, "nested", "status.drawcast.jsonl");
  assert.deepEqual(await push(file, '{"drawcast":1,"title":"Fixing the login bug"}'), { steps: [], header: true, warnings: [] });
  assert.deepEqual((await push(file, JSON.stringify(say("Reading the handler.", box("read", 40))))).steps, [1]);
  const before = readFileSync(file, "utf8");

  await assert.rejects(push(file, JSON.stringify({ do: [{ add: { id: "edge", type: "arrow", from: "read", to: "nowhere" } }] })), (error) => {
    assert.deepEqual(error.report.errors, ['step 2, action 1 (add "edge"): to refers to "nowhere", which is not on the canvas at this point (never added, or already removed).']);
    return true;
  });
  await assert.rejects(push(file, '{"drawcast":1}'), (error) => (assert.match(error.report.errors[0], /has started already/), true));
  await assert.rejects(push(file, '[{"duration":1},{"drawcast":1}]'), (error) => (assert.match(error.report.errors[0], /goes before the steps/), true));
  await assert.rejects(push(file, '{"say": "unfinished'), /not JSON/);
  await assert.rejects(push(file, "[]"), /Nothing to push/);
  await assert.rejects(push(file, JSON.stringify({ say: "Recorded.", audio: "missing.wav" })), (error) => {
    assert.match(error.report.errors.join("\n"), /step 2: "audio" names "missing.wav", which is not a file/);
    return true;
  });
  assert.equal(readFileSync(file, "utf8"), before);

  // a warning is about the step pushed, not the ones before it
  const overlapping = await push(file, JSON.stringify(say("Found it.", box("bug", 140))));
  assert.deepEqual(overlapping.steps, [2]);
  assert.equal(overlapping.warnings.length, 1);
  assert.match(overlapping.warnings[0], /^step 2, action 1 \(add "bug"\): partly overlaps "read"/);
  // several steps: a list, or one to a line
  assert.deepEqual((await push(file, `${JSON.stringify(say("Three."))}\n${JSON.stringify(say("Four."))}`)).steps, [3, 4]);
  assert.deepEqual((await push(file, JSON.stringify([{ duration: 1 }, { duration: 1 }]))).steps, [5, 6]);
  assert.equal(readFileSync(file, "utf8").split("\n").length, 8);

  // a file that lost its last line break gets it back before the next line
  const other = path.join(dir, "other.drawcast.jsonl");
  writeFileSync(other, '{"duration":1}');
  await push(other, '{"duration":2}');
  assert.equal(readFileSync(other, "utf8"), '{"duration":1}\n{"duration":2}\n');
  // a whole script starts a stream: its header, then its steps
  const started = path.join(dir, "started.drawcast.jsonl");
  assert.deepEqual(await push(started, JSON.stringify({ drawcast: 1, title: "Plan", steps: [{ duration: 1 }] })), { steps: [1], header: true, warnings: [] });
  assert.equal(readFileSync(started, "utf8"), '{"drawcast":1,"title":"Plan"}\n{"duration":1}\n');
});

test("check, snapshot and render read a stream as the script it has become", async (t) => {
  const dir = folder(t);
  const file = path.join(dir, "status.drawcast.jsonl");
  writeFileSync(file, `${JSON.stringify({ drawcast: 1, captions: false })}\n${JSON.stringify(say("Reading.", box("read", 40)))}\n`);
  const loaded = await loadScript(file);
  assert.equal(loaded.script.steps.length, 1);
  assert.equal(loaded.script.captions, false);
  assert.equal(loaded.recordings, undefined);
  writeFileSync(file, `${JSON.stringify({ say: "Recorded.", audio: "gone.wav" })}\n`);
  await assert.rejects(loadScript(file), (error) => (assert.match(error.report.errors[0], /step 1: "audio" names "gone.wav"/), true));
  writeFileSync(file, '{"duration":1}\nnot json\n');
  await assert.rejects(loadScript(file), (error) => (assert.match(error.report.errors[0], /^line 2: this is not JSON/), true));
});

test("the example stream has no errors or warnings", async () => {
  const { report, script } = await loadScript(path.join(root, "examples/status.drawcast.jsonl"));
  assert.deepEqual(report, { errors: [], warnings: [] });
  assert.equal(script.title, "Fixing the login timeout");
});

test("the live commands say how they are used", (t) => {
  const dir = folder(t);
  const run = (args, input) => spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8", input });
  for (const [args, error] of [
    [["live"], /Usage: drawcast live play/],
    [["live", "watch", "s.drawcast.jsonl"], /Usage: drawcast live play/],
    [["live", "play", "s.drawcast.json"], /A live stream is a \.jsonl file/],
    [["live", "push", "s.drawcast.jsonl", "{}", "extra"], /Unexpected argument/],
    [["live", "push", "s.drawcast.jsonl", "--port", "1"], /--port does not apply/],
    [["live", "play", "s.drawcast.jsonl", "--port", "99999"], /--port must be a port number/],
  ]) {
    const result = run(args);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, error);
  }
  const pushed = run(["live", "push", "s.drawcast.jsonl"], JSON.stringify(say("From standard input.")));
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.equal(pushed.stdout, "Pushed step 1 to s.drawcast.jsonl.\n");
  writeFileSync(path.join(dir, "step.json"), JSON.stringify(say("From a file.")));
  assert.equal(run(["live", "push", "s.drawcast.jsonl", "step.json"]).stdout, "Pushed step 2 to s.drawcast.jsonl.\n");
  const refused = run(["live", "push", "s.drawcast.jsonl", '{"do":[{"remove":"ghost"}]}']);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /step 3, action 1 \(remove "ghost"\)/);
  assert.match(refused.stderr, /Nothing was pushed\. Run "drawcast guide live"/);
});

test("steps that come later start later, and leave every frame before them as it was", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  const { outputFiles } = await build({
    absWorkingDir: root, entryPoints: ["src/player/compile.ts"], outfile: "timeline.js",
    bundle: true, format: "iife", globalName: "player", write: false, minify: true,
    define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
    loader: { ".woff2": "empty" },
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles.find((f) => f.path.endsWith(".js")).text });
  const steps = [
    { do: [{ add: box("a", 0) }, { update: { id: "a", dx: 300 } }] },
    { do: [{ add: box("b", 0) }, { pulse: "a" }, { camera: { fit: "all" } }] },
    { do: [{ add: box("c", 600) }, { remove: "b" }] },
  ];
  const result = await page.evaluate((steps) => {
    const line = player.growingTimeline({ drawcast: 1, steps: [] }, new Map(), () => undefined, true);
    line.add(steps[0], null, 0);
    line.add(steps[1], null, 10);
    const two = line.current();
    const times = Array.from({ length: 80 }, (_, i) => i * 0.5);
    // every element as Excalidraw draws it, down to the seed of its strokes
    const frames = times.map((t) => JSON.stringify(two.frameAt(t)));
    const named = (frame) => frame.elements.filter((el) => !el.containerId).map((el) => el.id);
    const before = named(two.frameAt(9.9));
    line.add(steps[2], null, 30);
    const three = line.current();
    return {
      starts: three.schedule.stepStarts,
      firstDiffers: times.find((t, i) => JSON.stringify(three.frameAt(t)) !== frames[i]),
      before,
      after: named(three.frameAt(40)),
    };
  }, steps);
  assert.deepEqual(result.starts, [0.5, 10, 30]);
  assert.equal(result.firstDiffers, 30);
  assert.deepEqual(result.before, ["a"]);
  assert.deepEqual(result.after, ["a", "c"]);
});

/** A GET to the live server with any Host header, which a browser would not let a page choose. */
const get = (url, host) => new Promise((resolve, reject) => {
  const req = request(url, { headers: { host } }, (res) => {
    res.resume();
    resolve(res.statusCode);
  });
  req.on("error", reject);
  req.end();
});

test("the live page plays a stream as it is written", { timeout: 90_000 }, async (t) => {
  const ffmpeg = findFfmpeg();
  if (!built || !findBrowser() || !ffmpeg) return t.skip("requires the built player, a browser and ffmpeg");
  const dir = folder(t);
  const file = path.join(dir, "status.drawcast.jsonl");
  // long enough to catch the step under way on a slow machine
  tone(path.join(dir, "voice.wav"), 4);
  await push(file, JSON.stringify({ drawcast: 1, title: "Fixing the login bug" }));
  await push(file, JSON.stringify(say("Reading the handler first.", box("read", 40))));

  const controller = new AbortController();
  const lines = [];
  const { url, done } = await serveLive(file, { port: 0, signal: controller.signal, log: (line) => lines.push(line) });
  t.after(async () => { controller.abort(); await done; });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const state = () => page.evaluate(() => drawcastLive.state());
  const until = (condition, timeout = 15_000) => page.waitForFunction(condition, { timeout });

  await page.goto(url);
  await until("drawcastLive.state().painted > 0");
  // a page that opens partway through shows the board as it stands
  let s = await state();
  assert.equal(s.steps, 1);
  assert.ok(s.clock >= s.schedule.stepDone[0] - 1e-6, JSON.stringify(s));
  assert.ok(s.elements.includes("read"));
  assert.equal(await page.$eval("#title", (el) => el.textContent), "Fixing the login bug");
  assert.match(s.status, /Up to date/);

  // a step pushed while the page watches starts once it arrives, and is drawn as it is said
  const pushedAt = (await state()).clock;
  await push(file, JSON.stringify({ say: "The token expiry is wrong.", audio: "voice.wav", do: [{ at: "token expiry", add: box("bug", 400, "Token expiry", { color: "red" }) }] }));
  await until("drawcastLive.state().steps === 2");
  s = await state();
  assert.ok(s.schedule.stepStarts[1] >= pushedAt, JSON.stringify(s.schedule));
  // the step lasts as long as its recording
  assert.ok(Math.abs(s.schedule.stepDone[1] - s.schedule.stepStarts[1] - 4) < 0.05, JSON.stringify(s.schedule));
  await until(`drawcastLive.state().elements.includes("bug")`);
  assert.match((await state()).status, /Update 2 of 2/);
  // sound waits for someone to use the page, then joins the step under way
  assert.equal(await page.$eval("#sound", (el) => el.hidden), false);
  await page.click("#sound");
  await until(`drawcastLive.state().audio === "running" && drawcastLive.state().sounds[0].played`);
  assert.equal(await page.$eval("#sound", (el) => el.hidden), true);
  await until("/Up to date/.test(drawcastLive.state().status)");

  // a line the player cannot use holds the stream there, and says why
  writeFileSync(file, readFileSync(file, "utf8") + JSON.stringify({ do: [{ remove: "ghost" }] }) + "\n" + JSON.stringify(say("Later.")) + "\n");
  await until("drawcastLive.state().problem !== null");
  s = await state();
  assert.match(s.problem, /^step 3, action 1 \(remove "ghost"\)/);
  assert.equal(s.steps, 2);
  assert.equal(await page.$eval("#problem", (el) => el.hidden), false);

  // a stream written over from the start starts the page over
  const session = s.session;
  const reloaded = page.waitForNavigation({ timeout: 15_000 });
  writeFileSync(file, JSON.stringify(say("A new start.", box("fresh", 40))) + "\n");
  await reloaded;
  await until("window.drawcastLive?.state().steps === 1 && drawcastLive.state().painted > 0");
  s = await state();
  assert.notEqual(s.session, session);
  assert.equal(s.problem, null);
  assert.ok(s.elements.includes("fresh") && !s.elements.includes("read"), JSON.stringify(s.elements));
  assert.deepEqual(errors, []);
  assert.deepEqual(lines.filter((line) => /^step/.test(line)).slice(0, 2), ["step 1: Reading the handler first.", "step 2: The token expiry is wrong."]);
  assert.ok(lines.includes("the stream was rewritten; starting over"), lines.join("\n"));

  // the page's own server answers only pages that name it
  const { host } = new URL(url);
  assert.equal(await get(`${url}events`, "attacker.example"), 403);
  assert.equal(await get(url, host), 200);
});

test("a stream with recordings renders to an MP4 without a narration result", { timeout: 90_000 }, async (t) => {
  const ffmpeg = findFfmpeg();
  const built = path.join(root, "dist/cli.js");
  if (!existsSync(built) || !findBrowser() || !ffmpeg) return t.skip("requires the built CLI, a browser and ffmpeg");
  const dir = folder(t);
  tone(path.join(dir, "one.wav"), 1);
  tone(path.join(dir, "two.wav"), 1);
  const file = path.join(dir, "status.drawcast.jsonl");
  await push(file, JSON.stringify({ say: "First.", audio: "one.wav" }));
  await push(file, JSON.stringify({ duration: 1 }));
  await push(file, JSON.stringify({ say: "Second.", audio: "two.wav" }));
  const run = (...args) => execFileSync(process.execPath, [built, ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  run("render", "status.drawcast.jsonl", "--width", "256", "--fps", "8");
  const pcm = execFileSync(ffmpeg, ["-v", "error", "-i", path.join(dir, "status.mp4"), "-map", "0:a:0", "-f", "s16le", "-"]);
  const peak = (seconds) => {
    let value = 0;
    for (let i = Math.round(seconds * 48000), end = i + 480; i < end; i++) value = Math.max(value, Math.abs(pcm.readInt16LE(i * 2)));
    return value;
  };
  // lead-in, the first recording, a silent step, then the second recording
  assert.ok(peak(0.2) < 10);
  assert.ok(peak(1.0) > 1000);
  assert.ok(peak(2.0) < 10);
  assert.ok(peak(3.4) > 1000);
  assert.match(run("snapshot", "status.drawcast.jsonl", "--at", "1", "--width", "256"), /timing from the stream's recordings/);
  // a spoken step without a recording needs a narration result, as a script does
  await push(file, JSON.stringify({ say: "Unrecorded." }));
  assert.throws(() => run("render", "status.drawcast.jsonl", "--width", "256", "--fps", "8"), /Step 4 of the stream is spoken but has no "audio"/);
});
