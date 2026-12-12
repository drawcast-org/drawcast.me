/**
 * Shared helpers for the browser checks in `verify.mjs` and for `screenshots.mjs`:
 * - a mock of the drawcast.me MCP endpoint (validation returns the script unchanged as the payload),
 * - a fake MCP App host page that runs the player in an iframe and forwards `tools/call` to Node,
 * - a headless Chrome driven over the DevTools protocol.
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function findChromeBinary() {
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

function readBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rejectBody);
  });
}

function closeServer(server) {
  return new Promise((r) => {
    server.closeAllConnections?.();
    server.close(() => r());
  });
}

/** Mock of `https://drawcast.me/mcp`: `show_drawcast` accepts any v1 script and returns it as the payload. */
export async function startUpstreamMock() {
  const calls = [];
  const server = createServer(async (req, res) => {
    const raw = await readBody(req);
    let msg = {};
    try {
      msg = JSON.parse(raw);
    } catch {
      // ignore
    }
    calls.push(msg);
    const reply = (body) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...body }));
    };
    if (msg.method === "tools/call" && msg.params?.name === "show_drawcast") {
      const script = msg.params.arguments?.script;
      if (!script || script.drawcast !== 1 || !Array.isArray(script.steps)) {
        reply({ result: { isError: true, content: [{ type: "text", text: "script: expected a Drawcast v1 object" }] } });
        return;
      }
      reply({
        result: {
          content: [{ type: "text", text: `Playing the whiteboard (${script.steps.length} steps).` }],
          _meta: { drawcast: { script, images: {}, math: {}, output: { width: 1280, height: 720, fps: 30 } } },
        },
      });
      return;
    }
    if (msg.method === "tools/call" && msg.params?.name === "read_drawcast_guide") {
      reply({ result: { content: [{ type: "text", text: "Mock guide." }] } });
      return;
    }
    reply({ error: { code: -32002, message: "Not available in the mock" } });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}/mcp`, calls, close: () => closeServer(server) };
}

const HOST_HTML = `<!doctype html>
<html>
<head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;}iframe{width:100%;height:960px;border:0;display:block;}</style></head>
<body>
<iframe id="app"></iframe>
<script>
  const params = new URLSearchParams(location.search);
  const theme = params.get("theme") || "light";
  const locale = params.get("locale");
  const autoHeight = params.get("autoHeight") === "1";
  const iframe = document.getElementById("app");
  document.body.style.background = theme === "dark" ? "#14161a" : "#ffffff";
  window.__hostLog = [];
  window.__toolCalls = [];
  window.__appInitialized = false;
  window.__appHeight = 0;

  function reply(id, body) {
    iframe.contentWindow.postMessage(Object.assign({ jsonrpc: "2.0", id }, body), "*");
  }

  window.addEventListener("message", async (event) => {
    const msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    window.__hostLog.push(msg.method || "response");
    if (msg.method === "ui/initialize") {
      const hostContext = { theme };
      if (locale) hostContext.locale = locale;
      reply(msg.id, { result: { hostCapabilities: { openLinks: {}, serverTools: {} }, hostContext } });
      return;
    }
    if (msg.method === "ui/notifications/initialized") {
      window.__appInitialized = true;
      return;
    }
    if (msg.method === "ui/notifications/size-changed") {
      window.__appHeight = msg.params && msg.params.height;
      if (autoHeight && window.__appHeight > 0) iframe.style.height = window.__appHeight + "px";
      return;
    }
    if (msg.method === "tools/call") {
      const name = msg.params && msg.params.name;
      window.__toolCalls.push(name);
      try {
        const res = await fetch("/rpc", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, arguments: (msg.params && msg.params.arguments) || {} })
        });
        reply(msg.id, { result: await res.json() });
      } catch (err) {
        reply(msg.id, { error: { code: -32603, message: String(err) } });
      }
      return;
    }
    if (msg.id !== undefined && msg.method) reply(msg.id, { result: {} });
  });

  window.__sendToolResult = (result) => {
    iframe.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: result }, "*");
  };
  window.__setTheme = (t) => {
    iframe.contentWindow.postMessage({ jsonrpc: "2.0", method: "ui/notifications/host-context-changed", params: { theme: t } }, "*");
  };
  iframe.src = "/player.html";
