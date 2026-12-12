/**
 * Builds the self-contained Antigravity MCP App HTML (`ui://drawcast/player.html`):
 * - Loads `https://drawcast.me/player/live.js` for the MIT `window.drawcast` rendering kernel & fonts
 * - Drives pitch-preserving `<audio>` (`preservesPitch = true`, 0.75x-2x) with unified master PCM WAV
 *   stitched from optional OpenAI-compatible local TTS clips, or falls back honestly to browser voice
 * - Provides a responsive interactive transcript rail with step / sentence / `at`-keyword jumps,
 *   karaoke word highlight, 600ms programmatic scroll guard + immediate wheel/touch unlock,
 *   instant search filter, and keyboard shortcuts.
 * - Renders every visible string from the English / Simplified Chinese dictionary in `player-i18n.mjs`,
 *   with a 中 / EN switch that re-renders in place without interrupting playback.
 * - Adds a playlist panel over the local library (App-only `drawcast_library_*`, `drawcast_playlist_*`,
 *   `drawcast_pack_*` and `drawcast_prefs_*` tools): previous / next, autoplay, loop, per-video menus and packs.
 */

import { MESSAGES, SAMPLE_DEMO_SCRIPTS, normalizeLanguage, resolveLanguage } from "./player-i18n.mjs";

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

/** JSON for an inline `<script>`: `<` and line separators are escaped so the data can never end the script. */
function inlineJson(value, pretty = false) {
  const text = pretty ? JSON.stringify(value, null, 2).split("\n").join("\n  ") : JSON.stringify(value);
  return text.replaceAll("<", "\\u003c").replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
}

