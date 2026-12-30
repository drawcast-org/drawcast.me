import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { findBrowser, launchBrowser } from "./browser.ts";
import { createMcpHandler } from "../src/mcp/server.ts";
import { estimateNarration } from "../src/player/timing.ts";
import {
  activeTranscriptPosition,
  adjacentStepTime,
  buildTranscript,
  filterTranscriptSteps,
  formatSpeed,
  nextPlaybackSpeed,
  normalizeSpeed,
  PLAYBACK_SPEEDS,
  retimePosition,
  stepPlaybackSpeed,
} from "../src/player/transcript.ts";
import { encodeWav } from "../src/player/voice.ts";

test("playback speed helpers normalize, cycle, step, and format cleanly", () => {
  assert.deepEqual([...PLAYBACK_SPEEDS], [0.75, 1, 1.25, 1.5, 2]);
  assert.equal(normalizeSpeed(undefined), 1);
  assert.equal(normalizeSpeed(Number.NaN), 1);
  assert.equal(normalizeSpeed(0.1), 0.25);
  assert.equal(normalizeSpeed(9), 4);
  assert.equal(normalizeSpeed(1.25), 1.25);

  let speed = 0.75;
  const seen = [speed];
  for (let i = 0; i < PLAYBACK_SPEEDS.length; i++) {
    speed = nextPlaybackSpeed(speed);
    seen.push(speed);
  }
  assert.deepEqual(seen, [0.75, 1, 1.25, 1.5, 2, 0.75]);

  assert.equal(stepPlaybackSpeed(1, 1), 1.25);
  assert.equal(stepPlaybackSpeed(2, 1), 2);
  assert.equal(stepPlaybackSpeed(1, -1), 0.75);
  assert.equal(stepPlaybackSpeed(0.75, -1), 0.75);
  assert.equal(formatSpeed(1), "1×");
  assert.equal(formatSpeed(0.75), "0.75×");
  assert.equal(formatSpeed(1.5), "1.5×");
});

test("adjacentStepTime navigates next and previous steps with a restart threshold", () => {
  const starts = [0.5, 4.2, 9.8];
  assert.equal(adjacentStepTime(starts, 0.5, 1), 4.2);
  assert.equal(adjacentStepTime(starts, 4.2, 1), 9.8);
  assert.equal(adjacentStepTime(starts, 9.8, 1), 9.8);
  // Within 0.8s of step 2 start -> jump back to step 1; deeper into step 2 -> restart step 2.
  assert.equal(adjacentStepTime(starts, 4.4, -1), 0.5);
  assert.equal(adjacentStepTime(starts, 6.0, -1), 4.2);
  assert.equal(adjacentStepTime(starts, 0.6, -1), 0.5);
});

test("switching to real audio follows the current sentence, including pauses and silent steps", () => {
  const timeline = (middle, last, next) => [
    { start: 0.5, end: next - 0.05, cues: [
      { cueIndex: 0, t0: 0.5, t1: middle },
      { cueIndex: 1, t0: middle, t1: last },
    ] },
    { start: next, end: next + 2, cues: [] },
  ];
  const move = (t) => retimePosition(timeline(2, 6, 7), timeline(4, 10, 11), t);
  assert.equal(move(0.25), 0.25);
  assert.equal(move(2), 4);
  assert.equal(move(4), 7);
  assert.equal(move(6.5), 10.5);
  assert.equal(move(7), 11);
  assert.equal(move(8), 12);
  assert.equal(move(9), 13);
});

