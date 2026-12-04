/**
 * Drawcast as a remote MCP server whose tool shows the whiteboard in the chat, as an MCP App (Claude and other
 * MCP Apps hosts) or a ChatGPT app. The official SDK serves it statelessly: the 2026-07-28 revision, where each
 * request names its version, and the older `initialize` handshake. It needs no browser: the page in the chat
 * does the drawing, loading the player from `playerBase`.
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createMcpHandler as serveMcp, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { packageRoot } from "../paths.ts";
import { preparePreview } from "./prepare.ts";

/** Set by the site build (scripts/build-site.mjs), which has no docs folder or package.json beside the function. */
declare const DRAWCAST_DOCS: Record<string, string> | undefined;
declare const DRAWCAST_VERSION: string | undefined;
const embeddedDocs = typeof DRAWCAST_DOCS === "undefined" ? undefined : DRAWCAST_DOCS;
const embeddedVersion = typeof DRAWCAST_VERSION === "undefined" ? undefined : DRAWCAST_VERSION;

export interface McpOptions {
  /** Where the player's files (`dist/player`) are served, ending in "/". The chat page loads them from there. */
  playerBase: string;
  /** The folder with guide.md, format.md and mcp.md. Defaults to the repository's docs. */
  docsDir?: string;
  /** Defaults to the version in package.json. */
  version?: string;
}

/** The handshake-free revision first, then the ones that start with `initialize`. */
const PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26"];
/**
 * How long lists and pages stay fresh (2026-07-28 results must say). Nothing here depends on who asks, and only
 * a deploy changes it.
 */
const FRESH = { ttlMs: 300_000, cacheScope: "public" } as const;
const CACHE_HINTS = Object.fromEntries(["server/discover", "tools/list", "prompts/list", "resources/list", "resources/templates/list", "resources/read"].map((m) => [m, FRESH]));
const APP_URI = "ui://drawcast/player.html";
const CHATGPT_URI = "ui://drawcast/player-chatgpt.html";
const APP_MIME = "text/html;profile=mcp-app";
const CHATGPT_MIME = "text/html+skybridge";
export const TOPICS = ["practice", "script", "pie", "plots", "math", "elements", "actions", "layout", "full"] as const;
const INSTRUCTIONS = "Drawcast draws an animated whiteboard in the chat to explain how something works. Call read_drawcast_guide before writing a script, then show_drawcast.";

const SCRIPT = z.union([
  z.looseObject({ drawcast: z.literal(1), steps: z.array(z.looseObject({})) }),
  // a model sometimes sends the script as a JSON string
  z.string(),
]).describe('A Drawcast script: {"drawcast": 1, "steps": [{"say": "...", "do": [...]}]}. Read the guide for the format.');

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], ...(isError && { isError: true }) });

