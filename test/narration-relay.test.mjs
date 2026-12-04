import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fitStep } from "../src/player/timing.ts";
import { audioLinkProblem, MAX_AUDIO_BYTES, relayAudio } from "../src/mcp/relay.ts";
import { createMcpHandler } from "../src/mcp/server.ts";

const root = path.join(import.meta.dirname, "..");
const handle = createMcpHandler({ playerBase: "https://player.example/drawcast/" });
const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

async function show(args) {
  const response = await handle(new Request("https://mcp.example/mcp", {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "show_drawcast", arguments: args } }),
  }));
  const body = await response.text();
  return JSON.parse(body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: ")).slice(6)).result;
}

const script = {
  drawcast: 1,
  steps: [
    { say: "A client asks. The server answers.", do: [{ add: { id: "a", type: "rectangle", x: 100, y: 100, width: 200, height: 100 } }] },
    { do: [{ add: { id: "b", type: "rectangle", x: 400, y: 100, width: 200, height: 100 } }] },
    { say: "Done.", do: [] },
  ],
};

test("recordings from any text-to-speech link reach the player through the relay", async () => {
  const links = ["https://elevenlabsusercontent.com/a/b.mp3?sig=1&exp=2", "https://minimax-algeng-chat-tts-us.oss-us-east-1.aliyuncs.com/audio/x.mp3"];
  const result = await show({ script, narration: [{ step: 1, audio: links[0] }, { step: 3, audio: links[1] }] });
  assert.notEqual(result.isError, true, result.content[0].text);
  const { voice } = result._meta.drawcast;
  assert.equal(voice.length, 3);
  assert.equal(voice[1], null);
  for (const [i, link] of [[0, links[0]], [2, links[1]]]) {
    const url = new URL(voice[i]);
    assert.equal(url.origin + url.pathname, "https://player.example/audio");
    assert.equal(url.searchParams.get("u"), link);
  }
  assert.match(result.content[0].text, /recorded narration/);
});

test("without narration the result is as before", async () => {
  const result = await show({ script });
  assert.equal(result._meta.drawcast.voice, undefined);
});

test("narration problems come back for fixing", async () => {
  const cases = [
    [[{ step: 1, audio: "/Users/me/Desktop/step1.mp3" }, { step: 3, audio: "https://cdn.example/3.mp3" }], /step 1: the audio link is not a URL.*local file path/],
    [[{ step: 1, audio: "http://cdn.example/1.mp3" }, { step: 3, audio: "https://cdn.example/3.mp3" }], /must be an https link/],
    [[{ step: 1, audio: "https://cdn.example/1.mp3" }], /steps 3 have "say" but no recording/],
    [[{ step: 1, audio: "https://cdn.example/1.mp3" }, { step: 2, audio: "https://cdn.example/2.mp3" }, { step: 3, audio: "https://cdn.example/3.mp3" }], /step 2: the step has no "say"/],
    [[{ step: 1, audio: "https://cdn.example/1.mp3" }, { step: 1, audio: "https://cdn.example/1b.mp3" }, { step: 3, audio: "https://cdn.example/3.mp3" }], /two recordings/],
    [[{ step: 9, audio: "https://cdn.example/9.mp3" }], /no such step/],
  ];
  for (const [narration, message] of cases) {
    const result = await show({ script, narration });
    assert.equal(result.isError, true, JSON.stringify(narration));
    assert.match(result.content[0].text, message);
    assert.equal(result._meta, undefined);
  }
});

test("the relay fetches only public https hosts", () => {
  for (const ok of ["https://elevenlabsusercontent.com/x.mp3", "https://filecdn.minimax.chat/a/b.wav?x=1", "https://storage.googleapis.com/b/o.ogg"]) assert.equal(audioLinkProblem(ok), null, ok);
  for (const bad of ["http://cdn.example/a.mp3", "https://127.0.0.1/a.mp3", "https://[::1]/a.mp3", "https://169.254.169.254/latest", "https://localhost/a.mp3", "https://printer.local/a", "https://metadata.google.internal/x", "https://cdn.example:8443/a.mp3", "https://user:pw@cdn.example/a.mp3", "https://intranet/a.mp3", "file:///etc/passwd", "nonsense"]) {
    assert.ok(audioLinkProblem(bad), bad);
  }
});

