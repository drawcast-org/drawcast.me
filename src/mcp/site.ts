/**
 * The MCP endpoint drawcast.me serves at /mcp (site/api/mcp.js). The chat loads the player from the same site,
 * at /player/, and recorded narration through /audio (site/api/audio.js), so a preview deployment points at its own copies.
 */
import { relayAudio } from "./relay.ts";
import { createMcpHandler } from "./server.ts";

// The link contains the prepared board, so send it to the public export page regardless of forwarded headers.
const EXPORT_ORIGIN = "https://drawcast.me";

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
    handler = createMcpHandler({ playerBase: `${origin}/player/`, exportOrigin: EXPORT_ORIGIN });
    handlers.set(origin, handler);
  }
  return handler(request);
}

/** The narration relay at /audio. */
export function handleAudio(request: Request): Promise<Response> {
  return relayAudio(request);
}
