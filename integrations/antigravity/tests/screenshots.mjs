/**
 * Captures the QA screenshots for the language switch and the playlist panel with real headless Chrome,
 * through the same fake MCP App host the browser tests use (`harness.mjs`). The library lives in a
 * temporary directory and drawcast.me validation is mocked; the player itself still loads
 * `https://drawcast.me/player/live.js`, so this needs network access.
 *
 *   node integrations/antigravity/tests/screenshots.mjs [output-dir]
 */

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildPlayerHtml } from "../bin/player-ui.mjs";
import { handleToolCall } from "../bin/server.mjs";
import { DrawcastLibrary } from "../bin/library.mjs";
import { SAMPLE_DEMO_SCRIPTS } from "../bin/player-i18n.mjs";
import { findChromeBinary, launchChrome, startAppHost, startUpstreamMock } from "./harness.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(process.argv[2] ?? join(__dirname, "..", "..", "..", "docs", "pr-assets", "antigravity-i18n-playlist"));

const box = (id, x, y, label, color, width = 220) => ({ id, type: "rectangle", x, y, width, height: 100, label, color });

const SCRIPTS = {
  zh: [
    {
      drawcast: 1,
      title: "DNS 是怎么找到网站的",
      steps: [
        {
          say: "浏览器先去问递归解析器，example.com 的地址是多少。",
          do: [
            { at: "浏览器", add: box("browser", 120, 320, "浏览器", "blue") },
            { at: "递归解析器", add: box("resolver", 530, 110, "递归解析器", "teal", 240) },
            { at: "地址", add: { id: "q", type: "arrow", from: "browser", to: "resolver", label: "查询" } },
          ],
        },
        {
          say: "解析器拿到 IP 之后交回给浏览器，浏览器就直接连到源站。",
          do: [
            { at: "交回", send: "q" },
            { at: "源站", add: box("origin", 920, 320, "源站", "green") },
            { at: "直接连", add: { id: "conn", type: "arrow", from: "browser", to: "origin", label: "HTTPS" } },
          ],
        },
      ],
    },
    {
      drawcast: 1,
      title: "TCP 三次握手",
      steps: [
        {
          say: "客户端先发出 SYN，请求和服务器建立连接。",
          do: [
            { at: "客户端", add: box("client", 150, 280, "客户端", "blue") },
            { at: "服务器", add: box("server", 910, 280, "服务器", "green") },
            { at: "建立连接", add: { id: "syn", type: "arrow", from: "client", to: "server", label: "SYN" } },
          ],
        },
        {
          say: "服务器回一个确认，客户端再确认一次，连接就建立好了。",
          do: [
            { at: "回一个确认", send: "syn" },
            { at: "再确认一次", pulse: "client" },
            { at: "建立好了", pulse: "server" },
          ],
        },
      ],
    },
    {
      drawcast: 1,
      title: "一个特别长的标题，用来检查播放列表里的长标题会不会把按钮挤出去",
      steps: [
        {
          say: "用户访问页面时，先问离自己最近的边缘缓存。",
          do: [
            { at: "用户", add: box("user", 150, 280, "用户", "blue") },
            { at: "边缘缓存", add: box("edge", 530, 280, "边缘缓存", "teal") },
          ],
        },
        {
          say: "缓存没有命中，就回源站取一份，并且留下副本。",
          do: [
            { at: "源站", add: box("origin", 910, 280, "源站", "green") },
            { at: "留下副本", add: { id: "fill", type: "arrow", from: "origin", to: "edge", label: "回源" } },
          ],
        },
      ],
    },
    SAMPLE_DEMO_SCRIPTS["zh-CN"],
  ],
  en: [
    {
      drawcast: 1,
      title: "DNS Resolution Flow",
      steps: [
        {
          say: "Your browser asks a recursive resolver for the IP address of example.com.",
          do: [
            { at: "browser", add: box("browser", 120, 320, "Browser", "blue") },
            { at: "resolver", add: box("resolver", 530, 110, "DNS Resolver", "teal", 240) },
            { at: "example.com", add: { id: "q1", type: "arrow", from: "browser", to: "resolver", label: "DNS" } },
          ],
        },
        {
          say: "The resolver returns the address, so the browser connects directly to the origin server.",
          do: [
            { at: "returns", send: "q1" },
            { at: "connects", add: box("origin", 920, 320, "Origin Server", "green", 240) },
            { at: "origin", add: { id: "conn", type: "arrow", from: "browser", to: "origin", label: "HTTPS" } },
          ],
        },
      ],
    },
    {
      drawcast: 1,
      title: "The TCP Three-Way Handshake",
      steps: [
        {
          say: "The client sends SYN to ask the server for a connection.",
          do: [
            { at: "client", add: box("client", 150, 280, "Client", "blue") },
            { at: "server", add: box("server", 910, 280, "Server", "green") },
            { at: "connection", add: { id: "syn", type: "arrow", from: "client", to: "server", label: "SYN" } },
          ],
        },
        {
          say: "The server answers with SYN-ACK, the client replies with ACK, and the connection is open.",
          do: [
            { at: "answers", send: "syn" },
            { at: "replies", pulse: "client" },
            { at: "open", pulse: "server" },
          ],
        },
      ],
    },
    {
      drawcast: 1,
      title: "A deliberately long title to check that long names never push the menu button out of the row",
      steps: [
        {
          say: "A visitor asks the nearest edge cache for a page.",
          do: [
            { at: "visitor", add: box("user", 150, 280, "Visitor", "blue") },
            { at: "edge cache", add: box("edge", 530, 280, "Edge cache", "teal") },
          ],
        },
        {
          say: "On a miss, the edge fetches the page from the origin and keeps a copy.",
          do: [
            { at: "origin", add: box("origin", 910, 280, "Origin", "green") },
            { at: "keeps a copy", add: { id: "fill", type: "arrow", from: "origin", to: "edge", label: "fill" } },
          ],
        },
      ],
    },
    SAMPLE_DEMO_SCRIPTS.en,
  ],
};

