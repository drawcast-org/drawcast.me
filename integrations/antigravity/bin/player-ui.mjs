/**
 * Builds the self-contained Antigravity MCP App HTML (`ui://drawcast/player.html`):
 * - Loads `https://drawcast.me/player/live.js` for the MIT `window.drawcast` rendering kernel & fonts
 * - Drives pitch-preserving `<audio>` (`preservesPitch = true`, 0.75x-2x) with unified master PCM WAV
 *   stitched from optional OpenAI-compatible local TTS clips, or falls back honestly to browser voice
 * - Provides a responsive interactive transcript rail with step / sentence / `at`-keyword jumps,
 *   karaoke word highlight, 600ms programmatic scroll guard + immediate wheel/touch unlock,
 *   instant search filter, and keyboard shortcuts.
 */

export const DEFAULT_ASSET_PATH = "https://drawcast.me/player/";
export const DEFAULT_LIVE_SCRIPT = "https://drawcast.me/player/live.js";
const ALLOWED_PLAYER_ORIGIN = "https://drawcast.me";

function verifyDrawcastOrigin(rawUrl, fallback) {
  if (typeof rawUrl !== "string" || !rawUrl) return fallback;
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin === ALLOWED_PLAYER_ORIGIN ? parsed.href : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Extracts official EXCALIDRAW_ASSET_PATH and live.js module src from the
 * upstream drawcast.me player HTML (if fetched), strictly validating `https://drawcast.me` origin.
 */
export function extractUpstreamPlayerAssets(upstreamHtml) {
  let assetPath = DEFAULT_ASSET_PATH;
  let liveScript = DEFAULT_LIVE_SCRIPT;
  if (typeof upstreamHtml !== "string" || !upstreamHtml) {
    return { assetPath, liveScript };
  }
  const assetMatch = upstreamHtml.match(/EXCALIDRAW_ASSET_PATH\s*=\s*["'](https:\/\/drawcast\.me\/[^"']+)["']/);
  if (assetMatch?.[1]) assetPath = verifyDrawcastOrigin(assetMatch[1], DEFAULT_ASSET_PATH);

  const scriptMatch = upstreamHtml.match(/<script\s+type=["']module["']\s+src=["'](https:\/\/drawcast\.me\/[^"']+)["']/i);
  if (scriptMatch?.[1]) liveScript = verifyDrawcastOrigin(scriptMatch[1], DEFAULT_LIVE_SCRIPT);

  return { assetPath, liveScript };
}

export function buildPlayerHtml(upstreamHtml = "") {
  const { assetPath, liveScript } = extractUpstreamPlayerAssets(upstreamHtml);
  // Escape `<` inside inline `<script>` to prevent script-tag breakout.
  const safeAssetPath = JSON.stringify(assetPath).replaceAll("<", "\\u003c");
  const safeLiveScript = liveScript.replaceAll('"', "&quot;");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Drawcast</title>
<style>
  :root {
    --bg-primary: var(--color-background-primary, #ffffff);
    --bg-secondary: var(--color-background-secondary, #f6f8fa);
    --bg-tertiary: var(--color-background-tertiary, #eceff3);
    --text-primary: var(--color-text-primary, #1f2328);
    --text-secondary: var(--color-text-secondary, #59636e);
    --text-tertiary: var(--color-text-tertiary, #7a8490);
    --border-primary: var(--color-border-primary, rgba(31, 35, 40, 0.14));
    --accent: var(--color-text-info, #1971c2);
    --accent-soft: rgba(25, 113, 194, 0.12);
    --ok-bg: var(--color-background-success, rgba(9, 146, 104, 0.12));
    --ok-text: var(--color-text-success, #087f5b);
    --ok-border: var(--color-border-success, rgba(9, 146, 104, 0.3));
    --warn-bg: rgba(217, 119, 6, 0.13);
    --warn-text: #b45309;
    --danger-bg: var(--color-background-danger, rgba(201, 42, 42, 0.09));
    --danger-text: var(--color-text-danger, #c92a2a);
    --danger-border: var(--color-border-danger, rgba(201, 42, 42, 0.32));
    --mark-bg: rgba(250, 204, 21, 0.42);
    --radius: 10px;
  }
  :root[data-theme="dark"] {
    --bg-primary: var(--color-background-primary, #14161a);
    --bg-secondary: var(--color-background-secondary, #1c2026);
    --bg-tertiary: var(--color-background-tertiary, #252b34);
    --text-primary: var(--color-text-primary, #e6edf3);
    --text-secondary: var(--color-text-secondary, #9aa4b2);
    --text-tertiary: var(--color-text-tertiary, #76808f);
    --border-primary: var(--color-border-primary, rgba(255, 255, 255, 0.14));
    --accent: var(--color-text-info, #66a8ff);
    --accent-soft: rgba(102, 168, 255, 0.18);
    --ok-bg: var(--color-background-success, rgba(56, 217, 169, 0.15));
    --ok-text: var(--color-text-success, #63e6be);
    --ok-border: var(--color-border-success, rgba(56, 217, 169, 0.35));
    --warn-bg: rgba(251, 191, 36, 0.16);
    --warn-text: #fcd34d;
    --danger-bg: var(--color-background-danger, rgba(255, 107, 107, 0.13));
    --danger-text: var(--color-text-danger, #ff8787);
    --danger-border: var(--color-border-danger, rgba(255, 107, 107, 0.35));
    --mark-bg: rgba(250, 204, 21, 0.32);
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --bg-primary: var(--color-background-primary, #14161a);
      --bg-secondary: var(--color-background-secondary, #1c2026);
      --bg-tertiary: var(--color-background-tertiary, #252b34);
      --text-primary: var(--color-text-primary, #e6edf3);
      --text-secondary: var(--color-text-secondary, #9aa4b2);
      --text-tertiary: var(--color-text-tertiary, #76808f);
      --border-primary: var(--color-border-primary, rgba(255, 255, 255, 0.14));
      --accent: var(--color-text-info, #66a8ff);
      --accent-soft: rgba(102, 168, 255, 0.18);
      --ok-bg: var(--color-background-success, rgba(56, 217, 169, 0.15));
      --ok-text: var(--color-text-success, #63e6be);
      --ok-border: var(--color-border-success, rgba(56, 217, 169, 0.35));
      --warn-bg: rgba(251, 191, 36, 0.16);
      --warn-text: #fcd34d;
      --danger-bg: var(--color-background-danger, rgba(255, 107, 107, 0.13));
      --danger-text: var(--color-text-danger, #ff8787);
      --danger-border: var(--color-border-danger, rgba(255, 107, 107, 0.35));
      --mark-bg: rgba(250, 204, 21, 0.32);
    }
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    overflow-x: hidden;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-family: var(--font-sans, system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
    font-size: 13.5px;
    line-height: 1.45;
  }

  .shell {
    max-width: 1220px;
    width: 100%;
    margin: 0 auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 7px 11px;
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: var(--radius);
    min-width: 0;
  }
  .topbar[hidden] { display: none; }
  .topbar-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    flex: 1 1 180px;
    flex-wrap: wrap;
  }
  .topbar-title {
    font-weight: 600;
    font-size: 13.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
  }
  .pill {
    font-size: 11.5px;
    color: var(--text-secondary);
    background: var(--bg-tertiary);
    border: 1px solid var(--border-primary);
    border-radius: 999px;
    padding: 2px 8px;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .pill.voice-tts {
    background: var(--ok-bg);
    color: var(--ok-text);
    border-color: var(--ok-border);
    font-weight: 500;
  }
  .pill.voice-loading {
    background: var(--warn-bg);
    color: var(--warn-text);
  }
  .topbar-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  button.btn {
    appearance: none;
    border: 1px solid var(--border-primary);
    background: var(--bg-primary);
    color: var(--text-primary);
    border-radius: 7px;
    padding: 5px 10px;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
  }
  button.btn:hover:not(:disabled) { background: var(--bg-tertiary); }
  button.btn:disabled { opacity: 0.55; cursor: not-allowed; }
  button.btn-primary {
    background: var(--accent);
    color: #ffffff;
    border-color: transparent;
  }
  button.btn-primary:hover:not(:disabled) { filter: brightness(1.06); background: var(--accent); }

  .welcome {
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: var(--radius);
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 11px;
  }
  .welcome[hidden] { display: none; }
  .welcome-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .welcome h1 { margin: 0; font-size: 15.5px; font-weight: 600; }
  .welcome p { margin: 0; color: var(--text-secondary); font-size: 13px; }
  .welcome-steps {
    margin: 0;
    padding-left: 18px;
    color: var(--text-secondary);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .welcome-steps code {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11.5px;
    background: var(--bg-tertiary);
    color: var(--text-primary);
    padding: 1px 5px;
    border-radius: 4px;
  }
  .welcome-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 2px;
  }

  .banner {
    border-radius: var(--radius);
    padding: 9px 12px;
    font-size: 12.5px;
    border: 1px solid var(--border-primary);
    background: var(--bg-secondary);
    color: var(--text-secondary);
    word-break: break-word;
  }
  .banner[hidden] { display: none; }
  .banner.error {
    background: var(--danger-bg);
    border-color: var(--danger-border);
    color: var(--danger-text);
  }

  #player-wrap[hidden] { display: none; }

  .stage-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    align-items: start;
    min-width: 0;
  }
  @media (min-width: 860px) {
    .stage-grid.with-transcript {
      grid-template-columns: minmax(0, 1.55fr) minmax(270px, 1fr);
    }
  }

  .board-col {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .dc-board {
    container-type: inline-size;
    background: var(--dc-canvas-background, #ffffff);
    border-radius: var(--radius);
    overflow: hidden;
    border: 1px solid var(--border-primary);
    width: 100%;
    min-width: 0;
  }
  .dc-board-heading {
    padding: 8px 12px 2px;
    text-align: center;
    font-weight: 600;
    font-size: clamp(13px, 2.4cqw, 20px);
    color: #1e1e1e;
    background: var(--dc-canvas-background, #ffffff);
  }
  .dc-board-heading.dark-bg { color: #ffffff; }
  .dc-board-heading[hidden] { display: none; }

  .dc-stage {
    position: relative;
    aspect-ratio: 16 / 9;
    width: 100%;
    background: var(--dc-canvas-background, #ffffff);
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .dc-canvas {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .dc-status {
    margin: 0;
    padding: 16px;
    color: #666666;
    text-align: center;
    font-size: 13px;
  }

  .dc-caption-strip {
    min-width: 0;
    min-height: clamp(32px, 6.5cqw, 56px);
    padding: 4px 8px 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--dc-canvas-background, #ffffff);
  }
  .dc-caption-strip[hidden] { display: none; }
  .dc-caption {
    margin: 0;
    max-width: 100%;
    padding: 0.25em 0.75em;
    border-radius: 0.45em;
    background: rgba(20, 20, 24, 0.86);
    color: #ffffff;
    text-align: center;
    word-break: break-word;
    font: 500 clamp(11.5px, 2.1cqw, 18px)/1.38 Nunito, "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  .dc-caption[hidden] { display: none; }

  .dc-controls {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    padding: 7px 9px;
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: var(--radius);
    min-width: 0;
  }
  .dc-seek {
    flex: 1 1 110px;
    min-width: 72px;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .dc-time {
    font-variant-numeric: tabular-nums;
    font-size: 11.5px;
    color: var(--text-secondary);
    white-space: nowrap;
  }
  .ctrl-btn {
    min-width: 30px;
    height: 28px;
    padding: 0 8px;
    border: 1px solid var(--border-primary);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
  }
  .ctrl-btn:hover:not(:disabled) { background: var(--bg-tertiary); }
  .ctrl-btn.active {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: var(--accent);
  }
  .speed-btn {
    font-variant-numeric: tabular-nums;
    min-width: 46px;
  }

  .tx-panel {
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: var(--radius);
    display: flex;
    flex-direction: column;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
  }
  .tx-panel[hidden] { display: none; }
  .tx-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 7px 10px;
    border-bottom: 1px solid var(--border-primary);
    flex-wrap: wrap;
  }
  .tx-head-left {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .tx-follow-btn {
    appearance: none;
    border: 1px solid var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
    border-radius: 999px;
    padding: 2px 9px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }
  .tx-follow-btn[hidden] { display: none; }

  .tx-search-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--border-primary);
    background: var(--bg-primary);
  }
  .tx-search {
    flex: 1 1 auto;
    min-width: 0;
    border: 1px solid var(--border-primary);
    border-radius: 6px;
    padding: 4px 8px;
    font: inherit;
    font-size: 12px;
    background: var(--bg-secondary);
    color: var(--text-primary);
  }
  .tx-search:focus {
    outline: 1.5px solid var(--accent);
    border-color: var(--accent);
  }

  .tx-list {
    max-height: 360px;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 7px;
    scroll-behavior: smooth;
  }
  @media (min-width: 860px) {
    .tx-list { max-height: 460px; }
  }
  .tx-empty {
    padding: 18px 10px;
    text-align: center;
    color: var(--text-tertiary);
    font-size: 12px;
  }

  .tx-step {
    background: var(--bg-primary);
    border: 1px solid var(--border-primary);
    border-radius: 8px;
    padding: 7px 9px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    transition: border-color 0.15s ease, background-color 0.15s ease;
  }
  .tx-step.active {
    border-color: var(--accent);
    box-shadow: inset 3px 0 0 var(--accent);
  }
  .tx-step-head {
    appearance: none;
    border: 0;
    background: transparent;
    padding: 0;
    margin: 0;
    width: 100%;
    text-align: left;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    color: var(--text-secondary);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
  }
  .tx-step-head:hover { color: var(--accent); }
  .tx-step-num {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .tx-time-badge {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-variant-numeric: tabular-nums;
    font-size: 11px;
    color: var(--text-tertiary);
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: 4px;
    padding: 0 5px;
  }

  .tx-sentences {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .tx-sentence {
    appearance: none;
    border: 1px solid transparent;
    background: transparent;
    color: var(--text-primary);
    text-align: left;
    padding: 4px 6px;
    border-radius: 6px;
    cursor: pointer;
    font: inherit;
    font-size: 12.5px;
    line-height: 1.5;
    word-break: break-word;
    width: 100%;
  }
  .tx-sentence:hover { background: var(--bg-secondary); }
  .tx-sentence.active {
    background: var(--accent-soft);
    border-color: rgba(25, 113, 194, 0.28);
  }
  .tx-word {
    border-radius: 3px;
    transition: background-color 0.08s linear, color 0.08s linear;
  }
  .tx-word.past { color: var(--text-primary); }
  .tx-word.active {
    background: var(--accent);
    color: #ffffff;
    padding: 0 2px;
  }
  .tx-word.future { color: var(--text-secondary); }
  .tx-sentence:not(.active) .tx-word.future { color: var(--text-primary); }
  mark.tx-hit {
    background: var(--mark-bg);
    color: inherit;
    border-radius: 2px;
    padding: 0 1px;
  }

  .tx-cues {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding-top: 2px;
  }
  .tx-cue {
    appearance: none;
    border: 1px solid var(--border-primary);
    background: var(--bg-secondary);
    color: var(--text-secondary);
    border-radius: 999px;
    padding: 2px 8px;
    font-size: 11px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
  }
  .tx-cue:hover {
    border-color: var(--accent);
    color: var(--accent);
    background: var(--accent-soft);
  }
  .tx-cue.pulse {
    border-color: var(--accent);
    background: var(--accent);
    color: #ffffff;
  }
  .tx-cue-t {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 10px;
    opacity: 0.78;
  }

  .shortcut-hint {
    padding: 5px 10px;
    border-top: 1px solid var(--border-primary);
    font-size: 10.5px;
    color: var(--text-tertiary);
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
<script>
window.EXCALIDRAW_ASSET_PATH = ${safeAssetPath};

(function initDrawcastPlayerApp() {
  const PROTOCOL_VERSION = "2026-01-26";
  const SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 2];
  let nextId = 1;
  const pending = new Map();
  let hostCapabilities = {};
  let lastReportedHeight = 0;

  const SAMPLE_DEMO_SCRIPT = {
    drawcast: 1,
    title: "How Drawcast Works",
    steps: [
      {
        say: "An assistant writes a compact Drawcast script describing shapes and cues.",
        do: [
          {
            at: "assistant",
            add: {
              id: "agent",
              type: "rectangle",
              x: 150,
              y: 245,
              width: 240,
              height: 110,
              label: "Assistant",
              color: "blue"
            }
          },
          {
            at: "shapes",
            add: {
              id: "board",
              type: "rectangle",
              x: 890,
              y: 245,
              width: 240,
              height: 110,
              label: "Whiteboard",
              color: "teal"
            }
          }
        ]
      },
      {
        say: "Drawcast animates each step live, and lets you export the result as an MP4 video.",
        do: [
          { at: "animates", add: { id: "flow", type: "arrow", from: "agent", to: "board", label: "step by step" } },
          { at: "live", send: "flow" },
          { at: "MP4", pulse: "board" }
        ]
      }
    ]
  };

  function post(msg) {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ jsonrpc: "2.0", ...msg }, "*");
    }
  }

  function request(method, params) {
    const id = nextId++;
    post({ id, method, params });
    return new Promise((resolve) => {
      pending.set(id, resolve);
    });
  }

  async function openLink(url) {
    if (!url || !(url.startsWith("https://") || url.startsWith("http://"))) return;
    if (hostCapabilities && hostCapabilities.openLinks) {
      const resp = await request("ui/open-link", { url });
      if (!resp || !resp.error) return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function callServerTool(name, args) {
    if (!hostCapabilities || !hostCapabilities.serverTools) {
      return { error: { message: "Host does not advertise serverTools capability." } };
    }
    return request("tools/call", { name, arguments: args || {} });
  }

  function applyHostContext(ctx) {
    if (!ctx || typeof ctx !== "object") return;
    if (ctx.theme === "dark" || ctx.theme === "light") {
      document.documentElement.dataset.theme = ctx.theme;
      document.documentElement.style.colorScheme = ctx.theme;
    }
    const vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === "object") {
      for (const [key, value] of Object.entries(vars)) {
        if (key.startsWith("--") && typeof value === "string") {
          document.documentElement.style.setProperty(key, value);
        }
      }
    }
  }

  // Keep toolResponseMetadata empty so live.js skips its own ui/initialize handshake
  // and 1x playback loop while still exposing window.drawcast.
  window.openai = {
    toolResponseMetadata: {},
    openExternal: async ({ href }) => {
      await openLink(href);
    }
  };

  function notifySize() {
    const h = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (h > 0 && h !== lastReportedHeight) {
      lastReportedHeight = h;
      post({ method: "ui/notifications/size-changed", params: { height: h } });
    }
  }

  const CJK_RE = /[\\u3400-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]/;
  const TOKEN_RE = /[a-z0-9']+|[\\u3400-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]/gi;
  const SENTENCE_RE = /([.!?。！？…]+["'”’)）]*)(\\s+|$)|([。！？…]+["”’）]*)|\\n+/g;
  const CLAUSE_RE = /(?:(?<!\\d)[,:]|[,:](?!\\d)|[;，；：、—])+\\s*/g;

  function clampSpeed(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return 1;
    return Math.min(4, Math.max(0.25, Math.round(v * 100) / 100));
  }

  function formatSpeed(v) {
    return String(v) + "×";
  }

  function formatTime(sec) {
    const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    return m + ":" + String(s).padStart(2, "0");
  }

  function formatPreciseTime(sec) {
    const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
    const m = Math.floor(safe / 60);
    const rem = safe - m * 60;
    const whole = Math.floor(rem);
    const tenth = Math.floor((rem - whole) * 10);
    return m + ":" + String(whole).padStart(2, "0") + "." + tenth;
  }

  function tokenize(text) {
    return String(text || "").toLowerCase().replace(/[\\u2018\\u2019]/g, "'").match(TOKEN_RE) || [];
  }

  function tokenWeight(tok) {
    if (CJK_RE.test(tok)) return 1;
    if (/^[0-9]+$/.test(tok)) return tok.length * 1.6;
    const groups = tok.replace(/e$/, "").match(/[aeiouy]+/g);
    return Math.max(1, groups ? groups.length : 1);
  }

  function splitByRe(text, re) {
    const out = [];
    let last = 0;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const end = m.index + m[0].length;
      out.push(text.slice(last, end));
      last = end;
      if (m[0].length === 0) re.lastIndex++;
    }
    if (last < text.length) out.push(text.slice(last));
    return out.map((s) => s.trim()).filter(Boolean);
  }

  function splitSentences(say) {
    const text = String(say || "").trim();
    if (!text) return [];
    const weightOf = (s) => tokenize(s).reduce((sum, t) => sum + tokenWeight(t), 0);
    const out = [];
    for (const sent of splitByRe(text, SENTENCE_RE)) {
      if (weightOf(sent) <= 55) {
        out.push(sent);
        continue;
      }
      let acc = "";
      for (const clause of splitByRe(sent, CLAUSE_RE)) {
        const joined = acc ? acc + " " + clause : clause;
        if (acc && weightOf(joined) > 55) {
          out.push(acc);
          acc = clause;
        } else {
          acc = joined;
        }
      }
      if (acc) out.push(acc);
    }
    return out;
  }

  function fitStepTiming(say, realDuration) {
    const sentences = splitSentences(say);
    if (!sentences.length) return null;
    const items = sentences.map((s) => {
      const toks = tokenize(s);
      const syl = toks.reduce((sum, t) => sum + tokenWeight(t), 0);
      return { sentence: s, weight: Math.max(0.55, syl * 0.24 + 0.25) };
    });
    const totalWeight = items.reduce((sum, x) => sum + x.weight, 0);
    const duration = typeof realDuration === "number" && Number.isFinite(realDuration) && realDuration > 0
      ? realDuration
      : totalWeight;
    const tokens = [];
    const captions = [];
    let offset = 0;
    for (const { sentence, weight } of items) {
      const segDur = totalWeight > 0 ? (weight / totalWeight) * duration : 0;
      const toks = tokenize(sentence);
      const ws = toks.map(tokenWeight);
      const wSum = ws.reduce((a, b) => a + b, 0) || 1;
      let el = 0;
      for (let i = 0; i < toks.length; i++) {
        tokens.push({ token: toks[i], t: offset + (el / wSum) * segDur });
        el += ws[i];
      }
      captions.push({ text: sentence, t0: offset, t1: offset + segDur });
      offset += segDur;
    }
    return { duration, tokens, captions };
  }

  function findSubseq(needle, haystack, start) {
    if (!needle.length) return -1;
    for (let i = start; i <= haystack.length - needle.length; i++) {
      let ok = true;
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) { ok = false; break; }
      }
      if (ok) return i;
    }
    return -1;
  }

  function actionKind(act) {
    if (!act || typeof act !== "object") return "action";
    if (act.add) return "add";
    if (act.update) return "update";
    if (act.remove) return "remove";
    if (act.send) return "send";
    if (act.pulse) return "pulse";
    if (act.point) return "point";
    if (act.camera) return "camera";
    return "action";
  }

  function buildTimeline(script, stepAudios, schedule) {
    const rawSteps = Array.isArray(script && script.steps) ? script.steps : [];
    const starts = Array.isArray(schedule && schedule.stepStarts) ? schedule.stepStarts : [];
    const ends = Array.isArray(schedule && schedule.stepEnds) ? schedule.stepEnds : [];
    const total = (schedule && schedule.duration) || 0;

    return rawSteps.map((step, idx) => {
      const audio = stepAudios[idx] || null;
      const t0 = typeof starts[idx] === "number" ? starts[idx] : 0;
      const t1 = typeof ends[idx] === "number"
        ? ends[idx]
        : (typeof starts[idx + 1] === "number" ? starts[idx + 1] : total);

      const words = (audio && audio.tokens ? audio.tokens : []).map((tk) => ({
        token: tk.token,
        t: t0 + tk.t
      }));

      let cursor = 0;
      const sentences = (audio && audio.captions ? audio.captions : []).map((cap, sIdx) => {
        const count = tokenize(cap.text).length;
        const segWords = words.slice(cursor, cursor + count);
        cursor += count;
        return {
          id: "s-" + idx + "-" + sIdx,
          stepIndex: idx,
          text: cap.text,
          t0: t0 + cap.t0,
          t1: t0 + cap.t1,
          words: segWords
        };
      });

      const tokStrs = (audio && audio.tokens ? audio.tokens : []).map((tk) => tk.token);
      let searchPos = 0;
      const cues = [];
      const seen = new Set();
      for (const act of (Array.isArray(step && step.do) ? step.do : [])) {
        if (!act || typeof act !== "object" || act.at === undefined || act.at === null) continue;
        const kind = actionKind(act);
        if (typeof act.at === "number" && Number.isFinite(act.at)) {
          const absT = Math.max(t0, Math.min(t1, t0 + act.at));
          const label = "@" + act.at.toFixed(1) + "s";
          const key = label + "|" + absT.toFixed(2);
          if (!seen.has(key)) {
            seen.add(key);
            cues.push({ label, kind, t: absT, isPhrase: false });
          }
        } else if (typeof act.at === "string" && act.at.trim()) {
          const phrase = act.at.trim();
          const needle = tokenize(phrase);
          let atIdx = findSubseq(needle, tokStrs, searchPos);
          if (atIdx < 0) atIdx = findSubseq(needle, tokStrs, 0);
          if (atIdx >= 0 && audio && audio.tokens && audio.tokens[atIdx]) {
            searchPos = atIdx;
            const absT = t0 + audio.tokens[atIdx].t;
            const key = phrase.toLowerCase() + "|" + absT.toFixed(2);
            if (!seen.has(key)) {
              seen.add(key);
              cues.push({ label: phrase, kind, t: absT, isPhrase: true });
            }
          }
        }
      }

      return {
        index: idx,
        number: idx + 1,
        t0,
        t1,
        say: typeof (step && step.say) === "string" ? step.say.trim() : "",
        sentences,
        cues
      };
    });
  }

  // --- Validated 16-bit PCM WAV Parser & Master Track Stitcher ---
  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function parseWavBytes(bytes) {
    if (!bytes || bytes.length < 44) throw new Error("WAV too short");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (off) => String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Invalid WAV header");
    let fmt = null;
    let pcmRaw = null;
    let off = 12;
    while (off + 8 <= bytes.length) {
      const id = tag(off);
      const size = view.getUint32(off + 4, true);
      const start = off + 8;
      const end = Math.min(bytes.length, start + size);
      if (id === "fmt " && end - start >= 16) {
        fmt = {
          audioFormat: view.getUint16(start, true),
          channels: view.getUint16(start + 2, true),
          sampleRate: view.getUint32(start + 4, true),
          byteRate: view.getUint32(start + 8, true),
          blockAlign: view.getUint16(start + 12, true),
          bitsPerSample: view.getUint16(start + 14, true)
        };
      } else if (id === "data") {
        pcmRaw = bytes.subarray(start, end);
      }
      off = start + size + (size % 2);
    }
    if (!fmt || !pcmRaw || fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) {
      throw new Error("Unsupported PCM WAV");
    }
    if (fmt.channels < 1 || fmt.channels > 8) throw new Error("Invalid WAV channel count");
    if (fmt.sampleRate < 8000 || fmt.sampleRate > 192000) throw new Error("Invalid WAV sample rate");
    const blockAlign = fmt.channels * 2;
    if (fmt.blockAlign <= 0 || fmt.blockAlign !== blockAlign) throw new Error("Invalid WAV blockAlign");
    const alignedLen = pcmRaw.length - (pcmRaw.length % blockAlign);
    const pcm = pcmRaw.subarray(0, alignedLen);
    const byteRate = fmt.sampleRate * blockAlign;
    return {
      audioFormat: fmt.audioFormat,
      channels: fmt.channels,
      sampleRate: fmt.sampleRate,
      bitsPerSample: fmt.bitsPerSample,
      blockAlign,
      byteRate,
      pcm,
      durationSec: byteRate > 0 ? pcm.length / byteRate : 0
    };
  }

  function buildMasterWavBlob(stepClips, stepStarts, totalDuration) {
    const first = stepClips.find(Boolean);
    if (!first) return null;
    const channels = first.channels;
    const sampleRate = first.sampleRate;
    const bitsPerSample = 16;
    const blockAlign = channels * 2;
    const byteRate = sampleRate * blockAlign;
    for (const c of stepClips) {
      if (!c) continue;
      if (c.channels !== channels || c.sampleRate !== sampleRate || c.bitsPerSample !== bitsPerSample) {
        return null;
      }
    }
    let maxBytes = Math.ceil(Math.max(totalDuration, 0.1) * sampleRate) * blockAlign;
    for (let i = 0; i < stepClips.length; i++) {
      const c = stepClips[i];
      if (!c) continue;
      const alignedLen = c.pcm.length - (c.pcm.length % blockAlign);
      const startByte = Math.max(0, Math.round((stepStarts[i] || 0) * sampleRate)) * blockAlign;
      if (startByte + alignedLen > maxBytes) maxBytes = startByte + alignedLen;
    }
    const out = new Uint8Array(44 + maxBytes);
    const view = new DataView(out.buffer);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i); };
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + maxBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeStr(36, "data");
    view.setUint32(40, maxBytes, true);
    for (let i = 0; i < stepClips.length; i++) {
      const c = stepClips[i];
      if (!c) continue;
      const alignedLen = c.pcm.length - (c.pcm.length % blockAlign);
      const startByte = Math.max(0, Math.round((stepStarts[i] || 0) * sampleRate)) * blockAlign;
      out.set(c.pcm.subarray(0, alignedLen), 44 + startByte);
    }
    return new Blob([out], { type: "audio/wav" });
  }

  // --- Player State ---
  const state = {
    drawcastPayload: null,
    shareUrl: null,
    loadToken: 0,
    liveScriptFailed: false,
    ready: false,
    playing: false,
    duration: 0,
    time: 0,
    speed: 1,
    soundOn: false,
    transcriptVisible: true,
    searchQuery: "",
    autoFollow: true,
    isProgrammaticScroll: false,
    programmaticTimer: null,
    lastFrameAt: null,
    drawingBusy: false,
    pendingDrawTime: null,
    schedule: null,
    stepAudios: [],
    timeline: [],
    activeStepIndex: -1,
    activeSentenceId: null,
    activeWordIndex: -1,
    voiceEngine: "browser",
    voiceLabel: "Browser voice",
    voiceDetails: "",
    masterAudioReady: false,
    audioBlobUrl: null,
    lastSpokenSentenceId: null
  };

  function ui() {
    return {
      topbar: document.getElementById("dc-topbar"),
      title: document.getElementById("dc-title"),
      stepsBadge: document.getElementById("dc-steps"),
      voicePill: document.getElementById("dc-voice-pill"),
      exportBtn: document.getElementById("dc-export-btn"),
      welcome: document.getElementById("dc-welcome"),
      demoBtn: document.getElementById("dc-demo-btn"),
      siteBtn: document.getElementById("dc-site-btn"),
      banner: document.getElementById("dc-banner"),
      playerWrap: document.getElementById("player-wrap"),
      stageGrid: document.getElementById("dc-stage-grid"),
      boardBox: document.getElementById("dc-board"),
      boardHeading: document.getElementById("dc-board-heading"),
      stage: document.getElementById("dc-stage"),
      status: document.getElementById("dc-status"),
      captionStrip: document.getElementById("dc-caption-strip"),
      caption: document.getElementById("dc-caption"),
      playBtn: document.getElementById("dc-play-btn"),
      seek: document.getElementById("dc-seek"),
      timeEl: document.getElementById("dc-time"),
      speedBtn: document.getElementById("dc-speed-btn"),
      soundBtn: document.getElementById("dc-sound-btn"),
      txToggleBtn: document.getElementById("dc-tx-toggle"),
      txPanel: document.getElementById("dc-tx-panel"),
      txCount: document.getElementById("dc-tx-count"),
      followBtn: document.getElementById("dc-follow-btn"),
      searchInput: document.getElementById("dc-search-input"),
      searchClear: document.getElementById("dc-search-clear"),
      txList: document.getElementById("dc-tx-list"),
      audio: document.getElementById("dc-audio")
    };
  }

  function clearProgrammaticScrollGuard() {
    if (state.programmaticTimer) {
      clearTimeout(state.programmaticTimer);
      state.programmaticTimer = null;
    }
    state.isProgrammaticScroll = false;
  }

  function showBanner(text, isError) {
    const el = ui().banner;
    if (!el) return;
    el.textContent = text || "";
    el.className = isError ? "banner error" : "banner";
    el.hidden = !text;
    notifySize();
  }

  function revokeAudioBlob() {
    const audio = ui().audio;
    if (audio) {
      try { audio.pause(); } catch {}
      audio.removeAttribute("src");
      try { audio.load(); } catch {}
    }
    if (state.audioBlobUrl) {
      URL.revokeObjectURL(state.audioBlobUrl);
      state.audioBlobUrl = null;
    }
    state.masterAudioReady = false;
  }

  function applyAudioPitchAndRate() {
    const audio = ui().audio;
    if (!audio) return;
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
    audio.defaultPlaybackRate = state.speed;
    audio.playbackRate = state.speed;
  }

  function stopBrowserSpeech() {
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    state.lastSpokenSentenceId = null;
  }

  function speakSentenceBrowser(sentence) {
    if (!("speechSynthesis" in window) || !sentence || !sentence.text) return;
    if (state.lastSpokenSentenceId === sentence.id) return;
    state.lastSpokenSentenceId = sentence.id;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(sentence.text);
      utt.rate = state.speed;
      utt.lang = CJK_RE.test(sentence.text) ? "zh-CN" : "en-US";
      window.speechSynthesis.speak(utt);
    } catch {}
  }

  function updateVoicePill(text, mode) {
    const pill = ui().voicePill;
    if (!pill) return;
    pill.textContent = text;
    pill.title = state.voiceDetails || text;
    pill.className = "pill" + (mode === "tts" ? " voice-tts" : mode === "loading" ? " voice-loading" : "");
  }

  function updateSoundButton() {
    const btn = ui().soundBtn;
    if (!btn) return;
    btn.textContent = state.soundOn ? "🔊" : "🔇";
    btn.title = state.soundOn ? "Mute narration (M)" : "Turn sound on (M)";
    btn.setAttribute("aria-label", state.soundOn ? "Mute narration" : "Turn sound on");
    btn.className = "ctrl-btn" + (state.soundOn ? " active" : "");
  }

  function updateSpeedButton() {
    const btn = ui().speedBtn;
    if (!btn) return;
    btn.textContent = formatSpeed(state.speed);
    btn.title = "Change playback speed ([ / ])";
  }

  function updateTimeUi() {
    const els = ui();
    const ratio = state.duration > 0 ? Math.round((state.time / state.duration) * 1000) : 0;
    els.seek.value = String(Math.max(0, Math.min(1000, ratio)));
    const label = formatTime(state.time) + " / " + formatTime(state.duration);
    els.timeEl.textContent = label;
    els.seek.setAttribute("aria-valuetext", label);
  }

  function updateTranscriptVisibility() {
    const els = ui();
    els.txPanel.hidden = !state.transcriptVisible;
    els.stageGrid.className = state.transcriptVisible ? "stage-grid with-transcript" : "stage-grid";
    els.txToggleBtn.className = "ctrl-btn" + (state.transcriptVisible ? " active" : "");
    notifySize();
  }

  function setSpeed(nextSpeed) {
    state.speed = clampSpeed(nextSpeed);
    updateSpeedButton();
    applyAudioPitchAndRate();
    if (state.soundOn && !state.masterAudioReady && state.playing) {
      state.lastSpokenSentenceId = null;
    }
  }

  function toggleSound(nextOn) {
    state.soundOn = Boolean(nextOn);
    updateSoundButton();
    const audio = ui().audio;
    if (!state.soundOn) {
      stopBrowserSpeech();
      if (audio && !audio.paused) {
        try { audio.pause(); } catch {}
      }
      return;
    }
    if (state.masterAudioReady && audio) {
      applyAudioPitchAndRate();
      try { audio.currentTime = Math.min(state.time, Math.max(0, state.duration - 0.01)); } catch {}
      if (state.playing) {
        audio.play().catch(() => {});
      }
    } else if (state.playing) {
      state.lastSpokenSentenceId = null;
      syncBrowserSpeechAt(state.time);
    }
  }

  function syncBrowserSpeechAt(t) {
    if (!state.soundOn || state.masterAudioReady || !state.playing) return;
    for (const step of state.timeline) {
      for (const s of step.sentences) {
        if (t >= s.t0 - 0.05 && t < s.t1) {
          speakSentenceBrowser(s);
          return;
        }
      }
    }
  }

  async function renderFrameAt(t) {
    if (!window.drawcast || !state.ready) return;
    if (state.drawingBusy) {
      state.pendingDrawTime = t;
      return;
    }
    state.drawingBusy = true;
    try {
      const cap = await window.drawcast.show(t);
      const els = ui();
      const showCaps = !(state.drawcastPayload && state.drawcastPayload.script && state.drawcastPayload.script.captions === false);
      els.captionStrip.hidden = !showCaps;
      if (cap && showCaps) {
        els.caption.textContent = cap;
        els.caption.hidden = false;
      } else {
        els.caption.hidden = true;
      }
    } catch (err) {
      state.pendingDrawTime = null;
      setPlaying(false);
      showBanner("Could not render frame: " + (err && err.message ? err.message : String(err)), true);
    } finally {
      state.drawingBusy = false;
    }
    if (state.pendingDrawTime !== null) {
      const next = state.pendingDrawTime;
      state.pendingDrawTime = null;
      void renderFrameAt(next);
    }
  }

  function setPlaying(shouldPlay) {
    if (shouldPlay && !state.ready) return;
    const els = ui();
    const audio = els.audio;
    if (shouldPlay && state.time >= state.duration - 0.02) {
      state.time = 0;
      if (audio && state.masterAudioReady) {
        try { audio.currentTime = 0; } catch {}
      }
    }
    state.playing = Boolean(shouldPlay);
    els.playBtn.textContent = state.playing ? "❚❚" : "▶";
    els.playBtn.setAttribute("aria-label", state.playing ? "Pause" : "Play");
    els.playBtn.title = state.playing ? "Pause (Space / K)" : "Play (Space / K)";

    if (!state.playing) {
      state.lastFrameAt = null;
      stopBrowserSpeech();
      if (audio && !audio.paused) {
        try { audio.pause(); } catch {}
      }
      return;
    }

    state.lastFrameAt = performance.now();
    if (state.soundOn && state.masterAudioReady && audio) {
      applyAudioPitchAndRate();
      try { audio.currentTime = Math.min(state.time, Math.max(0, state.duration - 0.01)); } catch {}
      audio.play().catch(() => {});
    } else if (state.soundOn) {
      state.lastSpokenSentenceId = null;
      syncBrowserSpeechAt(state.time);
    }
    requestAnimationFrame(tick);
  }

  function seekTo(targetSec, resumePlay) {
    if (!state.ready) return;
    const clamped = Math.max(0, Math.min(state.duration, Number.isFinite(targetSec) ? targetSec : 0));
    state.time = clamped;
    state.lastFrameAt = performance.now();
    stopBrowserSpeech();
    const audio = ui().audio;
    if (state.masterAudioReady && audio) {
      applyAudioPitchAndRate();
      try { audio.currentTime = Math.min(clamped, Math.max(0, state.duration - 0.01)); } catch {}
    }
    updateTimeUi();
    updateTranscriptHighlights(clamped, true);
    void renderFrameAt(clamped);
    if (resumePlay === true && !state.playing) {
      setPlaying(true);
    } else if (state.playing && state.soundOn) {
      if (state.masterAudioReady && audio) {
        audio.play().catch(() => {});
      } else {
        syncBrowserSpeechAt(clamped);
      }
    }
  }

  function tick(now) {
    if (!state.playing) return;
    const audio = ui().audio;
    if (state.soundOn && state.masterAudioReady && audio && !audio.paused && !audio.ended) {
      state.time = Math.max(0, Math.min(state.duration, audio.currentTime));
      state.lastFrameAt = now;
    } else {
      const dt = state.lastFrameAt === null ? 0 : Math.max(0, (now - state.lastFrameAt) / 1000);
      state.lastFrameAt = now;
      state.time = Math.max(0, Math.min(state.duration, state.time + dt * state.speed));
      syncBrowserSpeechAt(state.time);
    }

    updateTimeUi();
    updateTranscriptHighlights(state.time, false);
    if (!state.drawingBusy) void renderFrameAt(state.time);

    if (state.time >= state.duration) {
      setPlaying(false);
    } else {
      requestAnimationFrame(tick);
    }
  }

  function appendHighlightedText(parent, text, query) {
    const q = (query || "").trim();
    if (!q) {
      parent.appendChild(document.createTextNode(text));
      return;
    }
    const lower = text.toLowerCase();
    const ql = q.toLowerCase();
    let idx = 0;
    while (idx < text.length) {
      const hit = lower.indexOf(ql, idx);
      if (hit < 0) {
        parent.appendChild(document.createTextNode(text.slice(idx)));
        break;
      }
      if (hit > idx) parent.appendChild(document.createTextNode(text.slice(idx, hit)));
      const mark = document.createElement("mark");
      mark.className = "tx-hit";
      mark.textContent = text.slice(hit, hit + q.length);
      parent.appendChild(mark);
      idx = hit + q.length;
    }
  }

  function renderSentenceWithWordSpans(btn, sentence, query) {
    btn.textContent = "";
    const text = sentence.text;
    const words = sentence.words || [];
    if (!words.length || query.trim()) {
      appendHighlightedText(btn, text, query);
      return;
    }
    let cursor = 0;
    const lowerText = text.toLowerCase();
    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      const tok = words[wIdx].token;
      const pos = lowerText.indexOf(tok, cursor);
      if (pos < 0) continue;
      if (pos > cursor) btn.appendChild(document.createTextNode(text.slice(cursor, pos)));
      const span = document.createElement("span");
      span.className = "tx-word";
      span.dataset.widx = String(wIdx);
      span.textContent = text.slice(pos, pos + tok.length);
      btn.appendChild(span);
      cursor = pos + tok.length;
    }
    if (cursor < text.length) btn.appendChild(document.createTextNode(text.slice(cursor)));
  }

  function renderTranscriptList() {
    const els = ui();
    const list = els.txList;
    if (!list) return;
    list.textContent = "";
    const q = state.searchQuery.trim().toLowerCase();
    els.searchClear.hidden = !q;

    const filtered = !q
      ? state.timeline
      : state.timeline.filter((step) =>
          step.say.toLowerCase().includes(q) ||
          step.sentences.some((s) => s.text.toLowerCase().includes(q)) ||
          step.cues.some((c) => c.label.toLowerCase().includes(q) || c.kind.toLowerCase().includes(q))
        );

    els.txCount.textContent = q
      ? filtered.length + "/" + state.timeline.length + " steps"
      : state.timeline.length + (state.timeline.length === 1 ? " step" : " steps");

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "tx-empty";
      empty.textContent = q ? 'No captions or cues matching "' + state.searchQuery.trim() + '".' : "No transcript steps in this script.";
      list.appendChild(empty);
      return;
    }

    for (const step of filtered) {
      const card = document.createElement("article");
      card.className = "tx-step";
      card.dataset.step = String(step.index);

      const headBtn = document.createElement("button");
      headBtn.type = "button";
      headBtn.className = "tx-step-head";
      headBtn.title = "Jump to Step " + step.number;
      const left = document.createElement("span");
      left.className = "tx-step-num";
      left.textContent = "Step #" + step.number;
      const right = document.createElement("span");
      right.className = "tx-time-badge";
      right.textContent = formatTime(step.t0);
      headBtn.append(left, right);
      headBtn.addEventListener("click", () => seekTo(step.t0, true));
      card.appendChild(headBtn);

      if (step.sentences.length) {
        const sWrap = document.createElement("div");
        sWrap.className = "tx-sentences";
        for (const s of step.sentences) {
          const sBtn = document.createElement("button");
          sBtn.type = "button";
          sBtn.className = "tx-sentence";
          sBtn.dataset.sid = s.id;
          sBtn.title = "Jump to " + formatPreciseTime(s.t0);
          renderSentenceWithWordSpans(sBtn, s, state.searchQuery);
          sBtn.addEventListener("click", () => seekTo(s.t0, true));
          sWrap.appendChild(sBtn);
        }
        card.appendChild(sWrap);
      } else {
        const silent = document.createElement("div");
        silent.className = "tx-empty";
        silent.style.padding = "4px 2px";
        silent.style.textAlign = "left";
        silent.textContent = "(Visual-only step)";
        card.appendChild(silent);
      }

      if (step.cues.length) {
        const cWrap = document.createElement("div");
        cWrap.className = "tx-cues";
        for (const cue of step.cues) {
          const cBtn = document.createElement("button");
          cBtn.type = "button";
          cBtn.className = "tx-cue";
          cBtn.dataset.cuet = String(cue.t);
          cBtn.title = "Jump to [" + cue.kind + "] " + cue.label + " (" + formatPreciseTime(cue.t) + ")";
          const lbl = document.createElement("span");
          appendHighlightedText(lbl, "▶ " + cue.label, state.searchQuery);
          const tm = document.createElement("span");
          tm.className = "tx-cue-t";
          tm.textContent = formatPreciseTime(cue.t);
          cBtn.append(lbl, tm);
          cBtn.addEventListener("click", () => {
            const target = Math.min(state.duration, cue.t + 0.01);
            seekTo(target, true);
          });
          cWrap.appendChild(cBtn);
        }
        card.appendChild(cWrap);
      }

      list.appendChild(card);
    }

    updateTranscriptHighlights(state.time, false);
    notifySize();
  }

  function scrollActiveIntoView(targetEl) {
    const list = ui().txList;
    if (!list || !targetEl) return;
    state.isProgrammaticScroll = true;
    if (state.programmaticTimer) clearTimeout(state.programmaticTimer);
    const listRect = list.getBoundingClientRect();
    const itemRect = targetEl.getBoundingClientRect();
    const targetTop = list.scrollTop + (itemRect.top - listRect.top) - (list.clientHeight / 2) + (itemRect.height / 2);
    list.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    state.programmaticTimer = setTimeout(() => {
      state.isProgrammaticScroll = false;
      state.programmaticTimer = null;
    }, 600);
  }

  function updateTranscriptHighlights(t, forceScroll) {
    let stepIndex = -1;
    let sentenceId = null;
    let wordIndex = -1;

    for (let i = 0; i < state.timeline.length; i++) {
      const step = state.timeline[i];
      if (t >= step.t0 - 0.005 && (t < step.t1 || (i === state.timeline.length - 1 && t <= step.t1 + 0.05))) {
        stepIndex = i;
        for (let j = 0; j < step.sentences.length; j++) {
          const s = step.sentences[j];
          if (t >= s.t0 - 0.005 && (t < s.t1 || j === step.sentences.length - 1)) {
            sentenceId = s.id;
            for (let w = s.words.length - 1; w >= 0; w--) {
              if (t >= s.words[w].t - 0.02) {
                wordIndex = w;
                break;
              }
            }
            break;
          }
        }
        break;
      }
    }

    const sentenceChanged = sentenceId !== state.activeSentenceId || stepIndex !== state.activeStepIndex;
    state.activeStepIndex = stepIndex;
    state.activeSentenceId = sentenceId;
    state.activeWordIndex = wordIndex;

    const list = ui().txList;
    if (!list) return;

    for (const card of list.querySelectorAll(".tx-step")) {
      card.classList.toggle("active", Number(card.dataset.step) === stepIndex);
    }

    let activeEl = null;
    for (const sBtn of list.querySelectorAll(".tx-sentence")) {
      const isAct = sBtn.dataset.sid === sentenceId;
      sBtn.classList.toggle("active", isAct);
      if (isAct) {
        activeEl = sBtn;
        for (const wSpan of sBtn.querySelectorAll(".tx-word")) {
          const wi = Number(wSpan.dataset.widx);
          wSpan.classList.toggle("active", wi === wordIndex);
          wSpan.classList.toggle("past", wi < wordIndex);
          wSpan.classList.toggle("future", wi > wordIndex);
        }
      } else {
        for (const wSpan of sBtn.querySelectorAll(".tx-word")) {
          wSpan.classList.remove("active", "past", "future");
        }
      }
    }

    for (const cueBtn of list.querySelectorAll(".tx-cue")) {
      const ct = Number(cueBtn.dataset.cuet);
      const pulsing = Number.isFinite(ct) && t >= ct - 0.02 && t < ct + 1.25;
      cueBtn.classList.toggle("pulse", pulsing);
    }

    if (!activeEl && stepIndex >= 0) {
      activeEl = list.querySelector('.tx-step[data-step="' + stepIndex + '"]');
    }
    if (activeEl && (forceScroll || (sentenceChanged && state.autoFollow))) {
      scrollActiveIntoView(activeEl);
    }
  }

  async function waitForDrawcastEngine(timeoutMs = 15000) {
    if (window.drawcast && typeof window.drawcast.prepare === "function") return window.drawcast;
    const start = performance.now();
    while (performance.now() - start < timeoutMs) {
      if (state.liveScriptFailed) throw new Error("Failed to load drawcast.me player script.");
      if (window.drawcast && typeof window.drawcast.prepare === "function") return window.drawcast;
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error("Timed out waiting for window.drawcast player engine.");
  }

  async function hydrateLocalVoice(payload, loadToken) {
    if (!hostCapabilities || !hostCapabilities.serverTools) {
      state.voiceEngine = "browser";
      state.voiceLabel = "Browser voice";
      updateVoicePill("Browser voice", "browser");
      return;
    }

    const statusResp = await callServerTool("drawcast_voice_status", {});
    if (loadToken !== state.loadToken) return;
    const vs = statusResp && statusResp.result && statusResp.result.structuredContent;
    if (!vs || vs.engine === "browser") {
      state.voiceEngine = "browser";
      state.voiceLabel = (vs && vs.label) || "Browser voice";
      state.voiceDetails = (vs && vs.details) || "Using browser speech synthesis.";
      updateVoicePill("Browser voice", "browser");
      return;
    }

    state.voiceEngine = vs.engine;
    state.voiceLabel = vs.label || "Local TTS";
    state.voiceDetails = vs.details || "";

    const steps = Array.isArray(payload.script && payload.script.steps) ? payload.script.steps : [];
    const spokenIndices = steps
      .map((s, idx) => (typeof (s && s.say) === "string" && s.say.trim() ? idx : -1))
      .filter((idx) => idx >= 0);

    if (!spokenIndices.length) {
      updateVoicePill(state.voiceLabel, "tts");
      return;
    }

    updateVoicePill(state.voiceLabel + " · Synthesizing 0/" + spokenIndices.length, "loading");

    const clips = new Array(steps.length).fill(null);
    let done = 0;
    for (const idx of spokenIndices) {
      if (loadToken !== state.loadToken) return;
      const resp = await callServerTool("drawcast_voice_step", { text: steps[idx].say });
      if (loadToken !== state.loadToken) return;
      const sc = resp && resp.result && resp.result.structuredContent;
      if (!sc || !sc.ok || !sc.base64) {
        state.voiceEngine = "browser";
        state.voiceLabel = "Browser voice";
        state.voiceDetails = (sc && sc.error) || "TTS synthesis failed; fell back to browser voice.";
        updateVoicePill("Browser voice (fallback)", "browser");
        return;
      }
      try {
        clips[idx] = parseWavBytes(base64ToUint8Array(sc.base64));
      } catch (err) {
        state.voiceEngine = "browser";
        state.voiceLabel = "Browser voice";
        state.voiceDetails = err && err.message ? err.message : "WAV decode failed";
        updateVoicePill("Browser voice (fallback)", "browser");
        return;
      }
      done++;
      updateVoicePill(state.voiceLabel + " · Synthesizing " + done + "/" + spokenIndices.length, "loading");
    }

    if (loadToken !== state.loadToken || !state.ready || !window.drawcast) return;

    const prevProgress = state.duration > 0 ? state.time / state.duration : 0;
    const alignedSteps = steps.map((s, idx) =>
      clips[idx] ? fitStepTiming(s.say, clips[idx].durationSec) : fitStepTiming(s.say)
    );
    const captionsOn = payload.script.captions !== false;
    const loadInput = alignedSteps.map((a) => (a ? (captionsOn ? a : { ...a, captions: [] }) : null));
    const schedule = window.drawcast.load(loadInput);

    const masterBlob = buildMasterWavBlob(clips, schedule.stepStarts, schedule.duration);
    if (!masterBlob) {
      updateVoicePill("Browser voice (mismatched sample rate)", "browser");
      return;
    }

    revokeAudioBlob();
    state.audioBlobUrl = URL.createObjectURL(masterBlob);
    const audio = ui().audio;
    audio.src = state.audioBlobUrl;
    applyAudioPitchAndRate();
    state.masterAudioReady = true;
    state.stepAudios = alignedSteps;
    state.schedule = schedule;
    state.duration = schedule.duration;
    state.timeline = buildTimeline(payload.script, alignedSteps, schedule);
    state.time = Math.min(schedule.duration, prevProgress * schedule.duration);

    updateVoicePill(state.voiceLabel + " · Synced", "tts");
    renderTranscriptList();
    updateTimeUi();
    await renderFrameAt(state.time);

    // Re-check live state.playing and loadToken after async frame render.
    if (state.soundOn && state.playing && loadToken === state.loadToken) {
      try { audio.currentTime = Math.min(state.time, Math.max(0, state.duration - 0.01)); } catch {}
      audio.play().catch(() => {});
    }
  }

  function renderWelcome() {
    const els = ui();
    state.loadToken++;
    clearProgrammaticScrollGuard();
    setPlaying(false);
    revokeAudioBlob();
    state.drawcastPayload = null;
    state.shareUrl = null;
    state.ready = false;
    els.topbar.hidden = true;
    els.playerWrap.hidden = true;
    els.welcome.hidden = false;
    if (els.demoBtn) els.demoBtn.hidden = !(hostCapabilities && hostCapabilities.serverTools);
    notifySize();
  }

  function isDarkColor(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return false;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128;
  }

  async function loadDrawcast(payload, shareUrl, initialSpeed) {
    const token = ++state.loadToken;
    const els = ui();
    clearProgrammaticScrollGuard();
    setPlaying(false);
    revokeAudioBlob();
    state.drawcastPayload = payload;
    state.shareUrl = shareUrl || null;
    state.ready = false;
    state.time = 0;
    state.autoFollow = true;
    state.searchQuery = "";
    els.searchInput.value = "";
    els.followBtn.hidden = true;
    if (typeof initialSpeed === "number" && Number.isFinite(initialSpeed)) {
      state.speed = clampSpeed(initialSpeed);
    }
    updateSpeedButton();
    updateSoundButton();

    els.welcome.hidden = true;
    els.topbar.hidden = false;
    els.playerWrap.hidden = false;
    updateTranscriptVisibility();

    const title = (payload.script && typeof payload.script.title === "string" && payload.script.title.trim()) || "Drawcast Whiteboard";
    const steps = Array.isArray(payload.script && payload.script.steps) ? payload.script.steps : [];
    els.title.textContent = title;
    els.stepsBadge.textContent = steps.length === 1 ? "1 step" : steps.length + " steps";
    els.exportBtn.hidden = !state.shareUrl;

    const bg = (payload.script && payload.script.canvas && payload.script.canvas.background && payload.script.canvas.background !== "transparent")
      ? payload.script.canvas.background
      : "#ffffff";
    els.boardBox.style.setProperty("--dc-canvas-background", bg);
    els.boardHeading.textContent = title;
    els.boardHeading.className = "dc-board-heading" + (isDarkColor(bg) ? " dark-bg" : "");
    els.boardHeading.hidden = !title;

    els.status.textContent = "Loading Excalidraw player…";
    els.stage.replaceChildren(els.status);
    showBanner("", false);

    try {
      const engine = await waitForDrawcastEngine();
      if (token !== state.loadToken) return;
      await engine.prepare(payload, title);
      if (token !== state.loadToken) return;

      const estimated = steps.map((s) => fitStepTiming(s && s.say));
      const captionsOn = payload.script.captions !== false;
      const loadInput = estimated.map((a) => (a ? (captionsOn ? a : { ...a, captions: [] }) : null));
      const schedule = engine.load(loadInput);

      state.stepAudios = estimated;
      state.schedule = schedule;
      state.duration = schedule.duration;
      state.timeline = buildTimeline(payload.script, estimated, schedule);
      state.time = 0;
      state.ready = true;

      const canvas = engine.canvas();
      canvas.className = "dc-canvas";
      if (payload.output && payload.output.width && payload.output.height) {
        els.stage.style.aspectRatio = payload.output.width + " / " + payload.output.height;
      }
      els.stage.replaceChildren(canvas);

      renderTranscriptList();
      updateTimeUi();
      await renderFrameAt(0);
      if (token !== state.loadToken) return;
      setPlaying(true);

      void hydrateLocalVoice(payload, token);
    } catch (err) {
      if (token !== state.loadToken) return;
      els.status.textContent = "Could not render script: " + (err && err.message ? err.message : String(err));
      els.stage.replaceChildren(els.status);
      showBanner("Player initialization failed: " + (err && err.message ? err.message : String(err)), true);
    }
    notifySize();
  }

  function handleToolResult(result) {
    if (!result || typeof result !== "object") return;
    if (result.isError) {
      const msg = Array.isArray(result.content)
        ? result.content.map((c) => (c && c.text) || "").filter(Boolean).join("\\n")
        : "Drawcast tool returned an error.";
      showBanner(msg || "Drawcast tool returned an error.", true);
      return;
    }
    const sc = result.structuredContent || {};
    const meta = result._meta || {};
    const drawcastPayload = sc.drawcast ?? meta.drawcast ?? result.drawcast ?? null;
    const shareUrl = sc.shareUrl ?? meta.shareUrl ?? null;
    const initialSpeed = sc.speed ?? meta.speed;

    if (!drawcastPayload) {
      showBanner("", false);
      renderWelcome();
      return;
    }
    void loadDrawcast(drawcastPayload, shareUrl, initialSpeed);
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    event.stopImmediatePropagation();

    if (msg.method === undefined && msg.id !== undefined) {
      const resolver = pending.get(msg.id);
      if (resolver) {
        pending.delete(msg.id);
        resolver({ result: msg.result, error: msg.error });
      }
      return;
    }
    if (msg.method === "ui/notifications/host-context-changed") {
      applyHostContext(msg.params);
      return;
    }
    if (msg.method === "ui/notifications/tool-input") {
      const args = msg.params && msg.params.arguments;
      if (args && args.script) {
        showBanner("Validating and preparing Drawcast whiteboard…", false);
      }
      return;
    }
    if (msg.method === "ui/notifications/tool-result") {
      handleToolResult(msg.params);
      return;
    }
    if (msg.method === "ui/notifications/tool-cancelled") {
      showBanner("Drawcast render was cancelled.", false);
      return;
    }
    if (msg.id !== undefined && msg.method) {
      post({ id: msg.id, result: {} });
    }
  });

  function isEditableElement(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  function jumpRelativeStep(delta) {
    if (!state.timeline.length) return;
    const cur = state.activeStepIndex >= 0 ? state.activeStepIndex : 0;
    const next = Math.max(0, Math.min(state.timeline.length - 1, cur + delta));
    seekTo(state.timeline[next].t0, true);
  }

  window.__drawcastBridgeReady = function onDomReady() {
    const els = ui();

    els.exportBtn.addEventListener("click", () => {
      if (state.shareUrl) void openLink(state.shareUrl);
    });
    els.siteBtn.addEventListener("click", () => {
      void openLink("https://drawcast.me");
    });
    els.demoBtn.addEventListener("click", async () => {
      if (!hostCapabilities || !hostCapabilities.serverTools) return;
      els.demoBtn.disabled = true;
      showBanner("Validating sample demo with drawcast.me…", false);
      try {
        const resp = await callServerTool("show_drawcast", { script: SAMPLE_DEMO_SCRIPT });
        if (resp && resp.error) {
          showBanner("Sample demo failed: " + (resp.error.message || "RPC error"), true);
        } else {
          handleToolResult(resp && resp.result);
        }
      } catch (err) {
        showBanner("Sample demo failed: " + (err && err.message ? err.message : String(err)), true);
      } finally {
        els.demoBtn.disabled = false;
      }
    });

    els.playBtn.addEventListener("click", () => setPlaying(!state.playing));
    els.seek.addEventListener("input", () => {
      seekTo((Number(els.seek.value) / 1000) * state.duration, false);
    });
    els.speedBtn.addEventListener("click", () => {
      const idx = SPEED_PRESETS.findIndex((v) => Math.abs(v - state.speed) < 0.02);
      const next = idx >= 0
        ? SPEED_PRESETS[(idx + 1) % SPEED_PRESETS.length]
        : (SPEED_PRESETS.find((v) => v > state.speed) || SPEED_PRESETS[0]);
      setSpeed(next);
    });
    els.soundBtn.addEventListener("click", () => toggleSound(!state.soundOn));
    els.txToggleBtn.addEventListener("click", () => {
      state.transcriptVisible = !state.transcriptVisible;
      updateTranscriptVisibility();
    });

    els.followBtn.addEventListener("click", () => {
      state.autoFollow = true;
      els.followBtn.hidden = true;
      updateTranscriptHighlights(state.time, true);
    });

    // scroll uses the 600ms programmatic guard; explicit wheel/touchmove unlock auto-follow immediately.
    els.txList.addEventListener("scroll", () => {
      if (!state.isProgrammaticScroll && state.autoFollow) {
        state.autoFollow = false;
        els.followBtn.hidden = false;
      }
    }, { passive: true });
    const onDirectUserScroll = () => {
      clearProgrammaticScrollGuard();
      if (state.autoFollow) {
        state.autoFollow = false;
        els.followBtn.hidden = false;
      }
    };
    els.txList.addEventListener("wheel", onDirectUserScroll, { passive: true });
    els.txList.addEventListener("touchmove", onDirectUserScroll, { passive: true });

    els.searchInput.addEventListener("input", () => {
      state.searchQuery = els.searchInput.value;
      renderTranscriptList();
    });
    els.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        els.searchInput.value = "";
        state.searchQuery = "";
        renderTranscriptList();
        els.searchInput.blur();
      }
    });
    els.searchClear.addEventListener("click", () => {
      els.searchInput.value = "";
      state.searchQuery = "";
      renderTranscriptList();
    });

    els.audio.addEventListener("ended", () => {
      if (state.playing && state.soundOn && state.masterAudioReady) {
        state.time = state.duration;
        updateTimeUi();
        setPlaying(false);
      }
    });

    document.addEventListener("keydown", (e) => {
      if (isEditableElement(document.activeElement)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!state.ready && e.key !== "/") return;

      if (e.key === " " || e.key === "k" || e.key === "K") {
        e.preventDefault();
        setPlaying(!state.playing);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekTo(state.time - 5, false);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekTo(state.time + 5, false);
      } else if (e.key === "ArrowUp" || e.key === "j" || e.key === "J") {
        e.preventDefault();
        jumpRelativeStep(-1);
      } else if (e.key === "ArrowDown" || e.key === "l" || e.key === "L") {
        e.preventDefault();
        jumpRelativeStep(1);
      } else if (e.key === "[") {
        e.preventDefault();
        const prev = [...SPEED_PRESETS].reverse().find((v) => v < state.speed - 0.001) || SPEED_PRESETS[0];
        setSpeed(prev);
      } else if (e.key === "]") {
        e.preventDefault();
        const next = SPEED_PRESETS.find((v) => v > state.speed + 0.001) || SPEED_PRESETS[SPEED_PRESETS.length - 1];
        setSpeed(next);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleSound(!state.soundOn);
      } else if (e.key === "t" || e.key === "T") {
        e.preventDefault();
        state.transcriptVisible = !state.transcriptVisible;
        updateTranscriptVisibility();
      } else if (e.key === "/") {
        e.preventDefault();
        if (!state.transcriptVisible) {
          state.transcriptVisible = true;
          updateTranscriptVisibility();
        }
        els.searchInput.focus();
      }
    });

    window.addEventListener("pagehide", revokeAudioBlob);
    window.addEventListener("beforeunload", revokeAudioBlob);

    new ResizeObserver(notifySize).observe(document.documentElement);
    renderWelcome();

    request("ui/initialize", {
      protocolVersion: PROTOCOL_VERSION,
      appInfo: { name: "drawcast", version: "0.2.0" },
      appCapabilities: {}
    }).then(({ result }) => {
      hostCapabilities = (result && result.hostCapabilities) || {};
      applyHostContext(result && result.hostContext);
      if (els.demoBtn) els.demoBtn.hidden = !hostCapabilities.serverTools;
      post({ method: "ui/notifications/initialized", params: {} });
      notifySize();
    });
  };

  window.__drawcastLiveError = function onLiveScriptError() {
    state.liveScriptFailed = true;
    if (state.drawcastPayload) {
      showBanner("Could not load player scripts from https://drawcast.me. Use 'Open on drawcast.me / Export MP4' once online.", true);
    }
  };

  window.__drawcastDebug = {
    getState: () => ({
      ready: state.ready,
      playing: state.playing,
      time: state.time,
      duration: state.duration,
      speed: state.speed,
      soundOn: state.soundOn,
      voiceEngine: state.voiceEngine,
      voiceLabel: state.voiceLabel,
      masterAudioReady: state.masterAudioReady,
      hasAudioBlobUrl: Boolean(state.audioBlobUrl),
      audioPlaybackRate: ui().audio ? ui().audio.playbackRate : null,
      audioDefaultPlaybackRate: ui().audio ? ui().audio.defaultPlaybackRate : null,
      audioPreservesPitch: ui().audio ? ui().audio.preservesPitch : null,
      autoFollow: state.autoFollow,
      transcriptVisible: state.transcriptVisible,
      activeStepIndex: state.activeStepIndex,
      activeSentenceId: state.activeSentenceId,
      stepCount: state.timeline.length,
      cueCount: state.timeline.reduce((n, s) => n + s.cues.length, 0),
      hasCanvas: Boolean(ui().stage && ui().stage.querySelector("canvas"))
    }),
    setSpeed,
    seekTo,
    toggleSound
  };
})();
</script>
<script type="module" src="${safeLiveScript}" onerror="window.__drawcastLiveError && window.__drawcastLiveError()"></script>
</head>
<body>
  <div id="drawcast" hidden></div>
  <audio id="dc-audio" preload="auto" hidden></audio>

  <div class="shell">
    <div id="dc-topbar" class="topbar" hidden>
      <div class="topbar-meta">
        <span id="dc-title" class="topbar-title">Drawcast Whiteboard</span>
        <span id="dc-steps" class="pill">0 steps</span>
        <span id="dc-voice-pill" class="pill">Checking voice…</span>
      </div>
      <div class="topbar-actions">
        <button id="dc-export-btn" class="btn btn-primary" type="button" hidden>Open on drawcast.me / Export MP4</button>
      </div>
    </div>

    <div id="dc-banner" class="banner" role="status" hidden></div>

    <section id="dc-welcome" class="welcome">
      <div class="welcome-head">
        <h1>Drawcast Animated Whiteboard</h1>
        <span class="pill">Idle · No script loaded</span>
      </div>
      <p>Ask Antigravity to explain any concept, flow, architecture, or timeline as a hand-drawn animated whiteboard. Supports pitch-preserving 0.75×–2× playback speed, clickable transcript/keyword navigation, optional OpenAI-compatible local TTS, and MP4 export.</p>
      <ol class="welcome-steps">
        <li>Assistant calls <code>read_drawcast_guide</code> to pick a layout pattern.</li>
        <li>Assistant calls <code>show_drawcast</code> with a validated Drawcast v1 script (and optional <code>speed</code>).</li>
        <li>Click any step, sentence, or <code>at</code> keyword cue to jump directly; export MP4 anytime.</li>
      </ol>
      <div class="welcome-actions">
        <button id="dc-demo-btn" class="btn btn-primary" type="button" hidden>Play Sample Demo</button>
        <button id="dc-site-btn" class="btn" type="button">Open drawcast.me</button>
      </div>
    </section>

    <div id="player-wrap" hidden>
      <div id="dc-stage-grid" class="stage-grid with-transcript">
        <div class="board-col">
          <div id="dc-board" class="dc-board">
            <div id="dc-board-heading" class="dc-board-heading" hidden></div>
            <div id="dc-stage" class="dc-stage">
              <p id="dc-status" class="dc-status">Waiting for script…</p>
            </div>
            <div id="dc-caption-strip" class="dc-caption-strip">
              <p id="dc-caption" class="dc-caption" hidden></p>
            </div>
          </div>

          <div class="dc-controls">
            <button id="dc-play-btn" class="ctrl-btn" type="button" aria-label="Play">▶</button>
            <input id="dc-seek" class="dc-seek" type="range" min="0" max="1000" value="0" aria-label="Position">
            <span id="dc-time" class="dc-time">0:00 / 0:00</span>
            <button id="dc-speed-btn" class="ctrl-btn speed-btn" type="button" aria-label="Playback speed">1×</button>
            <button id="dc-sound-btn" class="ctrl-btn" type="button" aria-label="Turn sound on">🔇</button>
            <button id="dc-tx-toggle" class="ctrl-btn active" type="button" title="Toggle transcript (T)">Transcript</button>
          </div>
        </div>

        <aside id="dc-tx-panel" class="tx-panel" aria-label="Interactive transcript and steps">
          <div class="tx-head">
            <div class="tx-head-left">
              <span>Transcript &amp; Steps</span>
              <span id="dc-tx-count" class="pill">0 steps</span>
            </div>
            <button id="dc-follow-btn" class="tx-follow-btn" type="button" hidden>Back to current</button>
          </div>
          <div class="tx-search-row">
            <input id="dc-search-input" class="tx-search" type="search" placeholder="Filter captions or at cues (/)…">
            <button id="dc-search-clear" class="btn" type="button" hidden>Clear</button>
          </div>
          <div id="dc-tx-list" class="tx-list"></div>
          <div class="shortcut-hint">
            <span>Space/K Play</span>
            <span>←/→ ±5s</span>
            <span>↑/↓ Step</span>
            <span>[/] Speed</span>
            <span>M Sound</span>
            <span>T Transcript</span>
          </div>
        </aside>
      </div>
    </div>
  </div>
  <script>
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => window.__drawcastBridgeReady && window.__drawcastBridgeReady());
    } else {
      window.__drawcastBridgeReady && window.__drawcastBridgeReady();
    }
  </script>
</body>
</html>`;
}