const relay = (link, fetcher) => relayAudio(new Request(`https://drawcast.me/audio?u=${encodeURIComponent(link)}`), fetcher);

test("the relay streams audio with CORS and keeps nothing", async () => {
  const bytes = new Uint8Array([1, 2, 3, 4]);
  const response = await relay("https://cdn.example/a.mp3", async (url, init) => {
    assert.equal(url, "https://cdn.example/a.mp3");
    assert.equal(init.redirect, "manual");
    return new Response(bytes, { headers: { "content-type": "audio/mpeg", "content-length": "4" } });
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
  assert.equal(response.headers.get("content-type"), "audio/mpeg");
  assert.match(response.headers.get("cache-control"), /private/);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
});

test("the relay checks every redirect and refuses what is not audio", async () => {
  const toPrivate = await relay("https://cdn.example/a.mp3", async () => new Response(null, { status: 302, headers: { location: "https://169.254.169.254/latest/meta-data" } }));
  assert.equal(toPrivate.status, 400);
  let hops = 0;
  const followed = await relay("https://cdn.example/a.mp3", async (url) => (hops++ ? new Response("ok", { headers: { "content-type": "audio/wav" } }) : new Response(null, { status: 307, headers: { location: "/b.wav" } })));
  assert.equal(followed.status, 200);
  const loop = await relay("https://cdn.example/a.mp3", async () => new Response(null, { status: 302, headers: { location: "https://cdn.example/a.mp3" } }));
  assert.equal(loop.status, 502);
  const html = await relay("https://cdn.example/a.mp3", async () => new Response("<html>", { headers: { "content-type": "text/html" } }));
  assert.equal(html.status, 415);
  const expired = await relay("https://cdn.example/a.mp3", async () => new Response("denied", { status: 403 }));
  assert.equal(expired.status, 410);
  const huge = await relay("https://cdn.example/a.mp3", async () => new Response("x", { headers: { "content-type": "audio/mpeg", "content-length": String(MAX_AUDIO_BYTES + 1) } }));
  assert.equal(huge.status, 413);
  const lying = await relay("https://cdn.example/a.mp3", async () => new Response(new ReadableStream({
    pull(c) { c.enqueue(new Uint8Array(1024 * 1024)); },
  }), { headers: { "content-type": "audio/mpeg" } }));
  await assert.rejects(lying.arrayBuffer());
  assert.equal((await relayAudio(new Request("https://drawcast.me/audio?u=x", { method: "POST" }))).status, 405);
});

test("a step's recording is shared among its sentences in order", () => {
  const step = fitStep("First the client asks its resolver for the address of the site. Then the resolver walks the whole chain of name servers until one of them knows the answer.", 4);
  assert.equal(step.duration, 4);
  assert.equal(step.captions.length, 2);
  assert.equal(step.captions[0].t0, 0);
  assert.equal(step.captions[0].t1, step.captions[1].t0);
  assert.ok(Math.abs(step.captions[1].t1 - 4) < 1e-9);
  assert.ok(step.captions[0].t1 < 2, "the shorter sentence gets the smaller share");
  const ts = step.tokens.map((t) => t.t);
  assert.deepEqual(ts, [...ts].sort((a, b) => a - b));
  assert.ok(ts.at(-1) < 4);
});

test("the site routes /audio to the relay", () => {
  const config = JSON.parse(readFileSync(path.join(root, "site", "vercel.json"), "utf8"));
  assert.ok(config.rewrites.some((r) => r.source === "/audio" && r.destination === "/api/audio"));
});