const payloadFor = (script) => ({ script, images: {}, math: {}, output: { width: 1280, height: 720, fps: 30 } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function seedLibrary(dir, lang) {
  const lib = new DrawcastLibrary(dir);
  const series = lang === "zh" ? "网络基础入门" : "Networking basics";
  const ids = [];
  SCRIPTS[lang].forEach((script, i) => {
    const saved = lib.saveVideo({ script, payload: payloadFor(script), playlist: i < 3 ? series : null });
    ids.push(saved.video.id);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
  });
  lib.createPlaylist(lang === "zh" ? "周末复习" : "Weekend review", [ids[3]]);
  lib.setPrefs({ language: lang === "zh" ? "zh-CN" : "en" });
  return { lib, ids, seriesId: lib.listVideos().playlists[0].id };
}

async function main() {
  const chromePath = findChromeBinary();
  if (!chromePath) throw new Error("No Chrome/Chromium/Edge binary found.");
  mkdirSync(OUT_DIR, { recursive: true });
  const upstream = await startUpstreamMock();
  const playerHtml = buildPlayerHtml();
  const tmp = mkdtempSync(join(tmpdir(), "drawcast-agy-shots-"));
  let current = null; // { library }
  const host = await startAppHost({
    playerHtml,
    onToolCall: (name, args) => handleToolCall(name, args, { library: current.lib, endpoint: upstream.url, ttsUrl: "" }),
  });
  const chrome = await launchChrome(chromePath, { width: 420, height: 900, deviceScaleFactor: 2 });
  const written = [];

  const shot = async (name, width) => {
    await sleep(350);
    const file = join(OUT_DIR, name);
    const size = await chrome.screenshot(file, width);
    written.push(`${name} (${size.width}x${size.height} CSS px at 2x)`);
  };
  const open = async (query, width) => {
    await chrome.setViewport(width, 900);
    await chrome.evalJs("localStorage.clear()").catch(() => {});
    await chrome.openHost(`${host.origin}/?autoHeight=1&${query}`);
    const lang = /locale=zh/.test(query) ? "zh-CN" : "en";
    await chrome.waitFor(`document.getElementById('app').contentWindow.__drawcastDebug.getState().lang === "${lang}"`);
    await sleep(400);
  };
  const playFromPanel = async (playlistId, id) => {
    await chrome.app("if (!dbg.getState().playlistOpen) doc.getElementById(doc.getElementById('dc-welcome').hidden ? 'dc-top-pl-btn' : 'dc-welcome-pl-btn').click(); return true;");
    await chrome.app(`const sel = doc.getElementById('dc-pl-select'); sel.value = ${JSON.stringify(playlistId)}; sel.dispatchEvent(new win.Event('change', { bubbles: true })); return true;`);
    await chrome.waitFor(`Boolean(document.getElementById('app').contentDocument.querySelector('#dc-pl-list .pl-row[data-id="${id}"]'))`);
    await chrome.app(`doc.querySelector('#dc-pl-list .pl-row[data-id="${id}"] .pl-play').click(); return true;`);
    await chrome.waitFor(`(() => { const s = document.getElementById('app').contentWindow.__drawcastDebug.getState(); return s.currentVideoId === ${JSON.stringify(id)} && s.ready && s.hasCanvas; })()`, { timeoutMs: 25_000 });
    // Freeze a frame with something on the board
    await chrome.app("const s = dbg.getState(); dbg.seekTo(s.duration * 0.62, false); dbg.setPlaying(false); return true;");
    await sleep(600);
  };

  try {
    for (const lang of ["zh", "en"]) {
      const dir = join(tmp, lang);
      current = seedLibrary(dir, lang);
      const locale = lang === "zh" ? "zh-CN" : "en-US";

      await open(`locale=${locale}`, 420);
      await shot(`welcome-${lang}.png`, 420);

      await playFromPanel(current.seriesId, current.ids[1]);
      await shot(`playing-playlist-${lang}-420.png`, 420);

      if (lang === "zh") {
        // Wide frame: the playlist gets its own column
        await chrome.setViewport(1100, 900);
        await sleep(300);
        await chrome.app("const s = dbg.getState(); dbg.seekTo(s.duration * 0.62, false); return true;");
        await shot("playing-playlist-zh-1100.png", 1100);

        // Dark host theme at the side-pane width
        await open(`locale=${locale}&theme=dark`, 420);
        await playFromPanel(current.seriesId, current.ids[0]);
        await shot("dark-zh-420.png", 420);

        // Management: playlist actions open, plus an item menu with "Add to playlist…"
        await chrome.app("doc.getElementById('dc-pl-actions-btn').click(); return true;");
        await chrome.app(`doc.querySelector('#dc-pl-list .pl-row[data-id="${current.ids[2]}"] .pl-item-menu').click(); return true;`);
        await shot("menu-zh-dark-420.png", 420);
        await open(`locale=${locale}`, 420);
        await playFromPanel(current.seriesId, current.ids[1]);
        await chrome.app(`doc.querySelector('#dc-pl-list .pl-row[data-id="${current.ids[0]}"] .pl-item-menu').click(); return true;`);
        await shot("menu-zh-420.png", 420);
        await chrome.app(`[...doc.querySelectorAll('#dc-pl-list .pl-menu .chip')].find((b) => b.textContent === '添加到播放列表…').click(); return true;`);
        await shot("menu-add-to-zh-420.png", 420);
        await chrome.app(`[...doc.querySelectorAll('#dc-pl-list .pl-menu .chip')].find((b) => b.textContent === '取消').click(); return true;`);
        await chrome.app(`doc.querySelector('#dc-pl-list .pl-row[data-id="${current.ids[2]}"] .pl-item-menu').click(); return true;`);
        await chrome.app(`[...doc.querySelectorAll('#dc-pl-list .pl-menu .chip')].find((b) => b.textContent === '从视频库删除').click(); return true;`);
        await shot("menu-delete-confirm-zh-420.png", 420);
      }
    }

    // Empty library: welcome view and an empty playlist panel
    current = { lib: new DrawcastLibrary(join(tmp, "empty")) };
    current.lib.setPrefs({ language: "zh-CN" });
    await open("locale=zh-CN", 420);
    await chrome.app("doc.getElementById('dc-welcome-pl-btn').click(); return true;");
    await chrome.waitFor("Boolean(document.getElementById('app').contentDocument.querySelector('#dc-pl-list .pl-empty'))");
    await shot("empty-zh-420.png", 420);
    current.lib = new DrawcastLibrary(join(tmp, "empty-en"));
    current.lib.setPrefs({ language: "en" });
    await open("locale=en-US", 420);
    await chrome.app("doc.getElementById('dc-welcome-pl-btn').click(); return true;");
    await chrome.waitFor("Boolean(document.getElementById('app').contentDocument.querySelector('#dc-pl-list .pl-empty'))");
    await shot("empty-en-420.png", 420);
  } finally {
    await chrome.close();
    await host.close();
    await upstream.close();
    rmSync(tmp, { recursive: true, force: true });
  }
  process.stdout.write(`Wrote to ${OUT_DIR}:\n${written.map((w) => `  ${w}`).join("\n")}\n`);
}

main().catch((err) => {
  process.stderr.write(`${err?.stack ?? err}\n`);
  process.exit(1);
});
