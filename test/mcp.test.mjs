import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { check } from "../src/format/check.ts";
import { preparePreview } from "../src/mcp/prepare.ts";
import { createMcpHandler } from "../src/mcp/server.ts";

import { unpackRequest } from "../src/player/share.ts";

const root = path.join(import.meta.dirname, "..");
const example = (name) => JSON.parse(readFileSync(path.join(root, "examples", `${name}.drawcast.json`), "utf8"));
const handle = createMcpHandler({ playerBase: "https://player.example/drawcast/" });
/** What MCP clients send with every POST. */
const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

/** A JSON-RPC answer, sent as JSON or as one SSE event. */
async function answer(response) {
  const body = await response.text();
  const data = body.startsWith("{") ? body : body.split("\n").find((l) => l.startsWith("data: "))?.slice(6);
  return JSON.parse(data);
}

let id = 0;
async function rpc(method, params = {}) {
  const response = await handle(new Request("https://mcp.example/mcp", {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  }));
  assert.equal(response.status, 200);
  return answer(response);
}

test("the server introduces itself and agrees on a protocol version", async () => {
  const { result } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(result.protocolVersion, "2025-06-18");
  assert.equal(result.serverInfo.name, "drawcast");
  assert.ok(result.capabilities.tools && result.capabilities.resources);
  const unknown = await rpc("initialize", { protocolVersion: "1999-01-01", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.match(unknown.result.protocolVersion, /^\d{4}-\d{2}-\d{2}$/);
});

test("notifications are accepted without an answer, and other requests are refused", async () => {
  const note = await handle(new Request("https://mcp.example/mcp", { method: "POST", headers: HEADERS, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }));
  assert.equal(note.status, 202);
  assert.equal((await handle(new Request("https://mcp.example/mcp"))).status, 405);
  assert.equal((await handle(new Request("https://mcp.example/mcp", { method: "POST", headers: HEADERS, body: "{" }))).status, 400);
  assert.equal((await rpc("no/such/method")).error.code, -32601);
});

test("the show tool points at a player page that loads the player from its base", async () => {
  const { result: { tools } } = await rpc("tools/list");
  const show = tools.find((t) => t.name === "show_drawcast");
  assert.equal(show._meta.ui.resourceUri, "ui://drawcast/player.html");
  const { result: { resources } } = await rpc("resources/list");
  for (const r of resources) {
    const { result: { contents: [page] } } = await rpc("resources/read", { uri: r.uri });
    assert.equal(page.mimeType, r.mimeType);
    assert.match(page.text, /src="https:\/\/player\.example\/drawcast\/live\.js"/);
    assert.match(page.text, /EXCALIDRAW_ASSET_PATH = "https:\/\/player\.example\/drawcast\/"/);
  }
  const app = resources.find((r) => r.uri === show._meta.ui.resourceUri);
  assert.equal(app.mimeType, "text/html;profile=mcp-app");
  assert.deepEqual(app._meta.ui.csp.resourceDomains, ["https://player.example"]);
  assert.ok(resources.some((r) => r.uri === show._meta["openai/outputTemplate"]));
});

test("the guide tool gives the chat quick start and named topics", async () => {
  const quick = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: {} })).result.content[0].text;
  assert.match(quick, /^# Drawcast in a chat/);
  assert.match(quick, /"output":"link"/);
  // the paragraph only, without the rest of the note in guide.md that names it
  assert.equal(quick.match(/\*\*Practice\.\*\*/g).length, 1);
  const pie = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: ["pie"] } })).result.content[0].text;
  assert.match(pie, /^## Pie/);
  const wrong = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: ["narration"] } })).result;
  assert.equal(wrong.isError, true);
  assert.match(wrong.content[0].text, /Unknown guide topic "narration"\. Choose from practice, /);
});

test("the guide speaks only of the chat, never of the command-line tool", async () => {
  const quick = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: {} })).result.content[0].text;
  const full = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: ["full"] } })).result.content[0].text;
  for (const text of [quick, full]) {
    assert.doesNotMatch(text, /drawcast (guide|check|snapshot|render|narration)|--narration|--sheet|result\.json|"src"|`src`/);
  }
  assert.match(quick, /\n\n\*\*Practice\.\*\*/);
});

