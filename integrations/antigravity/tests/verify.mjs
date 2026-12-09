/**
 * Zero-dependency test suite for the Drawcast Antigravity plugin (`integrations/antigravity/`).
 * Run with: `node --test integrations/antigravity/tests/verify.mjs`
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { dirname, join, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import {
  PLAYER_URI,
  encodeShareUrl,
  decodeShareUrl,
  parseUpstreamMcpBody,
  getPlayerHtml,
  handleToolCall,
  TOOLS,
} from "../bin/server.mjs";
import {
  DEFAULT_ASSET_PATH,
  DEFAULT_LIVE_SCRIPT,
  extractUpstreamPlayerAssets,
  buildPlayerHtml,
} from "../bin/player-ui.mjs";
import {
  MAX_TTS_CHUNK_CHARS,
  clearVoiceCache,
  splitTextForTts,
  parseWav,
  buildWavBuffer,
  concatWavBuffers,
  getVoiceStatus,
  synthesizeVoiceStep,
} from "../bin/voice-proxy.mjs";
import {
  clampSpeed,
  stepSpeed,
  cycleSpeed,
  fitStepTiming,
  buildTranscriptTimeline,
  findActiveTranscriptPosition,
  filterTranscript,
} from "../bin/transcript-timeline.mjs";
import {
  DrawcastLibrary,
  LibraryError,
  canonicalJson,
  resolveLibraryDir,
  videoIdForScript,
} from "../bin/library.mjs";
import { startUpstreamMock } from "./harness.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(__dirname, "..");
const SERVER_PATH = join(PLUGIN_ROOT, "bin", "server.mjs");

function makeToneWav(durationSec = 0.6, sampleRate = 24000, channels = 1) {
  const frames = Math.max(1, Math.round(durationSec * sampleRate));
  const pcm = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 6000);
    for (let ch = 0; ch < channels; ch++) {
      pcm.writeInt16LE(sample, (i * channels + ch) * 2);
    }
  }
  return buildWavBuffer(pcm, { channels, sampleRate, bitsPerSample: 16 });
}

async function startMockOpenAiTtsServer(options = {}) {
  const calls = [];
  const healthCalls = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      healthCalls.push({ authorization: req.headers.authorization || null });
      if (options.healthStatus) {
        res.writeHead(options.healthStatus, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: options.healthStatus === 200 ? "ok" : "auth" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/v1/audio/speech") {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let parsed = {};
        try {
          parsed = JSON.parse(raw);
        } catch {
          // ignore
        }
        calls.push({
          authorization: req.headers.authorization || null,
          body: parsed,
        });
        if (options.failWithBody) {
          res.writeHead(500, { "content-type": "text/plain" });
          res.end(options.failWithBody);
          return;
        }
        const wav = options.rawWavBuffer ?? makeToneWav(options.clipDurationSec ?? 0.5, 24000, 1);
        res.writeHead(200, { "content-type": "audio/wav", "content-length": wav.length });
        res.end(wav);
      });
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    speechUrl: `http://127.0.0.1:${port}/v1/audio/speech`,
    calls,
    healthCalls,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections?.();
        server.close(r);
      }),
  };
}

function makeTempDir(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function spawnMcpClient(extraEnv = {}) {
  // Every played script is saved to the local library: never let a test write to the real home directory.
  const libraryDir = extraEnv.DRAWCAST_LIBRARY_DIR ?? makeTempDir("drawcast-agy-lib-");
  const child = spawn(process.execPath, [SERVER_PATH], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...extraEnv, DRAWCAST_LIBRARY_DIR: libraryDir },
  });
  const rl = createInterface({ input: child.stdout });
  const waiters = new Map();
  const stderrLines = [];

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    const waiter = waiters.get(msg.id);
    if (waiter) {
      waiters.delete(msg.id);
      waiter(msg);
    }
  });
  child.stderr.on("data", (chunk) => stderrLines.push(chunk.toString("utf8")));

  let seq = 1;
  const request = (method, params) => {
    const id = seq++;
    return new Promise((resolveReq, rejectReq) => {
      const timer = setTimeout(() => {
        waiters.delete(id);
        rejectReq(new Error(`Timed out waiting for JSON-RPC response to ${method}`));
      }, 25_000);
      waiters.set(id, (msg) => {
        clearTimeout(timer);
        resolveReq(msg);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  };
  const notify = (method, params = {}) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  };
  const close = async () => {
    rl.close();
    child.stdin.end();
    await new Promise((r) => {
      const timer = setTimeout(() => {
        child.kill();
        r();
      }, 3000);
      child.once("exit", () => {
        clearTimeout(timer);
        r();
      });
    });
  };

  return { request, notify, close, stderrLines, libraryDir };
}

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.DRAWCAST_CHROME,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

const SAMPLE_TEST_SCRIPT = {
  drawcast: 1,
  title: "DNS Resolution Flow",
  steps: [
    {
      say: "Your browser asks a recursive resolver for the IP address of example.com.",
      do: [
        {
          at: "browser",
          add: { id: "browser", type: "rectangle", x: 120, y: 320, width: 220, height: 100, label: "Browser", color: "blue" },
        },
        {
          at: "resolver",
          add: { id: "resolver", type: "rectangle", x: 530, y: 110, width: 240, height: 100, label: "DNS Resolver", color: "teal" },
        },
        { at: "example.com", add: { id: "q1", type: "arrow", from: "browser", to: "resolver", label: "DNS" } },
      ],
    },
    {
      say: "The resolver returns 93.184.216.34, so the browser connects directly to the origin server.",
      do: [
        { at: "93.184.216.34", send: "q1" },
        {
          at: "connects",
          add: { id: "origin", type: "rectangle", x: 920, y: 320, width: 240, height: 100, label: "Origin Server", color: "green" },
        },
        { at: "origin", add: { id: "conn", type: "arrow", from: "browser", to: "origin", label: "HTTPS" } },
      ],
    },
  ],
};

const APP_LIBRARY_TOOL_NAMES = [
  "drawcast_library_list",
  "drawcast_library_get",
  "drawcast_library_rename",
  "drawcast_library_delete",
  "drawcast_playlist_create",
  "drawcast_playlist_rename",
  "drawcast_playlist_delete",
  "drawcast_playlist_add",
  "drawcast_playlist_remove",
  "drawcast_playlist_reorder",
  "drawcast_pack_export",
  "drawcast_pack_import",
  "drawcast_prefs_get",
  "drawcast_prefs_set",
];

const ZH_TEST_SCRIPT = {
  drawcast: 1,
  title: "TCP 三次握手",
  steps: [
    {
      say: "客户端先发出 SYN，请求和服务器建立连接。",
      do: [
        { at: "客户端", add: { id: "client", type: "rectangle", x: 150, y: 280, width: 220, height: 100, label: "客户端", color: "blue" } },
        { at: "服务器", add: { id: "server", type: "rectangle", x: 910, y: 280, width: 220, height: 100, label: "服务器", color: "green" } },
      ],
    },
    {
      say: "服务器回一个确认，客户端再确认一次，连接就建立好了。",
      do: [
        { at: "回一个确认", add: { id: "ack", type: "arrow", from: "server", to: "client", label: "SYN-ACK" } },
        { at: "建立好了", pulse: "server" },
      ],
    },
  ],
};

const CACHE_TEST_SCRIPT = {
  drawcast: 1,
  title: "How a CDN Cache Works",
  steps: [
    {
      say: "A visitor asks the edge cache for a page.",
      do: [
        { at: "visitor", add: { id: "user", type: "rectangle", x: 150, y: 280, width: 220, height: 100, label: "Visitor", color: "blue" } },
        { at: "edge cache", add: { id: "edge", type: "rectangle", x: 530, y: 280, width: 220, height: 100, label: "Edge cache", color: "teal" } },
      ],
    },
    {
      say: "On a miss, the edge fetches the page from the origin and keeps a copy.",
      do: [
        { at: "origin", add: { id: "origin", type: "rectangle", x: 910, y: 280, width: 220, height: 100, label: "Origin", color: "green" } },
        { at: "keeps a copy", add: { id: "fill", type: "arrow", from: "origin", to: "edge", label: "fill" } },
      ],
    },
  ],
};

function payloadFor(script) {
  return { script, images: {}, math: {}, output: { width: 1280, height: 720, fps: 30 } };
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

test("1. Manifests, logo, and skill conform to Antigravity plugin schema", () => {
  const pluginJson = JSON.parse(readFileSync(join(PLUGIN_ROOT, "plugin.json"), "utf8"));
  const allowedKeys = new Set([
    "name",
    "displayName",
    "description",
    "version",
    "logo",
    "suggestedPrompts",
    "author",
    "homepage",
    "repository",
    "disabled",
  ]);
  for (const k of Object.keys(pluginJson)) {
    assert.ok(allowedKeys.has(k), `Unexpected plugin.json key: ${k}`);
  }
  assert.equal(pluginJson.name, "drawcast");
  assert.ok(pluginJson.displayName);
  assert.ok(pluginJson.description);
  assert.ok(pluginJson.version);
  assert.ok(Array.isArray(pluginJson.suggestedPrompts));
  assert.ok(pluginJson.suggestedPrompts.length >= 1 && pluginJson.suggestedPrompts.length <= 3);

  const mcpCfg = JSON.parse(readFileSync(join(PLUGIN_ROOT, "mcp_config.json"), "utf8"));
  assert.equal(mcpCfg.mcpServers.drawcast.command, "node");
  assert.deepEqual(mcpCfg.mcpServers.drawcast.args, ["${PLUGIN_ROOT}/bin/server.mjs"]);

  assert.ok(existsSync(join(PLUGIN_ROOT, "assets", "logo.svg")));
  const skillMd = readFileSync(join(PLUGIN_ROOT, "skills", "drawcast", "SKILL.md"), "utf8");
  assert.match(skillMd, /read_drawcast_guide/);
  assert.match(skillMd, /show_drawcast/);
});

test("2. Upstream MCP parser (JSON + SSE) and export share URL round-trip", () => {
  const jsonRes = parseUpstreamMcpBody(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }), "application/json");
  assert.deepEqual(jsonRes.result, { ok: true });

  const sseBody = [
    ": keepalive",
    "event: message",
    'data: {"jsonrpc":"2.0","method":"notifications/progress","params":{"progress":1}}',
    "",
    "event: message",
    'data: {"jsonrpc":"2.0","id":2,"result":{"answer":42}}',
    "",
    "data: [DONE]",
  ].join("\n");
  const sseRes = parseUpstreamMcpBody(sseBody, "text/event-stream");
  assert.deepEqual(sseRes.result, { answer: 42 });

  const payload = {
    script: SAMPLE_TEST_SCRIPT,
    images: {},
    math: {},
    output: { width: 1280, height: 720, fps: 30 },
  };
  const shareUrl = encodeShareUrl(payload);
  assert.ok(shareUrl && shareUrl.startsWith("https://drawcast.me/export#"));
  assert.deepEqual(decodeShareUrl(shareUrl), payload);
});

test("3. Voice proxy: text splitting, WAV header validation, frame alignment, and OpenAI TTS mock", async () => {
  clearVoiceCache();

  const longZh = "画一个演示图，展示客户端如何把请求发往缓存层和数据库层。".repeat(22);
  assert.ok(longZh.length > MAX_TTS_CHUNK_CHARS);
  const zhChunks = splitTextForTts(longZh);
  assert.ok(zhChunks.length >= 2);
  for (const c of zhChunks) assert.ok(c.length <= MAX_TTS_CHUNK_CHARS);

  const longEn = "The client sends a request to the edge cache before reaching the primary database cluster. ".repeat(8);
  const enChunks = splitTextForTts(longEn);
  assert.ok(enChunks.length >= 2);
  for (const c of enChunks) assert.ok(c.length <= MAX_TTS_CHUNK_CHARS);

  // WAV stitching & duration check
  const w1 = makeToneWav(0.4, 24000, 1);
  const w2 = makeToneWav(0.3, 24000, 1);
  const stitched = concatWavBuffers([w1, w2], 60);
  assert.equal(stitched.sampleRate, 24000);
  assert.equal(stitched.channels, 1);
  assert.ok(Math.abs(stitched.durationSec - 0.76) < 0.01);

  // Hardening: reject invalid channels, sampleRate, and blockAlign
  const badCh = Buffer.from(w1);
  badCh.writeUInt16LE(0, 22);
  assert.throws(() => parseWav(badCh), /channel count/i);
  badCh.writeUInt16LE(9, 22);
  assert.throws(() => parseWav(badCh), /channel count/i);

  const badSr = Buffer.from(w1);
  badSr.writeUInt32LE(4000, 24);
  assert.throws(() => parseWav(badSr), /sample rate/i);
  badSr.writeUInt32LE(384000, 24);
  assert.throws(() => parseWav(badSr), /sample rate/i);

  const badAlign = Buffer.from(w1);
  badAlign.writeUInt16LE(3, 32);
  assert.throws(() => parseWav(badAlign), /blockAlign/i);

  // Hardening: odd-byte PCM data aligns down cleanly to blockAlign multiple
  const oddPcm = Buffer.alloc(101, 7);
  const oddHeader = Buffer.alloc(44);
  oddHeader.write("RIFF", 0, 4, "ascii");
  oddHeader.writeUInt32LE(36 + oddPcm.length, 4);
  oddHeader.write("WAVE", 8, 4, "ascii");
  oddHeader.write("fmt ", 12, 4, "ascii");
  oddHeader.writeUInt32LE(16, 16);
  oddHeader.writeUInt16LE(1, 20);
  oddHeader.writeUInt16LE(1, 22);
  oddHeader.writeUInt32LE(24000, 24);
  oddHeader.writeUInt32LE(48000, 28);
  oddHeader.writeUInt16LE(2, 32);
  oddHeader.writeUInt16LE(16, 34);
  oddHeader.write("data", 36, 4, "ascii");
  oddHeader.writeUInt32LE(oddPcm.length, 40);
  const parsedOdd = parseWav(Buffer.concat([oddHeader, oddPcm]));
  assert.equal(parsedOdd.pcmData.length, 100);
  assert.equal(parsedOdd.pcmData.length % parsedOdd.blockAlign, 0);

  // Unconfigured -> honest browser fallback
  const unconfigured = await getVoiceStatus({ ttsUrl: "" });
  assert.equal(unconfigured.engine, "browser");
  assert.equal(unconfigured.ready, true);

  // Non-http(s) scheme -> honest browser fallback
  const badScheme = await getVoiceStatus({ ttsUrl: "file:///tmp/speech.wav" });
  assert.equal(badScheme.engine, "browser");
  assert.match(badScheme.details, /http:\/\/ or https:\/\//);

  // Unreachable port -> honest browser fallback
  const offline = await getVoiceStatus({ ttsUrl: "http://127.0.0.1:1/v1/audio/speech" });
  assert.equal(offline.engine, "browser");

  // Auth-gated gateway (/health returns 401/403) + Authorization header sent on probe
  const authMock = await startMockOpenAiTtsServer({ healthStatus: 401, rawWavBuffer: Buffer.concat([oddHeader, oddPcm]) });
  try {
    const authStatus = await getVoiceStatus({
      ttsUrl: authMock.speechUrl,
      ttsApiKey: "sk-auth-gateway",
    });
    assert.equal(authStatus.engine, "openai-tts");
    assert.equal(authMock.healthCalls[0]?.authorization, "Bearer sk-auth-gateway");

    // Single-chunk response must be rebuilt as canonical frame-aligned WAV
    const singleOdd = await synthesizeVoiceStep("Short clip.", {
      ttsUrl: authMock.speechUrl,
      ttsApiKey: "sk-auth-gateway",
      bypassCache: true,
    });
    assert.equal(singleOdd.ok, true);
    const rebuilt = Buffer.from(singleOdd.base64, "base64");
    assert.equal(rebuilt.length, 44 + 100);
    assert.equal((rebuilt.length - 44) % 2, 0);
  } finally {
    await authMock.close();
  }

  // Live mock OpenAI-compatible server with Bearer auth + caching + secret safety
  const secretKey = "sk-test-secret-never-echo";
  const mock = await startMockOpenAiTtsServer({ clipDurationSec: 0.45 });
  try {
    const status = await getVoiceStatus({
      ttsUrl: mock.speechUrl,
      ttsModel: "breeze-tts-2",
      ttsVoice: "default",
      ttsApiKey: secretKey,
    });
    assert.equal(status.engine, "openai-tts");
    assert.equal(status.ready, true);
    assert.ok(!status.details.includes(secretKey), "API key must never appear in status.details");

    const syn1 = await synthesizeVoiceStep(longEn, {
      ttsUrl: mock.speechUrl,
      ttsModel: "breeze-tts-2",
      ttsVoice: "default",
      ttsApiKey: secretKey,
    });
    assert.equal(syn1.ok, true);
    assert.equal(syn1.cached, false);
    assert.equal(syn1.engine, "openai-tts");
    assert.ok(mock.calls.length >= 2, "Long narration must be split into multiple TTS requests");
    assert.equal(mock.calls[0].authorization, `Bearer ${secretKey}`);
    assert.equal(mock.calls[0].body.response_format, "wav");
    assert.equal(mock.calls[0].body.model, "breeze-tts-2");

    const callsBeforeCacheHit = mock.calls.length;
    const syn2 = await synthesizeVoiceStep(longEn, {
      ttsUrl: mock.speechUrl,
      ttsModel: "breeze-tts-2",
      ttsVoice: "default",
      ttsApiKey: secretKey,
    });
    assert.equal(syn2.ok, true);
    assert.equal(syn2.cached, true);
    assert.equal(mock.calls.length, callsBeforeCacheHit, "LRU cache hit must not call upstream again");
  } finally {
    await mock.close();
  }

  // Error redaction check: secret echoed by broken upstream is redacted
  const errMock = await startMockOpenAiTtsServer({ failWithBody: `Bad key ${secretKey}` });
  try {
    const failed = await synthesizeVoiceStep("Hello world.", {
      ttsUrl: errMock.speechUrl,
      ttsApiKey: secretKey,
      bypassCache: true,
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.engine, "browser");
    assert.ok(!failed.error.includes(secretKey), "API key must be redacted from error text");
    assert.match(failed.error, /\[redacted\]/);
  } finally {
    await errMock.close();
  }
});

test("4. Transcript timeline, speed math, fitStepTiming, and search filter", () => {
  assert.equal(clampSpeed(10), 4);
  assert.equal(clampSpeed(0.1), 0.25);
  assert.equal(clampSpeed(Number.NaN), 1);
  assert.equal(stepSpeed(1, 1), 1.25);
  assert.equal(stepSpeed(1, -1), 0.75);
  assert.equal(cycleSpeed(1.5), 2);
  assert.equal(cycleSpeed(2), 0.75);

  const fitted = fitStepTiming("First sentence here. Second sentence follows.", 6.0);
  assert.ok(fitted);
  assert.equal(fitted.captions.length, 2);
  assert.ok(Math.abs(fitted.duration - 6.0) < 0.001);
  assert.ok(Math.abs(fitted.captions[1].t1 - 6.0) < 0.001);

  const stepAudios = SAMPLE_TEST_SCRIPT.steps.map((s) => fitStepTiming(s.say, 4.0));
  const schedule = { duration: 8.5, stepStarts: [0, 4.5], stepEnds: [4.0, 8.5] };
  const timeline = buildTranscriptTimeline(SAMPLE_TEST_SCRIPT, stepAudios, schedule);
  assert.equal(timeline.length, 2);
  assert.ok(timeline[0].cues.some((c) => c.label === "browser"));
  assert.ok(timeline[0].cues.some((c) => c.label === "resolver"));
  assert.ok(timeline[1].cues.some((c) => c.label === "origin"));

  const pos = findActiveTranscriptPosition(timeline, 5.0);
  assert.equal(pos.stepIndex, 1);
  assert.equal(pos.sentenceId, "s-1-0");
  assert.ok(pos.wordIndex >= 0);

  const hits = filterTranscript(timeline, "93.184.216.34");
  assert.equal(hits.length, 1);
  assert.equal(hits[0].index, 1);
});

test("5. Player HTML security hardening: origin check, script breakout escape, valid inline JS", () => {
  // Reject spoofed origins
  const spoofedHtml = `
    <script>window.EXCALIDRAW_ASSET_PATH = "https://drawcast.me.attacker.invalid/player/";</script>
    <script type="module" src="https://drawcast.me.attacker.invalid/player/live.js"></script>
  `;
  const extractedSpoof = extractUpstreamPlayerAssets(spoofedHtml);
  assert.equal(extractedSpoof.assetPath, DEFAULT_ASSET_PATH);
  assert.equal(extractedSpoof.liveScript, DEFAULT_LIVE_SCRIPT);

  // Accept valid https://drawcast.me origin
  const validHtml = `
    <script>window.EXCALIDRAW_ASSET_PATH = "https://drawcast.me/player/v2/";</script>
    <script type="module" src="https://drawcast.me/player/v2/live.js"></script>
  `;
  const extractedValid = extractUpstreamPlayerAssets(validHtml);
  assert.equal(extractedValid.assetPath, "https://drawcast.me/player/v2/");
  assert.equal(extractedValid.liveScript, "https://drawcast.me/player/v2/live.js");

  // Escape `<` inside inline script (both URL encoding and \u003c replacement prevent script-tag breakout)
  const breakoutAttempt = `<script>window.EXCALIDRAW_ASSET_PATH = "https://drawcast.me/player/</script><svg>";</script>`;
  const builtSafe = buildPlayerHtml(breakoutAttempt);
  assert.ok(!builtSafe.includes("</script><svg>"), "Raw </script> breakout must never appear in player HTML");
  assert.ok(
    builtSafe.includes("%3C/script%3E") || builtSafe.includes("\\u003c/script>"),
    "Angle brackets in assetPath must be neutralized",
  );
  assert.ok(!builtSafe.includes("innerHTML"), "Player UI must not use innerHTML");
  assert.ok(!builtSafe.includes("eval("), "Player UI must not use eval(");

  // Every inline <script> block must parse cleanly as valid JS
  const html = buildPlayerHtml();
  const scriptRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let count = 0;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    count++;
    assert.doesNotThrow(() => new vm.Script(m[1]), `Inline script #${count} must parse cleanly`);
  }
  assert.ok(count >= 2, "Expected at least 2 inline scripts");
});

test("6. Real stdio JSON-RPC MCP server E2E (welcome, App-only TTS tools, live drawcast.me validation)", async () => {
  const mockTts = await startMockOpenAiTtsServer({ clipDurationSec: 0.55 });
  const client = spawnMcpClient({
    DRAWCAST_TTS_URL: mockTts.speechUrl,
    DRAWCAST_TTS_MODEL: "breeze-tts-2",
    DRAWCAST_TTS_VOICE: "default",
  });

  try {
    const init = await client.request("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "verify-test", version: "1.0.0" },
    });
    assert.equal(init.result.serverInfo.name, "drawcast");
    client.notify("notifications/initialized");

    const ping = await client.request("ping", {});
    assert.deepEqual(ping.result, {});

    const toolsRes = await client.request("tools/list", {});
    const tools = toolsRes.result.tools;
    const byName = new Map(tools.map((t) => [t.name, t]));
    assert.deepEqual([...byName.keys()], [
      "read_drawcast_guide",
      "show_drawcast",
      "drawcast_voice_status",
      "drawcast_voice_step",
      ...APP_LIBRARY_TOOL_NAMES,
    ]);

    const showTool = byName.get("show_drawcast");
    assert.equal(showTool._meta.ui.resourceUri, PLAYER_URI);
    assert.equal(showTool._meta["com.google.antigravity/ui"].entrypoints[0].type, "aux_pane");
    assert.equal(showTool.inputSchema.required, undefined, "show_drawcast must keep all args optional");
    assert.deepEqual(byName.get("drawcast_voice_status")._meta.ui.visibility, ["app"]);
    assert.deepEqual(byName.get("drawcast_voice_step")._meta.ui.visibility, ["app"]);

    // Empty show_drawcast({}) opens honest idle welcome pane
    const emptyShow = await client.request("tools/call", { name: "show_drawcast", arguments: {} });
    assert.equal(emptyShow.result.isError, undefined);
    assert.equal(emptyShow.result.structuredContent.mode, "welcome");
    assert.equal(emptyShow.result.structuredContent.drawcast, null);

    // Out-of-range speed rejected cleanly
    const badSpeed = await client.request("tools/call", { name: "show_drawcast", arguments: { speed: 9 } });
    assert.equal(badSpeed.result.isError, true);

    // Non-object JSON string script with title returns standard tool error (not JSON-RPC -32603)
    const nullScript = await client.request("tools/call", {
      name: "show_drawcast",
      arguments: { script: "null", title: "Should fail cleanly" },
    });
    assert.equal(nullScript.error, undefined);
    assert.equal(nullScript.result.isError, true);

    const arrScript = await client.request("tools/call", {
      name: "show_drawcast",
      arguments: { script: "[]", title: "Should fail cleanly" },
    });
    assert.equal(arrScript.error, undefined);
    assert.equal(arrScript.result.isError, true);

    // App-only TTS tools over stdio
    const vStatus = await client.request("tools/call", { name: "drawcast_voice_status", arguments: {} });
    assert.equal(vStatus.result.structuredContent.engine, "openai-tts");

    const vStep = await client.request("tools/call", {
      name: "drawcast_voice_step",
      arguments: { text: "Testing OpenAI compatible speech synthesis." },
    });
    assert.equal(vStep.result.structuredContent.ok, true);
    assert.equal(vStep.result.structuredContent.mime, "audio/wav");
    assert.ok(vStep.result.structuredContent.base64.length > 100);

    // Resources list & read
    const resList = await client.request("resources/list", {});
    assert.equal(resList.result.resources[0].uri, PLAYER_URI);
    const resRead = await client.request("resources/read", { uri: PLAYER_URI });
    const entry = resRead.result.contents[0];
    assert.equal(entry.mimeType, "text/html;profile=mcp-app");
    assert.ok(entry._meta.ui.csp.resourceDomains.includes("https://drawcast.me"));
    assert.ok(entry.text.includes("EXCALIDRAW_ASSET_PATH"));

    // Live drawcast.me upstream check (unless explicitly skipped)
    if (process.env.DRAWCAST_SKIP_LIVE !== "1") {
      const guide = await client.request("tools/call", { name: "read_drawcast_guide", arguments: {} });
      assert.equal(guide.result.isError, undefined);
      assert.ok(guide.result.content[0].text.length > 200);

      const liveShow = await client.request("tools/call", {
        name: "show_drawcast",
        arguments: { script: SAMPLE_TEST_SCRIPT, speed: 1.25 },
      });
      assert.equal(liveShow.result.isError, undefined);
      assert.equal(liveShow.result.structuredContent.mode, "play");
      assert.equal(liveShow.result.structuredContent.speed, 1.25);
      assert.ok(liveShow.result.structuredContent.drawcast);
      assert.ok(liveShow.result._meta.drawcast);
      assert.ok(liveShow.result.structuredContent.shareUrl.startsWith("https://drawcast.me/export#"));
      const decoded = decodeShareUrl(liveShow.result.structuredContent.shareUrl);
      assert.equal(decoded.script.steps.length, 2);

      // Validate the embedded SAMPLE_DEMO_SCRIPT in player-ui.mjs against live drawcast.me
      const demoMatch = entry.text.match(/const SAMPLE_DEMO_SCRIPT = (\{[\s\S]*?\n  \});/);
      assert.ok(demoMatch, "SAMPLE_DEMO_SCRIPT should be present in player HTML");
      const demoObj = vm.runInNewContext(`(${demoMatch[1]})`);
      const demoRes = await client.request("tools/call", {
        name: "show_drawcast",
        arguments: { script: demoObj },
      });
      assert.equal(demoRes.result.isError, undefined, "Built-in SAMPLE_DEMO_SCRIPT must pass live drawcast.me validation");

    }
  } finally {
    await client.close();
    await mockTts.close();
    rmSync(client.libraryDir, { recursive: true, force: true });
  }
});

test("7. Headless Chrome E2E: live player render, speed/pitch, transcript jumps, immediate wheel unlock, themes", async (t) => {
  const chromePath = findChromeBinary();
  if (!chromePath) {
    t.skip("No Chrome/Chromium/Edge binary found on this machine");
    return;
  }

  const mockTts = await startMockOpenAiTtsServer({ clipDurationSec: 1.4 });
  const playerHtml = await getPlayerHtml({ bypassCache: true });

  // Prepare a real validated payload from live drawcast.me (or fallback if skipped)
  let validatedPayload = null;
  let shareUrl = null;
  if (process.env.DRAWCAST_SKIP_LIVE !== "1") {
    const client = spawnMcpClient();
    try {
      await client.request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "chrome-e2e", version: "1.0" } });
      const res = await client.request("tools/call", {
        name: "show_drawcast",
        arguments: { script: SAMPLE_TEST_SCRIPT, speed: 1.25 },
      });
      assert.equal(res.result.isError, undefined);
      validatedPayload = res.result.structuredContent.drawcast;
      shareUrl = res.result.structuredContent.shareUrl;
    } finally {
      await client.close();
      rmSync(client.libraryDir, { recursive: true, force: true });
    }
  } else {
    validatedPayload = {
      script: SAMPLE_TEST_SCRIPT,
      images: {},
      math: {},
      output: { width: 1280, height: 720, fps: 30 },
    };
    shareUrl = encodeShareUrl(validatedPayload);
  }

  const wavBase64 = makeToneWav(1.4, 24000, 1).toString("base64");

  const hostHtml = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;}iframe{width:100%;height:960px;border:0;display:block;}</style></head>
<body>
<iframe id="app"></iframe>
<script>
  const iframe = document.getElementById("app");
  window.__hostLog = [];
  window.__appInitialized = false;

  window.addEventListener("message", (event) => {
    const msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    window.__hostLog.push(msg);

    if (msg.method === "ui/initialize") {
      iframe.contentWindow.postMessage({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          hostCapabilities: { openLinks: {}, serverTools: {} },
          hostContext: { theme: "light" }
        }
      }, "*");
      return;
    }
    if (msg.method === "ui/notifications/initialized") {
      window.__appInitialized = true;
      return;
    }
    if (msg.method === "tools/call") {
      const name = msg.params && msg.params.name;
      if (name === "drawcast_voice_status") {
        iframe.contentWindow.postMessage({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            structuredContent: {
              engine: "openai-tts",
              label: "Local TTS (breeze-tts-2)",
              ready: true,
              details: "mock"
            }
          }
        }, "*");
        return;
      }
      if (name === "drawcast_voice_step") {
        iframe.contentWindow.postMessage({
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            structuredContent: {
              ok: true,
              engine: "openai-tts",
              label: "Local TTS (breeze-tts-2)",
              mime: "audio/wav",
              base64: ${JSON.stringify(wavBase64)},
              durationSec: 1.4,
              byteLength: 67244,
              sampleRate: 24000,
              channels: 1
            }
          }
        }, "*");
        return;
      }
    }
    if (msg.id !== undefined && msg.method) {
      iframe.contentWindow.postMessage({ jsonrpc: "2.0", id: msg.id, result: {} }, "*");
    }
  });

  window.__sendToolResult = (payload, shareUrl, speed) => {
    iframe.contentWindow.postMessage({
      jsonrpc: "2.0",
      method: "ui/notifications/tool-result",
      params: {
        structuredContent: { mode: "play", speed, shareUrl, drawcast: payload },
        _meta: { mode: "play", speed, shareUrl, drawcast: payload }
      }
    }, "*");
  };
  window.__setTheme = (theme) => {
    iframe.contentWindow.postMessage({
      jsonrpc: "2.0",
      method: "ui/notifications/host-context-changed",
      params: { theme }
    }, "*");
  };
  iframe.src = "/player.html";
</script>
</body>
</html>`;

  const hostServer = createServer((req, res) => {
    if (req.url === "/player.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(playerHtml);
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(hostHtml);
  });
  await new Promise((r) => hostServer.listen(0, "127.0.0.1", r));
  const { port } = hostServer.address();

  const userDataDir = mkdtempSync(join(tmpdir(), "drawcast-agy-chrome-"));
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "--window-size=420,960",
      `http://127.0.0.1:${port}/`,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  let ws = null;
  try {
    const wsUrl = await new Promise((resolveWs, rejectWs) => {
      let buf = "";
      const timer = setTimeout(() => rejectWs(new Error("Chrome did not expose DevTools WS URL")), 15_000);
      const onData = (chunk) => {
        buf += chunk.toString("utf8");
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolveWs(m[1]);
        }
      };
      chrome.stderr.on("data", onData);
      chrome.stdout.on("data", onData);
      chrome.once("exit", (code) => {
        clearTimeout(timer);
        rejectWs(new Error(`Chrome exited early (${code}): ${buf.slice(0, 300)}`));
      });
    });

    const debugOrigin = new URL(wsUrl).origin.replace(/^ws:/, "http:");
    let pageTarget = null;
    for (let i = 0; i < 40; i++) {
      const targets = await fetch(`${debugOrigin}/json/list`).then((r) => r.json());
      pageTarget = targets.find((x) => x.type === "page" && x.url.startsWith(`http://127.0.0.1:${port}`));
      if (pageTarget?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(pageTarget?.webSocketDebuggerUrl, "Could not locate Chrome page target");

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((r, rej) => {
      ws.addEventListener("open", r, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });

    let cdpId = 1;
    const cdpPending = new Map();
    ws.addEventListener("message", (ev) => {
      const data = JSON.parse(typeof ev.data === "string" ? ev.data : ev.data.toString());
      if (data.id && cdpPending.has(data.id)) {
        const { resolveCdp, rejectCdp } = cdpPending.get(data.id);
        cdpPending.delete(data.id);
        if (data.error) rejectCdp(new Error(data.error.message));
        else resolveCdp(data.result);
      }
    });
    const cdp = (method, params = {}) =>
      new Promise((resolveCdp, rejectCdp) => {
        const id = cdpId++;
        cdpPending.set(id, { resolveCdp, rejectCdp });
        ws.send(JSON.stringify({ id, method, params }));
      });
    const evalJs = async (expression) => {
      const out = await cdp("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (out.exceptionDetails) {
        throw new Error(`Browser exception: ${out.exceptionDetails.text} ${out.exceptionDetails.exception?.description || ""}`);
      }
      return out.result?.value;
    };

    await cdp("Emulation.setDeviceMetricsOverride", {
      width: 420,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Wait for iframe handshake (module script live.js loads from drawcast.me before DOMContentLoaded)
    for (let i = 0; i < 150; i++) {
      if (await evalJs("Boolean(window.__appInitialized)")) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const initDone = await evalJs("Boolean(window.__appInitialized)");
    if (!initDone) {
      const diag = await evalJs("JSON.stringify({ log: window.__hostLog, readyState: document.getElementById('app').contentDocument?.readyState })");
      assert.fail(`MCP App iframe must complete ui/initialize; diag=${diag}`);
    }

    // Push tool-result with speed: 1.25
    await evalJs(`window.__sendToolResult(${JSON.stringify(validatedPayload)}, ${JSON.stringify(shareUrl)}, 1.25)`);

    // Wait for real Excalidraw canvas + local TTS hydration
    let st = null;
    for (let i = 0; i < 120; i++) {
      st = await evalJs("document.getElementById('app').contentWindow.__drawcastDebug.getState()");
      if (st?.ready && st?.hasCanvas && st?.masterAudioReady) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.ok(st?.ready && st?.hasCanvas, `Expected rendered Excalidraw canvas, got: ${JSON.stringify(st)}`);
    assert.equal(st.masterAudioReady, true, "Mock OpenAI TTS master WAV must hydrate");
    assert.equal(st.voiceEngine, "openai-tts");
    assert.equal(st.speed, 1.25);
    assert.equal(st.audioPlaybackRate, 1.25);
    assert.equal(st.audioDefaultPlaybackRate, 1.25);
    assert.equal(st.audioPreservesPitch, true);
    assert.equal(st.stepCount, 2);
    assert.ok(st.cueCount >= 5);

    // Click speed button: 1.25 -> 1.5, verifying defaultPlaybackRate + playbackRate
    await evalJs("document.getElementById('app').contentDocument.getElementById('dc-speed-btn').click()");
    st = await evalJs("document.getElementById('app').contentWindow.__drawcastDebug.getState()");
    assert.equal(st.speed, 1.5);
    assert.equal(st.audioPlaybackRate, 1.5);
    assert.equal(st.audioDefaultPlaybackRate, 1.5);

    // Keyboard '[' steps 1.5 -> 1.25
    await evalJs(`(() => {
      const doc = document.getElementById('app').contentDocument;
      doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: '[', bubbles: true }));
    })()`);
    st = await evalJs("document.getElementById('app').contentWindow.__drawcastDebug.getState()");
    assert.equal(st.speed, 1.25);

    // Click Step #2 header, then click a sentence, then click an `at` cue chip
    const jumpTimes = await evalJs(`(() => {
      const win = document.getElementById('app').contentWindow;
      const doc = win.document;
      const stepHeads = doc.querySelectorAll('.tx-step-head');
      stepHeads[1].click();
      const afterStep = win.__drawcastDebug.getState().time;
      const sentences = doc.querySelectorAll('.tx-sentence');
      sentences[0].click();
      const afterSent = win.__drawcastDebug.getState().time;
      const cues = doc.querySelectorAll('.tx-cue');
      cues[cues.length - 1].click();
      const afterCue = win.__drawcastDebug.getState().time;
      return { afterStep, afterSent, afterCue };
    })()`);
    assert.ok(jumpTimes.afterStep > 1.0, `Expected jump to Step 2, got ${jumpTimes.afterStep}`);
    assert.ok(
      jumpTimes.afterSent <= 0.6 && jumpTimes.afterSent < jumpTimes.afterStep,
      `Expected jump back to Step 1 sentence, got ${JSON.stringify(jumpTimes)}`,
    );
    assert.ok(jumpTimes.afterCue > jumpTimes.afterSent, `Expected cue chip jump forward, got ${JSON.stringify(jumpTimes)}`);

    // Immediate wheel unlock must work even inside the 600ms programmatic scroll guard window.
    const wheelCheck = await evalJs(`(() => {
      const win = document.getElementById('app').contentWindow;
      const doc = win.document;
      const list = doc.getElementById('dc-tx-list');
      const followBtn = doc.getElementById('dc-follow-btn');
      // Trigger a programmatic scroll via clicking Step 2 (sets 600ms guard)
      doc.querySelectorAll('.tx-step-head')[1].click();
      // Immediately dispatch a wheel event while programmatic guard is still active
      list.dispatchEvent(new win.WheelEvent('wheel', { deltaY: 120, bubbles: true }));
      const unlockedImmediately = !win.__drawcastDebug.getState().autoFollow && !followBtn.hidden;
      followBtn.click();
      const relocked = win.__drawcastDebug.getState().autoFollow && followBtn.hidden;
      return { unlockedImmediately, relocked };
    })()`);
    assert.equal(wheelCheck.unlockedImmediately, true, "Wheel event must unlock auto-follow immediately");
    assert.equal(wheelCheck.relocked, true, "Clicking Back to current must re-lock auto-follow");

    // Search filter highlights <mark class="tx-hit"> and Clear restores all steps
    const searchCheck = await evalJs(`(() => {
      const win = document.getElementById('app').contentWindow;
      const doc = win.document;
      const input = doc.getElementById('dc-search-input');
      input.value = '93.184.216.34';
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
      const filteredCards = doc.querySelectorAll('.tx-step').length;
      const markCount = doc.querySelectorAll('mark.tx-hit').length;
      doc.getElementById('dc-search-clear').click();
      const restoredCards = doc.querySelectorAll('.tx-step').length;
      return { filteredCards, markCount, restoredCards };
    })()`);
    assert.equal(searchCheck.filteredCards, 1);
    assert.ok(searchCheck.markCount >= 1);
    assert.equal(searchCheck.restoredCards, 2);

    // Keyboard 'T' toggles transcript visibility off and back on
    const toggleTx = await evalJs(`(() => {
      const win = document.getElementById('app').contentWindow;
      const doc = win.document;
      doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 't', bubbles: true }));
      const hiddenAfter = doc.getElementById('dc-tx-panel').hidden;
      doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 't', bubbles: true }));
      const hiddenRestored = doc.getElementById('dc-tx-panel').hidden;
      return { hiddenAfter, hiddenRestored };
    })()`);
    assert.equal(toggleTx.hiddenAfter, true);
    assert.equal(toggleTx.hiddenRestored, false);

    // Responsive 420px overflow check in BOTH light and dark host themes
    const lightOverflow = await evalJs(`(() => {
      const doc = document.getElementById('app').contentDocument;
      return { theme: doc.documentElement.dataset.theme, scrollWidth: doc.documentElement.scrollWidth };
    })()`);
    assert.equal(lightOverflow.theme, "light");
    assert.ok(lightOverflow.scrollWidth <= 420, `Light mode horizontal overflow at 420px: ${lightOverflow.scrollWidth}`);

    await evalJs(`window.__setTheme("dark")`);
    const darkOverflow = await evalJs(`(() => {
      const doc = document.getElementById('app').contentDocument;
      return { theme: doc.documentElement.dataset.theme, scrollWidth: doc.documentElement.scrollWidth };
    })()`);
    assert.equal(darkOverflow.theme, "dark");
    assert.ok(darkOverflow.scrollWidth <= 420, `Dark mode horizontal overflow at 420px: ${darkOverflow.scrollWidth}`);
  } finally {
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    chrome.kill("SIGKILL");
    await new Promise((r) => {
      const timer = setTimeout(r, 2000);
      chrome.once("exit", () => {
        clearTimeout(timer);
        r();
      });
    });
    hostServer.closeAllConnections?.();
    await new Promise((r) => hostServer.close(r));
    await mockTts.close();
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Ignore transient Windows temp-dir lock after Chrome exits
    }
  }
});

function assertLibraryError(fn, code) {
  assert.throws(fn, (err) => err instanceof LibraryError && err.code === code, `expected LibraryError(${code})`);
}

test("8. Local library: dedup, playlists and ordering, corrupt index rebuild, path safety, pack round trip, prefs", () => {
  const dir = makeTempDir("drawcast-agy-libunit-");
  const dir2 = makeTempDir("drawcast-agy-libunit2-");
  try {
    assert.equal(resolveLibraryDir({ DRAWCAST_LIBRARY_DIR: dir }), resolve(dir));
    assert.equal(resolveLibraryDir({}), join(homedir(), ".drawcast", "antigravity"));

    // The id is a short sha256 of the canonical script: key order does not matter.
    const reordered = { steps: SAMPLE_TEST_SCRIPT.steps, title: SAMPLE_TEST_SCRIPT.title, drawcast: 1 };
    assert.equal(canonicalJson(reordered), canonicalJson(SAMPLE_TEST_SCRIPT));
    const idA = videoIdForScript(SAMPLE_TEST_SCRIPT);
    assert.match(idA, /^[a-f0-9]{16}$/);
    assert.equal(videoIdForScript(reordered), idA);

    const lib = new DrawcastLibrary(dir);
    const first = lib.saveVideo({ script: SAMPLE_TEST_SCRIPT, payload: payloadFor(SAMPLE_TEST_SCRIPT), speed: 1.25 });
    assert.equal(first.created, true);
    assert.equal(first.video.id, idA);
    assert.equal(first.video.title, "DNS Resolution Flow");
    assert.equal(first.video.stepCount, 2);
    assert.equal(first.video.speed, 1.25);
    assert.equal(first.video.hasPayload, true);
    assert.ok(first.video.approxDurationSec > 0);
    assert.ok(existsSync(join(dir, "videos", `${idA}.json`)));
    assert.ok(existsSync(join(dir, "index.json")));

    // Showing the same script again updates it instead of duplicating it
    sleepSync(5);
    const again = lib.saveVideo({ script: reordered, payload: payloadFor(reordered), speed: 1 });
    assert.equal(again.created, false);
    assert.equal(again.video.id, idA);
    assert.equal(again.video.createdAt, first.video.createdAt);
    assert.ok(again.video.updatedAt > first.video.updatedAt, "updatedAt must move forward");
    assert.equal(lib.listVideos().total, 1);
    assert.deepEqual(readdirSync(join(dir, "videos")), [`${idA}.json`]);

    // `playlist` files videos by name, creating the playlist once
    sleepSync(5);
    const b = lib.saveVideo({ script: ZH_TEST_SCRIPT, playlist: "网络基础" });
    sleepSync(5);
    const c = lib.saveVideo({ script: CACHE_TEST_SCRIPT, playlist: "  网络基础 " });
    const idB = b.video.id;
    const idC = c.video.id;
    assert.equal(b.playlist.name, "网络基础");
    assert.match(b.playlist.id, /^[a-f0-9]{8,64}$/);
    assert.equal(c.playlist.id, b.playlist.id);
    const plId = b.playlist.id;

    // "All videos" is newest first; a user playlist keeps its own order
    const all = lib.listVideos();
    assert.deepEqual(all.ids, [idC, idB, idA]);
    assert.ok(all.items.every((v) => !("script" in v) && !("payload" in v)), "list returns metadata only");
    assert.deepEqual(lib.listVideos({ playlistId: plId }).ids, [idB, idC]);
    const added = lib.addToPlaylist(plId, [idA, idB], 0);
    assert.deepEqual(added.added, [idA]);
    assert.deepEqual(added.skipped, [idB]);
    assert.deepEqual(lib.listVideos({ playlistId: plId }).ids, [idA, idB, idC]);
    assert.deepEqual(lib.reorderPlaylist(plId, [idC, idA, idB]).itemIds, [idC, idA, idB]);
    assert.deepEqual(lib.listVideos({ playlistId: plId }).ids, [idC, idA, idB]);
    assertLibraryError(() => lib.reorderPlaylist(plId, [idC, idA]), "invalid");
    assertLibraryError(() => lib.reorderPlaylist(plId, [idC, idA, idA]), "invalid");
    assertLibraryError(() => lib.reorderPlaylist(plId, [idC, idA, "0123456789abcdef"]), "invalid");
    assert.deepEqual(lib.removeFromPlaylist(plId, [idA]).itemIds, [idC, idB]);
    assert.equal(lib.listVideos({ playlistId: plId, limit: 1 }).nextOffset, 1);

    // Names: trimmed, capped, unique (case-insensitive)
    assertLibraryError(() => lib.createPlaylist("网络基础"), "name_taken");
    assertLibraryError(() => lib.createPlaylist("   "), "name_required");
    const intro = lib.createPlaylist("Intro");
    assertLibraryError(() => lib.createPlaylist("INTRO"), "name_taken");
    assertLibraryError(() => lib.renamePlaylist(intro.id, "网络基础"), "name_taken");
    assert.equal(lib.renamePlaylist(intro.id, "Intro 2").name, "Intro 2");
    assert.equal(lib.createPlaylist("x".repeat(500)).name.length, 80);
    assert.equal(lib.createPlaylist("中".repeat(500)).name, "中".repeat(80));

    // Renaming keeps a custom title across re-saves; an empty title restores the script title
    assert.equal(lib.renameVideo(idA, "  My  DNS\nvideo ").title, "My DNS video");
    lib.saveVideo({ script: SAMPLE_TEST_SCRIPT });
    assert.equal(lib.getVideo(idA).video.title, "My DNS video");
    assert.equal(lib.renameVideo(idA, "").title, "DNS Resolution Flow");

    // Ids are validated before any path is built: no traversal, no upper case, no odd lengths
    for (const bad of ["../../etc/passwd", "..\\..\\windows", "ABCDEF12", "abc", "0123456789abcdef/", "", null, 42, "../" + idA]) {
      assertLibraryError(() => lib.getVideo(bad), "invalid");
      assertLibraryError(() => lib.deleteVideo(bad), "invalid");
      assertLibraryError(() => lib.renameVideo(bad, "x"), "invalid");
      assertLibraryError(() => lib.addToPlaylist(plId, [bad]), "invalid");
      assertLibraryError(() => lib.listVideos({ playlistId: bad || "zz" }), "invalid");
    }
    assertLibraryError(() => lib.getVideo("0123456789abcdef"), "not_found");
    assertLibraryError(() => lib.deletePlaylist("0123456789ab"), "not_found");

    // Deleting a video removes it from every playlist
    lib.addToPlaylist(intro.id, [idC]);
    lib.deleteVideo(idC);
    assert.ok(!existsSync(join(dir, "videos", `${idC}.json`)));
    assertLibraryError(() => lib.getVideo(idC), "not_found");
    assert.deepEqual(lib.listVideos({ playlistId: plId }).ids, [idB]);
    assert.deepEqual(lib.listVideos({ playlistId: intro.id }).ids, []);

    // Preferences
    assert.deepEqual(lib.getPrefs(), {});
    assert.deepEqual(lib.setPrefs({ language: "zh-CN" }), { language: "zh-CN" });
    assertLibraryError(() => lib.setPrefs({ language: "fr" }), "invalid");
    assert.deepEqual(lib.setPrefs({ language: null }), {});
    lib.setPrefs({ language: "en" });

    // A corrupt index is moved aside and rebuilt from videos/
    writeFileSync(join(dir, "index.json"), "{ this is not json", "utf8");
    const rebuilt = new DrawcastLibrary(dir).listVideos();
    assert.deepEqual(new Set(rebuilt.ids), new Set([idA, idB]));
    assert.ok(readdirSync(dir).some((f) => /^index\.corrupt-\d+\.json$/.test(f)), "corrupt index must be kept aside");
    assert.equal(JSON.parse(readFileSync(join(dir, "index.json"), "utf8")).drawcastLibrary, 1);
    // ...and so is a missing one; a video written by another process is picked up on the next list
    rmSync(join(dir, "index.json"));
    assert.equal(new DrawcastLibrary(dir).listVideos().total, 2);
    const other = new DrawcastLibrary(dir);
    other.saveVideo({ script: { ...CACHE_TEST_SCRIPT, title: "Written by another process" } });
    assert.equal(lib.listVideos().total, 3);

    // Pack round trip: order and custom titles survive, re-import deduplicates
    const packPl = lib.createPlaylist("Pack me", [idB, idA]);
    lib.renameVideo(idA, "DNS, renamed");
    const exp = lib.exportPack({ playlistId: packPl.id });
    assert.equal(exp.count, 2);
    assert.equal(exp.pack.drawcastPack, 1);
    assert.equal(exp.pack.name, "Pack me");
    assert.ok(exp.pack.exportedAt);
    assert.deepEqual(exp.pack.videos.map((v) => v.title), ["TCP 三次握手", "DNS, renamed"]);
    assert.ok(exp.path.startsWith(join(dir, "packs")), exp.path);
    assert.match(exp.fileName, /^[a-z0-9-]+\.drawcast-pack\.json$/);
    assert.deepEqual(JSON.parse(readFileSync(exp.path, "utf8")), exp.pack);
    const evil = lib.exportPack({ videoIds: [idA], name: "../../evil" });
    assert.ok(evil.path.startsWith(join(dir, "packs")), "pack names never become paths");

    const lib2 = new DrawcastLibrary(dir2);
    const imp = lib2.importPack(JSON.stringify(exp.pack));
    assert.equal(imp.added, 2);
    assert.equal(imp.skipped, 0);
    assert.equal(imp.playlist.name, "Pack me");
    assert.deepEqual(lib2.listVideos({ playlistId: imp.playlist.id }).ids, [idB, idA]);
    assert.equal(lib2.getVideo(idA).video.title, "DNS, renamed");
    assert.deepEqual(lib2.getVideo(idA).script, SAMPLE_TEST_SCRIPT);
    assert.equal(lib2.getVideo(idA).payload, null, "packs carry scripts, not payloads");
    const imp2 = lib2.importPack(exp.pack);
    assert.equal(imp2.added, 0);
    assert.equal(imp2.skipped, 2);
    assert.equal(lib2.listVideos().total, 2);
    assert.equal(lib2.listVideos({ playlistId: imp.playlist.id }).total, 2);

    // Pack validation
    assertLibraryError(() => lib2.importPack("{"), "invalid_pack");
    assertLibraryError(() => lib2.importPack({}), "invalid_pack");
    assertLibraryError(() => lib2.importPack({ drawcastPack: 2, videos: [] }), "invalid_pack");
    assertLibraryError(() => lib2.importPack({ drawcastPack: 1, name: "x", videos: [{ script: {} }] }), "invalid_pack");
    assertLibraryError(() => lib2.importPack("x".repeat(4 * 1024 * 1024 + 1)), "too_large");
    const mixed = lib2.importPack({ drawcastPack: 1, name: "Mixed", videos: [{ script: { drawcast: 1 } }, { title: "ok", script: CACHE_TEST_SCRIPT }] });
    assert.equal(mixed.invalid, 1);
    assert.equal(mixed.added, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(dir2, { recursive: true, force: true });
  }
});

test("10. Stdio MCP E2E: show_drawcast auto-saves, playlist argument, App-only library / playlist / pack / prefs tools", async () => {
  const upstream = await startUpstreamMock();
  const libraryDir = makeTempDir("drawcast-agy-stdio-lib-");
  const blockedDir = join(makeTempDir("drawcast-agy-blocked-"), "not-a-dir");
  writeFileSync(blockedDir, "a file where the library directory should be", "utf8");
  const client = spawnMcpClient({ DRAWCAST_MCP_URL: upstream.url, DRAWCAST_LIBRARY_DIR: libraryDir, DRAWCAST_TTS_URL: "" });
  const blockedClient = spawnMcpClient({ DRAWCAST_MCP_URL: upstream.url, DRAWCAST_LIBRARY_DIR: blockedDir, DRAWCAST_TTS_URL: "" });
  const call = async (name, args = {}, c = client) => (await c.request("tools/call", { name, arguments: args })).result;

  try {
    await client.request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "library-e2e", version: "1.0" } });
    const tools = (await client.request("tools/list", {})).result.tools;
    const byName = new Map(tools.map((t) => [t.name, t]));
    for (const name of APP_LIBRARY_TOOL_NAMES) {
      assert.deepEqual(byName.get(name)?._meta?.ui?.visibility, ["app"], `${name} must be App-only`);
      assert.match(byName.get(name).description, /^App-only tool:/);
    }
    const showSchema = byName.get("show_drawcast").inputSchema;
    assert.equal(showSchema.properties.playlist.type, "string");
    assert.equal(showSchema.required, undefined, "show_drawcast must keep all args optional");

    // Auto-save on a successful show_drawcast
    const show1 = await call("show_drawcast", { script: SAMPLE_TEST_SCRIPT, speed: 1.5 });
    assert.equal(show1.isError, undefined);
    assert.equal(show1.structuredContent.mode, "play");
    const idA = videoIdForScript(SAMPLE_TEST_SCRIPT);
    assert.deepEqual(show1.structuredContent.library, { id: idA, created: true, playlistId: null, playlistName: null });
    assert.deepEqual(show1._meta.library, show1.structuredContent.library);
    assert.match(show1.content[0].text, /Saved to the user's local Drawcast library/);
    assert.ok(existsSync(join(libraryDir, "videos", `${idA}.json`)));

    const show2 = await call("show_drawcast", { script: JSON.stringify(SAMPLE_TEST_SCRIPT) });
    assert.equal(show2.structuredContent.library.id, idA);
    assert.equal(show2.structuredContent.library.created, false);

    const show3 = await call("show_drawcast", { script: ZH_TEST_SCRIPT, playlist: "网络基础" });
    const idB = show3.structuredContent.library.id;
    assert.equal(show3.structuredContent.library.playlistName, "网络基础");
    assert.match(show3.content[0].text, /in the playlist "网络基础"/);
    const plId = show3.structuredContent.library.playlistId;
    const show4 = await call("show_drawcast", { script: CACHE_TEST_SCRIPT, playlist: "网络基础" });
    const idC = show4.structuredContent.library.id;
    assert.equal(show4.structuredContent.library.playlistId, plId);

    // A script drawcast.me rejects is not saved
    const rejected = await call("show_drawcast", { script: { drawcast: 1, title: "no steps" } });
    assert.equal(rejected.isError, true);

    const list = (await call("drawcast_library_list")).structuredContent;
    assert.equal(list.total, 3);
    assert.deepEqual(list.ids, [idC, idB, idA]);
    assert.ok(list.items.every((v) => !("script" in v)), "list never ships scripts");
    assert.deepEqual(list.playlists.map((p) => [p.name, p.count]), [["网络基础", 2]]);
    assert.deepEqual((await call("drawcast_library_list", { playlistId: plId })).structuredContent.ids, [idB, idC]);
    const page = (await call("drawcast_library_list", { limit: 2 })).structuredContent;
    assert.equal(page.items.length, 2);
    assert.equal(page.nextOffset, 2);

    const got = (await call("drawcast_library_get", { id: idA })).structuredContent;
    assert.deepEqual(got.script, SAMPLE_TEST_SCRIPT);
    assert.deepEqual(got.payload.script, SAMPLE_TEST_SCRIPT);
    assert.ok(got.shareUrl.startsWith("https://drawcast.me/export#"));
    assert.equal(got.video.speed, 1);

    assert.equal((await call("drawcast_library_rename", { id: idA, title: "域名解析" })).structuredContent.video.title, "域名解析");
    assert.deepEqual((await call("drawcast_playlist_reorder", { playlistId: plId, itemIds: [idC, idB] })).structuredContent.itemIds, [idC, idB]);
    assert.deepEqual((await call("drawcast_playlist_add", { playlistId: plId, videoIds: [idA], index: 0 })).structuredContent.itemIds, [idA, idC, idB]);
    assert.deepEqual((await call("drawcast_playlist_remove", { playlistId: plId, videoIds: [idC] })).structuredContent.itemIds, [idA, idB]);
    const created = (await call("drawcast_playlist_create", { name: "复习", videoIds: [idB] })).structuredContent.playlist;
    assert.equal(created.count, 1);
    assert.equal((await call("drawcast_playlist_rename", { playlistId: created.id, name: "复习 2" })).structuredContent.playlist.name, "复习 2");
    assert.equal((await call("drawcast_playlist_delete", { playlistId: created.id })).structuredContent.deleted, created.id);

    // Packs: written under <library>/packs/ and returned to the app
    const exported = (await call("drawcast_pack_export", { playlistId: plId })).structuredContent;
    assert.equal(exported.count, 2);
    assert.ok(exported.path.startsWith(join(libraryDir, "packs")));
    assert.ok(existsSync(exported.path));
    assert.deepEqual(exported.pack.videos.map((v) => v.title), ["域名解析", "TCP 三次握手"]);
    const reimport = (await call("drawcast_pack_import", { pack: JSON.stringify(exported.pack) })).structuredContent;
    assert.equal(reimport.added, 0);
    assert.equal(reimport.skipped, 2);
    await call("drawcast_library_delete", { id: idB });
    const restored = (await call("drawcast_pack_import", { pack: exported.pack })).structuredContent;
    assert.equal(restored.added, 1);
    assert.equal((await call("drawcast_library_get", { id: idB })).structuredContent.payload, null, "imported videos carry only the script");

    // Preferences persist in index.json
    assert.deepEqual((await call("drawcast_prefs_get")).structuredContent.prefs, {});
    assert.deepEqual((await call("drawcast_prefs_set", { language: "zh-CN" })).structuredContent.prefs, { language: "zh-CN" });
    assert.equal(JSON.parse(readFileSync(join(libraryDir, "index.json"), "utf8")).prefs.language, "zh-CN");

    // Validation errors come back as tool errors with a stable code (never JSON-RPC errors)
    const expectCode = async (name, args, code) => {
      const res = await call(name, args);
      assert.equal(res.isError, true, `${name} should fail`);
      assert.equal(res.structuredContent.error.code, code, `${name}: ${JSON.stringify(res.structuredContent)}`);
    };
    await expectCode("drawcast_library_get", { id: "../../secret" }, "invalid");
    await expectCode("drawcast_library_delete", { id: "ABCDEF0012" }, "invalid");
    await expectCode("drawcast_library_get", { id: "0123456789abcdef" }, "not_found");
    await expectCode("drawcast_library_list", { playlistId: "..\\..\\x" }, "invalid");
    await expectCode("drawcast_playlist_create", { name: "   " }, "name_required");
    await expectCode("drawcast_playlist_create", { name: "网络基础" }, "name_taken");
    await expectCode("drawcast_prefs_set", { language: "fr" }, "invalid");
    await expectCode("drawcast_pack_import", { pack: "{" }, "invalid_pack");
    await expectCode("drawcast_playlist_reorder", { playlistId: plId, itemIds: [idA] }, "invalid");

    // A library that cannot be written never breaks playback
    await blockedClient.request("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "blocked", version: "1.0" } });
    const blockedShow = await call("show_drawcast", { script: SAMPLE_TEST_SCRIPT }, blockedClient);
    assert.equal(blockedShow.isError, undefined);
    assert.equal(blockedShow.structuredContent.mode, "play");
    assert.equal(blockedShow.structuredContent.library, null);
    assert.ok(blockedShow.structuredContent.drawcast);
    await new Promise((r) => setTimeout(r, 50));
    assert.match(blockedClient.stderrLines.join(""), /Could not save the video to the local library/);
  } finally {
    await client.close();
    await blockedClient.close();
    await upstream.close();
    rmSync(libraryDir, { recursive: true, force: true });
    rmSync(dirname(blockedDir), { recursive: true, force: true });
  }
});
