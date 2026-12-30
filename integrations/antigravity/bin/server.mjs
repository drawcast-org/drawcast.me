#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP server for the Drawcast Antigravity plugin.
 * - Proxies `read_drawcast_guide` and `show_drawcast` to `https://drawcast.me/mcp`
 * - Declares Antigravity `aux_pane` entrypoint with all-optional `show_drawcast` schema and `speed` passthrough
 * - Computes self-contained `https://drawcast.me/export#<gzip+base64url>` MP4 export links
 * - Exposes two App-only (`visibility: ["app"]`) tools (`drawcast_voice_status`, `drawcast_voice_step`)
 *   for optional standard OpenAI-compatible local TTS (such as `Breeze-TTS-2.cpp` `breeze-server`)
 * - Serves `ui://drawcast/player.html` with pitch-preserving speed, interactive transcript navigation,
 *   an English / Chinese interface and a playlist panel
 * - Saves every successfully validated script to a local library (`bin/library.mjs`) and exposes App-only
 *   library, playlist, pack and preference tools to the player
 */

import { createInterface } from "node:readline";
import { gzipSync, gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlayerHtml } from "./player-ui.mjs";
import { getVoiceStatus, synthesizeVoiceStep } from "./voice-proxy.mjs";
import {
  getLibrary,
  isLibraryDisabled,
  LibraryError,
  MAX_NAME_LENGTH,
  MAX_PACK_BYTES,
  MAX_TITLE_LENGTH,
  SUPPORTED_LANGUAGES,
} from "./library.mjs";

export const PLAYER_URI = "ui://drawcast/player.html";
export const DEFAULT_UPSTREAM_URL = "https://drawcast.me/mcp";
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const UPSTREAM_TIMEOUT_MS = 20_000;
const MAX_SHARE_URL_LEN = 1_850_000;
const PLAYER_CACHE_TTL_MS = 10 * 60_000;
// MCP App hosts cap a single app <-> server message at roughly 1 MiB; stay well under it.
const APP_RPC_BUDGET_BYTES = 900_000;
const ID_SCHEMA = { type: "string", pattern: "^[a-f0-9]{8,64}$" };
const ID_LIST_SCHEMA = { type: "array", items: ID_SCHEMA, maxItems: 1000 };

/**
 * App-only tool definition. `hints` sets the MCP annotations per tool: read-only tools say so, and
 * tools that delete, overwrite or reorder the user's data are marked destructive.
 */
function appTool(name, title, description, properties = {}, required = [], hints = {}) {
  const readOnly = Boolean(hints.readOnly);
  return {
    name,
    title,
    description: `App-only tool: ${description}`,
    inputSchema: {
      type: "object",
      properties,
      ...(required.length ? { required } : {}),
      additionalProperties: false,
    },
    annotations: {
      title,
      readOnlyHint: readOnly,
      ...(readOnly ? {} : { destructiveHint: Boolean(hints.destructive), idempotentHint: Boolean(hints.idempotent) }),
      openWorldHint: Boolean(hints.openWorld),
    },
    _meta: { ui: { visibility: ["app"] } },
  };
}

