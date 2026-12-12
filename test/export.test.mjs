import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { test } from "node:test";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { findBrowser, launchBrowser } from "./browser.ts";
import { createMcpHandler } from "../src/mcp/server.ts";
import { packRequest, unpackRequest, videoFileName } from "../src/player/share.ts";

const root = path.join(import.meta.dirname, "..");
const site = path.join(root, "site", "public");

test("a script travels to the export page in the link's fragment and back unchanged", async () => {
  const request = {
    script: { drawcast: 1, title: "如何 work", steps: [{ say: "Hello — 你好.", do: [{ add: { id: "a", type: "rectangle", x: 0, y: 0, width: 10, height: 10 } }] }] },
    images: {}, math: {}, output: { width: 1280, height: 720 }, voice: ["https://drawcast.me/audio?u=x"],
  };
  const packed = await packRequest(request);
  assert.match(packed, /^[A-Za-z0-9_-]+$/, "only characters a fragment keeps as they are");
  assert.deepEqual(await unpackRequest(packed), request);
  await assert.rejects(unpackRequest("not-a-script"));
  await assert.rejects(unpackRequest(await packRequest({ hello: 1 })), /does not hold a whiteboard script/);
});

test("the video's file name comes from the script's title", () => {
  assert.equal(videoFileName("How DNS works"), "How DNS works.mp4");
  assert.equal(videoFileName("二分查找"), "二分查找.mp4");
  assert.equal(videoFileName('A/B: "why?"'), "A B why.mp4");
  assert.equal(videoFileName("..hidden"), "hidden.mp4");
  assert.equal(videoFileName(undefined), "drawcast.mp4");
  assert.equal(videoFileName(" / "), "drawcast.mp4");
  assert.equal(videoFileName("x".repeat(200)).length, 84);
});

/** A second of a 440 Hz tone as a 16-bit mono WAV. */
function tone(seconds, rate = 22050) {
  const samples = Math.round(seconds * rate);
  const data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0); data.writeUInt32LE(36 + samples * 2, 4); data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
  data.write("data", 36); data.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  return data;
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

