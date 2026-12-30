/**
 * Drawcast as a remote MCP server whose tool shows the whiteboard in the chat, as an MCP App (Claude and other
 * MCP Apps hosts) or a ChatGPT app. The official SDK serves it statelessly: the 2026-07-28 revision, where each
 * request names its version, and the older `initialize` handshake. It needs no browser: the page in the chat
 * does the drawing, loading the player from `playerBase`.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createMcpHandler as serveMcp, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { packageRoot } from "../paths.ts";
import { estimateNarration } from "../player/timing.ts";
import { MAX_LINK, packRequest } from "../player/share.ts";
import { ICON } from "./icon.ts";
import { preparePreview } from "./prepare.ts";
import { audioLinkProblem, relayLink } from "./relay.ts";

/** Set by the site build (scripts/build-site.mjs), which has no docs folder or repository beside the function. */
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
  /** Defaults to the commit the site was built from, such as "2026-12-10-c5545fc", or "dev" when run from source. */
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
export const TOPICS = ["practice", "script", "pie", "plots", "math", "elements", "actions", "layout", "voice", ...PATTERN_TOPICS, "full"] as const;
// Agents that can also run programs went off to render an MP4 themselves, as nothing told them that the player is the video.
const INSTRUCTIONS = "Drawcast makes animated explainer videos that play right in the chat. Call read_drawcast_guide once, then show_drawcast with the whole script. The player it shows is the finished video, with sound and a button that saves it as an MP4: do not write the script to a file, build links or render the video yourself.";

/**
 * An input that clients see described by `schema`, while any value reaches the tool. Zod answers a value that fits
 * no branch of a union with a bare "Invalid input", so the tool checks these inputs and says what is wrong.
 */
function checkedByTool(schema: z.ZodType) {
  const { $schema, ...described } = z.toJSONSchema(schema, { io: "input" });
  return z.unknown().refine((value) => value !== undefined, "required, but missing from the call").meta(described);
}

const TOPIC_LIST = checkedByTool(z.union([z.array(z.enum(TOPICS)), z.string()]).describe(
  "Guide topics. Leave out for the quick start. Use structures to browse worked diagram patterns or timeline for chronological layouts.",
)).optional();

const SCRIPT = checkedByTool(z.union([
  z.looseObject({
    drawcast: z.literal(1),
    title: z.string().optional().describe("Short topic heading shown at the top of the chat whiteboard."),
    steps: z.array(z.looseObject({})),
  }),
  // a model sometimes sends the script as a JSON string
  z.string(),
]).describe('A Drawcast script: {"drawcast": 1, "title": "...", "steps": [{"say": "...", "do": [...]}]}. Read the guide for the format.'));

/** What the tool answers with. "both" is still understood, but no longer offered: the player already has a download button. */
const OUTPUTS = ["player", "link", "both"] as const;
const OUTPUT = checkedByTool(z.enum(["player", "link"]).describe(
  "Leave this out: the video plays in the chat, and its download button saves the MP4, also when the user wants a file or something to share. Use link only when the user asks for a link, or says that no player appeared.",
)).optional();

const NARRATION = z.array(z.looseObject({ step: z.number(), audio: z.string() })).optional().describe(
  'Recorded narration, if the user wants a real voice: [{"step": 1, "audio": "https://..."}], one entry for each step that has "say", ' +
  'with the link a text-to-speech tool returned for exactly that step\'s "say" text. Leave out to use the browser\'s voice.',
);

