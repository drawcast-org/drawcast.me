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
    await page.click(".dc-play"); // pause; playback starts on load
    return page;
  }

  const read = (page) => page.evaluate(() => ({
    time: document.querySelector(".dc-time").textContent,
    value: document.querySelector(".dc-seek").value,
    valuetext: document.querySelector(".dc-seek").getAttribute("aria-valuetext"),
    playing: document.querySelector(".dc-play").getAttribute("aria-label") === "Pause",
  }));

  await t.test("ArrowRight on the seek bar jumps about five seconds, not a thousandth of the video", async () => {
    const page = await openPlayer();
    try {
      const before = await read(page);
      assert.equal(before.time, "0:00 / 0:28");
      await page.focus(".dc-seek");
      await page.keyboard.press("ArrowRight");
      const after = await read(page);
      const seconds = (Number(after.value) / 1000) * 28;
      assert.ok(seconds >= 4.5 && seconds <= 5.5, `ArrowRight moved ${seconds.toFixed(3)}s, expected about 5`);
      assert.equal(after.time, "0:05 / 0:28");
    } finally {
      await page.close();
    }
  });

  await t.test("aria-valuetext is the same mm:ss clock the player shows", async () => {
    const page = await openPlayer();
    try {
      assert.equal((await read(page)).valuetext, "0:00 / 0:28");
      await page.focus(".dc-seek");
      await page.keyboard.press("ArrowRight");
      assert.equal((await read(page)).valuetext, "0:05 / 0:28");
    } finally {
      await page.close();
    }
  });

  await t.test("Home, End, ArrowLeft and PageUp move by the same rules and stay in range", async () => {
    const page = await openPlayer();
    try {
      await page.focus(".dc-seek");
      await page.keyboard.press("End");
      assert.equal((await read(page)).time, "0:28 / 0:28");
      await page.keyboard.press("ArrowRight");
      assert.equal((await read(page)).time, "0:28 / 0:28");
      await page.keyboard.press("Home");
      assert.equal((await read(page)).time, "0:00 / 0:28");
      await page.keyboard.press("ArrowLeft");
      assert.equal((await read(page)).time, "0:00 / 0:28");
      await page.keyboard.press("PageUp");
      const pageUp = await read(page);
      const seconds = (Number(pageUp.value) / 1000) * 28;
      assert.ok(seconds >= 4.5, `PageUp moved ${seconds.toFixed(3)}s, expected at least 5`);
      assert.ok(seconds <= 28, "PageUp stays within the duration");
      await page.keyboard.press("ArrowLeft");
      const back = (Number((await read(page)).value) / 1000) * 28;
      assert.ok(Math.abs(back - (seconds - 5)) < 0.6, "ArrowLeft goes back about five seconds");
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
      const seconds = (Number(dragged.value) / 1000) * 28;
      assert.ok(Math.abs(seconds - 2.8) < 0.05, `input at 100 should be 2.8s, got ${seconds}`);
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
      assert.equal(after.time, "0:03 / 0:03");
      assert.equal(after.valuetext, "0:03 / 0:03");
    } finally {
      await page.close();
    }
  });
});