test("the export page saves a whiteboard as an MP4 with its recorded voice", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  if (!existsSync(path.join(site, "player", "export.js"))) return t.skip("requires the built site: run `npm run build:site` first");
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/voice.wav") return res.writeHead(200, { "content-type": "audio/wav" }).end(tone(1.5));
    const file = path.join(site, url.pathname === "/export" ? "export.html" : path.normalize(url.pathname));
    if (!file.startsWith(site)) return res.writeHead(404).end();
    try {
      res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;

  const browser = await launchBrowser();
  t.after(() => browser.close());
  // the page saves the file as soon as it is made; nothing is to land in this computer's downloads
  await (await browser.target().createCDPSession()).send("Browser.setDownloadBehavior", { behavior: "deny" });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    const revoked = new Set();
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (url) => { revoked.add(url); revoke(url); };
    Object.defineProperty(window, "__revokedBlobUrls", { value: revoked });
  });
  await page.goto(`${origin}/export`);
  const encodes = await page.evaluate(async () => typeof VideoEncoder !== "undefined" && (await VideoEncoder.isConfigSupported({ codec: "avc1.640028", width: 1920, height: 1080 })).supported);
  if (!encodes) return t.skip("this browser has no H.264 encoder");

  const script = {
    drawcast: 1,
    title: "Two boxes",
    steps: [
      { say: "A box.", do: [{ add: { id: "a", type: "rectangle", x: 200, y: 200, width: 300, height: 200, label: "A", color: "blue" } }] },
      { say: "Another box.", do: [{ add: { id: "b", type: "rectangle", x: 800, y: 200, width: 300, height: 200, label: "B", color: "teal" } }] },
    ],
  };
  const request = { script, images: {}, math: {}, output: { width: 1280, height: 720 }, voice: [`${origin}/voice.wav`, `${origin}/voice.wav`] };
  await browser.defaultBrowserContext().overridePermissions(origin, ["clipboard-read", "clipboard-sanitized-write"]);
  await page.goto(`${origin}/export#${await packRequest(request)}`);
  await page.waitForSelector(".dc-share:not([hidden]):enabled", { timeout: 5000 });
  await page.click(".dc-share");
  await page.waitForFunction(() => document.querySelector(".dc-share-status")?.textContent.startsWith("Copied"), { timeout: 5000 });
  const watch = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  assert.equal(watch.origin + watch.pathname, `${origin}/watch`);
  assert.deepEqual(await unpackRequest(watch.hash.slice(1)), { script, images: {}, math: {}, output: request.output });
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new DOMException("Blocked", "NotAllowedError"); };
  });
  await page.click(".dc-share");
  await page.waitForSelector('.dc-share:enabled[title="Could not copy link"]');
  assert.equal(await page.$eval(".dc-share-feedback", (el) => el.hidden), true);
  assert.equal(await page.$(".dc-share-feedback a, .dc-share-feedback input"), null);
  await page.waitForFunction(() => {
    const done = document.getElementById("done");
    return !!done && !done.hidden;
  }, { timeout: 120_000 });
  const blobUrl = await page.evaluate(() => ({ save: document.getElementById("save").href, preview: document.getElementById("preview").src }));
  assert.equal(blobUrl.save, blobUrl.preview, "the preview and download share the retained video URL");
  assert.match(blobUrl.save, /^blob:/);
  const log = [];
  page.on("console", (message) => log.push(`${message.type()}: ${message.text()}`));
  page.on("pageerror", (error) => log.push(`page error: ${error.message}`));
  try {
    // the new fragment reloads the page (its hashchange listener), and a check that lands before the reloaded page has
    // its elements must wait on rather than throw, which would stop the waiting until the timeout
    await page.waitForFunction(() => {
      const done = document.getElementById("done");
      return (!!done && !done.hidden) || /Could not/.test(document.getElementById("status")?.textContent ?? "");
    }, { timeout: 120_000 });
  } catch (error) {
    // say where it got stuck: loading, drawing, or adding the voice
    const where = await page.evaluate(() => `${document.getElementById("status").textContent} (frame ${document.getElementById("progress").value} of ${document.getElementById("progress").max})`).catch(() => "unknown");
    throw new Error(`${error.message}; the page said: ${where}\n${log.join("\n")}`);
  }
  const result = await page.evaluate(async () => {
    const save = document.getElementById("save");
    if (document.getElementById("done").hidden) return { error: document.getElementById("status").textContent };
    const bytes = new Uint8Array(await (await fetch(save.href)).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { name: save.download, mp4: btoa(binary), sound: document.getElementById("sound").hidden };
  });
  assert.equal(result.error, undefined, result.error);
  assert.equal(result.name, "Two boxes.mp4");
  assert.ok(result.sound, "no note that the video is silent");

  const input = new Input({ source: new BufferSource(Buffer.from(result.mp4, "base64")), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const audio = await input.getPrimaryAudioTrack();
  assert.equal(video.codec, "avc");
  assert.deepEqual([video.displayWidth, video.displayHeight], [1920, 1360], "128 pixels for the title and inset above the 1080 px drawing, and the 152 px caption row below it");
  const [titlePixels, captionPixels] = await page.evaluate(async () => {
    const preview = document.querySelector("video");
    if (preview.readyState < 2) await new Promise((resolve) => preview.addEventListener("loadeddata", resolve, { once: true }));
    const canvas = document.createElement("canvas");
    canvas.width = preview.videoWidth;
    canvas.height = preview.videoHeight;
    const pen = canvas.getContext("2d");
    const seek = async (time) => {
      if (preview.currentTime === time) return;
      const seeked = new Promise((resolve) => preview.addEventListener("seeked", resolve, { once: true }));
      preview.currentTime = time;
      await seeked;
    };
    // dark pixels in the title, above the drawing
    const titleInk = () => {
      const pixels = pen.getImageData(720, 0, 480, 104).data;
      let ink = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] < 80 && pixels[i + 1] < 80 && pixels[i + 2] < 80) ink++;
      }
      return ink;
    };
    // the caption box in the strip below the drawing
    const captionInk = () => pen.getImageData(860, 1208, 200, 152).data.filter((component, i) => i % 4 === 0 && component < 100).length;
    const inkAt = async (time) => {
      await seek(time);
      pen.drawImage(preview, 0, 0);
      return [titleInk(), captionInk()];
    };
    // seek away first: before any seek, the first frame may not be decoded yet and reads as black
    const speaking = await inkAt(0.9);
    const later = await inkAt(preview.duration / 2);
    const cover = await inkAt(0);
    return [[cover[0], later[0]], [cover[1], speaking[1]]];
  });
  assert.ok(titlePixels.every((count) => count > 100), "the title is visible in the cover and a later video frame");
  assert.deepEqual(captionPixels[0], 0, "the silent cover has an empty caption strip");
  assert.ok(captionPixels[1] > 100, "a spoken cue is visible in the separate strip");
  assert.ok(audio, "the recorded voice is in the file");
  assert.ok(["aac", "opus"].includes(audio.codec), audio.codec);
  const duration = await input.computeDuration();
  // two recordings of 1.5 s and the pauses around them
  assert.ok(duration > 3 && duration < 6, `${duration} s`);
  assert.ok(Math.abs((await video.computeDuration()) - (await audio.computeDuration())) < 0.1, "the voice lasts as long as the picture");

  const plain = { ...request, voice: undefined, script: { ...script, title: "  ", captions: false } };
  const blankPage = await browser.newPage();
  await blankPage.goto(`${origin}/export#${await packRequest(plain)}`);
  await blankPage.waitForFunction(() => {
    const preview = document.querySelector("video");
    return preview.videoHeight > 0 || /Could not/.test(document.getElementById("status").textContent);
  }, { timeout: 120_000 });
  assert.equal(await blankPage.$eval("video", (preview) => preview.videoHeight), 1104, "without a title or captions only the top inset adds to the original height");

  const bfcache = await page.evaluate(async () => {
    const preview = document.getElementById("preview");
    const save = document.getElementById("save");
    const url = preview.src;
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    const retained = !window.__revokedBlobUrls.has(url) && await fetch(url).then((response) => response.ok, () => false);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return { retained, preview: preview.src, download: save.href, url };
  });
  assert.equal(bfcache.retained, true, "a preview URL remains usable while the page is in BFCache");
  assert.equal(bfcache.preview, bfcache.url, "the preview keeps its Blob URL after BFCache restoration");
  assert.equal(bfcache.download, bfcache.url, "the download link keeps its Blob URL after BFCache restoration");
});

