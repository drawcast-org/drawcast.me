import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { createMcpHandler } from "../src/mcp/server.ts";

/** A PNG's width and height, from its header. */
const size = (png) => {
  assert.equal(png.toString("latin1", 1, 4), "PNG");
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

test("the server names its icons: one inline that Claude accepts, then one the site has", async () => {
  const handle = createMcpHandler({ playerBase: "https://drawcast.example/player/" });
  const response = await handle(new Request("https://drawcast.example/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } } }),
  }));
  const body = await response.text();
  const { result } = JSON.parse(body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: ")).slice(6));
  assert.equal(result.serverInfo.websiteUrl, "https://drawcast.example/");
  const [inline, hosted, ...others] = result.serverInfo.icons;
  assert.deepEqual(others, []);

  // Claude drops, without an error, an inline icon of 10 KB or more, and all of a serverInfo over about 16,000 characters
  const { src, ...described } = inline;
  assert.deepEqual(described, { mimeType: "image/png", sizes: ["128x128"] });
  const [prefix, data] = src.split(",");
  assert.equal(prefix, "data:image/png;base64");
  const icon = Buffer.from(data, "base64");
  assert.equal(icon.toString("base64"), data, "the data is whole");
  assert.deepEqual(size(icon), [128, 128], "the inline picture is as large as it says");
  assert.ok(icon.length < 10_000, `the inline picture is ${icon.length} bytes`);
  assert.ok(JSON.stringify(result.serverInfo).length < 16_000);

  assert.deepEqual(hosted, { src: "https://drawcast.example/logo.png", mimeType: "image/png", sizes: ["512x512"] });
  const logo = await readFile(path.join(import.meta.dirname, "..", "site", "public", "logo.png"));
  assert.deepEqual(size(logo), [512, 512], "the hosted picture is as large as it says");
});

test("Google and Bing get the home page, with its icons, whatever they say they accept", async () => {
  const site = path.join(import.meta.dirname, "..", "site");
  const { rewrites } = JSON.parse(await readFile(path.join(site, "vercel.json"), "utf8"));
  /** Where "/" goes for these headers: the first rewrite whose conditions all hold, as Vercel does it. */
  const front = (headers) => rewrites.find((r) => r.source === "/" && (r.has ?? []).every(({ key, value }) => new RegExp(`^${value}$`).test(headers[key] ?? ""))).destination;
  const favicon = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/49.0.2623.75 Safari/537.36 Google Favicon";
  assert.equal(front({ "user-agent": favicon, accept: "*/*" }), "/home.html");
  assert.equal(front({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }), "/home.html");
  assert.equal(front({ "user-agent": "Mozilla/5.0", accept: "text/html,*/*" }), "/home.html");
  assert.match(front({ "user-agent": "curl/8", accept: "*/*" }), /llms\.txt$/, "a program still gets the text");
  assert.match(front({ "user-agent": "Claude-User", accept: "text/markdown, text/html" }), /llms\.txt$/);
  assert.match(await readFile(path.join(site, "public", "home.html"), "utf8"), /rel="icon" href="\/favicon\.ico"/);
});
