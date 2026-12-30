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
  async function open({ soundAllowed = true, mode = "ok", request = payload, width = 700, touch = false, late = {}, before, content = html } = {}) {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 740, hasTouch: touch, isMobile: touch });
    await page.setContent(content);
    const voice = await answerSpeech(page, mode);
    voice.late = late;
    if (before) await page.evaluate(before);
    await page.evaluate(() => {
      window.heights = [];
      addEventListener("message", ({ data: m }) => { if (m?.method === "ui/notifications/size-changed") window.heights.push(m.params.height); });
    });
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
  const speaking = (page) => page.waitForFunction(() => window.track?.currentTime > 0.1 && !window.track.paused, { timeout: 10_000, polling: 50 });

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
      await page.waitForSelector(".dc-start:not([hidden])");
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

  await t.test("nothing shows, and the chat keeps no room for it, until the video can play", async () => {
    const { page, voice } = await open({ soundAllowed: false, mode: "wait" });
    try {
      await page.waitForFunction(() => window.covers > 0);
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(await page.$eval(".dc-card", (el) => el.checkVisibility()), false);
      assert.deepEqual(await page.evaluate(() => [...new Set(window.heights)]), [1]);
      voice.mode = "ok";
      await page.waitForSelector(".dc-start", { visible: true });
      assert.match(await page.$eval(".dc-start", (el) => el.textContent), /^Play · 0:0\d$/, "it can be played as soon as it is seen");
      assert.ok(await page.$eval(".dc-play", (el) => el.checkVisibility()));
      const [height, told] = await page.evaluate(() => [document.querySelector(".dc-card").offsetHeight, window.heights.at(-1)]);
      assert.ok(height > 300 && Math.abs(told - height) <= 1, `the chat was told ${told} for ${height}`);
    } finally {
      await page.close();
    }
  });

  /** Three steps: the first is long enough to start on while the last is still being made. */
  const long = { ...payload, script: { drawcast: 1, steps: [
    { say: "One two three four five six seven eight nine ten eleven twelve." },
    { say: "Alpha beta gamma delta." },
    { say: "Omega is the last of them all." },
  ] } };
  const clockNow = (page) => page.$eval(".dc-time", (el) => el.textContent);
  const state = (page) => page.$eval(".dc-card", (el) => el.dataset.state);
  const seekBar = (page, value) => page.$eval(".dc-seek", (slider, value) => {
    slider.value = value;
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }, String(value));

  await t.test("it starts before the last step is said, and takes that in without losing its place", async () => {
    const { page, voice } = await open({ request: long, late: { Omega: "wait" } });
    try {
      await speaking(page);
      const partial = await page.evaluate(() => window.track.duration);
      // 12 and 4 words of 0.3 s, and the pauses
      assert.ok(partial > 4.8 && partial < 6, `it has the sound of two steps, ${partial} s`);
      voice.late = {};
      await page.waitForFunction((partial) => window.track.duration > partial + 1 && window.track.currentTime > 4.3 && !window.track.paused, { timeout: 15_000 }, partial);
      assert.equal(await state(page), "playing");
      const [seconds, length] = (await clockNow(page)).split(" / ").map((c) => Number(c.split(":")[1]));
      assert.ok(seconds >= 4 && seconds < 7 && length >= 7, `it is at ${seconds} s of ${length}`);
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent.startsWith("Omega"), { timeout: 15_000 });
    } finally {
      await page.close();
    }
  });

  await t.test("where it comes to a step that is not said yet it waits, and goes on by itself", async () => {
    const { page, voice } = await open({ request: long, late: { Omega: "wait" } });
    try {
      await speaking(page);
      await seekBar(page, 990);
      await page.waitForSelector(".dc-card[data-state=waiting]");
      assert.ok(await page.evaluate(() => window.track.paused), "nothing is heard meanwhile");
      assert.equal(await label(page), "Pause");
      voice.late = {};
      await page.waitForSelector(".dc-card[data-state=playing], .dc-card[data-state=over]");
      await page.waitForSelector(".dc-card[data-state=over]", { timeout: 10_000 });
    } finally {
      await page.close();
    }
  });

  await t.test("when the rest of the voice fails, the video goes on with captions and says so", async () => {
    const { page, voice } = await open({ request: long, late: { Omega: "wait" } });
    try {
      await speaking(page);
      voice.late = { Omega: "refuse" };
      await page.waitForFunction(() => /rest of the voice/.test(document.querySelector(".dc-note").textContent));
      await seekBar(page, 700);
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent.startsWith("Omega"), { timeout: 10_000 });
      await page.waitForSelector(".dc-card[data-state=over]", { timeout: 15_000 });
    } finally {
      await page.close();
    }
  });

  /** An audio element like those of some phones, which answers a seek late, and gives the old time until then, or never. */
  const badSeeks = (late) => `{
    const real = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime"), held = new WeakMap();
    Object.defineProperty(HTMLMediaElement.prototype, "currentTime", {
      configurable: true,
      get() { return held.get(this)?.old ?? real.get.call(this); },
      set(t) {
        if (${late} === null) return;
        const hold = held.get(this) ?? { old: real.get.call(this) };
        clearTimeout(hold.timer);
        hold.timer = setTimeout(() => { held.delete(this); real.set.call(this, t); }, ${late});
        held.set(this, hold);
      },
    });
    0; // the page answers with its last value, and a prototype can't be sent
  }`;
  const barValue = (page) => page.$eval(".dc-seek", (el) => Number(el.value));
  const bar = async (page, share) => {
    const box = await (await page.$(".dc-scrub")).boundingBox();
    return [box.x + 10 + (box.width - 20) * share, box.y + box.height / 2];
  };

  await t.test("a tap on the bar moves there at once and stays, however late the sound follows", async () => {
    for (const [late, before] of [["on time", undefined], ["late", badSeeks(500)]]) {
      const { page } = await open({ request: long, touch: true, width: 390, before });
      try {
        await speaking(page);
        await page.touchscreen.tap(...await bar(page, 0.6));
        const seen = [];
        for (let i = 0; i < 8; i++) {
          seen.push(await barValue(page));
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        assert.ok(seen.every((value) => value >= 590 && value < 740), `${late}: ${seen}`);
        await page.waitForFunction(() => window.track.currentTime > 4.5 && !window.track.paused);
        assert.equal(await state(page), "playing");
      } finally {
        await page.close();
      }
    }
  });

  await t.test("a drag moves the picture along, and the sound only once, at its end", async () => {
    const { page } = await open({ request: long, touch: true, width: 390 });
    try {
      await speaking(page);
      await page.evaluate(() => {
        window.calls = { play: 0, pause: 0, seeking: 0 };
        for (const name of ["play", "pause"]) {
          const real = window.track[name].bind(window.track);
          window.track[name] = () => { window.calls[name]++; return real(); };
        }
        window.track.addEventListener("seeking", () => window.calls.seeking++);
      });
      const [from, y] = await bar(page, 0.2), [to] = await bar(page, 0.7);
      const finger = await page.touchscreen.touchStart(from, y);
      for (let i = 1; i <= 20; i++) await finger.move(from + ((to - from) * i) / 20, y);
      await page.waitForFunction(() => Math.abs(Number(document.querySelector(".dc-seek").value) - 700) < 3, { timeout: 3000 });
      assert.ok(await page.evaluate(() => window.track.paused), "nothing is heard while it is dragged");
      await finger.end();
      await page.waitForFunction(() => window.track.currentTime > 5 && !window.track.paused);
      await page.waitForFunction(() => window.calls.seeking);
      assert.deepEqual(await page.evaluate(() => window.calls), { play: 1, pause: 1, seeking: 1 });
      assert.ok(await barValue(page) >= 690);
    } finally {
      await page.close();
    }
  });

  await t.test("sound that never goes where it is sent goes on another way, with the picture", async () => {
    const { page } = await open({ request: long, before: badSeeks(null) });
    try {
      await speaking(page);
      await page.mouse.click(...await bar(page, 0.5));
      await page.waitForFunction(() => window.track.getAttribute("src") === null, { timeout: 8000 });
      const at = await barValue(page);
      assert.ok(at >= 490 && at < 560, `it stayed where it was sent: ${at}`);
      await page.waitForFunction((at) => Number(document.querySelector(".dc-seek").value) > at + 80, { timeout: 8000 }, at);
      assert.equal(await state(page), "playing");
    } finally {
      await page.close();
    }
  });

  await t.test("a frame that is never finished does not leave the picture behind", async () => {
    const { page } = await open({ request: long });
    try {
      await speaking(page);
      await page.evaluate(() => {
        const real = window.drawcast.show;
        window.shown = 0;
        let first = true;
        window.drawcast.show = (t) => {
          if (first) { first = false; return new Promise(() => {}); }
          window.shown++;
          return real(t);
        };
      });
      await page.waitForFunction(() => window.shown > 5, { timeout: 5000 });
      assert.equal(await state(page), "playing");
    } finally {
      await page.close();
    }
  });

  await t.test("a frame that fails is passed over, and frames that all fail stop the video", async () => {
    const { page } = await open({ request: long });
    try {
      await speaking(page);
      await page.evaluate(() => {
        window.realShow = window.drawcast.show;
        let bad = 3;
        window.drawcast.show = async (t) => { if (bad-- > 0) throw new Error("no canvas"); return window.realShow(t); };
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
      assert.equal(await state(page), "playing");
      await page.evaluate(() => { window.drawcast.show = async () => { throw new Error("no canvas"); }; });
      await page.waitForSelector(".dc-card[data-state=paused]");
    } finally {
      await page.close();
    }
  });

  await t.test("what the phone does to the sound, the player shows", async () => {
    const { page } = await open({ request: long });
    try {
      await speaking(page);
      await page.evaluate(() => window.track.pause());
      await page.waitForSelector(".dc-card[data-state=paused]");
      const at = await barValue(page);
      await page.evaluate(() => window.track.play());
      await page.waitForFunction((at) => Number(document.querySelector(".dc-seek").value) > at + 20, {}, at);
      assert.equal(await state(page), "playing");
    } finally {
      await page.close();
    }
  });

  await t.test("a page that is given no frames follows its sound all the same", async () => {
    const { page } = await open({ request: long, before: "window.requestAnimationFrame = () => 1; 0" });
    try {
      await speaking(page);
      const at = await barValue(page);
      await page.waitForFunction((at) => Number(document.querySelector(".dc-seek").value) > at + 50, { polling: 50 }, at);
    } finally {
      await page.close();
    }
  });

  await t.test("a browser without the newer ways still plays, is said aloud and can be moved", async () => {
    const before = `
      delete AbortSignal.any; delete AbortSignal.timeout; delete AbortSignal.prototype.throwIfAborted;
      delete Intl.Segmenter; delete window.PointerEvent; delete CanvasRenderingContext2D.prototype.roundRect;
      const decode = BaseAudioContext.prototype.decodeAudioData;
      BaseAudioContext.prototype.decodeAudioData = function (data, done, failed) { decode.call(this, data).then(done, failed); };
    `;
    const { page } = await open({ request: long, width: 320, before });
    try {
      await speaking(page);
      assert.equal(await page.$eval("#drawcast", (el) => el.dataset.voice), "speech");
      await page.waitForFunction(() => document.querySelector(".dc-caption").textContent.startsWith("One two"));
      const [x, y] = await bar(page, 0.6);
      await page.mouse.click(x, y);
      await page.waitForFunction(() => window.track.currentTime > 4.5 && !window.track.paused);
    } finally {
      await page.close();
    }
  });

  await t.test("the styles say every color and size in a way older browsers know", async () => {
    const styles = html.match(/<style>([^]*?)<\/style>/)[1];
    assert.doesNotMatch(styles, /oklch|color-mix/);
    for (const rule of styles.match(/[\w-]+: [^;{}]*cqw[^;{}]*;/g)) assert.ok(styles.includes(`${rule.replace(/cqw/g, "vw")} ${rule}`), rule);
    // the page works the colors out itself, so the browser checks one with every part
    const page = await browser.newPage();
    try {
      const { playerPage } = await import("../src/mcp/page.ts");
      const gold = playerPage("https://x.example/").match(/--gold: (rgba\([^)]*\))/)[1].match(/\d+/g).slice(0, 3).map(Number);
      const real = await page.evaluate(() => {
        const pen = document.createElement("canvas").getContext("2d");
        pen.fillStyle = "oklch(86% .165 88)";
        pen.fillRect(0, 0, 1, 1);
        return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3);
      });
      assert.ok(gold.every((v, i) => Math.abs(v - real[i]) <= 2), `${gold} for ${real}`);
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