test("buildTranscript aligns sentences, character spans, and `at` action anchors in English and Chinese", () => {
  const script = {
    drawcast: 1,
    steps: [
      {
        say: "The client sends a request across the wire. The receiver sends a reply.",
        do: [
          { at: "across the wire", send: "link" },
          { at: "across the wire", pulse: "link" }, // simultaneous duplicate at-phrase should dedupe in the anchor list
          { at: "receiver", pulse: "srv" },
        ],
      },
      {
        // Silent visual-only step
        do: [{ add: { id: "note", type: "rectangle", x: 100, y: 100, width: 160, height: 60, label: "Cache layer" } }],
      },
      {
        say: "缓存命中后直接返回结果。",
        do: [{ at: "直接返回", pulse: "note" }],
      },
    ],
  };
  const narration = estimateNarration(script).steps;
  const stepStarts = [0.5, 6.0, 8.0];
  const stepEnds = [5.95, 7.95, 12.0];
  const steps = buildTranscript(script, narration, { stepStarts, stepEnds, duration: 12.0 });

  assert.equal(steps.length, 3);
  assert.equal(steps[0].cues.length, 2);
  // Exact character spans reconstruct original words for every cue.
  for (const step of steps) {
    for (const cue of step.cues) {
      for (const tok of cue.tokens) {
        assert.equal(cue.text.slice(tok.startChar, tok.endChar), tok.text);
      }
    }
  }
  // Action anchors deduped and matched in order on exact step clock.
  assert.deepEqual(steps[0].anchors.map((a) => a.phrase), ["across the wire", "receiver"]);
  assert.ok(steps[0].anchors[0].t > stepStarts[0] && steps[0].anchors[1].t > steps[0].anchors[0].t);
  assert.equal(steps[0].anchors[0].cueIndex, 0);
  assert.equal(steps[0].anchors[1].cueIndex, 1);
  // Inline token carries exact anchor timestamp.
  const acrossTok = steps[0].cues[0].tokens.find((tok) => tok.token === "across");
  assert.equal(acrossTok?.anchorTime, steps[0].anchors[0].t);

  // Silent step carries visual summary label.
  assert.equal(steps[1].cues.length, 0);
  assert.equal(steps[1].silentLabel, "Cache layer");

  // Chinese `at` anchor aligns onto exact CJK token timestamp.
  assert.equal(steps[2].anchors.length, 1);
  assert.equal(steps[2].anchors[0].phrase, "直接返回");
  assert.ok(steps[2].anchors[0].t > stepStarts[2]);

  // Active position tracks step, cue, word token, and anchor accurately.
  const atReceiver = activeTranscriptPosition(steps, steps[0].anchors[1].t + 0.01);
  assert.equal(atReceiver.stepIndex, 0);
  assert.equal(atReceiver.cueId, "s0-c1");
  assert.equal(atReceiver.anchorIndex, 1);
  assert.ok(atReceiver.tokenIndex >= 1);

  // Filtering matches cues, anchor phrases, silent labels, and returns 0 on misses.
  const hitAnchor = filterTranscriptSteps(steps, "receiver");
  assert.deepEqual([...hitAnchor.stepIndices], [0]);
  assert.equal(hitAnchor.cueIds.has("s0-c1"), true);
  assert.equal(hitAnchor.cueIds.has("s0-c0"), false);

  const hitSilent = filterTranscriptSteps(steps, "cache layer");
  assert.deepEqual([...hitSilent.stepIndices], [1]);

  const miss = filterTranscriptSteps(steps, "nonexistent-keyword");
  assert.equal(miss.stepIndices.size, 0);
  assert.equal(miss.matchCount, 0);
});

test("encodeWav writes a valid 16-bit mono PCM WAV header and clamped samples", async () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1.5, -1.5]);
  const blob = encodeWav({ sampleRate: 24000, length: samples.length, getChannelData: () => samples });
  assert.equal(blob.type, "audio/wav");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(bytes.byteLength, 44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  assert.equal(new TextDecoder().decode(bytes.subarray(0, 4)), "RIFF");
  assert.equal(new TextDecoder().decode(bytes.subarray(8, 12)), "WAVE");
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 24000);
  assert.equal(view.getInt16(44 + 6, true), 0x7fff);
  assert.equal(view.getInt16(44 + 8, true), -0x8000);
});

test("show_drawcast passes optional initial speed through without altering requests that omit it", async () => {
  const handle = createMcpHandler({ playerBase: "https://player.example/drawcast/" });
  const call = async (args) => {
    const response = await handle(new Request("https://mcp.example/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "show_drawcast", arguments: args } }),
    }));
    const body = await response.text();
    return JSON.parse(body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: ")).slice(6)).result;
  };
  const script = { drawcast: 1, steps: [{ say: "Hello.", do: [{ add: { id: "a", type: "rectangle", x: 100, y: 100, width: 120, height: 80 } }] }] };
  const withoutSpeed = await call({ script });
  assert.equal(withoutSpeed._meta.drawcast.speed, undefined);
  const withSpeed = await call({ script, speed: 1.5 });
  assert.equal(withSpeed._meta.drawcast.speed, 1.5);
});

