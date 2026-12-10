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
import { MAX_LINK, packRequest } from "../player/share.ts";
import { preparePreview } from "./prepare.ts";
import { audioLinkProblem, relayLink } from "./relay.ts";

/** Set by the site build (scripts/build-site.mjs), which has no docs folder or package.json beside the function. */
declare const DRAWCAST_DOCS: Record<string, string> | undefined;
declare const DRAWCAST_VERSION: string | undefined;
const embeddedDocs = typeof DRAWCAST_DOCS === "undefined" ? undefined : DRAWCAST_DOCS;
const embeddedVersion = typeof DRAWCAST_VERSION === "undefined" ? undefined : DRAWCAST_VERSION;

export interface McpOptions {
  /** Where the player's files (`dist/player`) are served, ending in "/". The chat page loads them from there. */
  playerBase: string;
  /** Trusted origin for exported links. Defaults to the player origin. */
  exportOrigin?: string;
  /** The folder with the MCP guide files. Defaults to the repository's docs. */
  docsDir?: string;
  /** Defaults to the version in package.json. */
  version?: string;
  /** Where the player fetches recorded narration (relay.ts). Defaults to /audio on the player's origin. */
  audioRelay?: string;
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
const PATTERN_TOPICS = ["structures", "timeline", "illustration", "flow", "comparison", "chart", "relationship", "evolving-scene", "before-after", "cross-section", "derivation"] as const;
export const TOPICS = ["practice", "script", "pie", "plots", "math", "elements", "actions", "layout", ...PATTERN_TOPICS, "full"] as const;
const INSTRUCTIONS = "Drawcast draws an animated whiteboard in the chat to explain how something works. Call read_drawcast_guide before writing a script, then show_drawcast.";

const SCRIPT = z.union([
  z.looseObject({
    drawcast: z.literal(1),
    title: z.string().optional().describe("Short topic heading shown at the top of the chat whiteboard."),
    steps: z.array(z.looseObject({})),
  }),
  // a model sometimes sends the script as a JSON string
  z.string(),
]).describe('A Drawcast script: {"drawcast": 1, "title": "...", "steps": [{"say": "...", "do": [...]}]}. Read the guide for the format.');

const OUTPUT = z.enum(["player", "link", "both"]).optional().describe(
  "Omit or use player for a chat player. Use link when the user only wants an MP4 export link, or both when they also want the chat player.",
);

const NARRATION = z.array(z.looseObject({ step: z.number(), audio: z.string() })).optional().describe(
  'Recorded narration, if the user wants a real voice: [{"step": 1, "audio": "https://..."}], one entry for each step that has "say", ' +
  'with the link a text-to-speech tool returned for exactly that step\'s "say" text. Leave out to use the browser\'s voice.',
);

/** Problems with `narration` for `steps`, or the relay address of each step's recording (null for a silent step). */
function narrationLinks(narration: { step: number; audio: string }[], steps: { say?: string }[], relay: string): { errors: string[]; voice: (string | null)[] } {
  const errors: string[] = [];
  const voice: (string | null)[] = steps.map(() => null);
  for (const entry of narration) {
    const at = `narration step ${entry.step}`;
    if (!Number.isInteger(entry.step) || entry.step < 1 || entry.step > steps.length) errors.push(`${at}: there is no such step (the script has ${steps.length}).`);
    else if (!steps[entry.step - 1].say?.trim()) errors.push(`${at}: the step has no "say" to read.`);
    else if (voice[entry.step - 1]) errors.push(`${at}: the step has two recordings. Give one link for its whole "say".`);
    else {
      const problem = audioLinkProblem(entry.audio);
      if (problem) errors.push(`${at}: the audio link ${problem}. Pass the https link the text-to-speech tool returned; a local file path or inline audio can't be played here.`);
      else voice[entry.step - 1] = relayLink(relay, entry.audio);
    }
  }
  const missing = steps.flatMap((step, i) => (step.say?.trim() && !voice[i] && !narration.some((e) => e.step === i + 1) ? [i + 1] : []));
  if (missing.length) errors.push(`narration: steps ${missing.join(", ")} have "say" but no recording. Record every spoken step, or leave narration out.`);
  return { errors, voice };
}

const text = (t: string, isError = false) => ({ content: [{ type: "text" as const, text: t }], ...(isError && { isError: true }) });

function playerPage(base: string): string {
  const quoted = JSON.stringify(base).replace(/</g, "\\u003c");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  .dc-board { container-type: inline-size; background: #fff; border-radius: 10px; overflow: hidden; border: 1px solid rgba(0,0,0,.1); }
  .dc-board > .dc-stage { background: transparent; border: 0; border-radius: 0; }
  .dc-board-title[hidden] { display: none; }
  .dc-board-title { display: block; width: 100%; height: clamp(36px, calc(5cqw + 4px), 56px); }
  .dc-board-inset { height: clamp(8px, 1.25cqw, 12px); background: var(--dc-canvas-background, #fff); }
  html, body { margin: 0; background: transparent; font: 14px system-ui, sans-serif; color: #1e1e1e; }
  #drawcast { max-width: 960px; margin: 0 auto; }
  .dc-stage { position: relative; aspect-ratio: 16 / 9; background: #fff; border-radius: 10px; overflow: hidden; border: 1px solid rgba(0,0,0,.1); display: flex; align-items: center; justify-content: center; }
  .dc-canvas { display: block; width: 100%; height: 100%; object-fit: contain; }
  .dc-caption-strip[hidden] { display: none; }
  .dc-caption-strip { min-width: 0; height: clamp(32px, 8cqw, 76px); margin-inline: 8px; display: grid; place-items: center; overflow: hidden; }
  .dc-caption {
    box-sizing: border-box;
    max-width: 100%;
    margin: 0;
    padding: .25em .8em;
    border-radius: .45em;
    background: rgba(20,20,24,.82);
    color: #fff;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    font: 500 clamp(12px, 2.3cqw, 22px)/1.4 Nunito, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Xiaolai, sans-serif;
  }
  .dc-caption[hidden] { display: none; }
  .dc-status { margin: 0; padding: 16px; color: #666; text-align: center; }
  .dc-controls { display: flex; align-items: center; gap: 10px; padding: 8px 2px 2px; }
  .dc-controls[hidden] { display: none; }
  .dc-play { width: 34px; height: 30px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 13px; }
  .dc-download { width: 34px; height: 30px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 14px; }
  .dc-start { position: absolute; inset: 0; margin: auto; width: max-content; height: max-content; padding: .7em 1.4em; border: 0; border-radius: 999px; background: #1971c2; color: #fff; font: 600 clamp(14px, 2.4cqw, 20px) system-ui, sans-serif; cursor: pointer; box-shadow: 0 4px 18px rgba(0,0,0,.25); }
  .dc-start:hover { background: #1864ab; }
  .dc-start[hidden] { display: none; }
  .dc-download:disabled { cursor: progress; opacity: .6; }
  .dc-note { margin: 6px 2px 0; color: #c92a2a; font-size: 13px; }
  .dc-note[hidden] { display: none; }
  .dc-seek { flex: 1; accent-color: #1971c2; }
  .dc-time { font-variant-numeric: tabular-nums; color: #555; min-width: 84px; text-align: right; }
  @media (prefers-color-scheme: dark) {
    body { color: #ddd; }
    .dc-play, .dc-download { background: #2a2a2a; color: #eee; border-color: rgba(255,255,255,.2); }
    .dc-note { color: #ff8787; }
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
  const relay = options.audioRelay ?? new URL("/audio", origin).href;
  const exportPage = new URL("/export", options.exportOrigin ?? origin);
  const exportRelay = options.audioRelay ?? new URL("/audio", exportPage).href;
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
    if (list.includes("full")) {
      const [format, patterns] = await Promise.all([doc("format.md"), doc("structures.md")]);
      return `${format.trimEnd()}\n\n${patterns}`;
    }
    const isPattern = (topic: string) => (PATTERN_TOPICS as readonly string[]).includes(topic);
    const sections = (await Promise.all([
      list.some((topic) => !isPattern(topic)) ? doc("format.md") : "",
      list.some(isPattern) ? doc("structures.md") : "",
    ])).flatMap((guide) => guide.split(/(?=^## )/m));
    return list.map((topic) => {
      const section = sections.find((s) => s.slice(0, s.indexOf("\n")).toLowerCase() === `## ${topic}`);
      if (!section) throw new Error(`Guide section "${topic}" is missing.`);
      return section.trimEnd();
    }).join("\n\n");
  }

  async function show(input: unknown, narration: { step: number; audio: string }[] | undefined, output: z.infer<typeof OUTPUT> = "player") {
    const failure = (message: string) => ({
      ...text(message, true),
      // Hosts may still mount the statically bound widget for a link-only call.
      ...(output === "link" && { _meta: { drawcastExport: { message } } }),
    });
    let script = input;
    if (typeof script === "string") {
      try {
        script = JSON.parse(script);
      } catch (e) {
        return failure(`"script" is not valid JSON: ${(e as Error).message}`);
      }
    }
    const { report, request } = await preparePreview(script);
    const warnings = report.warnings.map((w) => `warning  ${w}`);
    if (!request) {
      const lines = [...report.errors.map((e) => `error    ${e}`), ...warnings];
      return failure(`The script has ${report.errors.length} error(s). Fix them and call show_drawcast again.\n${lines.join("\n")}`);
    }
    const steps = request.script.steps.length;
    let voiced = "";
    if (narration?.length) {
      const { errors, voice } = narrationLinks(narration, request.script.steps, output === "player" ? relay : exportRelay);
      if (errors.length) return failure(`The narration has ${errors.length} error(s). Fix them and call show_drawcast again.\n${errors.map((e) => `error    ${e}`).join("\n")}`);
      Object.assign(request, { voice });
      voiced = " The viewer hears the recorded narration: the player has no mute. If a recording can't be fetched (links expire), the browser's voice reads it instead.";
    }
    const playing = `Playing the whiteboard in the chat (${steps} step${steps === 1 ? "" : "s"}).${voiced}`;
    const player = { drawcast: request };
    if (output === "player") return { ...text([playing, ...warnings].join("\n")), _meta: player };

    const url = new URL(exportPage);
    url.hash = await packRequest(request);
    const exportUrl = url.href;
    if (exportUrl.length > MAX_LINK) {
      const message = "The MP4 export link is too long. Shorten the script or simplify large inline images, then try again.";
      if (output === "link") return failure(message);
      return { ...text([playing, message, ...warnings].join("\n")), _meta: player };
    }
    const exportText = `Open this MP4 export link to generate the video in your browser:\n${exportUrl}`;
    const lines = output === "both" ? [playing, exportText, ...warnings] : [exportText, ...warnings];
    return {
      ...text(lines.join("\n")),
      structuredContent: { exportUrl },
      _meta: output === "both" ? player : { drawcastExport: { exportUrl } },
    };
  }

  const csp = { connectDomains: [...new Set([origin, new URL(exportRelay).origin])], resourceDomains: [origin] };

  /** One server per request: the SDK serves each exchange with a fresh instance. */
  function server(): McpServer {
    const s = new McpServer(
      { name: "drawcast", title: "Drawcast", version },
      {
        instructions: INSTRUCTIONS,
        supportedProtocolVersions: PROTOCOL_VERSIONS,
        cacheHints: CACHE_HINTS,
        // The tools and resources change only with a deploy. The SDK would otherwise advertise listChanged, and
        // clients would hold a subscriptions/listen stream open that nothing ever writes to, until the function
        // timed out (300 s on Vercel) and the client opened the next one. Without it, a listen ends at once.
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
      },
    );
    s.registerTool("read_drawcast_guide", {
      title: "Read the Drawcast guide",
      description: "How to write a Drawcast whiteboard script. Call it with no topics before writing the first script in a conversation, and with topics for more detail.",
      inputSchema: z.object({
        topics: z.union([z.array(z.enum(TOPICS)), z.string()]).optional().describe("Guide topics. Leave out for the quick start. Use structures to browse worked diagram patterns or timeline for chronological layouts."),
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
      description: "Check a Drawcast script and play it in the chat as an animated whiteboard: the diagram is drawn step by step with each step's sentences as captions, and optionally with recorded narration from a text-to-speech tool. Use it to explain how something works. When asked for an MP4 export link, use output link for just the link or both for the player and link. Give the user the complete returned exportUrl to generate the MP4 in their browser. Read the guide first.",
      inputSchema: z.object({ script: SCRIPT, narration: NARRATION, output: OUTPUT }),
      annotations: { title: "Show a whiteboard animation", readOnlyHint: true, openWorldHint: false },
      _meta: {
        ui: { resourceUri: APP_URI },
        "ui/resourceUri": APP_URI,
        "openai/outputTemplate": CHATGPT_URI,
        "openai/toolInvocation/invoking": "Drawing the whiteboard…",
        "openai/toolInvocation/invoked": "Whiteboard ready",
      },
    }, ({ script, narration, output }) => show(script, narration, output));
    const appMeta = { ui: { csp, prefersBorder: false } };
    s.registerResource("drawcast-player", APP_URI, { title: "Drawcast player", mimeType: APP_MIME, _meta: appMeta }, () => ({
      contents: [{ uri: APP_URI, mimeType: APP_MIME, text: page, _meta: appMeta }],
    }));
    const chatgptMeta = { "openai/widgetCSP": { connect_domains: csp.connectDomains, resource_domains: csp.resourceDomains }, "openai/widgetPrefersBorder": false };
    s.registerResource("drawcast-player-chatgpt", CHATGPT_URI, { title: "Drawcast player (ChatGPT)", mimeType: CHATGPT_MIME, _meta: chatgptMeta }, () => ({
      contents: [{ uri: CHATGPT_URI, mimeType: CHATGPT_MIME, text: page, _meta: chatgptMeta }],
    }));
    return s;
  }

  const handler = serveMcp(server);
  return (request) => handler.fetch(request);
}
