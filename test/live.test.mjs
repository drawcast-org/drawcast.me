import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { findBrowser, launchBrowser } from "./browser.ts";
import { createMcpHandler } from "../src/mcp/server.ts";
import { unpackRequest } from "../src/player/share.ts";

/** A stand-in for the drawing page: it times captions as the real one does, and draws nothing. */
const DRAWING_STUB = `
const caption = (steps, starts, t) => {
  for (const [i, step] of steps.entries()) for (const c of step?.captions ?? []) if (t >= starts[i] + c.t0 && t < starts[i] + c.t1) return c.text;
  return null;
};
let steps = [], starts = [];
window.drawcast = {
  prepare: async () => {},
  load(narration) {
    steps = narration;
    let at = 0.5;
    starts = narration.map((s) => { const start = at; at += (s?.duration ?? 0) + 0.35; return start; });
    return { stepStarts: starts, stepEnds: [], stepDone: [], duration: at };
  },
  canvas: () => document.createElement("canvas"),
  videoFrame: async (t, step) => { window.coverStep = step; },
  show: async (t) => caption(steps, starts, t),
};
`;

/** A speech synthesis that says one utterance at a time, `slowness` times slower than its length suggests. */
function installVoice(slowness) {
  window.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
  const voice = { lang: "en-US", localService: true, name: "Test voice", default: true };
  const log = (window.voiceLog = []);
  const queue = [];
  let busy = false;
  let timer;
  const next = () => {
    const utterance = queue.shift();
    if (!utterance || busy) return;
    busy = true;
    log.push({ event: "start", text: utterance.text, at: performance.now() });
    timer = setTimeout(() => {
      busy = false;
      log.push({ event: "end", text: utterance.text, at: performance.now() });
      utterance.onend?.();
      next();
    }, utterance.text.length * 40 * slowness);
  };
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      getVoices: () => [voice],
      addEventListener() {},
      speak(utterance) { queue.push(utterance); next(); },
      cancel() { clearTimeout(timer); queue.length = 0; busy = false; log.push({ event: "cancel", at: performance.now() }); },
    },
  });
}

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
  const script = { drawcast: 1, steps: [{ say: "Alpha beta gamma delta. Epsilon zeta eta theta." }] };
  const payload = { script, images: {}, math: {}, output: { width: 1280, height: 720 } };

  /** Plays the script with sound on and a voice `slowness` times slower than the clock; what the voice and the picture did. */
  async function play(slowness) {
    const page = await browser.newPage();
    try {
      await page.setContent("<!doctype html><div id=drawcast></div>");
      await page.evaluate(installVoice, slowness);
      await page.addScriptTag({ content: outputFiles[0].text });
      await page.evaluate((payload) => {
        window.captions = [];
        window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: { drawcast: payload } } }, "*");
        setInterval(() => {
          const el = document.querySelector(".dc-caption");
          const text = !el || el.hidden ? "" : el.textContent;
          if (window.captions.at(-1)?.text !== text) window.captions.push({ text, at: performance.now() });
        }, 10);
      }, payload);
      // Where the browser allows sound, the player starts by itself as soon as it has the script; elsewhere it waits
      // for a click. Either way, pause, go back to the start and play from there, so the script is measured from
      // its beginning with the voice.
      await page.waitForSelector(".dc-controls:not([hidden])");
      await page.evaluate(() => {
        const playButton = document.querySelector(".dc-play");
        if (playButton.getAttribute("aria-label") === "Pause") playButton.click();
      });
      await page.focus(".dc-seek");
      await page.keyboard.press("Home");
      // only the captions from here on count: a start by itself may already have shown some
      await page.evaluate(() => {
        window.captions = [];
        window.voiceLog.length = 0;
      });
      await page.click(".dc-play");
      await page.waitForFunction(() => document.querySelector(".dc-play")?.getAttribute("aria-label") === "Play" && window.voiceLog.some((v) => v.event === "start"), { timeout: 20000 });
      return await page.evaluate(() => ({ voice: window.voiceLog, captions: window.captions }));
    } finally {
      await page.close();
    }
  }

  /** Loads the script in a page whose browser does or does not let it make sound before a click. */
  async function open(soundAllowed, { slow = false, request = payload } = {}) {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><div id=drawcast></div>");
    await page.evaluate(installVoice, 0.2);
    // page.evaluate counts as a click, so the frame's activation is stood in for too, as a chat's fresh frame has it
    await page.evaluate((allowed) => {
      window.AudioContext = class { state = allowed ? "running" : "suspended"; };
      Object.defineProperty(navigator, "userActivation", { configurable: true, value: { hasBeenActive: false } });
    }, soundAllowed);
    if (slow) await page.evaluate(() => {
      window.EXCALIDRAW_ASSET_PATH = "https://drawcast.example/player/";
      window.fetch = (_, { signal }) => new Promise((resolve) => {
        window.voiceSignal = signal;
        window.finishLoad = () => resolve(new Response(null, { status: 404 }));
      });
    });
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate((payload) => {
      window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: { drawcast: payload } } }, "*");
    }, request);
    await page.waitForSelector(".dc-controls:not([hidden])");
    return page;
  }

  await t.test("keyboard playback stays silent through browser fallback until the viewer enables sound", async () => {
    const request = { ...payload, script: { ...script, captions: false, cover: 2, steps: [...script.steps, { say: "Second step." }] } };
    const page = await open(false, { slow: true, request });
    try {
      assert.equal(await page.evaluate(() => window.coverStep), 2);
      assert.equal(await page.$eval(".dc-caption-strip", (el) => el.hidden), true);
      await page.keyboard.press("t");
      assert.equal(await page.$$eval(".dc-cue", (all) => all.length), 3);
      await page.keyboard.press("k");
      await page.waitForSelector(".dc-cue.is-active");
      await page.evaluate(() => window.finishLoad());
      await page.waitForSelector(".dc-enable-voice:not([hidden])");
      assert.equal(await page.$eval(".dc-play", (el) => el.getAttribute("aria-label")), "Pause");
      await page.click('.dc-cue[data-cue="s1-c0"] .dc-cue-time');
      await page.waitForSelector('.dc-cue[data-cue="s1-c0"].is-active');
      assert.equal(await page.evaluate(() => window.voiceLog.some((v) => v.event === "start")), false);
      await page.click(".dc-enable-voice");
      await page.waitForFunction(() => window.voiceLog.some((v) => v.event === "start"));
      assert.equal(await page.evaluate(() => window.voiceLog.find((v) => v.event === "start").text), "Second step.");
    } finally {
      await page.close();
    }
  });

  await t.test("a link replacing a loading script cancels its voice and hides its controls and transcript", async () => {
    const page = await open(true, { slow: true, request: { ...payload, script: { ...script, cover: false } } });
    try {
      assert.equal(await page.evaluate(() => window.coverStep), undefined);
      await page.keyboard.press("t");
      await page.click(".dc-silent");
      await page.evaluate(() => window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result",
        params: { _meta: { drawcastExport: { exportUrl: "https://drawcast.example/export" } } } }, "*"));
      await page.waitForSelector(".dc-export a");
      assert.ok(await page.evaluate(() => window.voiceSignal.aborted));
      await page.evaluate(() => window.finishLoad());
      await page.evaluate(() => new Promise(requestAnimationFrame));
      assert.equal(await page.$("#drawcast[data-voice]"), null);
      for (const control of [".dc-board", ".dc-controls", ".dc-voice", ".dc-transcript"]) {
        assert.ok(await page.$eval(control, (el) => el.hidden));
      }
    } finally {
      await page.close();
    }
  });

  await t.test("without a matching browser voice, the board stays playable and the next script gets its own choice", async () => {
    const request = { ...payload, script: { drawcast: 1, steps: [{ say: "浏览器只有英文语音。" }] } };
    const page = await open(true, { slow: true, request });
    try {
      await page.click(".dc-play");
      await page.evaluate(() => window.finishLoad());
      await page.waitForFunction(() => document.querySelector(".dc-voice-status").textContent.includes("语音不可用"));
      assert.ok(await page.$eval(".dc-enable-voice", (el) => el.hidden));
      await page.waitForFunction(() => +document.querySelector(".dc-seek").value > 0);
      await page.evaluate((payload) => {
        window.openai = { toolResponseMetadata: { drawcast: payload } };
        window.dispatchEvent(new Event("openai:set_globals"));
      }, payload);
      await page.waitForSelector(".dc-silent:not([hidden])");
      await page.evaluate(() => window.finishLoad());
      await page.waitForFunction(() => window.voiceLog.some((v) => v.event === "start"));
      assert.equal(await page.$eval("#drawcast", (el) => el.dataset.voice), "browser");
    } finally {
      await page.close();
    }
  });

  await t.test("the player has no mute button", async () => {
    const page = await open(true);
    try {
      assert.equal(await page.$(".dc-sound"), null);
    } finally {
      await page.close();
    }
  });

  await t.test("where the browser allows sound, the video starts by itself with the voice", async () => {
    const page = await open(true);
    try {
      await page.waitForFunction(() => window.voiceLog.some((v) => v.event === "start"), { timeout: 10000 });
      assert.equal(await page.$eval(".dc-start", (el) => el.hidden), true, "no start button shows");
    } finally {
      await page.close();
    }
  });

  await t.test("where the browser needs a click first, the video waits for one and then plays with the voice", async () => {
    const page = await open(false);
    try {
      await page.waitForSelector(".dc-start:not([hidden])");
      await new Promise((resolve) => setTimeout(resolve, 600));
      assert.equal(await page.$eval(".dc-play", (el) => el.getAttribute("aria-label")), "Play", "it has not started muted");
      assert.equal(await page.evaluate(() => window.voiceLog.some((v) => v.event === "start")), false, "nothing was said before the click");
      await page.click(".dc-start");
      await page.waitForFunction(() => window.voiceLog.some((v) => v.event === "start"), { timeout: 10000 });
      assert.equal(await page.$eval(".dc-start", (el) => el.hidden), true);
    } finally {
      await page.close();
    }
  });

  await t.test("caption pages follow the player's width without moving the controls", async () => {
    const page = await browser.newPage();
    try {
      const handle = createMcpHandler({ playerBase: "https://drawcast.example/player/" });
      const response = await handle(new Request("https://drawcast.example/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "ui://drawcast/player-chatgpt.html" } }),
      }));
      const answer = await response.text();
      const resource = JSON.parse(answer.startsWith("{") ? answer : answer.split("\n").find(line => line.startsWith("data: ")).slice(6));
      const html = resource.result.contents[0].text.replace(/<script type="module"[^>]*><\/script>/, "");
      await page.setViewport({ width: 320, height: 740 });
      await page.setContent(html);
      const say = "When a request arrives while the server is busy, it waits until a worker is free.";
      await page.evaluate((payload) => { window.openai = { toolResponseMetadata: { drawcast: payload } }; },
        { ...payload, script: { drawcast: 1, steps: [{ say, pause: 2 }] } });
      await page.addScriptTag({ content: outputFiles[0].text });
      await page.waitForSelector(".dc-controls:not([hidden])");
      await page.evaluate(() => { if (document.querySelector(".dc-play").getAttribute("aria-label") === "Pause") document.querySelector(".dc-play").click(); });
      const seekTo = (value) => page.$eval(".dc-seek", (slider, value) => {
        slider.value = value;
        slider.dispatchEvent(new Event("input", { bubbles: true }));
      }, value);
      await seekTo("210");
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent?.startsWith("When"));
      const first = await page.$eval(".dc-caption", (caption) => caption.textContent);
      assert.ok(say.startsWith(first) && first.length < say.length);
      const controlTop = await page.$eval(".dc-controls", (controls) => controls.getBoundingClientRect().top);
      await seekTo("680");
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

  await t.test("a caption waits for the voice to finish the sentence before it", async () => {
    const { voice, captions } = await play(3);
    const firstStart = voice.findIndex((v) => v.event === "start");
    const lastEnd = voice.findLastIndex((v) => v.event === "end");
    assert.ok(!voice.slice(firstStart, lastEnd).some((v) => v.event === "cancel"), "the voice is never cut off mid-sentence");
    const ends = voice.filter((v) => v.event === "end");
    assert.equal(ends.length, 2);
    const second = captions.find((c) => c.text.startsWith("Epsilon"));
    assert.ok(second, "the second caption shows");
    assert.ok(second.at >= ends[0].at - 20, `the second caption showed ${Math.round(ends[0].at - second.at)} ms before the voice finished the first sentence`);
  });

  await t.test("the download button asks the host to open the export page with the script in the link", async () => {
    const page = await browser.newPage();
    try {
      // the page is the chat: it answers the player in its frame as an MCP Apps host that can open links
      await page.setContent("<!doctype html><iframe></iframe>");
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
      }, payload);
      const frame = page.frames().find((f) => f !== page.mainFrame());
      await frame.evaluate(() => {
        document.body.innerHTML = "<div id=drawcast></div>";
        window.EXCALIDRAW_ASSET_PATH = "https://drawcast.example/player/";
      });
      await frame.addScriptTag({ content: outputFiles[0].text });
      await frame.waitForSelector(".dc-controls:not([hidden])");
      await frame.click(".dc-download");
      const [link] = await page.waitForFunction(() => window.opened.length && window.opened, { timeout: 10000 }).then((h) => h.jsonValue());
      const url = new URL(link);
      assert.equal(`${url.origin}${url.pathname}`, "https://drawcast.example/export");
      assert.deepEqual(await unpackRequest(url.hash.slice(1)), payload);
      assert.equal(await frame.$eval(".dc-note", (el) => el.hidden), true, "no error shows");
    } finally {
      await page.close();
    }
  });

  await t.test("a voice that is quicker than the estimate does not hold the picture back", async () => {
    const { voice, captions } = await play(0.2);
    const starts = voice.filter((v) => v.event === "start");
    assert.equal(starts.length, 2);
    for (const [i, start] of starts.entries()) {
      const caption = captions.find((c) => c.text.startsWith(["Alpha", "Epsilon"][i]));
      assert.ok(caption && Math.abs(caption.at - start.at) < 400, "each sentence is spoken as its caption appears");
    }
  });
});