</script>
</body>
</html>`;

/**
 * Serves the fake host at `/` (query: theme, locale, autoHeight=1), the player at `/player.html`,
 * and forwards the player's `tools/call` requests to `onToolCall(name, args)` through `POST /rpc`.
 */
export async function startAppHost({ playerHtml, onToolCall }) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/player.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(playerHtml);
      return;
    }
    if (url.pathname === "/rpc" && req.method === "POST") {
      let result;
      try {
        const body = JSON.parse(await readBody(req));
        result = await onToolCall(body.name, body.arguments ?? {});
      } catch (err) {
        result = { isError: true, content: [{ type: "text", text: String(err?.message ?? err) }] };
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(result ?? {}));
      return;
    }
    if (url.pathname === "/favicon.ico") {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(HOST_HTML);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return { origin: `http://127.0.0.1:${port}`, close: () => closeServer(server) };
}

/** Starts headless Chrome on `about:blank` and returns a small DevTools client. */
export async function launchChrome(chromePath, { width = 420, height = 960, deviceScaleFactor = 1 } = {}) {
  const userDataDir = mkdtempSync(join(tmpdir(), "drawcast-agy-chrome-"));
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      `--window-size=${width},${height}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const cleanup = async () => {
    chrome.kill("SIGKILL");
    await new Promise((r) => {
      const timer = setTimeout(r, 2000);
      chrome.once("exit", () => {
        clearTimeout(timer);
        r();
      });
    });
    try {
      rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Ignore transient Windows temp-dir locks after Chrome exits
    }
  };

  let ws = null;
  try {
    const wsUrl = await new Promise((resolveWs, rejectWs) => {
      let buf = "";
      const timer = setTimeout(() => rejectWs(new Error("Chrome did not expose a DevTools URL")), 15_000);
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
    for (let i = 0; i < 50 && !pageTarget?.webSocketDebuggerUrl; i++) {
      const targets = await fetch(`${debugOrigin}/json/list`).then((r) => r.json());
      pageTarget = targets.find((x) => x.type === "page");
      if (!pageTarget) await new Promise((r) => setTimeout(r, 100));
    }
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error("Could not find the Chrome page target");

    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((r, rej) => {
      ws.addEventListener("open", r, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });
  } catch (err) {
    await cleanup();
    throw err;
  }

  let seq = 1;
  const waiting = new Map();
  ws.addEventListener("message", (ev) => {
    const data = JSON.parse(typeof ev.data === "string" ? ev.data : ev.data.toString());
    if (data.id && waiting.has(data.id)) {
      const { ok, fail } = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) fail(new Error(data.error.message));
      else ok(data.result);
    }
  });
  const cdp = (method, params = {}) =>
    new Promise((ok, fail) => {
      const id = seq++;
      waiting.set(id, { ok, fail });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async (expression) => {
    const out = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (out.exceptionDetails) {
      throw new Error(`Browser exception: ${out.exceptionDetails.text} ${out.exceptionDetails.exception?.description || ""}`);
    }
    return out.result?.value;
  };

  const setViewport = (w, h, scale = deviceScaleFactor) =>
    cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: false });

  const waitFor = async (expression, { timeoutMs = 20_000, intervalMs = 100, label = expression } = {}) => {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeoutMs) {
      try {
        last = await evalJs(expression);
        if (last) return last;
      } catch (err) {
        last = err.message;
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new Error(`Timed out waiting for ${label}; last value: ${JSON.stringify(last)}`);
  };

  /** Loads the fake host and waits for the player's MCP App handshake. */
  const openHost = async (url) => {
    await cdp("Page.enable");
    await cdp("Page.navigate", { url });
    await waitFor("Boolean(window.__appInitialized) && Boolean(document.getElementById('app').contentWindow.__drawcastDebug)", {
      timeoutMs: 20_000,
      label: "the MCP App handshake",
    });
  };

  /** Writes a PNG of the app frame (it grows with the app when the host runs with autoHeight=1). */
  const screenshot = async (file, width, cropToApp = true) => {
    const height = await evalJs(
      cropToApp
        ? "Math.ceil(document.getElementById('app').getBoundingClientRect().height)"
        : "Math.ceil(document.documentElement.scrollHeight)",
    );
    const shot = await cdp("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 },
    });
    writeFileSync(file, Buffer.from(shot.data, "base64"));
    return { width, height };
  };

  await setViewport(width, height);

  return {
    cdp,
    evalJs,
    waitFor,
    setViewport,
    openHost,
    screenshot,
    /** Evaluates an expression inside the player iframe (`win`, `doc` and `dbg` are in scope). */
    app: (body) =>
      evalJs(`(async () => { const win = document.getElementById('app').contentWindow; const doc = win.document; const dbg = win.__drawcastDebug; ${body} })()`),
    close: async () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
      await cleanup();
    },
  };
}