function playerPage(base: string): string {
  const quoted = JSON.stringify(base).replace(/</g, "\\u003c");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  html, body { margin: 0; background: transparent; font: 14px system-ui, sans-serif; color: #1e1e1e; }
  #drawcast { max-width: 960px; margin: 0 auto; }
  .dc-stage { position: relative; aspect-ratio: 16 / 9; background: #fff; border-radius: 10px; overflow: hidden; border: 1px solid rgba(0,0,0,.1); display: flex; align-items: center; justify-content: center; }
  .dc-canvas { display: block; width: 100%; height: 100%; object-fit: contain; }
  /* the stage takes the canvas's shape (live.ts), so its height is the picture's */
  .dc-stage { container-type: size; }
  /* as the video draws them (drawCaption in src/player/main.ts): a 38th of the picture's height, at most 70% of its
     width a line, inside the strip that the check keeps clear. Never smaller than 11px, to stay readable in a narrow chat. */
  .dc-caption { position: absolute; left: 50%; bottom: 1em; transform: translateX(-50%); width: max-content; max-width: 70%; margin: 0; padding: .4em .8em; border-radius: .5em; background: rgba(20,20,24,.82); color: #fff; text-align: center; font: 500 max(11px, calc(100cqh / 38))/1.4 Nunito, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif; }
  .dc-caption[hidden] { display: none; }
  .dc-status { margin: 0; padding: 16px; color: #666; text-align: center; }
  .dc-controls { display: flex; align-items: center; gap: 10px; padding: 8px 2px 2px; }
  .dc-controls[hidden] { display: none; }
  .dc-play { width: 34px; height: 30px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 13px; }
  .dc-sound { width: 34px; height: 30px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 14px; }
  .dc-sound[hidden] { display: none; }
  .dc-seek { flex: 1; accent-color: #1971c2; }
  .dc-time { font-variant-numeric: tabular-nums; color: #555; min-width: 84px; text-align: right; }
  @media (prefers-color-scheme: dark) {
    body { color: #ddd; }
    .dc-play, .dc-sound { background: #2a2a2a; color: #eee; border-color: rgba(255,255,255,.2); }
    .dc-time { color: #aaa; }
  }
</style>
<script>window.EXCALIDRAW_ASSET_PATH = ${quoted};</script>
<script type="module" src=${JSON.stringify(new URL("live.js", base).href)}></script>
</head>
<body><div id="drawcast"></div></body>
</html>
`;
}

export function createMcpHandler(options: McpOptions): (request: Request) => Promise<Response> {
  const base = options.playerBase.endsWith("/") ? options.playerBase : `${options.playerBase}/`;
  const origin = new URL(base).origin;
  const page = playerPage(base);
  const docsDir = options.docsDir ?? path.join(packageRoot, "docs");
  const version = options.version ?? embeddedVersion ?? JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")).version;
  const docs = new Map<string, Promise<string>>();
  const doc = (name: string) => {
    if (!docs.has(name)) {
      const content = !options.docsDir && embeddedDocs?.[name] !== undefined ? Promise.resolve(embeddedDocs[name]) : readFile(path.join(docsDir, name), "utf8");
      docs.set(name, content.then((t) => t.replace(/\r\n/g, "\n")));
    }
    return docs.get(name)!;
  };

  async function guide(topics: string | string[] | undefined): Promise<string> {
    // a model sometimes sends one topic as a string, or several in one comma-separated string
    const list = (typeof topics === "string" ? topics.split(/[\s,]+/).filter(Boolean) : topics ?? []).map((t) => t.toLowerCase());
    for (const topic of list) {
      if (!(TOPICS as readonly string[]).includes(topic)) throw new Error(`Unknown guide topic "${topic}". Choose from ${TOPICS.join(", ")}.`);
    }
    if (!list.length) {
      const quick = await doc("guide.md");
      const practice = quick.indexOf("**Practice.**");
      return `${(await doc("mcp.md")).trimEnd()}\n\n${practice >= 0 ? quick.slice(practice) : quick}`;
    }
    const format = await doc("format.md");
    if (list.includes("full")) return format;
    const sections = format.split(/(?=^## )/m);
    return list.map((topic) => {
      const section = sections.find((s) => s.slice(0, s.indexOf("\n")).toLowerCase() === `## ${topic}`);
      if (!section) throw new Error(`Guide section "${topic}" is missing.`);
      return section.trimEnd();
    }).join("\n\n");
  }

  async function show(input: unknown) {
    let script = input;
    if (typeof script === "string") {
      try {
        script = JSON.parse(script);
      } catch (e) {
        return text(`"script" is not valid JSON: ${(e as Error).message}`, true);
      }
    }
    const { report, request } = await preparePreview(script);
    const warnings = report.warnings.map((w) => `warning  ${w}`);
    if (!request) {
      const lines = [...report.errors.map((e) => `error    ${e}`), ...warnings];
      return text(`The script has ${report.errors.length} error(s). Fix them and call show_drawcast again.\n${lines.join("\n")}`, true);
    }
    const steps = request.script.steps.length;
    const result = text([`Playing the whiteboard in the chat (${steps} step${steps === 1 ? "" : "s"}).`, ...warnings].join("\n"));
    const probe = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "fix/chat-captions-image-preview";
    const content = probe ? [...result.content, {
      type: "image" as const,
      mimeType: "image/png",
      data: "iVBORw0KGgoAAAANSUhEUgAAAMAAAABACAMAAAB7sojtAAAADFBMVEX////OODglcMAolk2E++TPAAAA7UlEQVR42u3ZUQ7CMAwE0exw/zvzixAVxRvJ3eI5gZ8qaBOvNU3TNE3TcaTPD+nzRwugU6DXnPl7BHrPmL9BoE/V5z8veHyvPP+PAqgItgB0XHn+s4IdAGmDAGqCDQBpgwCKgosAoCrwAZIvgLLABki+AOqCKwDAELgAyRaAI+gHgCUwAZIrAE/QDQBT0AwAV9ALAFvQCgBf0AmADYJGAOwQzBP4599A/r9Q/nsg/03c/i0U/zWafx6IP5Hln4njbyXy74Xyb+bi70bzb6fz9wM32NDk78husKW8wZ54m2CtbMHKLn3+aZqm6do9AVUDG9vnngt/AAAAAElFTkSuQmCC",
    }] : result.content;
    return { content, _meta: { drawcast: request } };
  }

  const csp = { connectDomains: [origin], resourceDomains: [origin] };

  /** One server per request: the SDK serves each exchange with a fresh instance. */
  function server(): McpServer {
    const s = new McpServer(
      { name: "drawcast", title: "Drawcast", version },
      { instructions: INSTRUCTIONS, supportedProtocolVersions: PROTOCOL_VERSIONS, cacheHints: CACHE_HINTS },
    );
    s.registerTool("read_drawcast_guide", {
      title: "Read the Drawcast guide",
      description: "How to write a Drawcast whiteboard script. Call it with no topics before writing the first script in a conversation, and with topics for more detail.",
      inputSchema: z.object({
        topics: z.union([z.array(z.enum(TOPICS)), z.string()]).optional().describe("Sections of the format reference. Leave out for the quick start."),
      }),
      annotations: { title: "Read the Drawcast guide", readOnlyHint: true, openWorldHint: false },
    }, async ({ topics }) => {
      try {
        return text(await guide(topics));
      } catch (e) {
        return text((e as Error).message, true);
      }
    });
    s.registerTool("show_drawcast", {
      title: "Show a whiteboard animation",
      description: "Check a Drawcast script and play it in the chat as an animated whiteboard: the diagram is drawn step by step with each step's sentences as captions. Use it to explain how something works. Read the guide first.",
      inputSchema: z.object({ script: SCRIPT }),
      annotations: { title: "Show a whiteboard animation", readOnlyHint: true, openWorldHint: false },
      _meta: {
        ui: { resourceUri: APP_URI },
        "ui/resourceUri": APP_URI,
        "openai/outputTemplate": CHATGPT_URI,
        "openai/toolInvocation/invoking": "Drawing the whiteboard…",
        "openai/toolInvocation/invoked": "Whiteboard ready",
      },
    }, ({ script }) => show(script));
    const appMeta = { ui: { csp, prefersBorder: false } };
    s.registerResource("drawcast-player", APP_URI, { title: "Drawcast player", mimeType: APP_MIME, _meta: appMeta }, () => ({
      contents: [{ uri: APP_URI, mimeType: APP_MIME, text: page, _meta: appMeta }],
    }));
    const chatgptMeta = { "openai/widgetCSP": { connect_domains: [origin], resource_domains: [origin] }, "openai/widgetPrefersBorder": false };
    s.registerResource("drawcast-player-chatgpt", CHATGPT_URI, { title: "Drawcast player (ChatGPT)", mimeType: CHATGPT_MIME, _meta: chatgptMeta }, () => ({
      contents: [{ uri: CHATGPT_URI, mimeType: CHATGPT_MIME, text: page, _meta: chatgptMeta }],
    }));
    return s;
  }

  const handler = serveMcp(server);
  return (request) => handler.fetch(request);
}
