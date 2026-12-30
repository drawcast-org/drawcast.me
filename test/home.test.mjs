import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { findBrowser, launchBrowser } from "./browser.ts";

const SITE = path.join(import.meta.dirname, "..", "site", "public");
const ORIGIN = "http://localhost";
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".woff2": "font/woff2" };
const PAGES = { "/": "home.html", "/zh": "zh.html" };

test("the home page", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  const browser = await launchBrowser();
  t.after(() => browser.close());

  /** Opens a home page from site/public; `copying` says whether the browser lets it write to the clipboard. */
  async function open(address, [width, height] = [1280, 800], copying = true) {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewport({ width, height });
    await page.evaluateOnNewDocument((copying) => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => {
        if (!copying) throw new Error("blocked");
        window.copied = text;
      } } });
    }, copying);
    await page.setRequestInterception(true);
    page.on("request", async (request) => {
      const { pathname } = new URL(request.url());
      const name = PAGES[pathname] ?? pathname.slice(1);
      const body = TYPES[path.extname(name)] && await readFile(path.join(SITE, name)).catch(() => null);
      request.respond(body ? { status: 200, contentType: TYPES[path.extname(name)], body } : { status: 404, body: "" });
    });
    await page.goto(`${ORIGIN}${address}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    return { page, errors };
  }

  await t.test("it is one screen, in both languages, with nothing cut off", async () => {
    for (const address of Object.keys(PAGES)) {
      for (const size of [[1440, 900], [1024, 700], [820, 1180], [390, 844], [360, 640], [844, 390]]) {
        const { page, errors } = await open(address, size);
        try {
          const at = `${address} at ${size.join(" by ")}`;
          const seen = await page.evaluate(() => {
            const range = document.createRange();
            range.selectNodeContents(document.querySelector("h1"));
            const inside = [range, ...document.querySelectorAll("a, button, .line")].every((el) => {
              const box = el.getBoundingClientRect();
              return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight;
            });
            return { inside, down: document.documentElement.scrollHeight - innerHeight, across: document.documentElement.scrollWidth - innerWidth };
          });
          assert.deepEqual(seen, { inside: true, down: 0, across: 0 }, at);
          assert.deepEqual(errors, []);
        } finally {
          await page.close();
        }
      }
    }
  });

  await t.test("the words in the drawing stay level while it turns", async () => {
    const { page } = await open("/");
    try {
      const tilt = () => page.evaluate(() => {
        for (const animation of document.getAnimations()) animation.pause();
        return [0, 7_000, 23_000, 41_000].map((time) => {
          for (const animation of document.getAnimations()) animation.currentTime = time;
          const degrees = (el) => { const m = el.getScreenCTM(); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); };
          return [degrees(document.querySelector(".upright")), degrees(document.querySelector(".turn"))];
        });
      });
      const angles = await tilt();
      assert.ok(angles.every(([word]) => Math.abs(word) <= 1), JSON.stringify(angles));
      assert.equal(new Set(angles.map(([, drawing]) => drawing)).size, 4, "the drawing does turn");
    } finally {
      await page.close();
    }
  });

  await t.test("with reduced motion nothing moves", async () => {
    const { page } = await open("/");
    try {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    } finally {
      await page.close();
    }
  });

  await t.test("the connector URL is copied, or shown where the browser does not allow it", async () => {
    const { page } = await open("/");
    try {
      await page.click(".copy");
      await page.waitForFunction(() => document.querySelector(".copy").textContent === "Copied");
      assert.equal(await page.evaluate(() => window.copied), "https://drawcast.me/mcp");
    } finally {
      await page.close();
    }
    const { page: blocked } = await open("/", undefined, false);
    try {
      await blocked.click(".copy");
      await blocked.waitForFunction(() => document.getElementById("said").textContent.includes("https://drawcast.me/mcp"));
      assert.notEqual(await blocked.$eval(".copy", (el) => el.textContent), "Copied");
    } finally {
      await blocked.close();
    }
  });
});