const DRAWING_STUB = `
const caption = (steps, starts, t) => {
  for (const [i, step] of steps.entries()) for (const c of step?.captions ?? []) if (t >= starts[i] + c.t0 && t < starts[i] + c.t1) return c.text;
  return null;
};
let steps = [], starts = [], ends = [];
window.drawcast = {
  prepare: async () => {},
  load(narration) {
    steps = narration;
    let at = 0.5;
    starts = narration.map((s) => { const start = at; at += (s?.duration ?? 1.2) + 0.35; return start; });
    ends = starts.map((s, i) => (starts[i + 1] ?? at + 1) - 0.05);
    const schedule = { stepStarts: starts, stepEnds: ends, stepDone: ends, duration: at + 1 };
    window.__lastSchedule = schedule;
    return schedule;
  },
  canvas: () => document.createElement("canvas"),
  videoFrame: async () => {},
  show: async (t) => {
    window.__lastShownTime = t;
    return caption(steps, starts, t);
  },
};
`;

test("the chat player's speed control, interactive transcript, and shortcuts", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  const root = path.join(import.meta.dirname, "..");
  const { outputFiles } = await build({
    absWorkingDir: root,
    entryPoints: ["src/player/live.ts"],
    outfile: "live.js",
    bundle: true,
    format: "iife",
    write: false,
    plugins: [{
      name: "drawing-stub",
      setup(b) {
        b.onResolve({ filter: /^\.\/main\.ts$/ }, () => ({ path: "drawing-stub", namespace: "stub" }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: DRAWING_STUB, loader: "js" }));
      },
    }],
  });
  const handle = createMcpHandler({ playerBase: "https://drawcast.example/player/" });
  const resourceResponse = await handle(new Request("https://drawcast.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "ui://drawcast/player-chatgpt.html" } }),
  }));
  const rawResource = await resourceResponse.text();
  const parsedResource = JSON.parse(rawResource.startsWith("{") ? rawResource : rawResource.split("\n").find((l) => l.startsWith("data: ")).slice(6));
  const playerHtml = parsedResource.result.contents[0].text.replace(/<script type="module"[^>]*><\/script>/, "");

  const browser = await launchBrowser();
  t.after(() => browser.close());

  const script = {
    drawcast: 1,
    steps: [
      {
        say: "First the client sends a request across the wire. Then the gateway routes it to the cache.",
        do: [
          { at: "across the wire", send: "wire" },
          { at: "gateway", pulse: "gw" },
        ],
      },
      {
        say: "When the cache misses, the worker queries the primary database and stores the fresh entry.",
        do: [{ at: "primary database", pulse: "db" }],
      },
      {
        say: "Finally the response returns quickly on subsequent reads.",
        do: [{ at: "subsequent reads", pulse: "cache" }],
      },
      {
        say: "Step four adds extra lines so the transcript container scrolls past its max height cleanly.",
        do: [{ at: "scrolls past", pulse: "rail" }],
      },
      {
        say: "Step five finishes the walkthrough and verifies that back-to-current re-engages smoothly.",
        do: [{ at: "re-engages", pulse: "done" }],
      },
    ],
  };

  async function openWith(payload, { width = 760, height = 760, voiceStub = false, recordedStub = false } = {}) {
    const page = await browser.newPage();
    await page.setViewport({ width, height });
    await page.setContent(playerHtml);
    await page.evaluate(({ payload, voiceStub, recordedStub }) => {
      if (voiceStub) {
        window.__utterances = [];
        window.SpeechSynthesisUtterance = class {
          constructor(text) { this.text = text; this.rate = 1; }
        };
        const voice = { lang: "en-US", localService: true, name: "Test Voice", default: true };
        Object.defineProperty(window, "speechSynthesis", {
          configurable: true,
          value: {
            getVoices: () => [voice],
            addEventListener() {},
            speak(u) { window.__utterances.push(u); },
            cancel() {},
          },
        });
      }
      if (recordedStub) {
        window.__audioInstances = [];
        window.__revokedUrls = [];
        const origRevoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = (url) => { window.__revokedUrls.push(url); return origRevoke(url); };
        const OrigAudio = window.Audio;
        window.Audio = class extends OrigAudio {
          constructor(src) {
            super(src);
            window.__audioInstances.push(this);
          }
          play() { return Promise.resolve(); }
        };
        const origFetch = window.fetch.bind(window);
        window.fetch = async (url, init) => {
          if (String(url).startsWith("https://voice.example/")) {
            // Minimal valid 0.5s 8kHz mono PCM WAV
            const samples = 4000;
            const buf = new ArrayBuffer(44 + samples * 2);
            const v = new DataView(buf);
            const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
            w(0, "RIFF"); v.setUint32(4, 36 + samples * 2, true); w(8, "WAVE");
            w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
            v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
            w(36, "data"); v.setUint32(40, samples * 2, true);
            return new Response(buf, { status: 200, headers: { "content-type": "audio/wav" } });
          }
          return origFetch(url, init);
        };
      }
      window.openai = { toolResponseMetadata: { drawcast: payload } };
    }, { payload, voiceStub, recordedStub });
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.waitForSelector(".dc-controls:not([hidden])");
    await page.waitForFunction(() => document.querySelector(".dc-play")?.getAttribute("aria-label") === "Pause");
    return page;
  }

  await t.test("speed button, initial speed, keyboard [ / ], clock rate, and speech synthesis rate all stay in sync", async () => {
    const page = await openWith(
      { script, speed: 1.5, images: {}, math: {}, output: { width: 1280, height: 720 } },
      { voiceStub: true },
    );
    try {
      // Initial speed applied from payload
      assert.equal(await page.$eval(".dc-speed", (el) => el.textContent), "1.5×");
      // Cycle via click: 1.5× -> 2× -> 0.75× -> 1×
      await page.click(".dc-speed");
      assert.equal(await page.$eval(".dc-speed", (el) => el.textContent), "2×");
      await page.click(".dc-speed");
      assert.equal(await page.$eval(".dc-speed", (el) => el.textContent), "0.75×");
      // Keyboard ] steps up: 0.75× -> 1× -> 1.25× -> 1.5× -> 2×
      await page.evaluate(() => document.activeElement?.blur?.());
      await page.keyboard.press("]");
      assert.equal(await page.$eval(".dc-speed", (el) => el.textContent), "1×");
      await page.keyboard.press("]");
      await page.keyboard.press("]");
      await page.keyboard.press("]");
      assert.equal(await page.$eval(".dc-speed", (el) => el.textContent), "2×");
      // Pause, seek to 0, play again at 2× -> the voice (always on) gets SpeechSynthesisUtterance rate = 2
      await page.keyboard.press("k");
      assert.equal(await page.$eval(".dc-play", (el) => el.getAttribute("aria-label")), "Play");
      await page.focus(".dc-seek");
      await page.keyboard.press("Home");
      await page.evaluate(() => {
        document.activeElement?.blur?.();
        window.__utterances.length = 0;
      });
      await page.keyboard.press("k");
      await page.waitForFunction(() => window.__utterances.length > 0);
      assert.equal(await page.evaluate(() => window.__utterances.at(-1).rate), 2);
      // The player has no mute: let the stub voice finish each line at once, so the clock never waits on it,
      // and measure 2× clock speed vs 0.75×
      await page.evaluate(() => {
        const synth = window.speechSynthesis;
        const speak = synth.speak.bind(synth);
        synth.speak = (u) => {
          speak(u);
          u.onend?.();
        };
        window.__utterances.at(-1).onend?.();
      });
      const measureAdvance = async () => {
        const t0 = await page.evaluate(() => window.__lastShownTime ?? 0);
        await new Promise((r) => setTimeout(r, 260));
        const t1 = await page.evaluate(() => window.__lastShownTime ?? 0);
        return t1 - t0;
      };
      const fastAdvance = await measureAdvance();
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      assert.equal(await page.$eval(".dc-speed", (el) => el.textContent), "0.75×");
      const slowAdvance = await measureAdvance();
      assert.ok(fastAdvance > slowAdvance * 1.6, `2× advance (${fastAdvance.toFixed(3)}s) should clearly outpace 0.75× (${slowAdvance.toFixed(3)}s)`);
    } finally {
      await page.close();
    }
  });

  await t.test("recorded voice uses pitch-preserving HTMLAudioElement and revokes Blob URLs on reload", async () => {
    const shortScript = { drawcast: 1, steps: [{ say: "One two three." }] };
    const page = await openWith(
      { script: shortScript, voice: ["https://voice.example/1.wav"], images: {}, math: {}, output: { width: 1280, height: 720 } },
      { recordedStub: true },
    );
    try {
      await page.waitForFunction(() => window.__audioInstances.length === 1);
      const before = await page.evaluate(() => {
        const a = window.__audioInstances[0];
        return { preservesPitch: a.preservesPitch, rate: a.playbackRate, hasBlob: a.src.startsWith("blob:") };
      });
      assert.equal(before.preservesPitch, true);
      assert.equal(before.rate, 1);
      assert.equal(before.hasBlob, true);

      await page.click(".dc-speed"); // 1× -> 1.25×
      const after = await page.evaluate(() => {
        const a = window.__audioInstances[0];
        return { preservesPitch: a.preservesPitch, rate: a.playbackRate };
      });
      assert.equal(after.preservesPitch, true);
      assert.equal(after.rate, 1.25);

      // Loading a new script revokes the previous Blob URL to prevent leaks.
      await page.evaluate((nextPayload) => {
        window.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { _meta: { drawcast: nextPayload } } }, "*");
      }, { script: { drawcast: 1, steps: [{ say: "Second take." }] }, voice: ["https://voice.example/2.wav"], images: {}, math: {}, output: { width: 1280, height: 720 } });
      await page.waitForFunction(() => window.__audioInstances.length === 2);
      assert.ok(await page.evaluate(() => window.__revokedUrls.length >= 1), "previous audio Blob URL was revoked");
    } finally {
      await page.close();
    }
  });

  await t.test("transcript rail starts collapsed, supports 3-level precise jump, filter, anti-scroll-fight, and global shortcuts", async () => {
    const page = await openWith({ script, images: {}, math: {}, output: { width: 1280, height: 720 } });
    try {
      // Pause right away so assertions are deterministic
      await page.click(".dc-play");
      await page.evaluate(() => document.activeElement?.blur?.());

      // Collapsed by default -> preserves iframe height baseline
      assert.equal(await page.$eval(".dc-transcript", (el) => el.hidden), true);
      assert.equal(await page.$eval(".dc-transcript-toggle", (el) => el.getAttribute("aria-expanded")), "false");

      // Toggle open with `T`
      await page.keyboard.press("t");
      assert.equal(await page.$eval(".dc-transcript", (el) => el.hidden), false);
      assert.equal(await page.$eval(".dc-transcript-toggle", (el) => el.getAttribute("aria-expanded")), "true");

      // 1) Click an `at` phrase in another step -> jumps to exact timedToken timestamp
      const anchorTarget = await page.$eval('.dc-step-item[data-step="1"] .dc-anchor', (el) => Number(el.dataset.anchorSeek));
      assert.equal(await page.$eval('.dc-step-item[data-step="1"] .dc-anchor', (el) => el.textContent), "primary database", "a multi-word phrase is one button");
      await page.click('.dc-step-item[data-step="1"] .dc-anchor');
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.05, {}, anchorTarget);
      assert.equal(await page.$eval('.dc-step-item[data-step="1"]', (el) => el.classList.contains("is-active")), true);

      // 2) Click a sentence's time -> jumps to exact cue.t0; the sentence before it reads as already said
      const cueTarget = await page.$eval('.dc-cue[data-cue="s0-c1"]', (el) => Number(el.dataset.seek));
      await page.click('.dc-cue[data-cue="s0-c1"] .dc-cue-time');
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.05, {}, cueTarget);
      assert.equal(await page.$eval('.dc-cue[data-cue="s0-c1"]', (el) => el.classList.contains("is-active")), true);
      assert.equal(await page.$eval('.dc-cue[data-cue="s0-c0"]', (el) => el.classList.contains("is-past")), true);
      assert.equal(await page.$eval('.dc-cue[data-cue="s1-c0"]', (el) => el.classList.contains("is-past")), false);

      // 3) Click an inline highlighted `at` word inside a sentence -> jumps to exact anchorTime
      const inlineTarget = await page.$eval('.dc-cue[data-cue="s0-c0"] .dc-anchor', (el) => Number(el.dataset.anchorSeek));
      await page.click('.dc-cue[data-cue="s0-c0"] .dc-anchor');
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.05, {}, inlineTarget);

      // 4) Click step header -> jumps to step start
      const step2Start = await page.$eval('.dc-step-item[data-step="1"] .dc-step-head', (el) => Number(el.dataset.seek));
      await page.click('.dc-step-item[data-step="1"] .dc-step-head');
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.05, {}, step2Start);

      // Global step arrows ↑ / ↓ and ±5s ← / →
      await page.evaluate(() => document.activeElement?.blur?.());
      await page.keyboard.press("ArrowDown");
      const step3Start = await page.evaluate(() => window.__lastSchedule.stepStarts[2]);
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.05, {}, step3Start);
      await page.keyboard.press("ArrowUp");
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.05, {}, step2Start);
      const beforeRight = await page.evaluate(() => window.__lastShownTime);
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.1, {}, beforeRight + 5);
      await page.keyboard.press("ArrowLeft");
      await page.waitForFunction((want) => Math.abs((window.__lastShownTime ?? -1) - want) < 0.1, {}, beforeRight);

      // Anti-scroll-fight: user wheel releases auto-follow and surfaces "Back to current"
      assert.equal(await page.$eval(".dc-transcript-follow", (el) => el.hidden), true);
      await page.$eval(".dc-transcript-list", (el) => {
        el.dispatchEvent(new WheelEvent("wheel", { deltaY: 120, bubbles: true }));
      });
      assert.equal(await page.$eval(".dc-transcript-follow", (el) => el.hidden), false);
      await page.click(".dc-transcript-follow");
      assert.equal(await page.$eval(".dc-transcript-follow", (el) => el.hidden), true);
      // The list's own smooth scroll back to the current line does not count as the reader scrolling away.
      await new Promise((r) => setTimeout(r, 900));
      assert.equal(await page.$eval(".dc-transcript-follow", (el) => el.hidden), true);

      // `/` focuses filter input; typing shortcuts inside input does NOT trigger player actions
      await page.evaluate(() => document.activeElement?.blur?.());
      await page.keyboard.press("/");
      assert.equal(await page.evaluate(() => document.activeElement?.className), "dc-transcript-filter");
      await page.keyboard.type("primary database");
      assert.equal(await page.$eval(".dc-play", (el) => el.getAttribute("aria-label")), "Play", "typing inside filter did not trigger Space/K");
      assert.equal(await page.$eval(".dc-transcript", (el) => el.hidden), false, "typing 't' inside filter did not close transcript");
      assert.equal(await page.$$eval(".dc-step-item", (els) => els.length), 1);
      assert.ok((await page.$$eval(".dc-match", (els) => els.length)) >= 1, "matched text is highlighted");

      // Unmatched filter shows honest empty message
      await page.keyboard.press("Escape"); // clears filter
      assert.equal(await page.$eval(".dc-transcript-filter", (el) => el.value), "");
      assert.equal(await page.$$eval(".dc-step-item", (els) => els.length), 5);
      await page.keyboard.type("zzzz-no-hit");
      assert.equal(await page.$eval(".dc-transcript-empty", (el) => el.hidden), false);

      // Narrow 320px viewport keeps controls single-row with zero horizontal overflow
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.setViewport({ width: 320, height: 740 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const narrow = await page.evaluate(() => ({
        controlsOverflow: document.querySelector(".dc-controls").scrollWidth > document.querySelector(".dc-controls").clientWidth + 1,
        pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      }));
      assert.equal(narrow.controlsOverflow, false, "controls stay inside 320px without horizontal overflow");
      assert.equal(narrow.pageOverflow, false, "page has zero horizontal overflow at 320px");
    } finally {
      await page.close();
    }
  });
});