export const LIBRARY_TOOLS = [
  appTool(
    "drawcast_library_list",
    "List saved Drawcast videos",
    "lists video metadata (never scripts) from the local library, newest first or in playlist order, plus all playlists and preferences. Pages with offset/limit.",
    {
      playlistId: { ...ID_SCHEMA, description: "Playlist to list; omit for all videos." },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: 200 },
    },
    [],
    { readOnly: true },
  ),
  appTool(
    "drawcast_library_get",
    "Get a saved Drawcast video",
    "returns one saved video with its script, and its narration clips and validated payload when they fit in one message.",
    { id: ID_SCHEMA },
    ["id"],
    { readOnly: true },
  ),
  appTool(
    "drawcast_library_replay",
    "Replay a saved Drawcast video",
    "validates a saved video's script again with drawcast.me using its stored narration and speed, refreshes its stored payload, and returns the same result as show_drawcast.",
    { id: ID_SCHEMA },
    ["id"],
    { idempotent: true, openWorld: true },
  ),
  appTool(
    "drawcast_library_rename",
    "Rename a saved Drawcast video",
    "sets a video's display title; an empty title restores the script title.",
    { id: ID_SCHEMA, title: { type: "string", maxLength: 1000 } },
    ["id", "title"],
    { destructive: true, idempotent: true },
  ),
  appTool(
    "drawcast_library_delete",
    "Delete a saved Drawcast video",
    "deletes a video from the library and from every playlist.",
    { id: ID_SCHEMA },
    ["id"],
    { destructive: true, idempotent: true },
  ),
  appTool(
    "drawcast_playlist_create",
    "Create a Drawcast playlist",
    "creates a playlist, optionally with videos.",
    { name: { type: "string", minLength: 1, maxLength: 1000 }, videoIds: ID_LIST_SCHEMA },
    ["name"],
  ),
  appTool(
    "drawcast_playlist_rename",
    "Rename a Drawcast playlist",
    "renames a playlist.",
    { playlistId: ID_SCHEMA, name: { type: "string", minLength: 1, maxLength: 1000 } },
    ["playlistId", "name"],
    { destructive: true, idempotent: true },
  ),
  appTool(
    "drawcast_playlist_delete",
    "Delete a Drawcast playlist",
    "deletes a playlist; its videos stay in the library.",
    { playlistId: ID_SCHEMA },
    ["playlistId"],
    { destructive: true, idempotent: true },
  ),
  appTool(
    "drawcast_playlist_add",
    "Add videos to a Drawcast playlist",
    "adds videos to a playlist (at the end, or at index); videos already in it are skipped.",
    { playlistId: ID_SCHEMA, videoIds: ID_LIST_SCHEMA, index: { type: "integer", minimum: 0 } },
    ["playlistId", "videoIds"],
    { idempotent: true },
  ),
  appTool(
    "drawcast_playlist_remove",
    "Remove videos from a Drawcast playlist",
    "removes videos from a playlist without deleting them from the library.",
    { playlistId: ID_SCHEMA, videoIds: ID_LIST_SCHEMA },
    ["playlistId", "videoIds"],
    { destructive: true, idempotent: true },
  ),
  appTool(
    "drawcast_playlist_reorder",
    "Reorder a Drawcast playlist",
    "sets the order of a playlist; itemIds must contain exactly its current videos.",
    { playlistId: ID_SCHEMA, itemIds: ID_LIST_SCHEMA },
    ["playlistId", "itemIds"],
    { destructive: true, idempotent: true },
  ),
  appTool(
    "drawcast_pack_export",
    "Export a Drawcast pack",
    "exports a playlist, a selection of videos, or the whole library as one pack JSON file under <library>/packs/ (it writes a new file and changes nothing else) and returns its path, plus the pack itself when it fits in one message.",
    { playlistId: ID_SCHEMA, videoIds: ID_LIST_SCHEMA, name: { type: "string", maxLength: 1000 } },
  ),
  appTool(
    "drawcast_pack_import",
    "Import a Drawcast pack",
    "imports a pack (object or JSON text), skipping videos already in the library, and files them into the playlist named after the pack (an existing playlist of that name is reused).",
    { pack: { anyOf: [{ type: "object" }, { type: "string" }] }, intoPlaylist: { type: "boolean" } },
    ["pack"],
    { destructive: true },
  ),
  appTool(
    "drawcast_prefs_get",
    "Get Drawcast player preferences",
    "returns saved player preferences such as the interface language.",
    {},
    [],
    { readOnly: true },
  ),
  appTool(
    "drawcast_prefs_set",
    "Set Drawcast player preferences",
    "saves player preferences; language is en, zh-CN, or null to follow the host.",
    { language: { anyOf: [{ type: "string", enum: SUPPORTED_LANGUAGES }, { type: "null" }] } },
    [],
    { idempotent: true },
  ),
];

const GUIDE_TOPICS = [
  "practice", "script", "pie", "plots", "math", "elements", "actions", "layout",
  "structures", "timeline", "illustration", "flow", "comparison", "chart",
  "relationship", "evolving-scene", "before-after", "cross-section", "derivation", "full",
];