test("the guide catalog serves complete playable scripts and keeps timeline leaders vertical", async () => {
  const read = async (topics) => (await rpc("tools/call", {
    name: "read_drawcast_guide", arguments: { topics },
  })).result.content[0].text;
  const catalog = await read(["structures"]);
  const topics = [...catalog.matchAll(/^\| `([^ `]+)` \|/gm)].map((m) => m[1]);
  assert.equal(topics.length, 10);
  for (const topic of topics) {
    const guide = await read([topic]);
    const examples = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
    assert.equal(examples.length, topic === "timeline" ? 2 : 1, topic);
    for (const example of examples) {
      const { report, request } = await preparePreview(example);
      assert.deepEqual(report, { errors: [], warnings: [] }, example.title);
      if (topic !== "timeline") continue;
      const elements = request.script.steps.flatMap((s) => (s.do ?? []).flatMap((a) => a.add ?? []));
      const leaders = elements.filter((el) => el.id.endsWith("-leader"));
      assert.ok(leaders.length > 0);
      for (const leader of leaders) {
        const [[x, y], [endX, endY]] = leader.points;
        assert.equal(x, endX, leader.id);
        assert.equal(leader.roughness, 0, leader.id);
        const card = elements.find((el) => el.id === leader.id.replace(/-leader$/, "-card"));
        if (card) {
          assert.equal(x, card.x + card.width / 2);
          assert.ok(Math.abs(endY - (endY < y ? card.y + card.height : card.y)) < 1e-8);
        }
      }
    }
  }
});

test("a good script comes back ready for the player, with formulas typeset", async () => {
  const { result } = await rpc("tools/call", { name: "show_drawcast", arguments: { script: example("pythagoras") } });
  assert.notEqual(result.isError, true);
  const request = result._meta.drawcast;
  assert.deepEqual(request.output, { width: 1280, height: 720 });
  assert.ok(Object.keys(request.math).length > 0);
  assert.equal(request.script.steps.length, example("pythagoras").steps.length);
  // a script sent as a JSON string works too
  const asText = await rpc("tools/call", { name: "show_drawcast", arguments: { script: JSON.stringify(example("dns")) } });
  assert.ok(asText.result._meta.drawcast);
});

const show = async (args) => (await rpc("tools/call", { name: "show_drawcast", arguments: args })).result;

test("output defaults to the existing player response, and exports the same prepared request on demand", async () => {
  const script = example("pythagoras");
  const args = { script };
  const player = await show(args);
  assert.deepEqual(await show({ ...args, output: "player" }), player);
  assert.equal(player.structuredContent, undefined);
  assert.match(player.content[0].text, /^The video is playing in the chat \(\d+ steps?, about \d+ seconds\)/);

  const link = await show({ ...args, output: "link" });
  const both = await show({ ...args, output: "both" });
  assert.equal(link.isError, undefined);
  assert.equal(link._meta?.drawcast, undefined);
  assert.deepEqual(both._meta.drawcast, player._meta.drawcast);
  const expected = player._meta.drawcast;
  assert.ok(Object.keys(expected.math).length);
  const exportUrl = link.structuredContent?.exportUrl;
  assert.ok(exportUrl);
  assert.equal(both.structuredContent?.exportUrl, exportUrl);
  const url = new URL(exportUrl);
  assert.equal(url.origin, "https://player.example");
  assert.equal(url.pathname, "/export");
  assert.equal(url.search, "");
  assert.deepEqual(await unpackRequest(url.hash.slice(1)), expected);
  for (const result of [link, both]) assert.ok(result.content[0].text.includes(exportUrl));
  assert.doesNotMatch(link.content[0].text, /playing in the chat/);
});

test("invalid scripts never produce an export link", async () => {
  for (const output of ["link", "both"]) {
    const result = await show({ script: { drawcast: 1, steps: [] }, output });
    assert.equal(result.isError, true);
    assert.equal(result.structuredContent, undefined);
    assert.equal(result._meta?.drawcast, undefined);
    assert.doesNotMatch(result.content[0].text, /\/export#/);
  }
});

test("an oversized export link is omitted, with playback still available in both mode", async () => {
  const script = { ...example("dns"), title: randomBytes(1_500_000).toString("base64") };
  const link = await show({ script, output: "link" });
  const both = await show({ script, output: "both" });
  assert.equal(link.isError, true);
  assert.equal(link._meta?.drawcast, undefined);
  assert.equal(both.isError, undefined);
  assert.equal(both._meta.drawcast.script.title, script.title);
  for (const result of [link, both]) {
    assert.equal(result.structuredContent, undefined);
    assert.match(result.content[0].text, /shorten/i);
    assert.doesNotMatch(result.content[0].text, /\/export#/);
  }
});

test("concurrent previews keep their formula results request-local", async () => {
  const script = example("pythagoras");
  const [first, second] = await Promise.all([preparePreview(script), preparePreview(script)]);
  const [tex] = Object.keys(first.request.math);
  assert.ok(tex);
  assert.equal(first.request.math[tex].width, second.request.math[tex].width);
  assert.notEqual(first.request.math[tex], second.request.math[tex]);
});

test("a script with errors is returned for fixing, and files are refused", async () => {
  const broken = await rpc("tools/call", { name: "show_drawcast", arguments: { script: { drawcast: 1, steps: [{ say: "Hi.", do: [{ add: { id: "a", type: "rectangle", x: 0, y: 0 } }] }] } } });
  assert.equal(broken.result.isError, true);
  assert.match(broken.result.content[0].text, /error .*width, height/);
  assert.equal(broken.result._meta, undefined);
  const file = await rpc("tools/call", { name: "show_drawcast", arguments: { script: { drawcast: 1, steps: [{ say: "Hi.", do: [{ add: { id: "pic", type: "image", src: "/etc/hosts.png", x: 0, y: 0 } }] }] } } });
  assert.equal(file.result.isError, true);
  assert.match(file.result.content[0].text, /inline/);
});

test("a malformed script is told what is wrong, whether it comes as an object or as a string", async () => {
  const steps = example("dns").steps;
  for (const [script, problem] of [
    [{ drawcast: 1 }, /"steps" must be a list/],
    [{ steps }, /"drawcast" must be 1/],
    [{ drawcast: 1, title: 7, steps }, /"title" must be text/],
    [{ drawcast: 1, steps: ["Draw a box"] }, /step 1: a step must be an object/],
    [[], /script: must be a JSON object/],
  ]) {
    for (const sent of [script, JSON.stringify(script)]) {
      const result = await show({ script: sent });
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, problem);
    }
  }
  assert.match((await show({})).content[0].text, /script: required, but missing/);
  // clients still see what a script looks like
  const { result: { tools } } = await rpc("tools/list");
  const { properties, required } = tools.find((t) => t.name === "show_drawcast").inputSchema;
  assert.deepEqual(required, ["script"]);
  assert.deepEqual(properties.script.anyOf.map((s) => s.type), ["object", "string"]);
  assert.deepEqual(properties.script.anyOf[0].required, ["drawcast", "steps"]);
});

test("the tool says that the player is the finished video, and offers no link beside it", async () => {
  const { tools } = (await rpc("tools/list")).result;
  const tool = tools.find((t) => t.name === "show_drawcast");
  assert.match(tool.description, /finished video/);
  assert.deepEqual(tool.inputSchema.properties.output.enum, ["player", "link"]);
  const script = { drawcast: 1, steps: [{ say: "One short sentence for the box.", do: [{ add: { id: "a", type: "rectangle", x: 100, y: 100, width: 300, height: 200 } }] }] };
  const plain = await show({ script });
  assert.match(plain.content[0].text, /finished: there is nothing to render, export or look over/);
  assert.doesNotMatch(plain.content[0].text, /https?:/);
  assert.equal(plain.structuredContent, undefined);
  // an app that has the older description may still ask for both, or for something that never was
  assert.match((await show({ script, output: "both" })).structuredContent.exportUrl, /\/export#/);
  assert.deepEqual(await show({ script, output: "mp4" }), plain);
  const { result } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.match(result.instructions, /The player it shows is the finished video/);
});

test("an export link carries the layout warnings where hosts that skip the text still show them", async () => {
  const box = (id, x) => ({ id, type: "rectangle", label: id, x, y: 120, width: 300, height: 200, fontSize: 32 });
  const script = (x) => ({ drawcast: 1, steps: [{ do: [{ add: [box("a", 100), box("b", x)] }] }] });
  for (const output of ["link", "both"]) {
    const overlapping = await show({ script: script(250), output });
    assert.match(overlapping.structuredContent.warnings[0], /step 1, action 1.*overlaps "a"/);
    assert.ok(overlapping.content[0].text.includes(overlapping.structuredContent.warnings[0]));
    const clear = await show({ script: script(800), output });
    assert.deepEqual(Object.keys(clear.structuredContent), ["exportUrl"]);
  }
});

test("chat checks readability after the whole add or update action", async () => {
  const label = (id, x, y = 120) => ({ id, type: "text", text: "A label", x, y });
  const show = async (...steps) => (await rpc("tools/call", {
    name: "show_drawcast", arguments: { script: { drawcast: 1, steps } },
  })).result;

  const close = await show({ do: [{ add: [label("a", 100), label("b", 192)] }] });
  assert.equal(close.isError, undefined);
  assert.match(close.content[0].text, /step 1, action 1.*"a" and "b".*units apart/);

  const coveredOnAdd = await show({ do: [{ add: [label("a", 100), label("b", 105)] }] });
  assert.equal(coveredOnAdd.isError, true);
  assert.match(coveredOnAdd.content[0].text, /step 1, action 1.*labels "a" and "b" cover each other/);

  const overlapping = await show({ do: [{ add: [label("a", 100), label("b", 300)] }] },
    { do: [{ update: { id: "b", x: 105 } }] });
  assert.equal(overlapping.isError, true);
  assert.match(overlapping.content[0].text, /step 2, action 1.*labels "b" and "a" cover each other/);

  const group = await show({ do: [{ add: [label("a", 100), label("b", 300)] }] },
    { do: [{ update: [{ id: "a", x: 300 }, { id: "b", x: 500 }] }] });
  assert.equal(group.isError, undefined);
  // default-size labels also draw the chat's warning about small text, which is not what this checks
  assert.doesNotMatch(group.content[0].text.replace(/^warning.*as this scene ends.*$/gm, ""), /warning/);

  const shape = (id, x) => ({ id, type: "rectangle", label: id, x, y: 120, width: 150, height: 70 });
  const movedShape = await show({ do: [{ add: [shape("a", 100), shape("b", 400)] }] },
    { do: [{ update: { id: "b", x: 220 } }] });
  assert.equal(movedShape.isError, undefined);
  assert.match(movedShape.content[0].text, /step 2, action 1.*"b" and "a" overlap/);

  const nested = await show({ do: [{ add: [
    { id: "container", type: "rectangle", x: 50, y: 60, width: 300, height: 160 },
    label("inside", 100),
    { ...label("hidden", 100), opacity: 0 },
  ] }] });
  assert.equal(nested.isError, undefined);
  assert.doesNotMatch(nested.content[0].text.replace(/^warning.*as this scene ends.*$/gm, ""), /warning/);
});

test("chat warns about text too small to read and a picture huddled in a corner, scene by scene", async () => {
  const show = async (...steps) => (await rpc("tools/call", {
    name: "show_drawcast", arguments: { script: { drawcast: 1, steps } },
  })).result.content[0].text;
  const box = (id, x, y, more = {}) => ({ id, type: "rectangle", x, y, width: 100, height: 60, ...more });

  // three small things in the top left corner, with default-size labels
  const huddled = await show({ say: "Three parts.", do: [{ add: [box("a", 40, 40, { label: "A" }), box("b", 180, 40), box("c", 40, 140)] }] });
  assert.match(huddled, /warning +step 1 \(the view as this scene ends\): the text of "a" comes out under 24 px/);
  assert.match(huddled, /warning +step 1 \(the view as this scene ends\): the picture spans only x 40 to 280 and y 40 to 200/);

  // the same parts spread over the frame with large labels: nothing to say
  const spread = await show({ say: "Three parts.", do: [{ add: [box("a", 100, 100, { label: "A", fontSize: 32 }), box("b", 1080, 100), box("c", 600, 480)] }] });
  assert.doesNotMatch(spread, /as this scene ends/);

  // a scene is judged when the camera leaves it, in the view it had; a close look at it is still that scene
  const scenes = await show(
    { say: "Here.", do: [{ add: [box("a", 40, 40), box("b", 180, 40), box("c", 40, 140)] }] },
    { say: "Closer.", do: [{ camera: { fit: ["a", "b", "c"], padding: 40 } }] },
    { say: "There.", do: [{ camera: { x: 1400, y: 0, width: 1280 } }, { add: { id: "t", type: "text", x: 1500, y: 100, text: "Small", fontSize: 18 } }] },
  );
  assert.doesNotMatch(scenes, /step 1 \(the view as this scene ends\)/);
  assert.match(scenes, /step 3 \(the view as this scene ends\): the text of "t" comes out under 24 px/);

  // a name written on a pipe, or a wave drawn through its label
  const onLine = await show({ say: "A pipe.", do: [
    { add: { id: "pipe", type: "line", points: [[100, 300], [1100, 300]] } },
    { add: { id: "name", type: "text", x: 500, y: 285, text: "Pipe", fontSize: 32 } },
  ] });
  assert.match(onLine, /step 1, action 2 \(add "name"\): the line "pipe" runs through the text "name"/);
  const beside = await show({ say: "A pipe.", do: [
    { add: { id: "pipe", type: "line", points: [[100, 300], [1100, 300]] } },
    { add: { id: "name", type: "text", x: 500, y: 320, text: "Pipe", fontSize: 32 } },
  ] });
  assert.doesNotMatch(beside, /runs through the text/);

  // a script for the command line is not held to the chat's sizes
  assert.doesNotMatch(JSON.stringify(await check({ drawcast: 1, steps: [{ do: [{ add: box("a", 40, 40, { label: "A" }) }] }] }, "/")), /as this scene ends/);
});

/** The header naming what a modern request acts on, which the body must agree with. */
const NAMED = { "tools/call": "name", "resources/read": "uri", "prompts/get": "name" };
const modern = (method, params = {}, headers = {}) => handle(new Request("https://mcp.example/mcp", {
  method: "POST",
  headers: { ...HEADERS, "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(NAMED[method] && { "mcp-name": params[NAMED[method]] }), ...headers },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }),
}));

test("server/discover lists the versions, capabilities and identity without a handshake", async () => {
  const response = await modern("server/discover");
  assert.equal(response.status, 200);
  const { result } = await answer(response);
  assert.equal(result.resultType, "complete");
  assert.ok(result.supportedVersions.includes("2026-07-28"));
  assert.ok(result.capabilities.tools && result.capabilities.resources);
  assert.equal(result._meta["io.modelcontextprotocol/serverInfo"].name, "drawcast");
  assert.ok(result.ttlMs > 0);
  assert.equal(result.cacheScope, "public");
});

test("a listen subscription ends at once, as the tool and resource lists change only with a deploy", async () => {
  // Advertising listChanged invites clients to hold a subscriptions/listen stream open, which on a serverless
  // function receives nothing but keep-alives until the platform times it out.
  const { result: discovered } = await answer(await modern("server/discover"));
  assert.equal(discovered.capabilities.tools.listChanged, false);
  assert.equal(discovered.capabilities.resources.listChanged, false);
  const { result: initialized } = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(initialized.capabilities.tools.listChanged, false);
  assert.equal(initialized.capabilities.resources.listChanged, false);

  const response = await modern("subscriptions/listen", { notifications: { toolsListChanged: true, resourcesListChanged: true } });
  assert.equal(response.status, 200);
  let timer;
  const body = await Promise.race([response.text(), new Promise((resolve) => { timer = setTimeout(() => resolve(null), 2000); })]);
  clearTimeout(timer);
  assert.notEqual(body, null, "the subscriptions/listen stream is still open after 2 s");
  const events = body.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
  assert.equal(events[0].method, "notifications/subscriptions/acknowledged");
  assert.deepEqual(events[0].params.notifications, {});
  assert.equal(events.at(-1).result.resultType, "complete");
});

test("modern requests carry their version and get complete results", async () => {
  const listed = await answer(await modern("tools/list"));
  assert.equal(listed.result.resultType, "complete");
  assert.ok(listed.result.tools.some((t) => t.name === "show_drawcast"));
  const shown = await answer(await modern("tools/call", { name: "show_drawcast", arguments: { script: example("dns") } }));
  assert.equal(shown.result.resultType, "complete");
  assert.ok(shown.result._meta.drawcast);
  const exported = await answer(await modern("tools/call", {
    name: "show_drawcast", arguments: { script: example("dns"), output: "link" },
  }));
  assert.equal(exported.result.resultType, "complete");
  assert.equal(exported.result._meta?.drawcast, undefined);
  const url = new URL(exported.result.structuredContent.exportUrl);
  assert.deepEqual(await unpackRequest(url.hash.slice(1)), shown.result._meta.drawcast);
  const missing = await modern("no/such/method");
  assert.equal(missing.status, 404);
  assert.equal((await answer(missing)).error.code, -32601);
});

test("modern list and read results say how long they stay fresh, and tool results do not", async () => {
  for (const [method, params] of [["tools/list"], ["resources/list"], ["resources/templates/list"], ["resources/read", { uri: "ui://drawcast/player.html" }], ["server/discover"]]) {
    const { result } = await answer(await modern(method, params));
    assert.ok(Number.isInteger(result.ttlMs) && result.ttlMs >= 0, method);
    assert.equal(result.cacheScope, "public", method);
  }
  const shown = await answer(await modern("tools/call", { name: "show_drawcast", arguments: { script: example("dns") } }));
  assert.equal(shown.result.ttlMs, undefined);
  const legacy = await rpc("tools/list");
  assert.equal(legacy.result.ttlMs, undefined);
});

test("a modern request with an unknown version or a mismatched header is refused", async () => {
  const old = await handle(new Request("https://mcp.example/mcp", {
    method: "POST",
    headers: { ...HEADERS, "mcp-method": "tools/list" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01", "io.modelcontextprotocol/clientCapabilities": {} } } }),
  }));
  assert.equal(old.status, 400);
  const body = await answer(old);
  assert.equal(body.error.code, -32022);
  assert.equal(body.error.data.requested, "1900-01-01");
  assert.ok(body.error.data.supported.includes("2026-07-28"));
  const mismatch = await modern("tools/list", {}, { "mcp-protocol-version": "2025-06-18" });
  assert.equal(mismatch.status, 400);
  assert.equal((await answer(mismatch)).error.code, -32020);
});

test("the site endpoint loads the player from the deployment the request reached", async () => {
  const { handle } = await import("../src/mcp/site.ts");
  const read = async (headers) => {
    const response = await handle(new Request("http://internal/api/mcp", {
      method: "POST",
      headers: { ...HEADERS, ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "ui://drawcast/player.html" } }),
    }));
    return (await answer(response)).result.contents[0];
  };
  const production = await read({ "x-forwarded-host": "drawcast.me", "x-forwarded-proto": "https" });
  assert.match(production.text, /src="https:\/\/drawcast\.me\/player\/live\.js"/);
  assert.deepEqual(production._meta.ui.csp.resourceDomains, ["https://drawcast.me"]);
  const preview = await read({ "x-forwarded-host": "drawcast-git-x.vercel.app", "x-forwarded-proto": "https" });
  assert.match(preview.text, /src="https:\/\/drawcast-git-x\.vercel\.app\/player\/live\.js"/);
  assert.deepEqual(preview._meta.ui.csp.connectDomains, ["https://drawcast-git-x.vercel.app"]);
});

test("export links use the configured site origin", async () => {
  const { handle } = await import("../src/mcp/site.ts");
  const response = await handle(new Request("http://internal/api/mcp", {
    method: "POST",
    headers: { ...HEADERS, "x-forwarded-host": "other.example", "x-forwarded-proto": "https" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: {
        name: "show_drawcast",
        arguments: {
          script: { drawcast: 1, steps: [{ say: "Hello." }] },
          output: "both",
        },
      },
    }),
  }));
  const { result } = await answer(response);
  const url = new URL(result.structuredContent.exportUrl);
  assert.equal(url.origin, "https://drawcast.me");
  assert.equal(url.pathname, "/export");
  assert.deepEqual(await unpackRequest(url.hash.slice(1)), result._meta.drawcast);
});

test("a call that still brings recordings, as a chat may from an older listing of the tool, plays with Drawcast's voice", async () => {
  const script = { drawcast: 1, steps: [{ say: "Hello." }] };
  const old = await show({ script, narration: [{ step: 1, audio: "https://audio.example/step.mp3" }] });
  assert.deepEqual(old, await show({ script }));
});

test("reading the guide wakes the voice, once for several reads", async (t) => {
  const { handle } = await import("../src/mcp/site.ts");
  const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    asked.push(String(url));
    return new Response("");
  });
  const read = () => handle(new Request("http://internal/api/mcp", {
    method: "POST",
    headers: { ...HEADERS, "x-forwarded-host": "drawcast.me", "x-forwarded-proto": "https" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "read_drawcast_guide", arguments: {} } }),
  })).then(answer);
  assert.match((await read()).result.content[0].text, /show_drawcast/);
  const first = asked.length;
  assert.ok(first > 1 && asked.every((url) => url === "https://drawcast.me/speech"));
  await read();
  assert.equal(asked.length, first);
});

test("the site routes /mcp to the function and lets chats load the player", () => {
  const config = JSON.parse(readFileSync(path.join(root, "site", "vercel.json"), "utf8"));
  assert.ok(config.rewrites.some((r) => r.source === "/mcp" && r.destination === "/api/mcp"));
  const player = config.headers.find((h) => h.source === "/player/(.*)");
  assert.ok(player.headers.some((h) => h.key === "Access-Control-Allow-Origin" && h.value === "*"));
});

test("the site lets the MCP function know when a client hangs up", () => {
  // Without it Vercel never aborts request.signal, so a response stream the client left runs to the time limit.
  const config = JSON.parse(readFileSync(path.join(root, "site", "vercel.json"), "utf8"));
  assert.equal(config.functions["api/mcp.js"].supportsCancellation, true);
});

test("the site endpoint ignores forwarded headers that are not a plain host and http(s)", async () => {
  const { siteOrigin } = await import("../src/mcp/site.ts");
  const at = (headers) => siteOrigin(new Request("https://drawcast.me/api/mcp", { method: "POST", headers }));
  assert.equal(at({}), "https://drawcast.me");
  assert.equal(at({ "x-forwarded-host": "preview.vercel.app", "x-forwarded-proto": "https" }), "https://preview.vercel.app");
  assert.equal(at({ "x-forwarded-host": "a.example, b.example" }), "https://a.example");
  assert.equal(at({ "x-forwarded-host": "\"><script>", "x-forwarded-proto": "javascript" }), "https://drawcast.me");
});

test("guide topics may come as one string", async () => {
  const one = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: "pie" } })).result;
  assert.match(one.content[0].text, /^## Pie/);
  const two = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: "plots, math" } })).result.content[0].text;
  assert.match(two, /^## Plots[\s\S]*^## Math/m);
  const wrong = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: 5 } })).result;
  assert.equal(wrong.isError, true);
});
