#!/usr/bin/env node
/**
 * Zero-dependency stdio MCP server for the Drawcast Antigravity plugin.
 * - Proxies `read_drawcast_guide` and `show_drawcast` to `https://drawcast.me/mcp`
 * - Declares Antigravity `aux_pane` entrypoint with all-optional `show_drawcast` schema and `speed` passthrough
 * - Computes self-contained `https://drawcast.me/export#<gzip+base64url>` MP4 export links
 * - Exposes two App-only (`visibility: ["app"]`) tools (`drawcast_voice_status`, `drawcast_voice_step`)
 *   for optional standard OpenAI-compatible local TTS (such as `Breeze-TTS-2.cpp` `breeze-server`)
 * - Serves `ui://drawcast/player.html` with pitch-preserving speed and interactive transcript navigation.
 */

import { createInterface } from "node:readline";
import { gzipSync, gunzipSync } from "node:zlib";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPlayerHtml } from "./player-ui.mjs";
import { getVoiceStatus, synthesizeVoiceStep } from "./voice-proxy.mjs";

export const PLAYER_URI = "ui://drawcast/player.html";
export const DEFAULT_UPSTREAM_URL = "https://drawcast.me/mcp";
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const UPSTREAM_TIMEOUT_MS = 20_000;
const MAX_SHARE_URL_LEN = 1_850_000;
const PLAYER_CACHE_TTL_MS = 10 * 60_000;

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

function normalizeSpeed(raw) {
  if (raw === undefined || raw === null) return 1;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0.25 || raw > 4) {
    throw new Error("speed must be a finite number between 0.25 and 4.");
  }
  return raw;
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

    const upstreamArgs = { script: scriptObj };
    if (safeArgs.narration !== undefined) upstreamArgs.narration = safeArgs.narration;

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

    const shareUrl = encodeShareUrl(drawcastPayload);
    const stepCount = Array.isArray(drawcastPayload.script?.steps) ? drawcastPayload.script.steps.length : 0;
    const title = drawcastPayload.script?.title ?? "";
    const baseText =
      (Array.isArray(upstream?.content) && upstream.content.find((c) => c?.type === "text")?.text) ||
      `Playing the whiteboard (${stepCount} step${stepCount === 1 ? "" : "s"}).`;
    const summaryText = shareUrl ? `${baseText}\nExport MP4 / open on drawcast.me: ${shareUrl}` : baseText;

    return {
      content: [{ type: "text", text: summaryText }],
      structuredContent: {
        mode: "play",
        title,
        stepCount,
        speed,
        shareUrl,
        drawcast: drawcastPayload,
      },
      _meta: {
        mode: "play",
        speed,
        shareUrl,
        drawcast: drawcastPayload,
      },
    };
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
              "Drawcast creates animated hand-drawn whiteboards via drawcast.me with playback speed control, interactive transcript navigation, and optional OpenAI-compatible local TTS. Call read_drawcast_guide before writing your first script, then show_drawcast. Calling show_drawcast with {} opens the idle side pane.",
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
