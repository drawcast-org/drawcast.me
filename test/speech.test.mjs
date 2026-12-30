import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { test } from "node:test";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { findBrowser, launchBrowser } from "./browser.ts";
import { createMcpHandler } from "../src/mcp/server.ts";
import { packRequest } from "../src/player/share.ts";
import { plainEnglish } from "../src/player/english.ts";
import { pieces, spokenLanguage } from "../src/player/speech.ts";

const site = path.join(import.meta.dirname, "..", "site", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const says = (...lines) => ({ drawcast: 1, steps: lines.map((say) => ({ say })) });

test("the player's own voices read Chinese and English, and no other language", () => {
  assert.equal(spokenLanguage(says("缓存 cache", "A cache.")), "chinese");
  assert.equal(spokenLanguage(says("A cache keeps the answer close.")), "english");
  assert.equal(spokenLanguage(says("東京へ行く")), null, "Japanese shares the characters");
  assert.equal(spokenLanguage(says("Où est la bibliothèque ?")), null);
  assert.equal(spokenLanguage(says("Привет")), null);
  assert.equal(spokenLanguage({ drawcast: 1, steps: [{}] }), null);
});

test("in a Chinese sentence, the English voice says the words the Chinese one would spell", () => {
  const read = (sentence) => pieces(sentence).map(({ language, text }) => `${language[0]}:${text}`);
  assert.deepEqual(read("把 API 请求发给 DNS，用 Python 只要 200 ms。"), ["c:把 API 请求发给 DNS，用 Python 只要 200 ms。"], "capitals, units and words it has a reading for stay");
  assert.deepEqual(read("用 React 写页面，再加一层 cache。"), ["c:用 ", "e:React,", "c: 写页面，再加一层 ", "e:cache"]);
  assert.deepEqual(read("Drawcast"), ["e:Drawcast"]);
  assert.deepEqual(read("这叫 load balancing，很常见。"), ["c:这叫 ", "e:load balancing,", "c:，很常见。"], "words side by side are said in one go");
});

test("English is written out where the voice has no reading for it", () => {
  assert.equal(plainEnglish("It takes 15 ms."), "It takes 15 milliseconds.");
  assert.equal(plainEnglish("1 GB or 2.5 GB"), "1 gigabyte or 2.5 gigabytes");
  assert.equal(plainEnglish("E = mc²"), "E equals MC squared");
  assert.equal(plainEnglish("useState calls npm"), "use State calls NPM");
  assert.equal(plainEnglish("1,250 of 21,250"), "1 thousand 250 of 21,250");
  assert.equal(plainEnglish("Dr. Smith vs. the 3H team"), "Dr. Smith vs. the 3H team");
});

/** Serves the built site; `missing` paths answer 404. */
async function serve(t, missing = () => false) {
  const asked = [];
  let handle;
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    asked.push(pathname);
    if (pathname === "/mcp") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const origin = `http://${req.headers.host}`;
      handle ??= createMcpHandler({ playerBase: `${origin}/player/` });
      const response = await handle(new Request(`${origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: Buffer.concat(chunks) }));
      return res.writeHead(response.status, { "content-type": response.headers.get("content-type") }).end(await response.text());
    }
    const file = path.join(site, ["/export", "/voice"].includes(pathname) ? `${pathname}.html` : path.normalize(pathname));
    const headers = { "access-control-allow-origin": "*" };
    if (await missing(pathname) || !file.startsWith(site)) return res.writeHead(404, headers).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { ...headers, "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404, headers).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { origin: `http://127.0.0.1:${server.address().port}`, asked };
}

function needed(t) {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge") ?? false;
  if (!existsSync(path.join(site, "player", "voice.json"))) return t.skip("requires the built site: run `npm run build:site` first") ?? false;
  return true;
}

/** What claude.ai's sandbox sent for a connector's page on 2026-12-29, apart from its rules that only force https. */
const claudePolicy = (origin) => `default-src 'none'; script-src ${origin} 'unsafe-inline' 'unsafe-eval' blob: data:; style-src ${origin} 'unsafe-inline'; ` +
  `img-src ${origin} data: blob:; connect-src ${origin} blob: data:; font-src ${origin} data:; media-src ${origin} blob: data:; worker-src blob:; ` +
  `frame-src blob: data:; base-uri 'self'; object-src 'none'; form-action 'none'`;

/** Plays `script` in a frame like the one Claude's web and mobile apps use: no origin of its own, and their policy. */
async function chat(t, browser, origin, script, { synthesis = true, waitForVoice = true } = {}) {
  const handle = createMcpHandler({ playerBase: `${origin}/player/` });
  const call = async (method, params) => {
    const response = await handle(new Request(`${origin}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }));
    const body = await response.text();
    return JSON.parse(body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: ")).slice(6)).result;
  };
  const html = (await call("resources/read", { uri: "ui://drawcast/player-chatgpt.html" })).contents[0].text;
  const { _meta: meta } = await call("tools/call", { name: "show_drawcast", arguments: { script } });
  const host = createServer((_, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": claudePolicy(origin) }).end("<!doctype html><body></body>"));
  await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
  t.after(() => host.close());
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((synthesis) => {
    if (!synthesis) delete window.speechSynthesis;
    window.utterances = [];
    if (synthesis) {
      Object.defineProperty(window, "speechSynthesis", { configurable: true, value: {
        getVoices: () => ["zh-CN", "en-US", "fr-FR"].map((lang) => ({ lang, localService: true, name: "Test voice", default: true })),
        addEventListener() {}, cancel() {}, speak(u) { window.utterances.push(u.text); setTimeout(() => u.onend?.(), 50); },
      } });
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    }
    const RealAudio = window.Audio;
    window.Audio = function (src) { return (window.track = new RealAudio(src)); };
  }, synthesis);
  await page.goto(`http://127.0.0.1:${host.address().port}/`);
  await page.evaluate((html, meta) => {
    addEventListener("message", ({ data: m, source }) => {
      if (m?.method === "ui/initialize") source.postMessage({ jsonrpc: "2.0", id: m.id, result: { hostCapabilities: {} } }, "*");
      if (m?.method === "ui/notifications/initialized") source.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: meta } }, "*");
    });
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts allow-forms");
    frame.width = 400;
    frame.height = 500;
    frame.srcdoc = html;
    document.body.append(frame);
  }, html, meta);
  const frame = await page.waitForFrame((f) => f !== page.mainFrame());
  await frame.waitForSelector(".dc-controls:not([hidden])", { timeout: 60_000 });
  if (!waitForVoice) return frame;
  await frame.waitForSelector("#drawcast[data-voice]", { timeout: 60_000 });
  if (await frame.$(".dc-start:not([hidden])")) await frame.click(".dc-start");
  return frame;
}

const box = (say, i) => ({ say, do: [{ add: { id: `b${i}`, type: "rectangle", x: 120 + i * 400, y: 240, width: 260, height: 140 } }] });

test("a slow Chinese voice leaves a readable board, transcript and silent playback", async (t) => {
  if (!needed(t)) return;
  const gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  const { origin } = await serve(t, async (name) => {
    if (name.endsWith("/voice.json")) await gate.promise;
    return false;
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const script = { drawcast: 1, steps: ["先看第一个方框。", "另一个方框在右边。现在同时看两个方框。"].map(box) };
  const frame = await chat(t, browser, origin, script, { waitForVoice: false });
  await frame.waitForSelector(".dc-transcript:not([hidden])", { timeout: 5_000 });
  assert.equal(await frame.$eval(".dc-caption", (el) => el.textContent), script.steps[0].say);
  assert.equal(await frame.$$eval(".dc-cue", (all) => all.length), 3);
  assert.ok(await frame.$eval(".dc-canvas", (canvas) => {
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    return data.some((v, i) => i % 4 === 0 && v < 160 && data[i + 3] === 255);
  }), "the first rectangle is already drawn");
  assert.equal(await frame.$eval(".dc-silent", (el) => el.textContent), "先无声播放");
  await frame.click(".dc-silent");
  await frame.waitForFunction(() => document.querySelector(".dc-cue.is-active") && +document.querySelector(".dc-seek").value > 0);
  await frame.click(".dc-play");
  await frame.click(".dc-speed");
  await frame.type(".dc-transcript-filter", "两个");
  await frame.click('.dc-cue[data-cue="s1-c1"] .dc-cue-time');
  const paused = () => frame.evaluate(() => ({
    position: document.querySelector(".dc-seek").value,
    time: document.querySelector(".dc-time").textContent,
    cue: document.querySelector(".dc-cue.is-active")?.dataset.cue,
    playing: document.querySelector(".dc-play").getAttribute("aria-label") === "Pause",
    audio: !!window.track,
    utterances: window.utterances,
  }));
  const before = await paused();
  assert.equal(before.cue, "s1-c1");
  assert.equal(before.playing, false);
  assert.equal(before.audio, false);
  assert.deepEqual(before.utterances, []);
  gate.resolve();
  await frame.waitForSelector(".dc-enable-voice:not([hidden])", { timeout: 20_000 });
  assert.deepEqual(await paused(), before, "the late voice neither starts nor retimes a paused board");
  await frame.click(".dc-enable-voice");
  assert.equal(await frame.$eval(".dc-transcript-filter", (el) => el.value), "两个");
  assert.equal((await paused()).playing, false, "turning on sound respects pause");
  const start = await frame.$eval(".dc-cue.is-active", (el) => Number(el.dataset.seek));
  assert.equal((await paused()).cue, "s1-c1");
  await frame.click(".dc-play");
  await frame.waitForFunction((start) => window.track?.currentTime > start + 0.1, {}, start);
  assert.equal(await frame.evaluate(() => window.track.playbackRate), 1.25);
  assert.deepEqual(await frame.evaluate(() => window.utterances), []);
});

test("in a chat, a Chinese whiteboard is read by the player's own voice", async (t) => {
  if (!needed(t)) return;
  const { origin } = await serve(t);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const script = { drawcast: 1, steps: ["缓存放在应用和数据库之间。第二次查询就快了。", "把请求先发给它。"].map(box) };

  await t.test("it runs under Claude's content policy, and the picture keeps to its sound", async () => {
    const frame = await chat(t, browser, origin, script);
    await frame.waitForFunction(() => window.track?.currentTime > 0.3, { timeout: 20_000 });
    const { origin: own, length, utterances, clock } = await frame.evaluate(() => ({
      origin: self.origin, length: window.track.duration, utterances: window.utterances, clock: document.querySelector(".dc-time").textContent,
    }));
    assert.equal(own, "null", "the frame has no origin of its own, as in Claude");
    assert.ok(length > 5 && length < 16, `${length} s`);
    assert.equal(clock.split(" / ")[1], `0:${String(Math.floor(length)).padStart(2, "0")}`);
    assert.deepEqual(utterances, [], "the browser's voice does not speak as well");
  });

  await t.test("it speaks where the page has no speech synthesis, with English words in it", async () => {
    const frame = await chat(t, browser, origin, { drawcast: 1, steps: ["用 React 写页面。"].map(box) }, { synthesis: false });
    await frame.waitForFunction(() => window.track?.currentTime > 0.3, { timeout: 20_000 });
  });

  await t.test("an English one is read too, and fetches nothing of the Chinese voice", async () => {
    const { origin, asked } = await serve(t);
    const frame = await chat(t, browser, origin, { drawcast: 1, steps: ["A cache keeps the answer close."].map(box) }, { synthesis: false });
    await frame.waitForFunction(() => window.track?.currentTime > 0.3, { timeout: 20_000 });
    const length = await frame.evaluate(() => window.track.duration);
    assert.ok(length > 2 && length < 7, `${length} s`);
    assert.ok(asked.some((name) => name.includes("/voice/darian-")));
    assert.ok(!asked.some((name) => /\/voice\/(mili|yomi|suqing)-/.test(name)));
  });
});

test("without the voice's files, or for a language it does not have, the browser's voice reads", async (t) => {
  if (!needed(t)) return;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const read = async (say, missing) => {
    const { origin, asked } = await serve(t, missing);
    const frame = await chat(t, browser, origin, { drawcast: 1, steps: [box(say, 0)] });
    await frame.waitForFunction(() => window.utterances.length > 0, { timeout: 20_000 });
    assert.equal(await frame.evaluate(() => window.track), undefined);
    return asked.filter((name) => name.includes("/voice"));
  };
  assert.deepEqual(await read("缓存很快。", (name) => name.endsWith(".wasm")).then((asked) => asked.length > 1), true, "it was tried");
  assert.deepEqual(await read("A cache is fast.", (name) => name.endsWith(".wasm")).then((asked) => asked.length > 1), true, "also in English");
  assert.deepEqual(await read("Où est la bibliothèque ?"), [], "nothing is fetched for French");
});

test("the page to try the voice plays what is typed, and says which voice reads it", async (t) => {
  if (!needed(t)) return;
  let gate;
  const { origin } = await serve(t, async (name) => {
    if (gate && name.endsWith("/voice.json")) await gate.promise;
    return false;
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`${origin}/voice`);
  const read = async (text, expected) => {
    await page.$eval("#text", (area, text) => { if (text) area.value = text; }, text);
    await page.click("#go");
    await page.waitForFunction((expected) => document.getElementById("which").textContent.includes(expected), { timeout: 30_000 }, expected);
    assert.ok(await page.$eval("#player", (frame) => frame.clientHeight) > 150, "the whiteboard has room");
  };
  await read("", "正在用新的中文语音");
  await page.click("#sample");
  await read("", "正在用新的中文语音");
  await read("A cache keeps the answer close.", "正在用新的英文语音");
  await read("第一行。\n第二行有一点长，要在卡片上换行才放得下，不能跑到外面去。", "正在用新的中文语音");
  gate = Promise.withResolvers();
  t.after(() => gate.resolve());
  await page.click("#go");
  const frame = await page.waitForFrame((f) => f !== page.mainFrame());
  await frame.waitForSelector(".dc-silent", { visible: true });
  await frame.click(".dc-silent");
  await page.waitForFunction(() => document.getElementById("which").textContent.includes("无声"));
  gate.resolve();
  await frame.waitForSelector(".dc-enable-voice", { visible: true });
  await frame.click(".dc-enable-voice");
  await page.waitForFunction(() => document.getElementById("which").textContent.includes("正在用新的中文语音"));
});

test("a saved video has the voices in it", async (t) => {
  if (!needed(t)) return;
  const { origin } = await serve(t);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  await (await browser.target().createCDPSession()).send("Browser.setDownloadBehavior", { behavior: "deny" });
  const page = await browser.newPage();
  await page.goto(`${origin}/export`);
  const encodes = await page.evaluate(async () => typeof VideoEncoder !== "undefined" && (await VideoEncoder.isConfigSupported({ codec: "avc1.640028", width: 1920, height: 1080 })).supported);
  if (!encodes) return t.skip("this browser has no H.264 encoder");
  const script = { drawcast: 1, title: "缓存", steps: [box("缓存很快。", 0), box("用 React 写。", 1)] };
  await page.goto(`${origin}/export#${await packRequest({ script, images: {}, math: {}, output: { width: 1280, height: 720 } })}`);
  await page.waitForFunction(() => document.getElementById("done")?.hidden === false || /Could not/.test(document.getElementById("status")?.textContent ?? ""), { timeout: 120_000 });
  const result = await page.evaluate(async () => {
    if (document.getElementById("done").hidden) return { error: document.getElementById("status").textContent };
    const bytes = new Uint8Array(await (await fetch(document.getElementById("save").href)).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    // the loudest moment, to tell a voice from silence
    const { data } = { data: (await new OfflineAudioContext(1, 1, 48_000).decodeAudioData(bytes.buffer.slice(0))).getChannelData(0) };
    return { mp4: btoa(binary), quiet: document.getElementById("sound").hidden, peak: data.reduce((most, v) => Math.max(most, Math.abs(v)), 0) };
  });
  assert.equal(result.error, undefined, result.error);
  assert.ok(result.quiet, "no note that the video is silent");
  assert.ok(result.peak > 0.05, `the loudest sample is ${result.peak}`);
  const input = new Input({ source: new BufferSource(Buffer.from(result.mp4, "base64")), formats: ALL_FORMATS });
  assert.ok(await input.getPrimaryAudioTrack(), "the voice is in the file");
});