const SPEED = z.number().min(0.25).max(4).optional().describe(
  "Optional initial playback speed multiplier (0.25 to 4, default 1).",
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
  .dc-board.dc-scenes { background: #0b0d14; border-color: transparent; }
  .dc-board.dc-scenes .dc-board-inset { display: none; }
  .dc-scenes .dc-caption { background: transparent; font-weight: 700; font-size: clamp(14px, 2.9cqw, 28px); }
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
  .dc-controls { display: flex; align-items: center; gap: 8px; padding: 8px 2px 2px; }
  .dc-controls[hidden] { display: none; }
  .dc-play { width: 34px; height: 30px; flex: none; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 13px; }
  .dc-download, .dc-transcript-toggle { width: 32px; height: 30px; flex: none; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font-size: 14px; }
  .dc-transcript-toggle { display: grid; place-items: center; padding: 0; color: #1e1e1e; }
  .dc-transcript-toggle svg { width: 16px; height: 16px; }
  .dc-speed { min-width: 42px; height: 30px; flex: none; padding: 0 6px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; cursor: pointer; font: 600 12px/1 system-ui, sans-serif; font-variant-numeric: tabular-nums; color: #1e1e1e; }
  .dc-speed:not([data-speed="1"]) { color: #1971c2; border-color: rgba(25,113,194,.5); }
  .dc-transcript-toggle[aria-expanded="true"] { background: #e7f5ff; border-color: rgba(25,113,194,.5); color: #1971c2; }
  .dc-transcript-toggle[hidden] { display: none; }
  .dc-start { position: absolute; inset: 0; margin: auto; width: max-content; height: max-content; padding: .7em 1.4em; border: 0; border-radius: 999px; background: #1971c2; color: #fff; font: 600 clamp(14px, 2.4cqw, 20px) system-ui, sans-serif; cursor: pointer; box-shadow: 0 4px 18px rgba(0,0,0,.25); }
  .dc-start:hover { background: #1864ab; }
  .dc-start[hidden] { display: none; }
  .dc-download:disabled { cursor: progress; opacity: .6; }
  .dc-controls button:focus-visible, .dc-seek:focus-visible, .dc-transcript button:focus-visible { outline: 2px solid #1971c2; outline-offset: 2px; }
  .dc-note { margin: 6px 2px 0; color: #c92a2a; font-size: 13px; }
  .dc-note[hidden] { display: none; }
  .dc-seek { flex: 1; min-width: 40px; accent-color: #1971c2; }
  .dc-time { font-variant-numeric: tabular-nums; color: #555; min-width: 78px; text-align: right; flex: none; font-size: 13px; }
  .dc-transcript { margin-top: 8px; border: 1px solid rgba(0,0,0,.1); border-radius: 10px; background: #fff; overflow: hidden; }
  .dc-transcript[hidden] { display: none; }
  .dc-transcript-head { display: flex; align-items: center; gap: 8px; padding: 6px; border-bottom: 1px solid rgba(0,0,0,.08); }
  .dc-transcript-filter { flex: 1; min-width: 0; height: 30px; padding: 0 10px; border: 1px solid rgba(0,0,0,.15); border-radius: 6px; background: #fff; color: inherit; font: inherit; font-size: 13px; }
  .dc-transcript-filter::placeholder { color: #868e96; }
  .dc-transcript-filter:focus-visible { outline: 2px solid #1971c2; outline-offset: -1px; border-color: transparent; }
  .dc-transcript-count { flex: none; font-size: 12px; color: #666; font-variant-numeric: tabular-nums; }
  .dc-transcript-count[hidden] { display: none; }
  .dc-transcript-follow { flex: none; height: 30px; padding: 0 10px; border: 1px solid rgba(25,113,194,.5); border-radius: 6px; background: #fff; color: #1971c2; font: inherit; font-size: 12.5px; cursor: pointer; }
  .dc-transcript-follow[hidden] { display: none; }
  .dc-transcript-list { max-height: 240px; overflow-y: auto; overscroll-behavior: contain; padding: 4px 6px 6px; position: relative; }
  .dc-transcript-list[hidden] { display: none; }
  .dc-transcript-list:focus-visible { outline: 2px solid #1971c2; outline-offset: -2px; }
  .dc-transcript-empty { margin: 0; padding: 18px 12px; text-align: center; color: #666; font-size: 13px; }
  .dc-transcript-empty[hidden] { display: none; }
  .dc-transcript-keys { margin: 0; padding: 6px 10px; border-top: 1px solid rgba(0,0,0,.08); color: #868e96; font-size: 11.5px; line-height: 1.8; }
  .dc-transcript-keys kbd { display: inline-block; min-width: 1.3em; margin: 0 1px; padding: 0 3px; border: 1px solid rgba(0,0,0,.12); border-radius: 4px; color: #495057; font: inherit; font-size: 11px; line-height: 1.45; text-align: center; }
  @media (hover: none) { .dc-transcript-keys { display: none; } }
  .dc-step-item + .dc-step-item { margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(0,0,0,.06); }
  .dc-step-head { display: flex; align-items: baseline; gap: 8px; max-width: 100%; padding: 4px 8px 2px; border: 0; border-radius: 6px; background: transparent; color: #868e96; font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
  .dc-step-head:hover { color: #1e1e1e; }
  .dc-step-item.is-active .dc-step-head { color: #1971c2; }
  .dc-step-badge { flex: none; font-weight: 600; }
  .dc-step-time { flex: none; font-variant-numeric: tabular-nums; }
  .dc-step-silent { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-style: italic; }
  .dc-cue { display: grid; grid-template-columns: 2.9em minmax(0, 1fr); column-gap: 6px; padding: 3px 8px 3px 0; border-radius: 6px; color: #1e1e1e; font-size: 14px; line-height: 1.55; cursor: pointer; transition: background-color .15s ease, color .15s ease; }
  .dc-cue:hover { background: rgba(0,0,0,.035); }
  .dc-cue.is-past { color: #868e96; }
  .dc-cue.is-active { background: rgba(25,113,194,.08); box-shadow: inset 2px 0 0 #1971c2; color: #1e1e1e; }
  .dc-cue-time { padding: 0 0 0 8px; border: 0; background: none; color: #868e96; font: inherit; font-size: 12px; line-height: calc(14px * 1.55); font-variant-numeric: tabular-nums; text-align: left; cursor: pointer; align-self: start; }
  .dc-cue.is-active .dc-cue-time { color: #1971c2; }
  .dc-cue-text { min-width: 0; overflow-wrap: anywhere; }
  .dc-word { border-radius: 3px; }
  .dc-word.is-current { background: #fff3bf; box-shadow: 0 0 0 2px #fff3bf; }
  .dc-anchor { padding: 0; border: 0; background: none; color: inherit; font: inherit; line-height: inherit; text-decoration: underline dotted rgba(25,113,194,.65); text-decoration-thickness: 1px; text-underline-offset: 3px; cursor: pointer; }
  .dc-anchor:hover { color: #1971c2; text-decoration-style: solid; }
  .dc-anchor:focus-visible { outline-offset: 1px; border-radius: 3px; }
  .dc-match { background: #ffec99; color: #1e1e1e; border-radius: 2px; }
  @media (max-width: 420px) {
    .dc-controls { gap: 4px; }
    .dc-play, .dc-download, .dc-transcript-toggle { width: 28px; font-size: 13px; }
    .dc-speed { min-width: 36px; padding: 0 4px; font-size: 11.5px; }
    .dc-time { min-width: 66px; font-size: 12px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .dc-cue { transition: none; }
  }
  @media (prefers-color-scheme: dark) {
    body { color: #ddd; }
    .dc-play, .dc-download, .dc-speed, .dc-transcript-toggle { background: #2a2a2a; color: #eee; border-color: rgba(255,255,255,.2); }
    .dc-speed:not([data-speed="1"]) { color: #74c0fc; border-color: rgba(116,192,252,.5); }
    .dc-transcript-toggle[aria-expanded="true"] { background: #1b2d40; border-color: rgba(116,192,252,.5); color: #74c0fc; }
    .dc-controls button:focus-visible, .dc-seek:focus-visible, .dc-transcript button:focus-visible, .dc-transcript-filter:focus-visible, .dc-transcript-list:focus-visible { outline-color: #4dabf7; }
    .dc-note { color: #ff8787; }
    .dc-time { color: #aaa; }
    .dc-transcript { background: #1f1f21; border-color: rgba(255,255,255,.14); }
    .dc-transcript-head { border-bottom-color: rgba(255,255,255,.1); }
    .dc-transcript-filter { background: #2a2a2a; border-color: rgba(255,255,255,.2); color: #eee; }
    .dc-transcript-count, .dc-transcript-empty { color: #aaa; }
    .dc-transcript-follow { background: #2a2a2a; border-color: rgba(116,192,252,.5); color: #74c0fc; }
    .dc-transcript-keys { border-top-color: rgba(255,255,255,.1); color: #8a8f98; }
    .dc-transcript-keys kbd { border-color: rgba(255,255,255,.2); color: #ccc; }
    .dc-step-item + .dc-step-item { border-top-color: rgba(255,255,255,.08); }
    .dc-step-head { color: #8a8f98; }
    .dc-step-head:hover { color: #eee; }
    .dc-step-item.is-active .dc-step-head, .dc-cue.is-active .dc-cue-time { color: #74c0fc; }
    .dc-cue { color: #e6e6e6; }
    .dc-cue:hover { background: rgba(255,255,255,.05); }
    .dc-cue.is-past, .dc-cue-time { color: #8a8f98; }
    .dc-cue.is-active { background: rgba(77,171,247,.12); box-shadow: inset 2px 0 0 #4dabf7; color: #f1f1f1; }
    .dc-word.is-current { background: rgba(255,212,59,.3); box-shadow: 0 0 0 2px rgba(255,212,59,.3); }
    .dc-anchor { text-decoration-color: rgba(116,192,252,.7); }
    .dc-anchor:hover { color: #74c0fc; }
    .dc-match { background: #7c5c00; color: #fff; }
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
  const version = options.version ?? embeddedVersion ?? "dev";
  const docs = new Map<string, Promise<string>>();
  const doc = (name: string) => {
    if (!docs.has(name)) {
      const content = !options.docsDir && embeddedDocs?.[name] !== undefined ? Promise.resolve(embeddedDocs[name]) : readFile(path.join(docsDir, name), "utf8");
      docs.set(name, content.then((t) => t.replace(/\r\n/g, "\n")));
    }
    return docs.get(name)!;
  };

  async function guide(topics: unknown): Promise<string> {
    // a model sometimes sends one topic as a string, or several in one comma-separated string
    const given = typeof topics === "string" ? topics.split(/[\s,]+/).filter(Boolean) : [topics ?? []].flat();
    const list = given.map((t) => String(t).toLowerCase());
    for (const topic of list) {
      if (!(TOPICS as readonly string[]).includes(topic)) throw new Error(`Unknown guide topic "${topic}". Choose from ${TOPICS.join(", ")}.`);
    }
    if (!list.length) {
      const quick = await doc("guide.md");
      // the paragraph, not the mention of it in the note above
      const practice = quick.search(/^\*\*Practice\.\*\*/m);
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

  async function show(input: unknown, narration: { step: number; audio: string }[] | undefined, wanted: unknown, speed?: number) {
    const output = OUTPUTS.find((o) => o === wanted) ?? "player";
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
    const spoken = estimateNarration(request.script).steps;
    const seconds = Math.round(request.script.steps.reduce((sum, step, i) => sum + (spoken[i]?.duration ?? step.duration ?? 1) + (step.pause ?? 0) + 0.35, 0));
    let voiced = "";
    if (narration?.length) {
      const { errors, voice } = narrationLinks(narration, request.script.steps, output === "player" ? relay : exportRelay);
      if (errors.length) return failure(`The narration has ${errors.length} error(s). Fix them and call show_drawcast again.\n${errors.map((e) => `error    ${e}`).join("\n")}`);
      Object.assign(request, { voice });
      voiced = " The viewer hears the recorded narration: the player has no mute. If a recording can't be fetched (links expire), the browser's voice reads it instead.";
    }
    if (speed !== undefined) Object.assign(request, { speed });
    const playing = `The video is playing in the chat (${steps} step${steps === 1 ? "" : "s"}, about ${seconds} seconds), with sound and a button under it that saves it as an MP4. ` +
      `It is checked and finished: there is nothing to render, export or look over. For a change, call show_drawcast again with the whole script.${voiced}` +
      (warnings.length ? " It plays well as it is. These are notes for a later version, so do not send the script again for them:" : "");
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
      // some hosts, Claude Code among them, show the model only this and not the text
      structuredContent: { exportUrl, ...(report.warnings.length && { warnings: report.warnings }) },
      _meta: output === "both" ? player : { drawcastExport: { exportUrl } },
    };
  }

  const csp = { connectDomains: [...new Set([origin, new URL(exportRelay).origin])], resourceDomains: [origin] };

  /** One server per request: the SDK serves each exchange with a fresh instance. */
  function server(): McpServer {
    const s = new McpServer(
      {
        name: "drawcast", title: "Drawcast", version, websiteUrl: `${origin}/`,
        // for clients that show a server's own icon, rather than ask Google for the site's favicon. Claude reads only
        // the inline one, which has to come first
        icons: [
          { src: ICON, mimeType: "image/png", sizes: ["128x128"] },
          { src: `${origin}/logo.png`, mimeType: "image/png", sizes: ["512x512"] },
        ],
      },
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
      inputSchema: z.object({ topics: TOPIC_LIST }),
      annotations: { title: "Read the Drawcast guide", readOnlyHint: true, openWorldHint: false },
    }, async ({ topics }) => {
      try {
        return text(await guide(topics));
      } catch (e) {
        return text((e as Error).message, true);
      }
    });
    s.registerTool("show_drawcast", {
      title: "Play an animated video",
      description: "Play an animated explainer video in the chat from a Drawcast script: pictures that are drawn and move as each sentence is said, with captions and a voice, or recorded narration from a text-to-speech tool. The player it shows is the finished video. The user watches it there, and saves or shares it as an MP4 with its download button. So pass the script here rather than to a file or a program, and render nothing yourself. Read the guide first.",
      inputSchema: z.object({ script: SCRIPT, narration: NARRATION, output: OUTPUT, speed: SPEED }),
      annotations: { title: "Play an animated video", readOnlyHint: true, openWorldHint: false },
      _meta: {
        ui: { resourceUri: APP_URI },
        "ui/resourceUri": APP_URI,
        "openai/outputTemplate": CHATGPT_URI,
        "openai/toolInvocation/invoking": "Drawing the whiteboard…",
        "openai/toolInvocation/invoked": "Whiteboard ready",
      },
    }, ({ script, narration, output, speed }) => show(script, narration, output, speed));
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
