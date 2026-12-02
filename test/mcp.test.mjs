import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { preparePreview } from "../src/mcp/prepare.ts";
import { createMcpHandler } from "../src/mcp/server.ts";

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
  assert.match(quick, /\*\*Practice\.\*\*/);
  const pie = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: ["pie"] } })).result.content[0].text;
  assert.match(pie, /^## Pie/);
  const wrong = (await rpc("tools/call", { name: "read_drawcast_guide", arguments: { topics: ["narration"] } })).result;
  assert.equal(wrong.isError, true);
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

test("modern requests carry their version and get complete results", async () => {
  const listed = await answer(await modern("tools/list"));
  assert.equal(listed.result.resultType, "complete");
  assert.ok(listed.result.tools.some((t) => t.name === "show_drawcast"));
  const shown = await answer(await modern("tools/call", { name: "show_drawcast", arguments: { script: example("dns") } }));
  assert.equal(shown.result.resultType, "complete");
  assert.ok(shown.result._meta.drawcast);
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
});

test("the site routes /mcp to the function and lets chats load the player", () => {
  const config = JSON.parse(readFileSync(path.join(root, "site", "vercel.json"), "utf8"));
  assert.ok(config.rewrites.some((r) => r.source === "/mcp" && r.destination === "/api/mcp"));
  const player = config.headers.find((h) => h.source === "/player/(.*)");
  assert.ok(player.headers.some((h) => h.key === "Access-Control-Allow-Origin" && h.value === "*"));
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
