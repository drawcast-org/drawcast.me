import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { createMcpHandler } from "../src/mcp/server.ts";

test("the server names its icon, and the site has it", async () => {
  const handle = createMcpHandler({ playerBase: "https://drawcast.example/player/" });
  const response = await handle(new Request("https://drawcast.example/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } } }),
  }));
  const body = await response.text();
  const { result } = JSON.parse(body.startsWith("{") ? body : body.split("\n").find((line) => line.startsWith("data: ")).slice(6));
  assert.equal(result.serverInfo.websiteUrl, "https://drawcast.example/");
  assert.deepEqual(result.serverInfo.icons, [{ src: "https://drawcast.example/logo.png", mimeType: "image/png", sizes: ["512x512"] }]);
  const logo = await readFile(path.join(import.meta.dirname, "..", "site", "public", "logo.png"));
  assert.deepEqual([logo.readUInt32BE(16), logo.readUInt32BE(20)], [512, 512], "the picture is as large as it says");
});
