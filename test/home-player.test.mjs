import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { findBrowser, launchBrowser } from "./browser.ts";

const SITE = path.join(import.meta.dirname, "..", "site", "public");
const ORIGIN = "http://drawcast.test";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2" };

/** Stands in for the media stack, so the test needs no video codec: play and pause flip `paused` and fire their events. */
const FAKE_MEDIA = `(() => {
  const paused = new WeakMap();
  Object.defineProperty(HTMLMediaElement.prototype, "paused", { configurable: true, get() { return paused.get(this) ?? true; } });
  HTMLMediaElement.prototype.play = function () {
    if (this.paused) { paused.set(this, false); this.dispatchEvent(new Event("play")); }
    return Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = function () {
    if (!this.paused) { paused.set(this, true); this.dispatchEvent(new Event("pause")); }
  };
})();`;

const PHONE = { width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const DESKTOP = { width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false };

test("the home page's film player", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  const browser = await launchBrowser();
  t.after(() => browser.close());

  /** Opens the home page from site/public, with the first film in view. */
  async function openHome(viewport) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewport(viewport);
    await page.evaluateOnNewDocument(FAKE_MEDIA);
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const { origin, pathname } = new URL(request.url());
      const name = pathname === "/" ? "home.html" : pathname.slice(1);
      const type = TYPES[path.extname(name)];
      if (origin !== ORIGIN || !type) return request.respond({ status: 404, body: "" });
      try {
        request.respond({ status: 200, contentType: type, body: await readFile(path.join(SITE, name)) });
      } catch {
        request.respond({ status: 404, body: "" });
      }
    });
    await page.goto(`${ORIGIN}/`, { waitUntil: "load" });
    // the page scrolls smoothly, and a tap sent before it arrives would miss the film
    await page.$eval("#video", (film) => film.scrollIntoView({ block: "center", behavior: "instant" }));
    return { page, errors };
  }

  const read = (page) => page.$eval("#video", (film) => ({
    playing: !film.paused,
    bar: getComputedStyle(film.parentElement.querySelector(".bar")).pointerEvents === "auto",
    muted: film.muted,
    fullscreen: document.fullscreenElement !== null,
  }));
  const centre = async (page, selector) => {
    const box = await (await page.$(selector)).boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  /** A spot on the film away from the round button in its middle and the bar along its bottom. */
  const onFilm = async (page) => {
    const box = await (await page.$("#video")).boundingBox();
    return [box.x + box.width * 0.3, box.y + box.height * 0.35];
  };
  const until = (page, playing) =>
    page.waitForFunction((playing) => document.getElementById("video").paused !== playing, { timeout: 2000 }, playing);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

  await t.test("on a phone, a tap on the playing film pauses it, and the next tap plays it", async () => {
    const { page, errors } = await openHome(PHONE);
    try {
      await page.touchscreen.tap(...await centre(page, ".film .big"));
      await until(page, true);
      // The finger that taps also leaves the film just before its click. That must not stop the tap from pausing.
      await page.touchscreen.tap(...await onFilm(page));
      await until(page, false);
      assert.equal((await read(page)).bar, true, "the bar shows while the film is paused");
      await page.touchscreen.tap(...await onFilm(page));
      await until(page, true);
      assert.equal((await read(page)).bar, true, "the bar stays for a moment after the tap that plays");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });

  await t.test("on a phone, two quick taps pause and play again, and do not go full screen", async () => {
    const { page } = await openHome(PHONE);
    try {
      await page.touchscreen.tap(...await centre(page, ".film .big"));
      await until(page, true);
      const spot = await onFilm(page);
      await page.$eval("#video", (film) => {
        window.seen = [];
        for (const type of ["play", "pause"]) film.addEventListener(type, () => window.seen.push(type));
      });
      await page.touchscreen.tap(...spot);
      await new Promise((resolve) => setTimeout(resolve, 120)); // a person's double tap
      await page.touchscreen.tap(...spot);
      await settle();
      const state = await read(page);
      assert.equal(state.fullscreen, false, "two quick taps went full screen");
      assert.deepEqual(await page.evaluate(() => window.seen), ["pause", "play"]);
      assert.equal(state.playing, true);
    } finally {
      await page.close();
    }
  });

  await t.test("on a phone, a tap on a control in the bar keeps the bar, so the next tap reaches it", async () => {
    const { page } = await openHome(PHONE);
    try {
      await page.touchscreen.tap(...await centre(page, ".film .big"));
      await until(page, true);
      await page.touchscreen.tap(...await onFilm(page));
      await until(page, false);
      await page.touchscreen.tap(...await centre(page, ".film .toggle"));
      await until(page, true);
      assert.equal((await read(page)).bar, true, "the bar went away under the finger");
      await page.touchscreen.tap(...await centre(page, ".film .sound"));
      await settle();
      const state = await read(page);
      assert.equal(state.muted, true, "the sound button did not get the tap");
      assert.equal(state.playing, true, "the tap meant for the sound button paused the film");
    } finally {
      await page.close();
    }
  });

  await t.test("the film takes taps without waiting to see if they are a double-tap zoom", async () => {
    const { page } = await openHome(PHONE);
    try {
      assert.equal(await page.$eval(".film .stage", (stage) => getComputedStyle(stage).touchAction), "manipulation");
    } finally {
      await page.close();
    }
  });

  await t.test("with a mouse, a click plays or pauses, leaving hides the bar, and a double-click goes full screen", async () => {
    const { page, errors } = await openHome(DESKTOP);
    try {
      await page.mouse.click(...await centre(page, ".film .big"));
      await until(page, true);
      const spot = await onFilm(page);
      await page.mouse.move(...spot);
      assert.equal((await read(page)).bar, true, "the bar shows while the mouse moves over the playing film");
      await page.mouse.move(5, 5);
      assert.equal((await read(page)).bar, false, "the bar hides when the mouse leaves the playing film");
      await page.mouse.click(...spot);
      await until(page, false);
      await page.mouse.click(...spot);
      await until(page, true);
      await page.mouse.click(...spot, { count: 1 });
      await page.mouse.click(...spot, { count: 2 });
      await page.waitForFunction(() => document.fullscreenElement !== null, { timeout: 2000 });
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
});