test("an MCP export link renders the titled board and can be cancelled without a download", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  if (!existsSync(path.join(site, "player", "export.js"))) return t.skip("requires the built site: run `npm run build:site` first");
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const file = path.join(site, url.pathname === "/export" ? "export.html" : path.normalize(url.pathname));
    if (!file.startsWith(site)) return res.writeHead(404).end();
    try { res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const script = {
    drawcast: 1,
    title: "Silent square",
    steps: [{ duration: 4, do: [{ add: { id: "square", type: "rectangle", x: 120, y: 120, width: 140, height: 140 } }] }],
  };
  const handle = createMcpHandler({ playerBase: `${origin}/player/` });
  const response = await handle(new Request(`${origin}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: "show_drawcast", arguments: { script, output: "link" } },
    }),
  }));
  assert.equal(response.status, 200);
  const body = await response.text();
  const { result } = JSON.parse(body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: "))?.slice(6));
  await page.goto(result.structuredContent.exportUrl);
  await page.waitForFunction(() => document.getElementById("title")?.textContent === "Silent square");
  await page.waitForFunction(() => Number(document.getElementById("progress")?.value) > 0);
  assert.match(await page.$eval("#status", (node) => node.textContent), /Drawing the video: \d+%/);
  await page.click("#cancel");
  await page.waitForFunction(() => /Export cancelled/.test(document.getElementById("status")?.textContent ?? ""), { timeout: 10_000 });
  assert.equal(await page.$eval("#status", (node) => node.textContent), "Export cancelled.");
  assert.equal(await page.$eval("#done", (node) => node.hidden), true, "cancelled export does not expose a video");
  assert.equal(await page.$eval("#retry", (node) => node.hidden), false, "the page offers a fresh export");
});

test("an export setup failure is handled after Output creation without an unhandled rejection", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  if (!existsSync(path.join(site, "player", "export.js"))) return t.skip("requires the built site: run `npm run build:site` first");
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const file = path.join(site, url.pathname === "/export" ? "export.html" : path.normalize(url.pathname));
    if (!file.startsWith(site)) return res.writeHead(404).end();
    try { res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(await readFile(file)); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.evaluateOnNewDocument(() => {
    window.__unhandledRejections = [];
    addEventListener("unhandledrejection", (event) => window.__unhandledRejections.push(String(event.reason)));
    let api;
    Object.defineProperty(window, "drawcast", {
      configurable: true,
      get: () => api,
      set(value) {
        api = value;
        api.canvas = () => { throw new Error("injected canvas setup failure"); };
      },
    });
  });
  await page.goto(`${origin}/export`);
  const script = { drawcast: 1, steps: [{ say: "Wait.", do: [{ add: { id: "a", type: "rectangle", x: 10, y: 10, width: 10, height: 10 } }] }] };
  await page.goto(`${origin}/export#${await packRequest({ script, images: {}, math: {}, output: { width: 1280, height: 720 } })}`);
  await page.waitForFunction(() => document.getElementById("status")?.textContent.includes("injected canvas setup failure"), { timeout: 30_000 });
  assert.equal(await page.$eval("#done", (node) => node.hidden), true, "setup failure does not expose a video");
  assert.deepEqual(pageErrors, [], "setup failure is reported through the export status, not as a page error");
  assert.deepEqual(await page.evaluate(() => window.__unhandledRejections), [], "cleanup leaves no unhandled promise rejection");
});