export const TOOLS = [
  {
    name: "read_drawcast_guide",
    title: "Read the Drawcast guide",
    description:
      "How to write a Drawcast whiteboard script. Call it with no topics before writing the first script in a conversation, and with topics for more detail.",
    inputSchema: {
      type: "object",
      properties: {
        topics: {
          description:
            "Guide topics. Leave out for the quick start. Use structures to browse worked diagram patterns or timeline for chronological layouts.",
          anyOf: [
            { type: "array", items: { type: "string", enum: GUIDE_TOPICS } },
            { type: "string" },
          ],
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: "Read the Drawcast guide",
      readOnlyHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "show_drawcast",
    title: "Show a whiteboard animation",
    description:
      "Validate and play a Drawcast v1 script as an animated hand-drawn whiteboard inline or in the Drawcast side pane, with speed control, interactive transcript navigation, optional OpenAI-compatible local TTS, and an exportable drawcast.me MP4 link. All arguments are optional; calling with {} opens the idle welcome pane.",
    inputSchema: {
      type: "object",
      properties: {
        script: {
          description:
            "Optional Drawcast v1 script object or JSON string: {\"drawcast\": 1, \"title\": \"...\", \"steps\": [{\"say\": \"...\", \"do\": [...]}]}. Omit to open the welcome view.",
          anyOf: [
            {
              type: "object",
              properties: {
                drawcast: { type: "number", const: 1 },
                title: { type: "string", description: "Short topic heading shown on the board and exported video." },
                steps: { type: "array", items: { type: "object", additionalProperties: true } },
              },
              additionalProperties: true,
            },
            { type: "string" },
          ],
        },
        title: {
          type: "string",
          description: "Optional heading applied to script.title when script omits a title.",
        },
        narration: {
          type: "array",
          description: "Optional recorded narration clips: [{\"step\": 1, \"audio\": \"https://...\"}].",
          items: {
            type: "object",
            properties: {
              step: { type: "number" },
              audio: { type: "string" },
            },
            required: ["step", "audio"],
            additionalProperties: true,
          },
        },
        speed: {
          type: "number",
          minimum: 0.25,
          maximum: 4,
          description: "Optional initial playback speed (0.25 to 4, default 1).",
        },
        playlist: {
          type: "string",
          maxLength: MAX_NAME_LENGTH,
          description:
            "Optional playlist name. Every played script is saved to the user's local Drawcast library; with playlist it is also added to that playlist (created if needed). Use one name for every video of a series the user asked for.",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: "Show a whiteboard animation",
      readOnlyHint: true,
      openWorldHint: true,
    },
    _meta: {
      ui: { resourceUri: PLAYER_URI },
      "ui/resourceUri": PLAYER_URI,
      "com.google.antigravity/ui": {
        entrypoints: [{ type: "aux_pane", title: "Drawcast" }],
      },
    },
  },
  {
    name: "drawcast_voice_status",
    title: "Check local Drawcast TTS status",
    description:
      "App-only tool: probes the optional OpenAI-compatible TTS endpoint configured via DRAWCAST_TTS_URL, or honestly reports browser speech synthesis fallback.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      title: "Check local Drawcast TTS status",
      readOnlyHint: true,
      openWorldHint: false,
    },
    _meta: {
      ui: { visibility: ["app"] },
    },
  },
  {
    name: "drawcast_voice_step",
    title: "Synthesize Drawcast step audio",
    description:
      "App-only tool: synthesizes a single step's narration text via DRAWCAST_TTS_URL into a base64 16-bit PCM WAV clip (<1 MiB), auto-splitting long sentences and stitching PCM cleanly.",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          minLength: 1,
          description: "Spoken text for this step.",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
    annotations: {
      title: "Synthesize Drawcast step audio",
      readOnlyHint: true,
      openWorldHint: false,
    },
    _meta: {
      ui: { visibility: ["app"] },
    },
  },
  ...LIBRARY_TOOLS,
];

export const PLAYER_RESOURCE_META = {
  ui: {
    csp: {
      connectDomains: ["https://drawcast.me"],
      resourceDomains: ["https://drawcast.me"],
    },
    prefersBorder: false,
  },
};

export const RESOURCES = [
  {
    uri: PLAYER_URI,
    name: "drawcast-player",
    title: "Drawcast player",
    mimeType: "text/html;profile=mcp-app",
    _meta: PLAYER_RESOURCE_META,
  },
];

/**
 * Encodes a validated drawcast payload (`{ script, images, math, output, voice? }`)
 * into a self-contained `https://drawcast.me/export#<gzip+base64url>` URL.
 */
export function encodeShareUrl(drawcastPayload, baseExportUrl = "https://drawcast.me/export") {
  if (!drawcastPayload || typeof drawcastPayload !== "object") return null;
  if (!Array.isArray(drawcastPayload.script?.steps) || !drawcastPayload.output) return null;
  const compressed = gzipSync(Buffer.from(JSON.stringify(drawcastPayload), "utf8"));
  const hash = compressed.toString("base64url");
  const full = `${baseExportUrl}#${hash}`;
  return full.length <= MAX_SHARE_URL_LEN ? full : null;
}

/**
 * Decodes a `https://drawcast.me/export#<gzip+base64url>` URL back into the payload object.
 */
export function decodeShareUrl(shareUrl) {
  const idx = shareUrl.indexOf("#");
  if (idx < 0) throw new Error("Share URL is missing #hash payload.");
  const hash = shareUrl.slice(idx + 1);
  if (!hash) throw new Error("Share URL hash is empty.");
  const inflated = gunzipSync(Buffer.from(hash, "base64url"));
  const parsed = JSON.parse(inflated.toString("utf8"));
  if (!Array.isArray(parsed?.script?.steps) || !parsed?.output) {
    throw new Error("Decoded payload does not contain a valid Drawcast script and output.");
  }
  return parsed;
}

/**
 * Parses an MCP Streamable HTTP response that may be either `text/event-stream` or `application/json`.
 */
export function parseUpstreamMcpBody(text, contentType = "") {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) throw new Error("Upstream returned an empty response body.");

  const looksSse =
    contentType.toLowerCase().includes("text/event-stream") ||
    trimmed.startsWith("event:") ||
    trimmed.startsWith("data:");

  if (!looksSse) {
    return JSON.parse(trimmed);
  }

  const messages = [];
  let dataLines = [];
  const flush = () => {
    if (!dataLines.length) return;
    const raw = dataLines.join("\n").trim();
    dataLines = [];
    if (!raw || raw === "[DONE]") return;
    try {
      messages.push(JSON.parse(raw));
    } catch {
      // Ignore non-JSON SSE comments/keepalives
    }
  };

  for (const line of trimmed.split(/\r?\n/)) {
    if (line === "") {
      flush();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  flush();

  const match = [...messages].reverse().find((m) => m && typeof m === "object" && ("result" in m || "error" in m));
  if (!match) throw new Error("Upstream SSE response contained no JSON-RPC result or error.");
  return match;
}

let upstreamRpcSeq = 1;

export async function callUpstreamMcp(method, params, options = {}) {
  const endpoint = options.endpoint ?? process.env.DRAWCAST_MCP_URL ?? DEFAULT_UPSTREAM_URL;
  const timeoutMs = options.timeoutMs ?? UPSTREAM_TIMEOUT_MS;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  const res = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: upstreamRpcSeq++,
      method,
      params,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(`Upstream HTTP ${res.status}: ${bodyText.slice(0, 300)}`);
  }

  const parsed = parseUpstreamMcpBody(bodyText, res.headers.get("content-type") ?? "");
  if (parsed.error) {
    const code = parsed.error.code !== undefined ? ` (${parsed.error.code})` : "";
    throw new Error(`Upstream JSON-RPC error${code}: ${parsed.error.message ?? "Unknown error"}`);
  }
  return parsed.result;
}

let cachedPlayerHtml = null;
let cachedPlayerAt = 0;

export async function getPlayerHtml(options = {}) {
  const now = Date.now();
  if (!options.bypassCache && cachedPlayerHtml && now - cachedPlayerAt < PLAYER_CACHE_TTL_MS) {
    return cachedPlayerHtml;
  }
  let upstreamHtml = "";
  try {
    const res = await callUpstreamMcp("resources/read", { uri: PLAYER_URI }, { ...options, timeoutMs: 8_000 });
    const first = Array.isArray(res?.contents) ? res.contents[0] : null;
    if (typeof first?.text === "string" && first.text.trim()) {
      upstreamHtml = first.text;
    }
  } catch (err) {
    process.stderr.write(`[drawcast] Could not refresh upstream player HTML (using default assets): ${err.message}\n`);
  }
  const built = buildPlayerHtml(upstreamHtml);
  if (!options.bypassCache) {
    cachedPlayerHtml = built;
    cachedPlayerAt = now;
  }
  return built;
}

function makeErrorResult(message) {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

/**
 * The library for this call, or null when saving is turned off (`DRAWCAST_LIBRARY=off`).
 * Tests pass `options.library`; `options.libraryOff` overrides the environment.
 */
function libraryFor(options) {
  if (options.library) return options.library;
  const off = options.libraryOff ?? isLibraryDisabled();
  return off ? null : getLibrary(options.libraryDir);
}

function libraryErrorResult(err) {
  const code = err instanceof LibraryError ? err.code : "internal";
  const message = err?.message ?? String(err);
  if (!(err instanceof LibraryError)) process.stderr.write(`[drawcast] Library error: ${err?.stack ?? message}\n`);
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { error: { code, message } },
  };
}

function fitsBudget(value, budget = APP_RPC_BUDGET_BYTES) {
  return Buffer.byteLength(JSON.stringify(value), "utf8") <= budget;
}

function optionalString(raw, field, maxLen) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string" || raw.length > maxLen) {
    throw new LibraryError("invalid", `${field} must be a string of at most ${maxLen} characters.`);
  }
  return raw;
}

function plural(n, one, other) {
  return `${n} ${n === 1 ? one : other}`;
}

async function handleLibraryTool(name, args, options) {
  const lib = libraryFor(options);
  if (!lib) {
    throw new LibraryError("library_off", "The Drawcast library is turned off (DRAWCAST_LIBRARY=off).");
  }
  const textResult = (text, structuredContent) => ({ content: [{ type: "text", text }], structuredContent });
  switch (name) {
    case "drawcast_library_list": {
      const res = lib.listVideos({
        playlistId: optionalString(args.playlistId, "playlistId", 64),
        offset: args.offset,
        limit: args.limit,
      });
      return textResult(`${plural(res.total, "video", "videos")}; returned ${res.items.length} from offset ${res.offset}.`, res);
    }
    case "drawcast_library_get": {
      const res = lib.getVideo(args.id);
      // Script first; narration and payload only when the reply still fits in one app message.
      const out = { video: res.video, script: res.script, narration: null, narrationOmitted: false, payload: null, shareUrl: null };
      if (!fitsBudget(out)) throw new LibraryError("too_large", "This video is too large to send to the player.");
      if (res.narration) {
        if (fitsBudget({ ...out, narration: res.narration })) out.narration = res.narration;
        else out.narrationOmitted = true;
      }
      if (res.payload && fitsBudget({ ...out, payload: res.payload })) {
        out.payload = res.payload;
        const shareUrl = encodeShareUrl(res.payload);
        if (shareUrl && fitsBudget({ ...out, shareUrl })) out.shareUrl = shareUrl;
      }
      return textResult(`Video ${res.video.id} (${plural(res.video.stepCount, "step", "steps")}).`, out);
    }
    case "drawcast_library_replay": {
      const res = lib.getVideo(args.id);
      return validateAndPlay(
        res.script,
        { speed: res.video.speed, keepStoredSpeed: true, narration: res.narration, playlist: null },
        options,
      );
    }
    case "drawcast_library_rename": {
      const title = optionalString(args.title, "title", 1000) ?? "";
      const video = lib.renameVideo(args.id, title.slice(0, MAX_TITLE_LENGTH * 2));
      return textResult(`Renamed video ${video.id}.`, { video });
    }
    case "drawcast_library_delete":
      return textResult(`Deleted video ${args.id}.`, lib.deleteVideo(args.id));
    case "drawcast_playlist_create": {
      const playlist = lib.createPlaylist(optionalString(args.name, "name", 1000) ?? "", args.videoIds ?? []);
      return textResult(`Created playlist ${playlist.id}.`, { playlist });
    }
    case "drawcast_playlist_rename": {
      const playlist = lib.renamePlaylist(args.playlistId, optionalString(args.name, "name", 1000) ?? "");
      return textResult(`Renamed playlist ${playlist.id}.`, { playlist });
    }
    case "drawcast_playlist_delete":
      return textResult(`Deleted playlist ${args.playlistId}.`, lib.deletePlaylist(args.playlistId));
    case "drawcast_playlist_add": {
      const index = Number.isInteger(args.index) ? args.index : null;
      const res = lib.addToPlaylist(args.playlistId, args.videoIds, index);
      return textResult(`Added ${res.added.length}, skipped ${res.skipped.length}.`, res);
    }
    case "drawcast_playlist_remove": {
      const res = lib.removeFromPlaylist(args.playlistId, args.videoIds);
      return textResult(`Removed ${res.removed}.`, res);
    }
    case "drawcast_playlist_reorder":
      return textResult("Reordered playlist.", lib.reorderPlaylist(args.playlistId, args.itemIds));
    case "drawcast_pack_export": {
      const res = lib.exportPack({
        playlistId: optionalString(args.playlistId, "playlistId", 64),
        videoIds: Array.isArray(args.videoIds) ? args.videoIds : null,
        name: optionalString(args.name, "name", 1000),
      });
      const out = { path: res.path, fileName: res.fileName, count: res.count, bytes: res.bytes, pack: null };
      if (fitsBudget({ ...out, pack: res.pack })) out.pack = res.pack;
      return textResult(`Exported ${plural(res.count, "video", "videos")} to ${res.path}.`, out);
    }
    case "drawcast_pack_import": {
      if (typeof args.pack === "string" && Buffer.byteLength(args.pack, "utf8") > MAX_PACK_BYTES) {
        throw new LibraryError("too_large", `Packs can be at most ${MAX_PACK_BYTES} bytes.`);
      }
      const res = lib.importPack(args.pack, { intoPlaylist: args.intoPlaylist !== false });
      const parts = [`Imported ${plural(res.added, "video", "videos")}`, `${res.skipped} already in the library`];
      if (res.invalid) parts.push(`${res.invalid} invalid`);
      if (res.failed) parts.push(`${res.failed} could not be saved`);
      if (res.playlist) {
        parts.push(`${res.playlistAdded} added to ${res.playlist.reused ? "the existing" : "the new"} playlist "${res.playlist.name}"`);
      }
      if (res.playlistError) parts.push(`the playlist could not be updated (${res.playlistError})`);
      return textResult(`${parts.join("; ")}.`, res);
    }
    case "drawcast_prefs_get":
      return textResult("Preferences.", { prefs: lib.getPrefs() });
    case "drawcast_prefs_set": {
      const patch = {};
      if ("language" in args) patch.language = args.language;
      return textResult("Saved preferences.", { prefs: lib.setPrefs(patch) });
    }
    default:
      return null;
  }
}

const LIBRARY_TOOL_NAMES = new Set(LIBRARY_TOOLS.map((t) => t.name));

function normalizeSpeed(raw) {
  if (raw === undefined || raw === null) return 1;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0.25 || raw > 4) {
    throw new Error("speed must be a finite number between 0.25 and 4.");
  }
  return raw;
}

/**
 * Validates a script with drawcast.me, saves it to the library (never blocking playback) and builds the
 * play result. `speed` / `narration` that are undefined keep the stored values of a saved video.
 */
async function validateAndPlay(scriptObj, { speed, keepStoredSpeed = false, narration, playlist }, options) {
  const upstreamArgs = { script: scriptObj };
  if (narration !== undefined && narration !== null) upstreamArgs.narration = narration;

  let upstream;
  try {
    upstream = await callUpstreamMcp("tools/call", { name: "show_drawcast", arguments: upstreamArgs }, options);
  } catch (err) {
    return makeErrorResult(`Failed to reach https://drawcast.me/mcp: ${err.message}`);
  }

  if (upstream?.isError) {
    return {
      isError: true,
      content: Array.isArray(upstream.content)
        ? upstream.content
        : [{ type: "text", text: "drawcast.me rejected the script." }],
    };
  }

  const drawcastPayload = upstream?._meta?.drawcast ?? upstream?.structuredContent?.drawcast ?? null;
  if (!drawcastPayload) {
    return makeErrorResult("drawcast.me succeeded without returning a playable drawcast payload.");
  }

  // Save to the local library. This must never break playback: failures are only logged.
  let library = null;
  const lib = (() => {
    try {
      return libraryFor(options);
    } catch (err) {
      process.stderr.write(`[drawcast] Could not open the local library: ${err?.message ?? err}\n`);
      return null;
    }
  })();
  if (lib) {
    try {
      let playlistName = null;
      if (typeof playlist === "string" && playlist.trim()) {
        playlistName = playlist.trim().slice(0, MAX_NAME_LENGTH);
      }
      const record = {
        script: scriptObj,
        payload: drawcastPayload,
        speed: keepStoredSpeed ? undefined : speed,
        narration: Array.isArray(narration) ? narration : undefined,
        playlist: playlistName,
      };
      let saved;
      try {
        saved = lib.saveVideo(record);
      } catch (err) {
        // A playlist that cannot be used (bad name, too many playlists) must not stop the video being saved.
        if (!playlistName || !(err instanceof LibraryError) || !["name_required", "limit"].includes(err.code)) throw err;
        process.stderr.write(`[drawcast] Saved without the playlist: ${err.message}\n`);
        saved = lib.saveVideo({ ...record, playlist: null });
      }
      library = {
        id: saved.video.id,
        created: saved.created,
        playlistId: saved.playlist?.id ?? null,
        playlistName: saved.playlist?.name ?? null,
        pruned: saved.pruned?.length ?? 0,
      };
    } catch (err) {
      process.stderr.write(`[drawcast] Could not save the video to the local library: ${err?.message ?? err}\n`);
    }
  }

  const shareUrl = encodeShareUrl(drawcastPayload);
  const stepCount = Array.isArray(drawcastPayload.script?.steps) ? drawcastPayload.script.steps.length : 0;
  const title = drawcastPayload.script?.title ?? "";
  const baseText =
    (Array.isArray(upstream?.content) && upstream.content.find((c) => c?.type === "text")?.text) ||
    `Playing the whiteboard (${plural(stepCount, "step", "steps")}).`;
  let summaryText = shareUrl ? `${baseText}\nExport MP4 / open on drawcast.me: ${shareUrl}` : baseText;
  if (library) {
    summaryText += library.playlistName
      ? `\nSaved to the user's local Drawcast library in the playlist "${library.playlistName}".`
      : "\nSaved to the user's local Drawcast library.";
  }

  return {
    content: [{ type: "text", text: summaryText }],
    structuredContent: {
      mode: "play",
      title,
      stepCount,
      speed,
      shareUrl,
      library,
      drawcast: drawcastPayload,
    },
    _meta: {
      mode: "play",
      speed,
      shareUrl,
      library,
      drawcast: drawcastPayload,
    },
  };
}

export async function handleToolCall(name, args = {}, options = {}) {
  const safeArgs = args && typeof args === "object" && !Array.isArray(args) ? args : {};

  if (name === "read_drawcast_guide") {
    const forwardArgs = {};
    if (safeArgs.topics !== undefined) forwardArgs.topics = safeArgs.topics;
    try {
      const upstream = await callUpstreamMcp("tools/call", { name: "read_drawcast_guide", arguments: forwardArgs }, options);
      return {
        content: Array.isArray(upstream?.content)
          ? upstream.content
          : [{ type: "text", text: String(upstream ?? "") }],
        ...(upstream?.isError ? { isError: true } : {}),
      };
    } catch (err) {
      return makeErrorResult(`Failed to fetch Drawcast guide from drawcast.me: ${err.message}`);
    }
  }

  if (name === "drawcast_voice_status") {
    const status = await getVoiceStatus(options);
    return {
      content: [{ type: "text", text: `Voice engine: ${status.label} (${status.engine}) — ${status.details}` }],
      structuredContent: status,
    };
  }

  if (name === "drawcast_voice_step") {
    const text = typeof safeArgs.text === "string" ? safeArgs.text.trim() : "";
    if (!text) return makeErrorResult("text must be a non-empty string.");
    const result = await synthesizeVoiceStep(text, options);
    return {
      content: [
        {
          type: "text",
          text: result.ok
            ? `Synthesized ${result.durationSec}s audio via ${result.label} (${result.byteLength} bytes${result.cached ? ", cached" : ""}).`
            : `Voice fallback (${result.engine}): ${result.error}`,
        },
      ],
      structuredContent: result,
    };
  }

  if (LIBRARY_TOOL_NAMES.has(name)) {
    try {
      return await handleLibraryTool(name, safeArgs, options);
    } catch (err) {
      return libraryErrorResult(err);
    }
  }

  if (name === "show_drawcast") {
    let speed = 1;
    try {
      speed = normalizeSpeed(safeArgs.speed);
    } catch (err) {
      return makeErrorResult(err.message);
    }

    const hasScript =
      safeArgs.script !== undefined &&
      safeArgs.script !== null &&
      !(typeof safeArgs.script === "string" && safeArgs.script.trim() === "");

    if (!hasScript) {
      const payload = {
        mode: "welcome",
        drawcast: null,
        shareUrl: null,
        speed,
      };
      return {
        content: [
          {
            type: "text",
            text: "Drawcast whiteboard pane is open and idle (no script loaded yet). Call read_drawcast_guide first, then show_drawcast with a valid Drawcast v1 script, or click 'Play Sample Demo' in the pane.",
          },
        ],
        structuredContent: payload,
        _meta: payload,
      };
    }

    let scriptObj;
    if (typeof safeArgs.script === "string") {
      try {
        scriptObj = JSON.parse(safeArgs.script);
      } catch (err) {
        return makeErrorResult(`Invalid script JSON: ${err.message}`);
      }
      if (!scriptObj || typeof scriptObj !== "object" || Array.isArray(scriptObj)) {
        return makeErrorResult("script must be a Drawcast JSON object.");
      }
    } else if (typeof safeArgs.script === "object" && !Array.isArray(safeArgs.script)) {
      scriptObj = { ...safeArgs.script };
    } else {
      return makeErrorResult("script must be a Drawcast JSON object or JSON string.");
    }

    if (typeof safeArgs.title === "string" && safeArgs.title.trim() && !scriptObj.title) {
      scriptObj.title = safeArgs.title.trim();
    }

    return validateAndPlay(
      scriptObj,
      {
        speed,
        // Without an explicit speed, a script shown again keeps the speed stored with it.
        keepStoredSpeed: safeArgs.speed === undefined || safeArgs.speed === null,
        narration: safeArgs.narration,
        playlist: safeArgs.playlist,
      },
      options,
    );
  }

  return makeErrorResult(`Unknown tool: ${name}`);
}

export async function handleRpcMessage(msg, options = {}) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request." },
    };
  }

  const isNotification = msg.id === undefined;
  if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
    return null;
  }
  if (isNotification) return null;

  try {
    switch (msg.method) {
      case "initialize": {
        const clientVersion =
          typeof msg.params?.protocolVersion === "string" && msg.params.protocolVersion
            ? msg.params.protocolVersion
            : DEFAULT_PROTOCOL_VERSION;
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            protocolVersion: clientVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { listChanged: false },
            },
            serverInfo: {
              name: "drawcast",
              title: "Drawcast",
              version: "0.2.0",
            },
            instructions:
              "Drawcast creates animated hand-drawn whiteboards via drawcast.me with playback speed control, interactive transcript navigation, and optional OpenAI-compatible local TTS. Call read_drawcast_guide before writing your first script, then show_drawcast. Calling show_drawcast with {} opens the idle side pane. Played scripts are saved to a local library the user can browse as playlists; pass playlist to group a series.",
          },
        };
      }
      case "ping":
        return { jsonrpc: "2.0", id: msg.id, result: {} };

      case "tools/list":
        return { jsonrpc: "2.0", id: msg.id, result: { tools: TOOLS } };

      case "tools/call": {
        const result = await handleToolCall(msg.params?.name, msg.params?.arguments, options);
        return { jsonrpc: "2.0", id: msg.id, result };
      }

      case "resources/list":
        return { jsonrpc: "2.0", id: msg.id, result: { resources: RESOURCES } };

      case "resources/templates/list":
        return { jsonrpc: "2.0", id: msg.id, result: { resourceTemplates: [] } };

      case "resources/read": {
        const uri = msg.params?.uri;
        if (uri !== PLAYER_URI) {
          return {
            jsonrpc: "2.0",
            id: msg.id,
            error: { code: -32002, message: `Resource not found: ${String(uri)}` },
          };
        }
        const html = await getPlayerHtml(options);
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            contents: [
              {
                uri: PLAYER_URI,
                mimeType: "text/html;profile=mcp-app",
                text: html,
                _meta: PLAYER_RESOURCE_META,
              },
            ],
          },
        };
      }

      default:
        return {
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Method not found: ${String(msg.method)}` },
        };
    }
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id: msg.id,
      error: { code: -32603, message: err?.message ?? String(err) },
    };
  }
}

export function startStdioServer() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const write = (obj) => {
    if (obj !== null && obj !== undefined) {
      process.stdout.write(`${JSON.stringify(obj)}\n`);
    }
  };

  let chain = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    chain = chain
      .then(async () => {
        let parsed;
        try {
          parsed = JSON.parse(trimmed);
        } catch (err) {
          write({
            jsonrpc: "2.0",
            id: null,
            error: { code: -32700, message: `Parse error: ${err.message}` },
          });
          return;
        }
        const response = await handleRpcMessage(parsed);
        write(response);
      })
      .catch((err) => {
        process.stderr.write(`[drawcast] Unhandled server error: ${err?.stack ?? err}\n`);
      });
  });

  rl.on("close", () => {
    chain.finally(() => process.exit(0));
  });
}

function isMainModule() {
  if (!process.argv[1]) return false;
  return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase();
}

if (isMainModule()) {
  startStdioServer();
}
