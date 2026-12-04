import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { findBrowser, launchBrowser } from "./browser.ts";

/** A stand-in for the drawing page: it reports a fixed duration and draws nothing. */
const DRAWING_STUB = `
window.drawcast = {
  prepare: async () => {},
  load() { const d = window.testDuration ?? 28; return { stepStarts: [0], stepEnds: [d], stepDone: [d], duration: d }; },
  canvas: () => document.createElement("canvas"),
  show: async () => null,
};
`;

const STEP = 5;
const TOLERANCE = 0.6;

test("the chat player's seek control", async (t) => {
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

  const payload = { script: { drawcast: 1, steps: [{ say: "Hello there." }] }, images: {}, math: {}, output: { width: 1280, height: 720 } };

  async function openPlayer(seconds = 28) {
    const page = await browser.newPage();
    await page.setContent("<!doctype html><div id=drawcast></div>");
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate((payload, seconds) => {
      window.testDuration = seconds;
      window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: { drawcast: payload } } }, "*");
    }, payload, seconds);
    await page.waitForSelector(".dc-controls:not([hidden])");
    // Controls can appear before autoplay starts. Wait for play, then pause, so keys are not racing the clock.
    await page.waitForFunction(() => document.querySelector(".dc-play")?.getAttribute("aria-label") === "Pause");
    await page.click(".dc-play");
    await page.waitForFunction(() => document.querySelector(".dc-play")?.getAttribute("aria-label") === "Play");
    return page;
  }

  const read = (page) => page.evaluate(() => {
    const seek = document.querySelector(".dc-seek");
    const duration = window.testDuration ?? 28;
    const value = seek.value;
    return {
      time: document.querySelector(".dc-time").textContent,
      value,
      valuetext: seek.getAttribute("aria-valuetext"),
      playing: document.querySelector(".dc-play").getAttribute("aria-label") === "Pause",
      seconds: (Number(value) / 1000) * duration,
    };
  });

  const about = (got, want, label) => {
    assert.ok(Math.abs(got - want) <= TOLERANCE, `${label}: ${got.toFixed(3)}s, expected about ${want}`);
  };

  await t.test("ArrowRight on the seek bar jumps about five seconds, not a thousandth of the video", async () => {
    const page = await openPlayer();
    try {
      assert.equal((await read(page)).playing, false);
      await page.focus(".dc-seek");
      const before = await read(page);
      await page.keyboard.press("ArrowRight");
      const after = await read(page);
      assert.equal(after.playing, false);
      about(after.seconds - before.seconds, STEP, "ArrowRight moved");
    } finally {
      await page.close();
    }
  });

  await t.test("aria-valuetext is the same mm:ss clock the player shows", async () => {
    const page = await openPlayer();
    try {
      const before = await read(page);
      assert.equal(before.valuetext, before.time);
      await page.focus(".dc-seek");
      await page.keyboard.press("ArrowRight");
      const after = await read(page);
      assert.equal(after.valuetext, after.time);
      about(after.seconds - before.seconds, STEP, "ArrowRight moved");
    } finally {
      await page.close();
    }
  });

  await t.test("Home, End, ArrowLeft and PageUp move by the same rules and stay in range", async () => {
    const page = await openPlayer();
    try {
      await page.focus(".dc-seek");
      await page.keyboard.press("End");
      about((await read(page)).seconds, 28, "End");
      await page.keyboard.press("ArrowRight");
      about((await read(page)).seconds, 28, "ArrowRight at the end");
      await page.keyboard.press("Home");
      about((await read(page)).seconds, 0, "Home");
      await page.keyboard.press("ArrowLeft");
      about((await read(page)).seconds, 0, "ArrowLeft at the start");
      await page.keyboard.press("PageUp");
      const pageUp = await read(page);
      about(pageUp.seconds, STEP, "PageUp");
      assert.ok(pageUp.seconds <= 28, "PageUp stays within the duration");
      await page.keyboard.press("ArrowLeft");
      about((await read(page)).seconds, pageUp.seconds - STEP, "ArrowLeft");
    } finally {
      await page.close();
    }
  });

  await t.test("dragging the seek bar still lands on a precise position, and keys do nothing when it is not focused", async () => {
    const page = await openPlayer();
    try {
      // a tenth of the way through: 2.8s, which is not on a 5-second step
      await page.$eval(".dc-seek", (el) => {
        el.value = "100";
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const dragged = await read(page);
      assert.ok(Math.abs(dragged.seconds - 2.8) < 0.05, `input at 100 should be 2.8s, got ${dragged.seconds}`);
      assert.equal(dragged.valuetext, dragged.time);
      // focus the play button; arrow keys must not seek
      await page.focus(".dc-play");
      await page.keyboard.press("ArrowRight");
      const still = await read(page);
      assert.equal(still.value, dragged.value);
    } finally {
      await page.close();
    }
  });

  await t.test("on a video shorter than five seconds, ArrowRight goes to the end and not past it", async () => {
    const page = await openPlayer(3);
    try {
      await page.focus(".dc-seek");
      await page.keyboard.press("ArrowRight");
      const after = await read(page);
      about(after.seconds, 3, "ArrowRight on a short video");
      assert.ok(after.seconds <= 3 + 1e-9, "does not go past the end");
      assert.equal(after.valuetext, after.time);
    } finally {
      await page.close();
    }
  });
});
