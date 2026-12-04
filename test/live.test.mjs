import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { findBrowser, launchBrowser } from "./browser.ts";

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
      await page.waitForSelector(".dc-sound:not([hidden])");
      await page.click(".dc-sound");
      await page.waitForFunction(() => document.querySelector(".dc-play")?.getAttribute("aria-label") === "Play" && window.voiceLog.some((v) => v.event === "start"), { timeout: 20000 });
      return await page.evaluate(() => ({ voice: window.voiceLog, captions: window.captions }));
    } finally {
      await page.close();
    }
  }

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
