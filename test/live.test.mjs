import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { findBrowser, launchBrowser } from "./browser.ts";
import { answerSpeech } from "./voice.ts";
import { createMcpHandler } from "../src/mcp/server.ts";
import { unpackRequest } from "../src/player/share.ts";

/** A stand-in for the drawing page: it times captions as the real one does, and draws nothing. */
const DRAWING_STUB = `
const caption = (steps, starts, t) => {
  for (const [i, step] of steps.entries()) for (const c of step?.captions ?? []) if (t >= starts[i] + c.t0 && t < starts[i] + c.t1) return c.text;
  return null;
};
let steps = [], starts = [];
window.covers = 0;
window.drawcast = {
  prepare: async () => {},
  load(narration) {
    steps = narration;
    let at = 0.5;
    starts = narration.map((s) => { const start = at; at += (s?.duration ?? 0) + 0.35; return start; });
    return { stepStarts: starts, stepEnds: [], stepDone: [], duration: at };
  },
  canvas: () => document.createElement("canvas"),
  show: async (t) => caption(steps, starts, t),
  videoFrame: async () => { window.covers++; },
};
`;

test("the chat player", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  const root = path.join(import.meta.dirname, "..");
  const { outputFiles } = await build({
    absWorkingDir: root, entryPoints: ["src/player/live.ts"], outfile: "live.js",
    bundle: true, format: "iife", write: false,
    plugins: [{
      name: "drawing-stub",
      setup(b) {
        b.onResolve({ filter: /^\.\/main\.ts$/ }, () => ({ path: "drawing-stub", namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: DRAWING_STUB, loader: "js" }));
      },
    }],
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const script = { drawcast: 1, steps: [{ say: "Alpha beta gamma delta. Epsilon zeta eta theta." }, { say: "Iota kappa." }] };
  const payload = { script, images: {}, math: {}, output: { width: 1280, height: 720 } };

  const handle = createMcpHandler({ playerBase: "https://drawcast.example/player/" });
  const response = await handle(new Request("https://drawcast.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "ui://drawcast/player-chatgpt.html" } }),
  }));
  const answer = await response.text();
  const resource = JSON.parse(answer.startsWith("{") ? answer : answer.split("\n").find((line) => line.startsWith("data: ")).slice(6));
  const html = resource.result.contents[0].text.replace(/<script type="module"[^>]*><\/script>/, "");

  /** Loads the script in a page whose browser does or does not let it make sound before a click. */
  async function open({ soundAllowed = true, mode = "ok", request = payload, width = 700 } = {}) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 740 });
    await page.setContent(html);
    const voice = await answerSpeech(page, mode);
    // page.evaluate counts as a click, so the frame's activation is stood in for too, as a chat's fresh frame has it
    await page.evaluate((allowed) => {
      Object.defineProperty(AudioContext.prototype, "state", { configurable: true, get: () => (allowed ? "running" : "suspended") });
      Object.defineProperty(navigator, "userActivation", { configurable: true, value: { hasBeenActive: false } });
      const RealAudio = window.Audio;
      window.Audio = function (src) { return (window.track = new RealAudio(src)); };
    }, soundAllowed);
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate((request) => {
      window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: { drawcast: request } } }, "*");
    }, request);
    return { page, voice };
  }
  const settled = (page) => page.waitForSelector("#drawcast[data-voice]");
  const label = (page) => page.$eval(".dc-play", (el) => el.getAttribute("aria-label"));
  const speaking = (page) => page.waitForFunction(() => window.track?.currentTime > 0.1 && !window.track.paused, { timeout: 10_000 });

  await t.test("where the browser allows sound, the video starts by itself with the voice, and has no mute", async () => {
    const { page, voice } = await open();
    try {
      await speaking(page);
      assert.equal(await page.$eval("#drawcast", (el) => el.dataset.voice), "speech");
      assert.equal(await page.$eval(".dc-start", (el) => el.hidden), true, "no start button shows");
      assert.equal(await page.$(".dc-sound"), null);
      assert.deepEqual(voice.asked.map((lines) => lines.length).sort(), [1, 2], "one request for each step, with its sentences");
      // 10 words of 0.3 s, the pause between two sentences, and those around the steps
      const length = await page.evaluate(() => window.track.duration);
      assert.ok(Math.abs(length - (3 + 0.28 + 0.5 + 0.7)) < 0.1, `${length} s`);
      assert.equal(await page.$$eval(".dc-chapters span", (bars) => bars.length), 2, "the bar has a part for each step");
    } finally {
      await page.close();
    }
  });

  await t.test("where the browser needs a click first, the video waits for one on its cover", async () => {
    const { page } = await open({ soundAllowed: false });
    try {
      await settled(page);
      await page.waitForSelector(".dc-start:not([hidden]):not(.is-preparing)");
      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.equal(await label(page), "Play", "it has not started muted");
      assert.ok(await page.evaluate(() => window.track.paused && window.covers > 0));
      await page.click(".dc-start");
      await speaking(page);
      assert.equal(await page.$eval(".dc-start", (el) => el.hidden), true);
    } finally {
      await page.close();
    }
  });

  await t.test("the cover shows while the voice is made, and a press then starts the video once it is there", async () => {
    const { page, voice } = await open({ soundAllowed: false, mode: "wait" });
    try {
      await page.waitForSelector(".dc-start.is-preparing:not([hidden])");
      assert.ok(await page.evaluate(() => window.covers > 0), "the drawing is there before the voice");
      const height = await page.$eval(".dc-card", (el) => el.offsetHeight);
      await page.click(".dc-start");
      assert.match(await page.$eval(".dc-start-label", (el) => el.textContent), /Starting/);
      voice.mode = "ok";
      await speaking(page);
      assert.equal(await page.$eval(".dc-card", (el) => el.offsetHeight), height, "the chat does not jump");
    } finally {
      await page.close();
    }
  });

  await t.test("without a voice the video plays with captions, says so, and can try again", async () => {
    const { page, voice } = await open({ mode: "refuse" });
    try {
      await settled(page);
      assert.equal(await page.$eval("#drawcast", (el) => el.dataset.voice), "none");
      assert.match(await page.$eval(".dc-note", (el) => el.textContent), /captions only/);
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent.startsWith("Alpha"));
      assert.equal(await page.evaluate(() => window.track), undefined);
      voice.mode = "ok";
      await page.click(".dc-note button");
      await speaking(page);
      assert.equal(await page.$eval(".dc-note", (el) => el.hidden), true);
    } finally {
      await page.close();
    }
  });

  await t.test("a script that says nothing asks for no voice", async () => {
    const { page, voice } = await open({ request: { ...payload, script: { drawcast: 1, steps: [{ duration: 2 }] } } });
    try {
      await settled(page);
      assert.deepEqual(voice.asked, []);
      assert.equal(await page.$eval(".dc-note", (el) => el.hidden), true);
    } finally {
      await page.close();
    }
  });

  await t.test("it has the chat's theme, also when the chat changes it", async () => {
    const { page } = await open({ soundAllowed: false });
    try {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      const card = () => page.$eval(".dc-card", (el) => getComputedStyle(el).backgroundColor);
      const byDevice = await card();
      const tell = (theme) => page.evaluate((theme) => window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme } }, "*"), theme);
      await tell("light");
      await page.waitForSelector("#drawcast[data-theme=light]");
      assert.equal(await card(), "rgb(255, 255, 255)");
      await tell("dark");
      await page.waitForSelector("#drawcast[data-theme=dark]");
      assert.equal(await card(), byDevice);
      assert.notEqual(byDevice, "rgb(255, 255, 255)");
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "normal");
    } finally {
      await page.close();
    }
  });

  await t.test("a press on the picture pauses and plays", async () => {
    const { page } = await open();
    try {
      await speaking(page);
      await page.click(".dc-stage");
      assert.equal(await label(page), "Play");
      await page.click(".dc-stage");
      assert.equal(await label(page), "Pause");
    } finally {
      await page.close();
    }
  });

  await t.test("a caption shows while the voice says its sentence", async () => {
    const { page } = await open();
    try {
      await settled(page);
      // the second sentence begins after 0.5 s, four words and the pause between sentences
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent.startsWith("Epsilon"), { polling: 10 });
      const at = await page.evaluate(() => window.track.currentTime);
      assert.ok(Math.abs(at - 1.98) < 0.25, `it showed at ${at} s`);
    } finally {
      await page.close();
    }
  });

  await t.test("caption pages follow the player's width without moving the controls", async () => {
    const say = "When a request arrives while the server is busy, it waits until a worker is free.";
    const { page } = await open({ soundAllowed: false, width: 320, request: { ...payload, script: { drawcast: 1, steps: [{ say, pause: 2 }] } } });
    try {
      await settled(page);
      const seekTo = (value) => page.$eval(".dc-seek", (slider, value) => {
        slider.value = value;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }, value);
      await seekTo("210");
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent?.startsWith("When"));
      const first = await page.$eval(".dc-caption", (caption) => caption.textContent);
      assert.ok(say.startsWith(first) && first.length < say.length);
      const controlTop = await page.$eval(".dc-controls", (controls) => controls.getBoundingClientRect().top);
      await seekTo("880");
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent?.endsWith("free."));
      assert.equal(await page.$eval(".dc-controls", (controls) => controls.getBoundingClientRect().top), controlTop);
      await seekTo("1000");
      await page.waitForSelector(".dc-caption[hidden]");
      assert.equal(await page.$eval(".dc-controls", (controls) => controls.getBoundingClientRect().top), controlTop);

      await seekTo("210");
      await page.setViewport({ width: 950, height: 740 });
      await page.waitForFunction((say) => document.querySelector(".dc-caption").textContent === say, {}, say);
    } finally {
      await page.close();
    }
  });

  await t.test("the download button asks the host to open the export page with the script in the link", async () => {
    const page = await browser.newPage();
    try {
      // the page is the chat: it answers the player in its frame as an MCP Apps host that can open links
      await page.setContent("<!doctype html><iframe></iframe>");
      const silent = { ...payload, script: { drawcast: 1, steps: [{ duration: 2 }] } };
      await page.evaluate((payload) => {
        window.opened = [];
        const frame = document.querySelector("iframe").contentWindow;
        addEventListener("message", ({ data: m }) => {
          if (m?.jsonrpc !== "2.0") return;
          const reply = (result) => frame.postMessage({ jsonrpc: "2.0", id: m.id, result }, "*");
          if (m.method === "ui/initialize") reply({ protocolVersion: "2026-01-26", hostCapabilities: { openLinks: {} } });
          if (m.method === "ui/notifications/initialized") frame.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: { drawcast: payload } } }, "*");
          if (m.method === "ui/open-link") { window.opened.push(m.params.url); reply({}); }
        });
      }, silent);
      const frame = page.frames().find((f) => f !== page.mainFrame());
      await frame.evaluate(() => {
        document.body.innerHTML = "<div id=drawcast></div>";
        window.EXCALIDRAW_ASSET_PATH = "https://drawcast.example/player/";
      });
      await frame.addScriptTag({ content: outputFiles[0].text });
      await frame.waitForSelector(".dc-controls:not([hidden])");
      await frame.$eval(".dc-download", (button) => button.click());
      const [link] = await page.waitForFunction(() => window.opened.length && window.opened, { timeout: 10000 }).then((h) => h.jsonValue());
      const url = new URL(link);
      assert.equal(`${url.origin}${url.pathname}`, "https://drawcast.example/export");
      assert.deepEqual(await unpackRequest(url.hash.slice(1)), silent);
      assert.equal(await frame.$eval(".dc-note", (el) => el.hidden), true, "no error shows");
    } finally {
      await page.close();
    }
  });
});