export function buildPlayerHtml(upstreamHtml = "") {
  const { assetPath, liveScript } = extractUpstreamPlayerAssets(upstreamHtml);
  // Escape `<` inside inline `<script>` to prevent script-tag breakout.
  const safeAssetPath = JSON.stringify(assetPath).replaceAll("<", "\\u003c");
  const safeLiveScript = liveScript.replaceAll('"', "&quot;");
  const messagesJson = inlineJson(MESSAGES);
  const demoEnJson = inlineJson(SAMPLE_DEMO_SCRIPTS.en, true);
  const demoZhJson = inlineJson(SAMPLE_DEMO_SCRIPTS["zh-CN"], true);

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
  /* Classes below set display; never let them override the hidden attribute. */
  [hidden] { display: none !important; }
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

  /* The board/transcript split follows the width of the player column, not the window, so it still
     works when the playlist panel takes a column of its own. */
  #player-wrap {
    container: stage / inline-size;
    min-width: 0;
  }
  #player-wrap[hidden] { display: none; }

  .workspace {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    align-items: start;
    min-width: 0;
  }
  .workspace.split {
    grid-template-columns: minmax(0, 1fr) minmax(250px, 310px);
  }

  .stage-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    align-items: start;
    min-width: 0;
  }
  @container stage (min-width: 840px) {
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
  @container stage (min-width: 840px) {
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

  /* --- Language switch (中 / EN) --- */
  .lang-toggle {
    display: inline-flex;
    align-items: stretch;
    flex: none;
    border: 1px solid var(--border-primary);
    border-radius: 999px;
    background: var(--bg-primary);
    overflow: hidden;
  }
  .lang-toggle button {
    appearance: none;
    border: 0;
    background: transparent;
    color: var(--text-tertiary);
    font: inherit;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1;
    padding: 5px 9px;
    cursor: pointer;
  }
  .lang-toggle button + button { border-left: 1px solid var(--border-primary); }
  .lang-toggle button:hover { color: var(--text-primary); }
  .lang-toggle button.active {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .welcome-head .lang-toggle { margin-left: auto; }

  button.btn.active {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: var(--accent);
  }

  /* --- Transcript / playlist tabs (narrow panes only) --- */
  .rail-tabs {
    display: flex;
    gap: 3px;
    padding: 3px;
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: var(--radius);
    min-width: 0;
  }
  .rail-tabs[hidden] { display: none; }
  .rail-tab {
    appearance: none;
    flex: 1 1 0;
    min-width: 0;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    padding: 5px 8px;
    cursor: pointer;
    white-space: nowrap;
  }
  .rail-tab:hover { color: var(--text-primary); }
  .rail-tab.active {
    background: var(--bg-primary);
    color: var(--accent);
    box-shadow: 0 0 0 1px var(--border-primary);
  }

  /* --- Playlist panel --- */
  .pl-panel {
    background: var(--bg-secondary);
    border: 1px solid var(--border-primary);
    border-radius: var(--radius);
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
  }
  .pl-panel[hidden] { display: none; }
  .pl-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 8px;
    border-bottom: 1px solid var(--border-primary);
    min-width: 0;
  }
  .pl-select {
    flex: 1 1 auto;
    min-width: 0;
    width: 100%;
    border: 1px solid var(--border-primary);
    border-radius: 6px;
    padding: 4px 6px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    background: var(--bg-primary);
    color: var(--text-primary);
    text-overflow: ellipsis;
  }
  .pl-select:focus, .pl-input:focus, .pl-textarea:focus {
    outline: 1.5px solid var(--accent);
    border-color: var(--accent);
  }
  .icon-btn {
    appearance: none;
    flex: none;
    width: 28px;
    height: 28px;
    border: 1px solid var(--border-primary);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-secondary);
    font: inherit;
    font-size: 14px;
    line-height: 1;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .icon-btn:hover { background: var(--bg-tertiary); color: var(--text-primary); }
  .icon-btn[aria-expanded="true"] {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: var(--accent);
  }
  .pl-actions, .pl-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    padding: 6px 8px;
    border-bottom: 1px solid var(--border-primary);
    background: var(--bg-primary);
  }
  .pl-actions[hidden] { display: none; }
  .pl-bar-spacer { flex: 1 1 auto; }
  .chip {
    appearance: none;
    border: 1px solid var(--border-primary);
    background: var(--bg-primary);
    color: var(--text-primary);
    border-radius: 999px;
    padding: 3px 10px;
    font: inherit;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
  }
  .chip:hover:not(:disabled) { background: var(--bg-tertiary); }
  .chip:disabled { opacity: 0.5; cursor: not-allowed; }
  .chip[aria-pressed="true"] {
    background: var(--accent-soft);
    color: var(--accent);
    border-color: var(--accent);
  }
  .chip.danger {
    color: var(--danger-text);
    border-color: var(--danger-border);
  }
  .chip.danger:hover:not(:disabled) { background: var(--danger-bg); }
  .chip.solid-danger {
    background: var(--danger-text);
    border-color: transparent;
    color: #ffffff;
  }
  .chip.solid {
    background: var(--accent);
    border-color: transparent;
    color: #ffffff;
  }
  .chip.solid:hover:not(:disabled), .chip.solid-danger:hover:not(:disabled) { filter: brightness(1.06); }
  .chip-label {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pl-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-bottom: 1px solid var(--border-primary);
    background: var(--bg-primary);
    min-width: 0;
  }
  .pl-form[hidden] { display: none; }
  .pl-form-row {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .pl-form-text {
    margin: 0;
    font-size: 12px;
    color: var(--text-secondary);
    word-break: break-word;
  }
  .pl-input, .pl-textarea {
    flex: 1 1 140px;
    min-width: 0;
    width: 100%;
    border: 1px solid var(--border-primary);
    border-radius: 6px;
    padding: 4px 8px;
    font: inherit;
    font-size: 12px;
    background: var(--bg-secondary);
    color: var(--text-primary);
  }
  .pl-textarea {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 11px;
    resize: vertical;
    min-height: 64px;
  }
  .pl-file-name {
    font-size: 11.5px;
    color: var(--text-tertiary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    flex: 1 1 80px;
  }
  .pl-notice {
    margin: 6px 8px 0;
    padding: 6px 9px;
    border-radius: 7px;
    font-size: 12px;
    background: var(--ok-bg);
    color: var(--ok-text);
    border: 1px solid var(--ok-border);
    word-break: break-word;
  }
  .pl-notice[hidden] { display: none; }
  .pl-notice.error {
    background: var(--danger-bg);
    color: var(--danger-text);
    border-color: var(--danger-border);
  }
  .pl-list {
    list-style: none;
    margin: 0;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 380px;
    overflow-y: auto;
    overflow-x: hidden;
    min-width: 0;
  }
  .workspace.split .pl-list { max-height: 560px; }
  .pl-empty {
    padding: 18px 12px;
    text-align: center;
    color: var(--text-tertiary);
    font-size: 12px;
    line-height: 1.5;
  }
  .pl-row {
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) auto;
    align-items: center;
    column-gap: 6px;
    padding: 5px 5px 5px 4px;
    border-radius: 8px;
    border: 1px solid var(--border-primary);
    background: var(--bg-primary);
    min-width: 0;
  }
  .pl-row:hover { border-color: var(--text-tertiary); }
  .pl-row.current {
    border-color: var(--accent);
    box-shadow: inset 3px 0 0 var(--accent);
    background: var(--accent-soft);
  }
  .pl-idx {
    font-size: 11px;
    color: var(--text-tertiary);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .pl-row.current .pl-idx { color: var(--accent); font-size: 10px; }
  .pl-play {
    appearance: none;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    padding: 1px 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .pl-row-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pl-play:hover .pl-row-title { color: var(--accent); }
  .pl-row-meta {
    font-size: 11px;
    color: var(--text-tertiary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .pl-now {
    color: var(--accent);
    font-weight: 600;
  }
  .pl-row .icon-btn {
    width: 26px;
    height: 26px;
    border-color: transparent;
    background: transparent;
  }
  .pl-row .icon-btn:hover, .pl-row .icon-btn[aria-expanded="true"] { border-color: var(--border-primary); }
  .pl-menu {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px dashed var(--border-primary);
    min-width: 0;
  }
  .pl-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 10px;
    border-top: 1px solid var(--border-primary);
    font-size: 11px;
    color: var(--text-tertiary);
  }

  /* --- Recent videos on the welcome view --- */
  .welcome-recent {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 4px;
    border-top: 1px solid var(--border-primary);
  }
  .welcome-recent[hidden] { display: none; }
  .welcome-recent h2 {
    margin: 6px 0 0;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .welcome-recent .pl-list {
    padding: 0;
    max-height: none;
    overflow: visible;
  }
  .welcome-recent .pl-row { grid-template-columns: 22px minmax(0, 1fr); }
  .welcome-recent .pl-empty { padding: 6px 2px; text-align: left; }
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

  const I18N = ${messagesJson};
  const SAMPLE_DEMO_SCRIPT = ${demoEnJson};
  const SAMPLE_DEMO_SCRIPT_ZH = ${demoZhJson};
  ${normalizeLanguage.toString()}
  ${resolveLanguage.toString()}

  // --- Interface language ---
  const LANG_STORAGE_KEY = "drawcast.antigravity.language";
  let currentLang = "en";
  let savedLang = null;
  let hostLocale = null;

  function t(key, vars) {
    const table = I18N[currentLang] || I18N.en;
    let text = typeof table[key] === "string" ? table[key] : I18N.en[key];
    if (typeof text !== "string") return key;
    if (vars) {
      text = text.replace(/[{]([A-Za-z0-9_]+)[}]/g, (whole, name) =>
        vars[name] === undefined || vars[name] === null ? whole : String(vars[name])
      );
    }
    return text;
  }

  function tn(key, n, vars) {
    return t(key + (n === 1 ? "_one" : "_other"), Object.assign({ n }, vars || {}));
  }

  function readLocalLanguage() {
    try {
      const v = window.localStorage.getItem(LANG_STORAGE_KEY);
      return v === "en" || v === "zh-CN" ? v : null;
    } catch {
      return null;
    }
  }

  function writeLocalLanguage(v) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, v);
    } catch {}
  }

  // Renders text where [[name]] marks inline code, without parsing HTML.
  function renderRich(el, text) {
    el.textContent = "";
    let rest = String(text);
    while (rest) {
      const open = rest.indexOf("[[");
      const close = open >= 0 ? rest.indexOf("]]", open + 2) : -1;
      if (open < 0 || close < 0) {
        el.appendChild(document.createTextNode(rest));
        break;
      }
      if (open > 0) el.appendChild(document.createTextNode(rest.slice(0, open)));
      const code = document.createElement("code");
      code.textContent = rest.slice(open + 2, close);
      el.appendChild(code);
      rest = rest.slice(close + 2);
    }
  }

  function applyStaticI18n() {
    document.documentElement.lang = currentLang;
    for (const el of document.querySelectorAll("[data-i18n]")) el.textContent = t(el.getAttribute("data-i18n"));
    for (const el of document.querySelectorAll("[data-i18n-rich]")) renderRich(el, t(el.getAttribute("data-i18n-rich")));
    for (const el of document.querySelectorAll("[data-i18n-title]")) el.title = t(el.getAttribute("data-i18n-title"));
    for (const el of document.querySelectorAll("[data-i18n-aria]")) el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria")));
    for (const el of document.querySelectorAll("[data-i18n-placeholder]")) el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
    for (const btn of document.querySelectorAll("[data-lang]")) {
      const on = btn.getAttribute("data-lang") === currentLang;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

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
    if (typeof ctx.locale === "string" && ctx.locale) {
      hostLocale = ctx.locale;
      // A saved choice always wins; otherwise follow the host's locale.
      if (!savedLang) setLanguage(resolveLanguage(null, hostLocale, navigator.language), false);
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
    voiceModel: null,
    voiceDetails: "",
    voicePill: { kind: "checking" },
    banner: null,
    statusMsg: { key: "status.waiting", vars: null },
    masterAudioReady: false,
    audioBlobUrl: null,
    lastSpokenSentenceId: null,
    loadedVideoId: null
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
      audio: document.getElementById("dc-audio"),
      workspace: document.getElementById("dc-workspace"),
      topPlaylistBtn: document.getElementById("dc-top-pl-btn"),
      railTabs: document.getElementById("dc-rail-tabs"),
      tabTx: document.getElementById("dc-tab-tx"),
      tabPl: document.getElementById("dc-tab-pl"),
      plPanel: document.getElementById("dc-pl-panel"),
      plSelect: document.getElementById("dc-pl-select"),
      plActionsBtn: document.getElementById("dc-pl-actions-btn"),
      plActions: document.getElementById("dc-pl-actions"),
      plClose: document.getElementById("dc-pl-close"),
      plForm: document.getElementById("dc-pl-form"),
      plPrev: document.getElementById("dc-pl-prev"),
      plNext: document.getElementById("dc-pl-next"),
      plAutoplay: document.getElementById("dc-pl-autoplay"),
      plLoop: document.getElementById("dc-pl-loop"),
      plNotice: document.getElementById("dc-pl-notice"),
      plList: document.getElementById("dc-pl-list"),
      plCount: document.getElementById("dc-pl-count"),
      plMore: document.getElementById("dc-pl-more"),
      recent: document.getElementById("dc-recent"),
      recentList: document.getElementById("dc-recent-list"),
      welcomePlBtn: document.getElementById("dc-welcome-pl-btn")
    };
  }

  function errorText(err) {
    return err && err.message ? err.message : String(err);
  }

  function clearProgrammaticScrollGuard() {
    if (state.programmaticTimer) {
      clearTimeout(state.programmaticTimer);
      state.programmaticTimer = null;
    }
    state.isProgrammaticScroll = false;
  }

  // Banners and status lines keep their message key so a language switch can re-render them.
  function showBanner(key, vars, isError) {
    state.banner = key ? { key, vars: vars || null, isError: Boolean(isError) } : null;
    renderBanner();
  }

  function renderBanner() {
    const el = ui().banner;
    if (!el) return;
    const b = state.banner;
    el.textContent = b ? t(b.key, b.vars) : "";
    el.className = b && b.isError ? "banner error" : "banner";
    el.hidden = !b;
    notifySize();
  }

  function setStatus(key, vars) {
    state.statusMsg = { key, vars: vars || null };
    renderStatus();
  }

  function renderStatus() {
    const el = ui().status;
    if (el && state.statusMsg) el.textContent = t(state.statusMsg.key, state.statusMsg.vars);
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

  function localVoiceLabel() {
    return state.voiceModel ? t("voice.local", { model: state.voiceModel }) : t("voice.openai");
  }

  // kind: checking | browser | fallback | mismatch | tts | synth | synced
  function updateVoicePill(kind, extra) {
    state.voicePill = Object.assign({ kind }, extra || {});
    renderVoicePill();
  }

  function renderVoicePill() {
    const pill = ui().voicePill;
    if (!pill) return;
    const p = state.voicePill || { kind: "checking" };
    let text;
    let tip;
    let mode = "browser";
    if (p.kind === "checking") {
      text = t("voice.checking");
      tip = text;
    } else if (p.kind === "tts" || p.kind === "synced") {
      text = p.kind === "tts" ? localVoiceLabel() : t("voice.synced", { label: localVoiceLabel() });
      tip = t("voice.tipLocal", { details: state.voiceDetails });
      mode = "tts";
    } else if (p.kind === "synth") {
      text = t("voice.synth", { label: localVoiceLabel(), done: p.done, total: p.total });
      tip = t("voice.tipLocal", { details: state.voiceDetails });
      mode = "loading";
    } else if (p.kind === "fallback" || p.kind === "mismatch") {
      text = t(p.kind === "fallback" ? "voice.browserFallback" : "voice.mismatch");
      tip = t("voice.tipFallback", { details: state.voiceDetails });
    } else {
      text = t("voice.browser");
      tip = t("voice.tipBrowser");
    }
    pill.textContent = text;
    pill.title = tip;
    pill.className = "pill" + (mode === "tts" ? " voice-tts" : mode === "loading" ? " voice-loading" : "");
  }

  function updateSoundButton() {
    const btn = ui().soundBtn;
    if (!btn) return;
    btn.textContent = state.soundOn ? "🔊" : "🔇";
    btn.title = state.soundOn ? t("ctrl.muteTip") : t("ctrl.soundOnTip");
    btn.setAttribute("aria-label", state.soundOn ? t("ctrl.mute") : t("ctrl.soundOn"));
    btn.className = "ctrl-btn" + (state.soundOn ? " active" : "");
  }

  function updateSpeedButton() {
    const btn = ui().speedBtn;
    if (!btn) return;
    btn.textContent = formatSpeed(state.speed);
    btn.title = t("ctrl.speedTip");
  }

  function updatePlayButton() {
    const btn = ui().playBtn;
    if (!btn) return;
    btn.textContent = state.playing ? "❚❚" : "▶";
    btn.setAttribute("aria-label", state.playing ? t("ctrl.pause") : t("ctrl.play"));
    btn.title = state.playing ? t("ctrl.pauseTip") : t("ctrl.playTip");
  }

  function updateTimeUi() {
    const els = ui();
    const ratio = state.duration > 0 ? Math.round((state.time / state.duration) * 1000) : 0;
    els.seek.value = String(Math.max(0, Math.min(1000, ratio)));
    const label = formatTime(state.time) + " / " + formatTime(state.duration);
    els.timeEl.textContent = label;
    els.seek.setAttribute("aria-valuetext", label);
  }

  // Narrow panes (< 760 px) show the transcript and the playlist as two tabs of one rail; wider frames
  // give the playlist its own column beside the player.
  const wideQuery = window.matchMedia("(min-width: 760px)");
  const panel = { open: false };

  function updateTranscriptVisibility() {
    const els = ui();
    const wide = wideQuery.matches;
    const inPlayer = !els.playerWrap.hidden;
    els.plPanel.hidden = !panel.open;
    if (inPlayer && !wide) {
      els.railTabs.hidden = false;
      els.txPanel.hidden = panel.open || !state.transcriptVisible;
    } else {
      els.railTabs.hidden = true;
      els.txPanel.hidden = !state.transcriptVisible;
    }
    const txOn = !els.txPanel.hidden;
    els.tabTx.classList.toggle("active", !panel.open && state.transcriptVisible);
    els.tabTx.setAttribute("aria-selected", !panel.open && state.transcriptVisible ? "true" : "false");
    els.tabPl.classList.toggle("active", panel.open);
    els.tabPl.setAttribute("aria-selected", panel.open ? "true" : "false");
    els.workspace.className = "workspace" + (inPlayer && wide && panel.open ? " split" : "");
    els.stageGrid.className = txOn ? "stage-grid with-transcript" : "stage-grid";
    els.txToggleBtn.className = "ctrl-btn" + (state.transcriptVisible ? " active" : "");
    els.topPlaylistBtn.classList.toggle("active", panel.open);
    els.topPlaylistBtn.setAttribute("aria-pressed", panel.open ? "true" : "false");
    notifySize();
  }

  function toggleTranscript() {
    if (!wideQuery.matches && panel.open) {
      panel.open = false;
      state.transcriptVisible = true;
    } else {
      state.transcriptVisible = !state.transcriptVisible;
    }
    updateTranscriptVisibility();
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
      showBanner("banner.frameFailed", { msg: errorText(err) }, true);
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
    updatePlayButton();
    if (state.playing) {
      // Playing again (or replaying) cancels a pending autoplay of the next video.
      clearAutoNext();
      queue.endedToken = -1;
    }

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
    clearAutoNext();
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
      handleEnded();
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
      ? t("tx.countFiltered", { shown: filtered.length, n: state.timeline.length })
      : tn("tx.count", state.timeline.length);

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "tx-empty";
      empty.textContent = q ? t("tx.noMatch", { q: state.searchQuery.trim() }) : t("tx.noSteps");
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
      headBtn.title = t("tx.jumpStep", { n: step.number });
      const left = document.createElement("span");
      left.className = "tx-step-num";
      left.textContent = t("tx.step", { n: step.number });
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
          sBtn.title = t("tx.jumpTime", { time: formatPreciseTime(s.t0) });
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
        silent.textContent = t("tx.visualOnly");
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
          cBtn.title = t("tx.jumpCue", { kind: cue.kind, label: cue.label, time: formatPreciseTime(cue.t) });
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
      updateVoicePill("browser");
      return;
    }

    const statusResp = await callServerTool("drawcast_voice_status", {});
    if (loadToken !== state.loadToken) return;
    const vs = statusResp && statusResp.result && statusResp.result.structuredContent;
    if (!vs || vs.engine === "browser") {
      state.voiceEngine = "browser";
      state.voiceLabel = (vs && vs.label) || "Browser voice";
      state.voiceDetails = (vs && vs.details) || "";
      updateVoicePill("browser");
      return;
    }

    state.voiceEngine = vs.engine;
    state.voiceLabel = vs.label || "Local TTS";
    state.voiceDetails = vs.details || "";
    state.voiceModel = typeof vs.model === "string" && vs.model ? vs.model : null;

    const steps = Array.isArray(payload.script && payload.script.steps) ? payload.script.steps : [];
    const spokenIndices = steps
      .map((s, idx) => (typeof (s && s.say) === "string" && s.say.trim() ? idx : -1))
      .filter((idx) => idx >= 0);

    if (!spokenIndices.length) {
      updateVoicePill("tts");
      return;
    }

    updateVoicePill("synth", { done: 0, total: spokenIndices.length });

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
        updateVoicePill("fallback");
        return;
      }
      try {
        clips[idx] = parseWavBytes(base64ToUint8Array(sc.base64));
      } catch (err) {
        state.voiceEngine = "browser";
        state.voiceLabel = "Browser voice";
        state.voiceDetails = err && err.message ? err.message : "WAV decode failed";
        updateVoicePill("fallback");
        return;
      }
      done++;
      updateVoicePill("synth", { done, total: spokenIndices.length });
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
      updateVoicePill("mismatch");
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

    updateVoicePill("synced");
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
    clearAutoNext();
    // A library video still being fetched must not replace the welcome view.
    queue.switchToken++;
    state.drawcastPayload = null;
    state.shareUrl = null;
    state.ready = false;
    state.loadedVideoId = null;
    queue.currentId = null;
    queue.currentTitle = "";
    els.topbar.hidden = true;
    els.playerWrap.hidden = true;
    els.welcome.hidden = false;
    if (els.demoBtn) els.demoBtn.hidden = !libAvailable();
    updateTranscriptVisibility();
    updateWelcomeLibrary();
    if (libAvailable() && !lib.off) void refreshRecent();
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

  function scriptTitleOf(payload) {
    return (payload && payload.script && typeof payload.script.title === "string" && payload.script.title.trim()) || "";
  }

  function updateTopbarMeta() {
    const els = ui();
    const payload = state.drawcastPayload;
    if (!payload) return;
    const title = queue.currentTitle || scriptTitleOf(payload) || t("top.defaultTitle");
    els.title.textContent = title;
    els.title.title = title;
    const steps = Array.isArray(payload.script && payload.script.steps) ? payload.script.steps.length : 0;
    els.stepsBadge.textContent = tn("top.steps", steps);
  }

  async function loadDrawcast(payload, shareUrl, initialSpeed, videoId) {
    const token = ++state.loadToken;
    const els = ui();
    clearProgrammaticScrollGuard();
    clearAutoNext();
    setPlaying(false);
    revokeAudioBlob();
    state.loadedVideoId = null;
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
    updateVoicePill("checking");

    els.welcome.hidden = true;
    els.topbar.hidden = false;
    els.playerWrap.hidden = false;
    updateTranscriptVisibility();

    const title = scriptTitleOf(payload) || t("top.defaultTitle");
    const steps = Array.isArray(payload.script && payload.script.steps) ? payload.script.steps : [];
    updateTopbarMeta();
    els.exportBtn.hidden = !state.shareUrl;

    const bg = (payload.script && payload.script.canvas && payload.script.canvas.background && payload.script.canvas.background !== "transparent")
      ? payload.script.canvas.background
      : "#ffffff";
    els.boardBox.style.setProperty("--dc-canvas-background", bg);
    els.boardHeading.textContent = title;
    els.boardHeading.className = "dc-board-heading" + (isDarkColor(bg) ? " dark-bg" : "");
    els.boardHeading.hidden = !title;

    setStatus("status.loadingPlayer");
    els.stage.replaceChildren(els.status);
    showBanner(null);
    renderPlaylistPanel();
    updateQueueButtons();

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
      // Only now is this video really the one on the board.
      state.loadedVideoId = typeof videoId === "string" ? videoId : null;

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
      setStatus("status.renderFailed", { msg: errorText(err) });
      els.stage.replaceChildren(els.status);
      showBanner("banner.initFailed", { msg: errorText(err) }, true);
    }
    notifySize();
  }

  function handleToolResult(result, opts) {
    if (!result || typeof result !== "object") return;
    const fromLibrary = Boolean(opts && opts.fromLibrary);
    if (result.isError) {
      const msg = Array.isArray(result.content)
        ? result.content.map((c) => (c && c.text) || "").filter(Boolean).join("\\n")
        : "";
      if (msg) showBanner("banner.toolError", { msg }, true);
      else showBanner("banner.toolErrorGeneric", null, true);
      return;
    }
    const sc = result.structuredContent || {};
    const meta = result._meta || {};
    const drawcastPayload = sc.drawcast ?? meta.drawcast ?? result.drawcast ?? null;
    const shareUrl = sc.shareUrl ?? meta.shareUrl ?? null;
    // A replayed library video keeps the speed the user is watching at; its stored speed stays as it was.
    const initialSpeed = opts && typeof opts.playSpeed === "number" ? opts.playSpeed : (sc.speed ?? meta.speed);
    const libInfo = sc.library ?? meta.library ?? null;

    if (!drawcastPayload) {
      showBanner(null);
      renderWelcome();
      return;
    }
    if (!fromLibrary) {
      // The model just showed a video: any library video still being fetched must not replace it.
      queue.switchToken++;
      clearAutoNext();
    }
    if (libInfo && typeof libInfo.id === "string") {
      queue.currentId = libInfo.id;
      if (libInfo.playlistId) {
        setSelected(libInfo.playlistId);
        setQueueSource(libInfo.playlistId);
      } else if (!fromLibrary) {
        setQueueSource(ALL);
      }
    } else if (!fromLibrary) {
      queue.currentId = null;
    }
    if (!fromLibrary) queue.currentTitle = "";
    void loadDrawcast(drawcastPayload, shareUrl, initialSpeed, libInfo && typeof libInfo.id === "string" ? libInfo.id : null);
    // A freshly played script has just been saved: refresh the list and the queue around it.
    if (libAvailable()) {
      void refreshLibrary();
      if (queue.source !== lib.selected) void refreshQueue();
    }
  }

  // --- Language switching ---
  let langChosenThisSession = false;

  function setLanguage(lang, persist) {
    const next = lang === "zh-CN" ? "zh-CN" : "en";
    currentLang = next;
    if (persist) {
      // A click wins over a saved preference that is still on its way from the plugin.
      langChosenThisSession = true;
      savedLang = next;
      writeLocalLanguage(next);
      if (libAvailable() && !lib.off) void callServerTool("drawcast_prefs_set", { language: next });
    }
    applyLanguage();
  }

  // Re-renders every visible string in place; playback, scroll position and open forms are kept.
  function applyLanguage() {
    applyStaticI18n();
    updateSoundButton();
    updateSpeedButton();
    updatePlayButton();
    renderVoicePill();
    renderBanner();
    renderStatus();
    updateTopbarMeta();
    if (state.drawcastPayload) renderTranscriptList();
    renderPlaylistPanel();
    updateQueueButtons();
    renderWelcomeRecent();
    notifySize();
  }

  // --- Library, playlists and the play queue ---
  const ALL = "all";
  const lib = {
    seq: 0,
    loading: false,
    loaded: false,
    playlists: [],
    selected: ALL,
    items: [],
    ids: [],
    total: 0,
    nextOffset: null,
    recent: [],
    recentIds: [],
    recentLoaded: false,
    actionsOpen: false,
    openItemMenu: null,
    form: null,
    focusKey: null,
    notice: null,
    noticeTimer: null,
    lastErrorCode: null,
    loadingMore: false,
    off: false
  };
  const queue = {
    source: ALL,
    ids: [],
    currentId: null,
    currentTitle: "",
    autoplayUser: null,
    loop: false,
    autoNextTimer: null,
    endedToken: -1,
    switchToken: 0
  };

  function libAvailable() {
    return Boolean(hostCapabilities && hostCapabilities.serverTools);
  }

  function setNotice(key, vars, isError) {
    if (lib.noticeTimer) {
      clearTimeout(lib.noticeTimer);
      lib.noticeTimer = null;
    }
    lib.notice = key ? { key, vars: vars || null, isError: Boolean(isError) } : null;
    if (lib.notice && Array.isArray(key)) lib.notice = { parts: key, isError: Boolean(isError) };
    if (lib.notice && !isError) {
      lib.noticeTimer = setTimeout(() => {
        lib.notice = null;
        lib.noticeTimer = null;
        renderNotice();
      }, 7000);
    }
    renderNotice();
    // Outside the panel, surface errors on the main banner so they are never silent.
    if (lib.notice && isError && !panel.open && !Array.isArray(key)) showBanner(key, vars, true);
  }

  function renderNotice() {
    const el = ui().plNotice;
    if (!el) return;
    const n = lib.notice;
    el.textContent = !n ? "" : n.parts ? n.parts.map((p) => (typeof p[2] === "number" ? tn(p[0], p[2], p[1]) : t(p[0], p[1]))).join(" ") : t(n.key, n.vars);
    el.className = n && n.isError ? "pl-notice error" : "pl-notice";
    el.hidden = !n;
    notifySize();
  }

  // Calls an App-only library tool; reports failures in the current language and returns structuredContent or null.
  async function libCall(name, args, errorKeys) {
    lib.lastErrorCode = null;
    if (!libAvailable()) {
      lib.lastErrorCode = "no_server_tools";
      setNotice("err.noServerTools", null, true);
      return null;
    }
    let resp;
    try {
      resp = await callServerTool(name, args || {});
    } catch (err) {
      setNotice("err.generic", { msg: errorText(err) }, true);
      return null;
    }
    if (!resp || resp.error) {
      lib.lastErrorCode = "rpc";
      setNotice("err.generic", { msg: (resp && resp.error && resp.error.message) || t("err.rpc") }, true);
      return null;
    }
    const res = resp.result || {};
    const sc = res.structuredContent || {};
    if (res.isError) {
      const code = sc.error && sc.error.code;
      lib.lastErrorCode = code || "unknown";
      if (code === "library_off") markLibraryOff();
      if (code && errorKeys && errorKeys[code]) {
        setNotice(errorKeys[code], null, true);
      } else if (code && typeof I18N.en["err." + code] === "string") {
        setNotice("err." + code, null, true);
      } else {
        const text = Array.isArray(res.content) ? res.content.map((c) => (c && c.text) || "").join(" ") : "";
        setNotice("err.generic", { msg: (sc.error && sc.error.message) || text || t("err.rpc") }, true);
      }
      return null;
    }
    return sc;
  }

  function findKnownVideo(id) {
    return lib.items.find((v) => v.id === id) || lib.recent.find((v) => v.id === id) || null;
  }

  function videoTitle(v) {
    return (v && v.title) || t("pl.untitled");
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return "";
    const now = new Date();
    try {
      if (d.toDateString() === now.toDateString()) {
        return t("pl.today", { time: d.toLocaleTimeString(currentLang, { hour: "2-digit", minute: "2-digit" }) });
      }
      const opts = d.getFullYear() === now.getFullYear()
        ? { month: "short", day: "numeric" }
        : { year: "numeric", month: "short", day: "numeric" };
      return d.toLocaleDateString(currentLang, opts);
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  function videoMetaText(v) {
    const parts = [tn("pl.stepsShort", Number(v.stepCount) || 0)];
    const date = formatDate(v.createdAt);
    if (date) parts.push(date);
    return parts.join(" · ");
  }

  function selectedPlaylist() {
    return lib.selected === ALL ? null : lib.playlists.find((p) => p.id === lib.selected) || null;
  }

  function playlistById(id) {
    return lib.playlists.find((p) => p.id === id) || null;
  }

  const PLAYLIST_FORMS = ["renamePlaylist", "confirmDeletePlaylist"];

  // Changes the selected playlist; forms that act on the previous playlist are closed, never retargeted.
  function setSelected(id) {
    const next = id || ALL;
    if (next === lib.selected) return;
    lib.selected = next;
    if (lib.notice && lib.notice.isError) setNotice(null);
    lib.openItemMenu = null;
    lib.actionsOpen = false;
    if (lib.form && (lib.form.itemId || PLAYLIST_FORMS.includes(lib.form.type))) lib.form = null;
    lib.items = [];
    lib.ids = [];
    lib.loaded = false;
  }

  // DRAWCAST_LIBRARY=off: playback works, the panel says the library is off.
  function markLibraryOff() {
    if (lib.off) return;
    lib.off = true;
    lib.loaded = true;
    lib.items = [];
    lib.recent = [];
    lib.recentLoaded = true;
    lib.notice = null;
    updateWelcomeLibrary();
    renderPlaylistPanel();
  }

  const LIST_PAGE = 100;

  // Fetches a playlist (or all videos) page by page until at least "wanted" rows are loaded.
  async function fetchList(selected, wanted) {
    let items = [];
    let first = null;
    let offset = 0;
    for (;;) {
      const args = { offset, limit: LIST_PAGE };
      if (selected !== ALL) args.playlistId = selected;
      const sc = await libCall("drawcast_library_list", args);
      if (!sc) return null;
      if (!first) first = sc;
      items = items.concat(Array.isArray(sc.items) ? sc.items : []);
      first.nextOffset = Number.isInteger(sc.nextOffset) ? sc.nextOffset : null;
      if (first.nextOffset === null || items.length >= wanted) break;
      offset = first.nextOffset;
    }
    first.items = items;
    return first;
  }

  async function refreshLibrary() {
    if (!libAvailable()) {
      lib.loaded = true;
      renderPlaylistPanel();
      return;
    }
    if (lib.off) {
      renderPlaylistPanel();
      return;
    }
    const seq = ++lib.seq;
    const selected = lib.selected;
    lib.loading = true;
    lib.loadingMore = false;
    renderPlaylistPanel();
    // Keep as many rows as were already loaded (after "Load more").
    const sc = await fetchList(selected, Math.max(LIST_PAGE, lib.items.length));
    if (seq !== lib.seq) return;
    lib.loading = false;
    lib.loaded = true;
    if (!sc && selected !== ALL && lib.lastErrorCode === "not_found") {
      // The playlist really is gone (deleted elsewhere): fall back to all videos.
      setSelected(ALL);
      void refreshLibrary();
      return;
    }
    // Any other failure keeps the selection and the rows we had; the notice says what went wrong.
    if (sc) {
      lib.playlists = Array.isArray(sc.playlists) ? sc.playlists : [];
      lib.items = Array.isArray(sc.items) ? sc.items : [];
      lib.ids = Array.isArray(sc.ids) ? sc.ids : lib.items.map((v) => v.id);
      lib.total = Number(sc.total) || lib.items.length;
      lib.nextOffset = Number.isInteger(sc.nextOffset) ? sc.nextOffset : null;
      if (queue.source === lib.selected) queue.ids = lib.ids.slice();
      if (lib.selected === ALL) {
        lib.recent = lib.items.slice(0, 5);
        lib.recentIds = lib.ids.slice();
        lib.recentLoaded = true;
      }
    }
    renderPlaylistPanel();
    renderWelcomeRecent();
    updateQueueButtons();
  }

  async function loadMore() {
    // One request at a time: a double click must not append the same page twice.
    if (lib.nextOffset === null || lib.loadingMore || lib.loading) return;
    lib.loadingMore = true;
    const args = { offset: lib.nextOffset, limit: LIST_PAGE };
    if (lib.selected !== ALL) args.playlistId = lib.selected;
    const seq = lib.seq;
    try {
      const sc = await libCall("drawcast_library_list", args);
      if (!sc || seq !== lib.seq) return;
      const have = new Set(lib.items.map((v) => v.id));
      lib.items = lib.items.concat((Array.isArray(sc.items) ? sc.items : []).filter((v) => !have.has(v.id)));
      lib.nextOffset = Number.isInteger(sc.nextOffset) ? sc.nextOffset : null;
    } finally {
      if (seq === lib.seq) lib.loadingMore = false;
      renderPlaylistPanel();
    }
  }

  async function refreshRecent() {
    if (!libAvailable() || lib.off) return;
    let resp;
    try {
      resp = await callServerTool("drawcast_library_list", { limit: 5 });
    } catch {
      return;
    }
    const res = resp && resp.result;
    if (res && res.isError && res.structuredContent && res.structuredContent.error && res.structuredContent.error.code === "library_off") {
      markLibraryOff();
      return;
    }
    const sc = res && !res.isError ? res.structuredContent : null;
    if (!sc) return;
    lib.recent = Array.isArray(sc.items) ? sc.items : [];
    lib.recentIds = Array.isArray(sc.ids) ? sc.ids : lib.recent.map((v) => v.id);
    lib.recentLoaded = true;
    if (Array.isArray(sc.playlists)) lib.playlists = sc.playlists;
    if (queue.source === ALL) queue.ids = lib.recentIds.slice();
    renderWelcomeRecent();
    updateQueueButtons();
  }

  async function refreshQueue() {
    if (!libAvailable()) return;
    if (queue.source === lib.selected && lib.loaded) {
      queue.ids = lib.ids.slice();
      updateQueueButtons();
      return;
    }
    const source = queue.source;
    const args = { limit: 1 };
    if (source !== ALL) args.playlistId = source;
    let resp;
    try {
      resp = await callServerTool("drawcast_library_list", args);
    } catch {
      return;
    }
    const sc = resp && resp.result && !resp.result.isError ? resp.result.structuredContent : null;
    if (!sc || source !== queue.source) return;
    queue.ids = Array.isArray(sc.ids) ? sc.ids : [];
    updateQueueButtons();
  }

  function setQueueSource(source) {
    if (queue.source === source) return;
    queue.source = source;
    queue.ids = source === lib.selected ? lib.ids.slice() : [];
    updateQueueButtons();
  }

  function autoplayOn() {
    return queue.autoplayUser !== null ? queue.autoplayUser : queue.source !== ALL;
  }

  // The video before or after the current one in the play queue (wrapping around when looping).
  function queueNeighbor(delta) {
    const ids = queue.ids;
    if (!ids.length) return null;
    const idx = ids.indexOf(queue.currentId);
    if (idx < 0) return delta > 0 ? ids[0] : null;
    let n = idx + delta;
    if (n >= ids.length) n = queue.loop ? 0 : -1;
    else if (n < 0) n = queue.loop ? ids.length - 1 : -1;
    return n >= 0 ? ids[n] : null;
  }

  function clearAutoNext() {
    if (queue.autoNextTimer) {
      clearTimeout(queue.autoNextTimer);
      queue.autoNextTimer = null;
    }
  }

  // Called once when a video plays to its end.
  function handleEnded() {
    if (queue.endedToken === state.loadToken) return;
    queue.endedToken = state.loadToken;
    if (!libAvailable() || !queue.currentId || !autoplayOn()) return;
    const nextId = queueNeighbor(1);
    if (!nextId) {
      if (queue.ids.length) showBanner("banner.playlistEnd", null, false);
      return;
    }
    const known = findKnownVideo(nextId);
    showBanner("banner.upNext", { title: known ? videoTitle(known) : "…" }, false);
    const token = state.loadToken;
    clearAutoNext();
    queue.autoNextTimer = setTimeout(() => {
      queue.autoNextTimer = null;
      if (token !== state.loadToken || state.playing) return;
      void playLibraryVideo(nextId);
    }, 900);
  }

  function playNext() {
    const id = queueNeighbor(1);
    if (id) void playLibraryVideo(id);
  }

  function playPrevious() {
    const id = queueNeighbor(-1);
    if (id) void playLibraryVideo(id);
  }

  // Stops the current video the same way a new tool result does: audio, speech, animation, object URLs.
  function stopForSwitch() {
    state.loadToken++;
    clearProgrammaticScrollGuard();
    clearAutoNext();
    setPlaying(false);
    revokeAudioBlob();
    // Until the next video is prepared, Space and the arrow keys must not resume the old one.
    state.ready = false;
    state.loadedVideoId = null;
  }

  async function playLibraryVideo(id, source, ids) {
    if (!id || !libAvailable()) return;
    const token = ++queue.switchToken;
    if (source !== undefined) {
      setQueueSource(source);
      if (Array.isArray(ids)) queue.ids = ids.slice();
    }
    stopForSwitch();
    queue.currentId = id;
    const known = findKnownVideo(id);
    queue.currentTitle = known ? videoTitle(known) : "";
    showBanner("banner.loadingVideo", { title: queue.currentTitle || "…" }, false);
    renderPlaylistPanel();
    renderWelcomeRecent();
    updateQueueButtons();

    const sc = await libCall("drawcast_library_get", { id });
    if (token !== queue.switchToken) return;
    if (!sc || !sc.video) {
      if (lib.notice && lib.notice.isError) showBanner(lib.notice.key, lib.notice.vars, true);
      return;
    }
    queue.currentTitle = videoTitle(sc.video);
    // Keep watching at the speed the user picked; the speed stored with the video is not changed.
    const playSpeed = state.drawcastPayload ? state.speed : sc.video.speed;
    if (sc.payload) {
      await loadDrawcast(sc.payload, sc.shareUrl, playSpeed, id);
      return;
    }
    // No stored payload (imported from a pack, or too large to send): the plugin validates the script
    // again with its stored narration and speed.
    showBanner("banner.validating", null, false);
    let resp;
    try {
      resp = await callServerTool("drawcast_library_replay", { id });
    } catch (err) {
      resp = { error: { message: errorText(err) } };
    }
    if (token !== queue.switchToken) return;
    if (!resp || resp.error) {
      showBanner("banner.toolError", { msg: (resp && resp.error && resp.error.message) || t("err.rpc") }, true);
      return;
    }
    handleToolResult(resp.result, { fromLibrary: true, playSpeed });
  }

  function openPlaylist() {
    panel.open = true;
    updateTranscriptVisibility();
    renderPlaylistPanel();
    if (libAvailable() && !lib.loading) void refreshLibrary();
  }

  function closePlaylist() {
    panel.open = false;
    lib.actionsOpen = false;
    lib.openItemMenu = null;
    lib.form = null;
    updateTranscriptVisibility();
    renderPlaylistPanel();
  }

  function updateQueueButtons() {
    const els = ui();
    if (!els.plPrev) return;
    const hasCurrent = Boolean(queue.currentId) && libAvailable();
    els.plPrev.disabled = !hasCurrent || !queueNeighbor(-1);
    els.plNext.disabled = !libAvailable() || !queueNeighbor(1);
    els.plAutoplay.setAttribute("aria-pressed", autoplayOn() ? "true" : "false");
    els.plLoop.setAttribute("aria-pressed", queue.loop ? "true" : "false");
  }

  function makeChip(labelKey, vars, onClick, extraClass) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (extraClass ? " " + extraClass : "");
    const span = document.createElement("span");
    span.className = "chip-label";
    span.textContent = t(labelKey, vars);
    b.appendChild(span);
    b.addEventListener("click", onClick);
    return b;
  }

  function makeInput(value, labelKey, placeholderKey, onEnter, focusKey) {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "pl-input";
    if (focusKey) input.setAttribute("data-focus-key", focusKey);
    input.maxLength = 200;
    input.value = value || "";
    input.setAttribute("aria-label", t(labelKey));
    if (placeholderKey) input.placeholder = t(placeholderKey);
    input.addEventListener("input", () => {
      if (lib.form) lib.form.value = input.value;
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        onEnter();
      } else if (e.key === "Escape") {
        e.preventDefault();
        lib.form = null;
        renderPlaylistPanel();
      }
    });
    return input;
  }

  function formText(key, vars) {
    const p = document.createElement("p");
    p.className = "pl-form-text";
    p.textContent = t(key, vars);
    return p;
  }

  function formRow(children) {
    const row = document.createElement("div");
    row.className = "pl-form-row";
    for (const c of children) row.appendChild(c);
    return row;
  }

  function cancelForm() {
    lib.form = null;
    if (lib.notice && lib.notice.isError) setNotice(null);
    renderPlaylistPanel();
  }

  // Which field a form focuses when it opens (fields carry the same key in data-focus-key).
  function formFocusKey(form) {
    if (!form) return null;
    if (form.itemId) return form.type === "confirmDeleteItem" ? null : form.type + "-" + form.itemId;
    if (form.type === "confirmDeletePlaylist") return null;
    return "form-" + form.type;
  }

  function openForm(form) {
    lib.form = form;
    lib.focusKey = formFocusKey(form);
    lib.actionsOpen = false;
    renderPlaylistPanel();
  }

  // --- Playlist actions ---
  async function createPlaylistFromForm(videoIds) {
    const name = ((lib.form && lib.form.value) || "").trim();
    if (!name) {
      setNotice("err.name_required", null, true);
      return;
    }
    const sc = await libCall("drawcast_playlist_create", { name, videoIds: videoIds || [] });
    if (!sc || !sc.playlist) return;
    lib.form = null;
    lib.openItemMenu = null;
    setNotice(videoIds && videoIds.length ? "item.added" : "pl.created", { name: sc.playlist.name }, false);
    if (!videoIds || !videoIds.length) setSelected(sc.playlist.id);
    await refreshLibrary();
  }

  // Playlist forms remember the playlist they were opened for and act on that one only.
  async function renamePlaylistFromForm() {
    const form = lib.form;
    if (!form || form.type !== "renamePlaylist") return;
    const name = (form.value || "").trim();
    if (!name) {
      setNotice("err.name_required", null, true);
      return;
    }
    const sc = await libCall("drawcast_playlist_rename", { playlistId: form.playlistId, name });
    if (!sc) return;
    if (lib.form === form) lib.form = null;
    await refreshLibrary();
  }

  async function deletePlaylistFromForm() {
    const form = lib.form;
    if (!form || form.type !== "confirmDeletePlaylist") return;
    const pl = playlistById(form.playlistId);
    const sc = await libCall("drawcast_playlist_delete", { playlistId: form.playlistId });
    if (!sc) return;
    if (lib.form === form) lib.form = null;
    if (lib.selected === form.playlistId) setSelected(ALL);
    if (queue.source === form.playlistId) setQueueSource(ALL);
    setNotice("pl.deleted", { name: pl ? pl.name : "" }, false);
    await refreshLibrary();
  }

  async function exportSelected() {
    lib.actionsOpen = false;
    const args = lib.selected === ALL ? {} : { playlistId: lib.selected };
    const sc = await libCall("drawcast_pack_export", args, { too_large: "pack.exportTooLarge" });
    if (!sc) return;
    // The pack is always written under <library>/packs/. A download is offered as well, but sandboxed
    // frames may block it, so the saved path is what we report.
    if (sc.pack) {
      try {
        const blob = new Blob([JSON.stringify(sc.pack, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = sc.fileName || "drawcast-pack.json";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch {}
    }
    setNotice([["pack.exported", { n: sc.count, path: sc.path }, sc.count]], null, false);
    renderPlaylistPanel();
  }

  // One app message to the plugin is capped near 1 MiB; leave room for the JSON-RPC envelope.
  const MAX_IMPORT_MESSAGE_BYTES = 900000;

  function utf8Bytes(text) {
    return new TextEncoder().encode(text).length;
  }

  function formatMb(bytes) {
    return (bytes / 1048576).toFixed(2);
  }

  // The size the import request will really have on the wire (escaping included), in UTF-8 bytes.
  function importMessageBytes(text) {
    return utf8Bytes(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "tools/call", params: { name: "drawcast_pack_import", arguments: { pack: text } } }));
  }

  function packTooLargeNotice(bytes) {
    setNotice("pack.tooLargeForPanel", { size: formatMb(bytes), max: formatMb(MAX_IMPORT_MESSAGE_BYTES) }, true);
  }

  async function importFromForm() {
    const form = lib.form;
    const f = form || {};
    const text = (f.fileText || f.value || "").trim();
    if (!text) {
      setNotice("pack.empty", null, true);
      return;
    }
    const bytes = importMessageBytes(text);
    if (bytes > MAX_IMPORT_MESSAGE_BYTES) {
      packTooLargeNotice(bytes);
      return;
    }
    const sc = await libCall("drawcast_pack_import", { pack: text });
    if (!sc) return;
    if (lib.form === form) lib.form = null;
    // Say exactly what happened, including partial results.
    const parts = [["pack.imported", { n: sc.added, skipped: sc.skipped }, sc.added]];
    if (sc.invalid) parts.push(["pack.importInvalid", { n: sc.invalid }, sc.invalid]);
    if (sc.failed) parts.push(["pack.importFailed", { n: sc.failed }, sc.failed]);
    if (sc.playlist && !sc.playlistError) {
      parts.push([sc.playlist.reused ? "pack.intoExisting" : "pack.intoNew", { name: sc.playlist.name, n: sc.playlistAdded }, sc.playlistAdded]);
    }
    if (sc.playlistError) parts.push([sc.playlistError === "limit" ? "pack.playlistFull" : "pack.playlistFailed", { name: sc.playlist ? sc.playlist.name : "" }]);
    setNotice(parts, null, Boolean(sc.failed || sc.playlistError));
    if (sc.playlist && sc.playlist.id) setSelected(sc.playlist.id);
    await refreshLibrary();
  }

  // --- Video actions ---
  async function renameVideoFromForm(v) {
    const title = ((lib.form && lib.form.value) || "").trim();
    const sc = await libCall("drawcast_library_rename", { id: v.id, title });
    if (!sc) return;
    lib.form = null;
    lib.openItemMenu = null;
    if (queue.currentId === v.id && sc.video) {
      queue.currentTitle = videoTitle(sc.video);
      updateTopbarMeta();
    }
    await refreshLibrary();
  }

  async function addVideoTo(v, pl) {
    const sc = await libCall("drawcast_playlist_add", { playlistId: pl.id, videoIds: [v.id] });
    if (!sc) return;
    lib.form = null;
    lib.openItemMenu = null;
    const already = Array.isArray(sc.added) && sc.added.length === 0;
    setNotice(already ? "item.already" : "item.added", { name: pl.name }, false);
    await refreshLibrary();
  }

  async function removeVideoFromSelected(v) {
    const pl = selectedPlaylist();
    if (!pl) return;
    const sc = await libCall("drawcast_playlist_remove", { playlistId: pl.id, videoIds: [v.id] });
    if (!sc) return;
    lib.openItemMenu = null;
    setNotice("item.removed", { name: pl.name }, false);
    await refreshLibrary();
  }

  async function moveVideo(v, delta) {
    const pl = selectedPlaylist();
    if (!pl) return;
    const order = lib.ids.slice();
    const from = order.indexOf(v.id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    order.splice(from, 1);
    order.splice(to, 0, v.id);
    const sc = await libCall("drawcast_playlist_reorder", { playlistId: pl.id, itemIds: order });
    if (!sc) return;
    await refreshLibrary();
  }

  async function deleteVideo(v) {
    const sc = await libCall("drawcast_library_delete", { id: v.id });
    if (!sc) return;
    lib.form = null;
    lib.openItemMenu = null;
    queue.ids = queue.ids.filter((x) => x !== v.id);
    setNotice("item.deleted", { title: videoTitle(v) }, false);
    await refreshLibrary();
    void refreshRecent();
  }

  // --- Rendering ---
  function buildItemMenu(v, index, inPlaylist) {
    const box = document.createElement("div");
    box.className = "pl-menu";
    const form = lib.form && lib.form.itemId === v.id ? lib.form : null;
    if (form && form.type === "renameItem") {
      const input = makeInput(form.value, "item.titleLabel", null, () => void renameVideoFromForm(v), formFocusKey(form));
      box.append(
        formRow([input]),
        formRow([
          makeChip("pl.save", null, () => void renameVideoFromForm(v), "solid"),
          makeChip("pl.cancel", null, cancelForm)
        ])
      );
    } else if (form && form.type === "addTo") {
      box.appendChild(formText(lib.playlists.length ? "item.addToHeading" : "item.addToNone", { title: videoTitle(v) }));
      if (lib.playlists.length) {
        box.appendChild(formRow(lib.playlists.map((pl) => makeChip("pl.optionCount", { name: pl.name, n: pl.count }, () => void addVideoTo(v, pl)))));
      }
      const input = makeInput(form.value, "pl.nameLabel", "pl.namePlaceholder", () => void createPlaylistFromForm([v.id]), formFocusKey(form));
      box.append(
        formRow([input, makeChip("pl.create", null, () => void createPlaylistFromForm([v.id]), "solid")]),
        formRow([makeChip("pl.cancel", null, cancelForm)])
      );
    } else if (form && form.type === "confirmDeleteItem") {
      box.append(
        formText("item.confirmDelete", { title: videoTitle(v) }),
        formRow([
          makeChip("pl.deleteConfirm", null, () => void deleteVideo(v), "solid-danger"),
          makeChip("pl.cancel", null, cancelForm)
        ])
      );
    } else {
      const chips = [
        makeChip("item.rename", null, () => openForm({ type: "renameItem", itemId: v.id, value: v.title || "" })),
        makeChip("item.addTo", null, () => openForm({ type: "addTo", itemId: v.id, value: "" }))
      ];
      if (inPlaylist) {
        const up = makeChip("item.up", null, () => void moveVideo(v, -1));
        up.disabled = index <= 0;
        const down = makeChip("item.down", null, () => void moveVideo(v, 1));
        down.disabled = index >= lib.ids.length - 1;
        chips.push(up, down, makeChip("item.remove", null, () => void removeVideoFromSelected(v)));
      }
      chips.push(makeChip("item.delete", null, () => openForm({ type: "confirmDeleteItem", itemId: v.id }), "danger"));
      box.appendChild(formRow(chips));
    }
    return box;
  }

  function buildRow(v, index, opts) {
    const compact = Boolean(opts && opts.compact);
    const inPlaylist = Boolean(opts && opts.inPlaylist);
    const isCurrent = v.id === queue.currentId;
    const li = document.createElement("li");
    li.className = "pl-row" + (isCurrent ? " current" : "");
    li.dataset.id = v.id;
    if (isCurrent) li.setAttribute("aria-current", "true");

    const idx = document.createElement("span");
    idx.className = "pl-idx";
    if (isCurrent) {
      idx.textContent = "▶";
      idx.title = t("pl.nowPlaying");
    } else {
      idx.textContent = String(index + 1);
    }

    const play = document.createElement("button");
    play.type = "button";
    play.className = "pl-play";
    play.setAttribute("aria-label", t("item.play", { title: videoTitle(v) }));
    const title = document.createElement("span");
    title.className = "pl-row-title";
    title.textContent = videoTitle(v);
    title.title = videoTitle(v);
    const meta = document.createElement("span");
    meta.className = "pl-row-meta";
    if (isCurrent) {
      const now = document.createElement("span");
      now.className = "pl-now";
      now.textContent = t("pl.nowPlaying");
      meta.append(now, document.createTextNode(" · "));
    }
    meta.appendChild(document.createTextNode(videoMetaText(v)));
    play.append(title, meta);
    play.addEventListener("click", () => {
      if (compact) void playLibraryVideo(v.id, ALL, lib.recentIds);
      else void playLibraryVideo(v.id, lib.selected, lib.ids);
    });
    li.append(idx, play);

    if (!compact) {
      const menuBtn = document.createElement("button");
      menuBtn.type = "button";
      menuBtn.className = "icon-btn pl-item-menu";
      menuBtn.textContent = "⋯";
      const label = t("item.menu", { title: videoTitle(v) });
      menuBtn.setAttribute("aria-label", label);
      menuBtn.title = label;
      menuBtn.setAttribute("aria-expanded", lib.openItemMenu === v.id ? "true" : "false");
      menuBtn.addEventListener("click", () => {
        lib.openItemMenu = lib.openItemMenu === v.id ? null : v.id;
        if (lib.form && lib.form.itemId) lib.form = null;
        renderPlaylistPanel();
      });
      li.appendChild(menuBtn);
      if (lib.openItemMenu === v.id) li.appendChild(buildItemMenu(v, index, inPlaylist));
    }
    return li;
  }

  function renderPanelForm() {
    const els = ui();
    const box = els.plForm;
    box.textContent = "";
    const f = lib.form && !lib.form.itemId ? lib.form : null;
    box.hidden = !f;
    if (!f) return;
    // Playlist forms belong to the playlist they were opened for; if it is gone, the form goes too.
    const pl = f.playlistId ? playlistById(f.playlistId) : null;
    if (PLAYLIST_FORMS.includes(f.type) && !pl) {
      lib.form = null;
      box.hidden = true;
      return;
    }
    const key = formFocusKey(f);
    if (f.type === "newPlaylist") {
      const input = makeInput(f.value, "pl.nameLabel", "pl.namePlaceholder", () => void createPlaylistFromForm(null), key);
      box.append(
        formText("pl.new"),
        formRow([input]),
        formRow([makeChip("pl.create", null, () => void createPlaylistFromForm(null), "solid"), makeChip("pl.cancel", null, cancelForm)])
      );
    } else if (f.type === "renamePlaylist") {
      const input = makeInput(f.value, "pl.nameLabel", "pl.namePlaceholder", () => void renamePlaylistFromForm(), key);
      box.append(
        formText("pl.renameNamed", { name: pl.name }),
        formRow([input]),
        formRow([makeChip("pl.save", null, () => void renamePlaylistFromForm(), "solid"), makeChip("pl.cancel", null, cancelForm)])
      );
    } else if (f.type === "confirmDeletePlaylist") {
      box.append(
        formText("pl.confirmDelete", { name: pl.name }),
        formRow([makeChip("pl.deleteConfirm", null, () => void deletePlaylistFromForm(), "solid-danger"), makeChip("pl.cancel", null, cancelForm)])
      );
    } else if (f.type === "import") {
      const file = document.createElement("input");
      file.type = "file";
      file.accept = ".json,application/json";
      file.hidden = true;
      const fileName = document.createElement("span");
      fileName.className = "pl-file-name";
      fileName.textContent = f.fileName || "";
      file.addEventListener("change", async () => {
        const chosen = file.files && file.files[0];
        if (!chosen) return;
        if (chosen.size > MAX_IMPORT_MESSAGE_BYTES) {
          packTooLargeNotice(chosen.size);
          return;
        }
        try {
          const text = await chosen.text();
          if (lib.form && lib.form.type === "import") {
            lib.form.fileText = text;
            lib.form.fileName = chosen.name;
            fileName.textContent = chosen.name;
          }
        } catch (err) {
          setNotice("err.generic", { msg: errorText(err) }, true);
        }
      });
      const area = document.createElement("textarea");
      area.className = "pl-textarea";
      area.rows = 4;
      area.value = f.value || "";
      area.placeholder = t("pack.pastePlaceholder");
      area.setAttribute("aria-label", t("pack.pasteLabel"));
      area.setAttribute("data-focus-key", key);
      area.addEventListener("input", () => {
        if (lib.form) lib.form.value = area.value;
      });
      box.append(
        formText("pack.importHeading"),
        formRow([makeChip("pack.chooseFile", null, () => file.click()), fileName, file]),
        area,
        formRow([makeChip("pack.import", null, () => void importFromForm(), "solid"), makeChip("pl.cancel", null, cancelForm)])
      );
    } else {
      box.hidden = true;
    }
  }

  function renderPanelActions() {
    const els = ui();
    const box = els.plActions;
    box.textContent = "";
    box.hidden = !lib.actionsOpen;
    els.plActionsBtn.setAttribute("aria-expanded", lib.actionsOpen ? "true" : "false");
    if (!lib.actionsOpen) return;
    const pl = selectedPlaylist();
    box.appendChild(makeChip("pl.new", null, () => openForm({ type: "newPlaylist", value: "" })));
    if (pl) {
      box.appendChild(makeChip("pl.rename", null, () => openForm({ type: "renamePlaylist", playlistId: pl.id, value: pl.name })));
    }
    box.appendChild(makeChip("pl.export", null, () => void exportSelected()));
    box.appendChild(makeChip("pl.import", null, () => openForm({ type: "import", value: "" })));
    if (pl) {
      box.appendChild(makeChip("pl.delete", null, () => openForm({ type: "confirmDeletePlaylist", playlistId: pl.id }), "danger"));
    }
  }

  function renderPlaylistSelect() {
    const sel = ui().plSelect;
    if (!sel) return;
    sel.textContent = "";
    const all = document.createElement("option");
    all.value = ALL;
    all.textContent = lib.selected === ALL && lib.loaded
      ? t("pl.optionCount", { name: t("pl.all"), n: lib.total })
      : t("pl.all");
    sel.appendChild(all);
    for (const pl of lib.playlists) {
      const opt = document.createElement("option");
      opt.value = pl.id;
      opt.textContent = t("pl.optionCount", { name: pl.name, n: pl.count });
      sel.appendChild(opt);
    }
    sel.value = lib.playlists.some((p) => p.id === lib.selected) ? lib.selected : ALL;
  }

  // The panel is rebuilt often (every load and refresh). A field being typed in keeps its focus, caret
  // and selection across rebuilds, so keystrokes never fall through to the player's shortcuts.
  function captureFieldFocus() {
    const el = document.activeElement;
    const key = el && el.getAttribute ? el.getAttribute("data-focus-key") : null;
    if (!key) return null;
    const saved = { key, start: null, end: null, dir: null, scrollTop: el.scrollTop || 0 };
    try {
      saved.start = el.selectionStart;
      saved.end = el.selectionEnd;
      saved.dir = el.selectionDirection;
    } catch {}
    return saved;
  }

  function restoreFieldFocus(saved) {
    const key = saved ? saved.key : lib.focusKey;
    if (!key) return;
    const el = document.querySelector('[data-focus-key="' + key + '"]');
    if (!el) return;
    if (!saved) lib.focusKey = null;
    if (document.activeElement !== el) {
      try { el.focus({ preventScroll: true }); } catch {}
    }
    try {
      if (saved && saved.start !== null) el.setSelectionRange(saved.start, saved.end, saved.dir || "none");
      else if (!saved) el.setSelectionRange(el.value.length, el.value.length);
    } catch {}
    if (saved) el.scrollTop = saved.scrollTop;
  }

  function renderPlaylistPanel() {
    const els = ui();
    if (!els.plPanel) return;
    const focused = captureFieldFocus();
    renderPlaylistSelect();
    renderPanelActions();
    renderPanelForm();
    renderNotice();
    const list = els.plList;
    list.textContent = "";
    const inPlaylist = lib.selected !== ALL;
    if (lib.off) {
      const empty = document.createElement("li");
      empty.className = "pl-empty";
      empty.textContent = t("pl.off");
      list.appendChild(empty);
    } else if (!libAvailable()) {
      const empty = document.createElement("li");
      empty.className = "pl-empty";
      empty.textContent = t("pl.unavailable");
      list.appendChild(empty);
    } else if (!lib.loaded) {
      const empty = document.createElement("li");
      empty.className = "pl-empty";
      empty.textContent = t("pl.loading");
      list.appendChild(empty);
    } else if (!lib.items.length) {
      const empty = document.createElement("li");
      empty.className = "pl-empty";
      empty.textContent = t(inPlaylist ? "pl.emptyList" : "pl.emptyAll");
      list.appendChild(empty);
    } else {
      lib.items.forEach((v, i) => list.appendChild(buildRow(v, i, { inPlaylist })));
    }
    els.plCount.textContent = lib.loaded && !lib.off ? tn("pl.count", lib.total) : "";
    els.plMore.hidden = lib.nextOffset === null || lib.off;
    els.plMore.disabled = lib.loadingMore;
    restoreFieldFocus(focused);
    updateQueueButtons();
    notifySize();
  }

  function renderWelcomeRecent() {
    const els = ui();
    if (!els.recentList) return;
    els.recentList.textContent = "";
    if (!lib.recentLoaded) return;
    if (!lib.recent.length) {
      const empty = document.createElement("li");
      empty.className = "pl-empty";
      empty.textContent = t(lib.off ? "pl.off" : "welcome.recentEmpty");
      els.recentList.appendChild(empty);
    } else {
      lib.recent.forEach((v, i) => els.recentList.appendChild(buildRow(v, i, { compact: true })));
    }
    notifySize();
  }

  function updateWelcomeLibrary() {
    const els = ui();
    const on = libAvailable();
    els.recent.hidden = !on;
    els.welcomePlBtn.hidden = !on;
    els.topPlaylistBtn.hidden = !on;
    renderWelcomeRecent();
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
        showBanner("banner.validating", null, false);
      }
      return;
    }
    if (msg.method === "ui/notifications/tool-result") {
      handleToolResult(msg.params);
      return;
    }
    if (msg.method === "ui/notifications/tool-cancelled") {
      showBanner("banner.cancelled", null, false);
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

    savedLang = readLocalLanguage();
    currentLang = resolveLanguage(savedLang, null, navigator.language);
    applyLanguage();

    for (const btn of document.querySelectorAll("[data-lang]")) {
      btn.addEventListener("click", () => setLanguage(btn.getAttribute("data-lang"), true));
    }

    els.exportBtn.addEventListener("click", () => {
      if (state.shareUrl) void openLink(state.shareUrl);
    });
    els.siteBtn.addEventListener("click", () => {
      void openLink("https://drawcast.me");
    });
    els.demoBtn.addEventListener("click", async () => {
      if (!libAvailable()) return;
      els.demoBtn.disabled = true;
      showBanner("banner.demoValidating", null, false);
      try {
        const script = currentLang === "zh-CN" ? SAMPLE_DEMO_SCRIPT_ZH : SAMPLE_DEMO_SCRIPT;
        const resp = await callServerTool("show_drawcast", { script });
        if (resp && resp.error) {
          showBanner("banner.demoFailed", { msg: resp.error.message || t("err.rpc") }, true);
        } else {
          handleToolResult(resp && resp.result);
        }
      } catch (err) {
        showBanner("banner.demoFailed", { msg: errorText(err) }, true);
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
    els.txToggleBtn.addEventListener("click", toggleTranscript);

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

    // Playlist panel
    els.topPlaylistBtn.addEventListener("click", () => (panel.open ? closePlaylist() : openPlaylist()));
    els.welcomePlBtn.addEventListener("click", () => (panel.open ? closePlaylist() : openPlaylist()));
    els.tabTx.addEventListener("click", () => {
      panel.open = false;
      state.transcriptVisible = true;
      updateTranscriptVisibility();
    });
    els.tabPl.addEventListener("click", openPlaylist);
    els.plClose.addEventListener("click", closePlaylist);
    els.plActionsBtn.addEventListener("click", () => {
      lib.actionsOpen = !lib.actionsOpen;
      renderPlaylistPanel();
    });
    els.plSelect.addEventListener("change", () => {
      setSelected(els.plSelect.value || ALL);
      void refreshLibrary();
    });
    els.plPrev.addEventListener("click", playPrevious);
    els.plNext.addEventListener("click", playNext);
    els.plAutoplay.addEventListener("click", () => {
      queue.autoplayUser = !autoplayOn();
      updateQueueButtons();
    });
    els.plLoop.addEventListener("click", () => {
      queue.loop = !queue.loop;
      updateQueueButtons();
    });
    els.plMore.addEventListener("click", () => void loadMore());
    wideQuery.addEventListener("change", updateTranscriptVisibility);

    els.audio.addEventListener("ended", () => {
      if (state.playing && state.soundOn && state.masterAudioReady) {
        state.time = state.duration;
        updateTimeUi();
        setPlaying(false);
        handleEnded();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (isEditableElement(document.activeElement)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.shiftKey && (e.key === "N" || e.key === "n")) {
        e.preventDefault();
        playNext();
        return;
      }
      if (e.shiftKey && (e.key === "P" || e.key === "p")) {
        e.preventDefault();
        playPrevious();
        return;
      }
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
        toggleTranscript();
      } else if (e.key === "/") {
        e.preventDefault();
        if (!state.transcriptVisible || (panel.open && !wideQuery.matches)) {
          state.transcriptVisible = true;
          if (!wideQuery.matches) panel.open = false;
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
    }).then(async ({ result }) => {
      hostCapabilities = (result && result.hostCapabilities) || {};
      applyHostContext(result && result.hostContext);
      if (els.demoBtn) els.demoBtn.hidden = !hostCapabilities.serverTools;
      post({ method: "ui/notifications/initialized", params: {} });
      updateWelcomeLibrary();
      renderPlaylistPanel();
      notifySize();
      if (!libAvailable()) return;
      // The saved language lives with the plugin (localStorage may be unavailable in a sandboxed frame).
      try {
        const resp = await callServerTool("drawcast_prefs_get", {});
        const prefsErr = resp && resp.result && resp.result.isError && resp.result.structuredContent && resp.result.structuredContent.error;
        if (prefsErr && prefsErr.code === "library_off") markLibraryOff();
        const prefs = resp && resp.result && resp.result.structuredContent && resp.result.structuredContent.prefs;
        const serverLang = prefs && (prefs.language === "en" || prefs.language === "zh-CN") ? prefs.language : null;
        if (langChosenThisSession) {
          // The user already picked a language while this was loading; their choice was saved.
        } else if (serverLang) {
          savedLang = serverLang;
          writeLocalLanguage(serverLang);
          if (serverLang !== currentLang) setLanguage(serverLang, false);
        } else if (savedLang) {
          void callServerTool("drawcast_prefs_set", { language: savedLang });
        }
      } catch {}
      void refreshRecent();
    });
  };

  window.__drawcastLiveError = function onLiveScriptError() {
    state.liveScriptFailed = true;
    if (state.drawcastPayload) {
      showBanner("banner.liveFailed", null, true);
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
      hasCanvas: Boolean(ui().stage && ui().stage.querySelector("canvas")),
      audioBlobUrl: state.audioBlobUrl,
      loadedVideoId: state.loadedVideoId,
      libraryOff: lib.off,
      formType: lib.form ? lib.form.type : null,
      lang: currentLang,
      savedLang,
      playlistOpen: panel.open,
      librarySelected: lib.selected,
      libraryItemCount: lib.items.length,
      currentVideoId: queue.currentId,
      queueSource: queue.source,
      queueLength: queue.ids.length,
      autoplay: autoplayOn(),
      loop: queue.loop,
      autoNextPending: Boolean(queue.autoNextTimer)
    }),
    setSpeed,
    seekTo,
    toggleSound,
    setPlaying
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
        <div class="lang-toggle" role="group" data-i18n-aria="lang.group" aria-label="Interface language">
          <button type="button" data-lang="zh-CN" data-i18n-aria="lang.zh" aria-label="Chinese" lang="zh-CN">中</button>
          <button type="button" data-lang="en" data-i18n-aria="lang.en" aria-label="English" lang="en">EN</button>
        </div>
        <button id="dc-top-pl-btn" class="btn" type="button" aria-pressed="false" data-i18n-title="top.playlistTip" title="Show or hide the playlist" hidden>☰ <span data-i18n="top.playlist">Playlist</span></button>
        <button id="dc-export-btn" class="btn btn-primary" type="button" data-i18n="top.export" hidden>Open on drawcast.me / Export MP4</button>
      </div>
    </div>

    <div id="dc-banner" class="banner" role="status" hidden></div>

    <section id="dc-welcome" class="welcome">
      <div class="welcome-head">
        <h1 data-i18n="welcome.title">Drawcast Animated Whiteboard</h1>
        <span class="pill" data-i18n="welcome.status">Idle · No script loaded</span>
        <div class="lang-toggle" role="group" data-i18n-aria="lang.group" aria-label="Interface language">
          <button type="button" data-lang="zh-CN" data-i18n-aria="lang.zh" aria-label="Chinese" lang="zh-CN">中</button>
          <button type="button" data-lang="en" data-i18n-aria="lang.en" aria-label="English" lang="en">EN</button>
        </div>
      </div>
      <p data-i18n="welcome.intro">Ask Antigravity to explain any concept, flow, architecture, or timeline as a hand-drawn animated whiteboard.</p>
      <ol class="welcome-steps">
        <li data-i18n-rich="welcome.step1">Assistant calls read_drawcast_guide to pick a layout pattern.</li>
        <li data-i18n-rich="welcome.step2">Assistant calls show_drawcast with a validated Drawcast v1 script.</li>
        <li data-i18n-rich="welcome.step3">Click any step, sentence, or at keyword cue to jump directly; export MP4 anytime.</li>
      </ol>
      <div class="welcome-actions">
        <button id="dc-demo-btn" class="btn btn-primary" type="button" data-i18n="welcome.demo" hidden>Play Sample Demo</button>
        <button id="dc-welcome-pl-btn" class="btn" type="button" data-i18n="welcome.openPlaylist" hidden>Open playlist</button>
        <button id="dc-site-btn" class="btn" type="button" data-i18n="welcome.site">Open drawcast.me</button>
      </div>
      <div id="dc-recent" class="welcome-recent" hidden>
        <h2 data-i18n="welcome.recent">Recent videos</h2>
        <ul id="dc-recent-list" class="pl-list"></ul>
      </div>
    </section>

    <div id="dc-workspace" class="workspace">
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
              <input id="dc-seek" class="dc-seek" type="range" min="0" max="1000" value="0" data-i18n-aria="ctrl.position" aria-label="Position">
              <span id="dc-time" class="dc-time">0:00 / 0:00</span>
              <button id="dc-speed-btn" class="ctrl-btn speed-btn" type="button" data-i18n-aria="ctrl.speed" aria-label="Playback speed">1×</button>
              <button id="dc-sound-btn" class="ctrl-btn" type="button" aria-label="Turn sound on">🔇</button>
              <button id="dc-tx-toggle" class="ctrl-btn active" type="button" data-i18n="ctrl.transcript" data-i18n-title="ctrl.transcriptTip" title="Show or hide the transcript (T)">Transcript</button>
            </div>
          </div>

          <div id="dc-rail-tabs" class="rail-tabs" role="tablist" hidden>
            <button id="dc-tab-tx" class="rail-tab active" type="button" role="tab" aria-selected="true" data-i18n="ctrl.transcript">Transcript</button>
            <button id="dc-tab-pl" class="rail-tab" type="button" role="tab" aria-selected="false" data-i18n="top.playlist">Playlist</button>
          </div>

          <aside id="dc-tx-panel" class="tx-panel" data-i18n-aria="tx.panel" aria-label="Interactive transcript and steps">
            <div class="tx-head">
              <div class="tx-head-left">
                <span data-i18n="tx.heading">Transcript &amp; Steps</span>
                <span id="dc-tx-count" class="pill">0 steps</span>
              </div>
              <button id="dc-follow-btn" class="tx-follow-btn" type="button" data-i18n="tx.follow" hidden>Back to current</button>
            </div>
            <div class="tx-search-row">
              <input id="dc-search-input" class="tx-search" type="search" data-i18n-placeholder="tx.search" data-i18n-aria="tx.searchLabel" placeholder="Filter captions or at cues (/)…">
              <button id="dc-search-clear" class="btn" type="button" data-i18n="tx.clear" hidden>Clear</button>
            </div>
            <div id="dc-tx-list" class="tx-list"></div>
            <div class="shortcut-hint">
              <span data-i18n="keys.play">Space/K Play</span>
              <span data-i18n="keys.seek">←/→ ±5s</span>
              <span data-i18n="keys.step">↑/↓ Step</span>
              <span data-i18n="keys.speed">[/] Speed</span>
              <span data-i18n="keys.sound">M Sound</span>
              <span data-i18n="keys.transcript">T Transcript</span>
              <span data-i18n="keys.video">Shift+N/P Next/previous video</span>
            </div>
          </aside>
        </div>
      </div>

      <aside id="dc-pl-panel" class="pl-panel" data-i18n-aria="pl.panel" aria-label="Playlist" hidden>
        <div class="pl-head">
          <select id="dc-pl-select" class="pl-select" data-i18n-aria="pl.choose" aria-label="Choose a playlist"></select>
          <button id="dc-pl-actions-btn" class="icon-btn" type="button" aria-expanded="false" data-i18n-aria="pl.actions" data-i18n-title="pl.actions" aria-label="Playlist actions" title="Playlist actions">⋯</button>
          <button id="dc-pl-close" class="icon-btn" type="button" data-i18n-aria="pl.close" data-i18n-title="pl.close" aria-label="Close the playlist" title="Close the playlist">×</button>
        </div>
        <div id="dc-pl-actions" class="pl-actions" hidden></div>
        <div id="dc-pl-form" class="pl-form" hidden></div>
        <div class="pl-bar">
          <button id="dc-pl-prev" class="chip" type="button" data-i18n-title="pl.prevTip" title="Previous video (Shift+P)" disabled>‹ <span data-i18n="pl.prev">Previous</span></button>
          <button id="dc-pl-next" class="chip" type="button" data-i18n-title="pl.nextTip" title="Next video (Shift+N)" disabled><span data-i18n="pl.next">Next</span> ›</button>
          <span class="pl-bar-spacer"></span>
          <button id="dc-pl-autoplay" class="chip" type="button" aria-pressed="false" data-i18n="pl.autoplay" data-i18n-title="pl.autoplayTip" title="Start the next video when this one ends">Autoplay</button>
          <button id="dc-pl-loop" class="chip" type="button" aria-pressed="false" data-i18n="pl.loop" data-i18n-title="pl.loopTip" title="Go back to the first video after the last one">Loop</button>
        </div>
        <div id="dc-pl-notice" class="pl-notice" role="status" hidden></div>
        <ul id="dc-pl-list" class="pl-list"></ul>
        <div class="pl-foot">
          <span id="dc-pl-count"></span>
          <button id="dc-pl-more" class="chip" type="button" data-i18n="pl.loadMore" hidden>Load more</button>
        </div>
      </aside>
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
