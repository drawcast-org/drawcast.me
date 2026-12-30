import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { test } from "node:test";
import { findBrowser, launchBrowser } from "./browser.ts";
import { speech } from "./voice.ts";
import { createMcpHandler } from "../src/mcp/server.ts";
import { SENTENCE_GAP, stepAudio, wordTokens } from "../src/player/timing.ts";

const root = path.join(import.meta.dirname, "..");
const site = path.join(root, "site", "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

test("words are said when the voice says they are", () => {
  // as the voice reported this sentence
  const sentence = "用 React 写页面，再加一层 cache。";
  const words = [[0, 1, 0.02], [2, 7, 0.17], [8, 9, 0.65], [9, 10, 0.97], [10, 11, 1.13], [12, 13, 1.37], [13, 14, 1.61], [14, 16, 1.85], [17, 22, 2.17]];
  const timed = Object.fromEntries(wordTokens(sentence, words, 2.8).map(({ token, t }) => [token, t]));
  assert.equal(timed.react, 0.17);
  assert.equal(timed.写, 0.65);
  assert.equal(timed.一, 1.85);
  assert.ok(Math.abs(timed.层 - 2.01) < 1e-9, "the second character of a word comes halfway to the next word");
  assert.equal(timed.cache, 2.17);
});

test("word times survive emoji, words the voice leaves out, and curly quotes", () => {
  // an emoji is one code point to the voice and two units to JavaScript
  assert.deepEqual(wordTokens("缓存 😀 很快", [[0, 2, 0], [5, 7, 1]], 2).map(({ t }) => t), [0, 0.5, 1, 1.5]);
  const gap = wordTokens("One two three", [[0, 3, 0.1], [8, 13, 0.9]], 1.5);
  assert.deepEqual(gap.map(({ t }) => t), [0.1, 0.9, 0.9], "a word it does not report goes with the next one");
  assert.deepEqual(wordTokens("It isn’t so", [[0, 2, 0], [3, 8, 0.2], [9, 11, 0.6]], 1).map(({ token, t }) => [token, t]), [["it", 0], ["isn't", 0.2], ["so", 0.6]]);
  const all = wordTokens("a b c", [[0, 1, 0.5], [2, 3, 0.4], [4, 5, 9]], 1).map(({ t }) => t);
  assert.deepEqual(all, [0.5, 0.5, 1], "never backwards, and never after the end");
});

test("a cue in another language is accepted, and is on its word", async () => {
  const { preparePreview } = await import("../src/mcp/prepare.ts");
  for (const [say, at] of [["캐시는 답을 가까이에 둡니다.", "가까이에"], ["Le cache garde la réponse tout près.", "réponse"], ["キャッシュは答えを置く。", "答え"]]) {
    const { report, request } = await preparePreview({ drawcast: 1, steps: [{ say, do: [{ at, add: { id: "a", type: "rectangle", x: 400, y: 250, width: 300, height: 160 } }] }] });
    assert.deepEqual(report.errors, [], say);
    assert.ok(request);
  }
});

test("the sentences of a step follow each other with the silence the voice leaves", () => {
  const step = stepAudio([{ sentence: "One two.", seconds: 1, words: [[0, 3, 0], [4, 7, 0.5]] }, { sentence: "Three.", seconds: 0.5, words: [[0, 5, 0.1]] }]);
  assert.equal(step.duration, 1.5 + SENTENCE_GAP);
  assert.deepEqual(step.tokens.map(({ t }) => t), [0, 0.5, 1 + SENTENCE_GAP + 0.1]);
  const gap = /^GAP = ([\d.]+)$/m.exec(readFileSync(path.join(root, "site", "api", "speech.py"), "utf8"));
  assert.equal(Number(gap[1]), SENTENCE_GAP, "the voice and the player agree on it");
});

test("the site routes /speech to the voice and fetches its model when it is built", () => {
  const config = JSON.parse(readFileSync(path.join(root, "site", "vercel.json"), "utf8"));
  assert.ok(config.rewrites.some((r) => r.source === "/speech" && r.destination === "/api/speech"));
  assert.match(config.buildCommand, /fetch-voice\.mjs/);
});

/** Serves the built site with the stand-in voice. */
async function serve(t) {
  let handle;
  const asked = [];
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = { "access-control-allow-origin": "*" };
    if (pathname === "/speech") {
      asked.push({ method: req.method, origin: req.headers.origin, ...JSON.parse(Buffer.concat(chunks)) });
      return res.writeHead(200, headers).end(speech(Buffer.concat(chunks).toString()));
    }
    if (pathname === "/mcp") {
      const origin = `http://${req.headers.host}`;
      handle ??= createMcpHandler({ playerBase: `${origin}/player/` });
      const response = await handle(new Request(`${origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: Buffer.concat(chunks) }));
      return res.writeHead(response.status, { "content-type": response.headers.get("content-type") }).end(await response.text());
    }
    const file = path.join(site, pathname === "/voice" ? "voice.html" : path.normalize(pathname));
    if (!file.startsWith(site)) return res.writeHead(404, headers).end();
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
  if (!existsSync(path.join(site, "player", "live.js"))) return t.skip("requires the built site: run `npm run build:site` first") ?? false;
  return true;
}

/** What claude.ai's sandbox sent for a connector's page on 2026-12-29, apart from its rules that only force https. */
const claudePolicy = (origin) => `default-src 'none'; script-src ${origin} 'unsafe-inline' 'unsafe-eval' blob: data:; style-src ${origin} 'unsafe-inline'; ` +
  `img-src ${origin} data: blob:; connect-src ${origin} blob: data:; font-src ${origin} data:; media-src ${origin} blob: data:; worker-src blob:; ` +
  `frame-src blob: data:; base-uri 'self'; object-src 'none'; form-action 'none'`;

test("under Claude's content policy, in a frame without an origin, the whiteboard is said", async (t) => {
  if (!needed(t)) return;
  const { origin, asked } = await serve(t);
  const browser = await launchBrowser();
  t.after(() => browser.close());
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
  const page = await browser.newPage();
  const html = (await call("resources/read", { uri: "ui://drawcast/player.html" })).contents[0].text;
  const box = (say, i) => ({ say, do: [{ add: { id: `b${i}`, type: "rectangle", x: 120 + i * 400, y: 240, width: 260, height: 140 } }] });
  const { _meta: meta } = await call("tools/call", { name: "show_drawcast", arguments: { script: { drawcast: 1, steps: ["缓存放在应用和数据库之间。第二次查询就快了。", "把请求先发给它。"].map(box) } } });
  const host = createServer((_, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": claudePolicy(origin) }).end("<!doctype html><body></body>"));
  await new Promise((resolve) => host.listen(0, "127.0.0.1", resolve));
  t.after(() => host.close());
  await page.evaluateOnNewDocument(() => {
    const RealAudio = window.Audio;
    window.Audio = function (src) { return (window.track = new RealAudio(src)); };
  });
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
  await frame.waitForSelector("#drawcast[data-voice=speech]", { timeout: 60_000 });
  if (await frame.$(".dc-start:not([hidden])")) await frame.click(".dc-start");
  await frame.waitForFunction(() => window.track?.currentTime > 0.3, { timeout: 20_000 });
  const { own, length, clock } = await frame.evaluate(() => ({ own: self.origin, length: window.track.duration, clock: document.querySelector(".dc-time").textContent }));
  assert.equal(own, "null", "the frame has no origin of its own, as in Claude");
  assert.equal(clock.split(" / ")[1], `0:${String(Math.floor(length)).padStart(2, "0")}`, "the picture keeps to its sound");
  // no other method first: a simple request needs no permission from the server
  assert.deepEqual(asked.map((r) => [r.method, r.origin]), [["POST", "null"], ["POST", "null"]]);
  assert.ok(asked.every((r) => r.sample.startsWith("缓存放在")), "every step tells the language of the whole script");
});

test("the page to try the voice plays what is typed", async (t) => {
  if (!needed(t)) return;
  const { origin } = await serve(t);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.goto(`${origin}/voice`);
  for (const text of ["", "第一行。\n第二行有一点长，要在卡片上换行才放得下，不能跑到外面去。"]) {
    await page.$eval("#text", (area, text) => { if (text) area.value = text; }, text);
    await page.click("#go");
    await page.waitForFunction(() => document.getElementById("which").textContent.includes("正在朗读"), { timeout: 30_000 });
    assert.ok(await page.$eval("#player", (frame) => frame.clientHeight) > 150, "the whiteboard has room");
  }
});
