import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { test } from "node:test";
import { createMcpHandler } from "../src/mcp/server.ts";
import { packRequest, unpackRequest } from "../src/player/share.ts";
import { findBrowser, launchBrowser } from "./browser.ts";

const site = path.resolve(import.meta.dirname, "../site/public");
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
const payload = {
  script: {
    drawcast: 1,
    title: "A Drawcast to share",
    steps: [{
      say: "A rectangle appears.",
      do: [{ add: { id: "a", type: "rectangle", x: 200, y: 200, width: 300, height: 200, label: "A" } }],
    }, { duration: 6 }],
  },
  images: {}, math: {}, output: { width: 1280, height: 720 },
};

test("share a built chat player board with a standalone browser context", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  if (!existsSync(path.join(site, "player/live.js"))) return t.skip("run npm run build:site first");
  const config = JSON.parse(await readFile(path.join(site, "../vercel.json"), "utf8"));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, "http://localhost").pathname;
    if (pathname === "/chat") return res.writeHead(200, { "content-type": "text/html" }).end(chat);
    const route = config.rewrites.find(({ source }) => source === pathname);
    const file = path.join(site, route?.destination ?? pathname);
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": mime[path.extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const mcp = createMcpHandler({ playerBase: `${origin}/player/` });
  const response = await mcp(new Request(`${origin}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: "ui://drawcast/player-chatgpt.html" } }),
  }));
  const answer = await response.text();
  const chat = JSON.parse(answer.startsWith("{") ? answer : answer.split("\n").find((line) => line.startsWith("data: ")).slice(6)).result.contents[0].text;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const source = await browser.newPage();
  await browser.defaultBrowserContext().overridePermissions(origin, ["clipboard-read", "clipboard-sanitized-write"]);
  await source.evaluateOnNewDocument((request) => {
    window.openai = { toolResponseMetadata: { drawcast: request } };
  }, payload);
  await source.goto(`${origin}/chat`);
  await source.waitForSelector(".dc-controls:not([hidden]) .dc-share:enabled", { timeout: 5000 });
  await source.click(".dc-share");
  await source.waitForFunction(() => !document.querySelector(".dc-share").disabled, { timeout: 5000 });
  assert.match(await source.$eval(".dc-share-status", (el) => el.textContent), /^Copied/);
  const copied = await source.evaluate(() => navigator.clipboard.readText());
  const url = new URL(copied);
  assert.equal(url.origin + url.pathname, `${origin}/watch`);
  assert.deepEqual(await unpackRequest(url.hash.slice(1)), payload);

  const context = await browser.createBrowserContext();
  const target = await context.newPage();
  const session = await browser.target().createCDPSession();
  const downloads = [];
  session.on("Browser.downloadWillBegin", (event) => downloads.push(event));
  await session.send("Browser.setDownloadBehavior", {
    behavior: "deny", browserContextId: context.id, eventsEnabled: true,
  });
  const hostMessages = [];
  await target.exposeFunction("recordHostMessage", (method) => hostMessages.push(method));
  await target.evaluateOnNewDocument(() => {
    addEventListener("message", ({ data }) => { if (data?.jsonrpc === "2.0") void window.recordHostMessage(data.method); });
  });
  assert.equal((await target.goto(copied)).status(), 200);
  await target.waitForSelector(".dc-controls:not([hidden]) .dc-play[aria-label=Play]");
  assert.equal(await target.evaluate(() => typeof window.openai), "undefined");
  assert.match(await target.title(), /A Drawcast to share/);
  assert.equal(await target.$eval("main h1", (el) => el.textContent), payload.script.title);
  assert.equal(await target.$eval("header a.github", (el) => el.getAttribute("href")), "/privacy");
  assert.equal(await target.$eval(".dc-sound", (el) => el.getAttribute("aria-label")), "Turn sound on");
  assert.equal(await target.$(".dc-download, .dc-share"), null);
  await target.click(".dc-play");
  await target.waitForFunction(() => Number(document.querySelector(".dc-seek").value) > 0);
  await target.click(".dc-play");
  const slider = await target.$(".dc-seek");
  const { x, y, width, height } = await slider.boundingBox();
  await target.mouse.move(x + width / 2, y + height / 2);
  await target.mouse.down();
  await target.mouse.move(x + width / 5, y + height / 2, { steps: 5 });
  await target.mouse.up();
  await target.waitForFunction(() => document.querySelector(".dc-caption:not([hidden])")?.textContent === "A rectangle appears.");
  const pausedAt = await slider.evaluate((el) => Number(el.value));
  assert.ok(pausedAt > 100 && pausedAt < 300, `seek position: ${pausedAt}`);
  await target.click(".dc-play");
  await target.waitForFunction((value) => Number(document.querySelector(".dc-seek").value) > value, {}, pausedAt);
  assert.deepEqual(hostMessages, []);
  assert.deepEqual(downloads, []);

  await t.test("rejected clipboard stays out of the share feedback area", async () => {
    await source.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw new DOMException("Blocked", "NotAllowedError"); };
    });
    await source.click(".dc-share");
    await source.waitForSelector('.dc-share:enabled[title="Could not copy link"]');
    assert.equal(await source.$eval(".dc-share-feedback", (el) => el.hidden), true);
    assert.equal(await source.$(".dc-share-feedback a, .dc-share-feedback input"), null);
  });

  await t.test("oversized links are rejected without copying or truncating", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><!--${randomBytes(1_500_000).toString("hex")}--></svg>`;
    const request = { ...payload, images: { large: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` } };
    await source.evaluate((request) => {
      window.openai.toolResponseMetadata.drawcast = request;
      window.dispatchEvent(new Event("openai:set_globals"));
    }, request);
    await source.waitForSelector(".dc-share:enabled");
    await source.click(".dc-share");
    await source.waitForFunction(() => document.querySelector(".dc-share-status")?.textContent.includes("Shorten"));
    assert.equal(await source.$(".dc-share-feedback a, .dc-share-feedback input"), null);
  });

  await t.test("missing and malformed fragments explain the problem", async () => {
    for (const [hash, error] of [["", /missing/i], ["#broken", /invalid/i], [`#${await packRequest({ ...payload, output: {} })}`, /invalid/i]]) {
      await target.goto(`${origin}/watch${hash}`);
      await target.waitForFunction((pattern) => new RegExp(pattern, "i").test(document.querySelector(".dc-stage .dc-status")?.textContent), {}, error.source);
      assert.equal(await target.$eval(".dc-controls", (el) => el.hidden), true);
    }
    assert.deepEqual(downloads, []);
  });
});
