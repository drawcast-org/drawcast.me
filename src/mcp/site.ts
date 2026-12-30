/**
 * The MCP endpoint drawcast.me serves at /mcp (site/api/mcp.js). The chat loads the player from the same site,
 * at /player/, and the voice at /speech (site/api/speech.py), so a preview deployment points at its own copies.
 */
import { createMcpHandler } from "./server.ts";

// The link contains the prepared board, so send it to the public export page regardless of forwarded headers.
const EXPORT_ORIGIN = "https://drawcast.me";

/** Instances of the voice to have ready: a script is said one step on each, and many have about this many steps. */
const VOICES = 6;
/** They stay up for a while after, so one model reading several topics need not wake them again. */
const AWAKE_MS = 120_000;
let woken = -Infinity;

/** Keeps Vercel from pausing this function before `work` is done, where it runs on Vercel. */
function outlive(work: Promise<unknown>) {
  const context = (globalThis as Record<symbol, { get?(): { waitUntil?(work: Promise<unknown>): void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")];
  context?.get?.()?.waitUntil?.(work);
}

/**
 * Starts the voice before it is needed. A new instance takes some seconds to load its model and to say its first
 * sentence, about as long as a model takes to write a script.
 */
function wakeVoice(origin: string) {
  if (Date.now() - woken < AWAKE_MS) return;
  woken = Date.now();
  // the player asks again anyway, so it does not matter if one of these fails
  outlive(Promise.allSettled(Array.from({ length: VOICES }, () => fetch(`${origin}/speech`, { signal: AbortSignal.timeout(30_000) }).then((r) => r.arrayBuffer()))));
}

const handlers = new Map<string, (request: Request) => Promise<Response>>();
const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

/**
 * The address the request reached. A proxy in front (Vercel, a tunnel) reports it in x-forwarded-* headers;
 * values that are not a plain host and http(s) are ignored in favour of the request's own URL.
 */
export function siteOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0].trim();
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  return `${proto === "http" || proto === "https" ? proto : url.protocol.slice(0, -1)}://${host && HOST.test(host) ? host : url.host}`;
}

export function handle(request: Request): Promise<Response> {
  const origin = siteOrigin(request);
  let handler = handlers.get(origin);
  if (!handler) {
    // a deployment is reached under a few names (production, preview URLs); forget the oldest beyond that
    if (handlers.size >= 16) handlers.delete(handlers.keys().next().value!);
    handler = createMcpHandler({ playerBase: `${origin}/player/`, exportOrigin: EXPORT_ORIGIN, wakeVoice: () => wakeVoice(origin) });
    handlers.set(origin, handler);
  }
  return handler(request);
}
