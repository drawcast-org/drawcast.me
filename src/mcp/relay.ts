/**
 * Recorded narration for the chat player. A text-to-speech tool from another MCP server returns a link to each
 * step's recording; show_drawcast passes the links on, and the player fetches them through this relay on
 * drawcast.me, which the chat's content policy lets it reach. The relay streams the file and keeps nothing.
 * Links usually expire within hours; after that the player falls back to the browser's voice.
 */

/** Largest recording the relay passes on: several minutes of speech in any common format. */
export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 3;
/** Recordings come as audio, and some storage serves them as plain bytes or as an MP4 or WebM container. */
const AUDIO_TYPE = /^(audio\/[\w.+-]+|application\/(octet-stream|ogg)|binary\/octet-stream|video\/(mp4|webm|ogg))$/i;

/**
 * Why `link` may not be fetched, or null when it may: an https URL on a public host name and the default port,
 * without credentials. Addresses, local names and other ports could reach the relay's own network.
 */
export function audioLinkProblem(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return "is not a URL";
  }
  if (url.protocol !== "https:") return "must be an https link";
  if (url.username || url.password) return "must not contain a user name or password";
  if (url.port) return "must use the default https port";
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[") || /^[\d.]+$/.test(host) || /^0x/i.test(host)) return "must name a host, not an IP address";
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|intranet|lan|home|corp|arpa)$/.test(host)) return "must be on a public host";
  return null;
}

/** The address the player fetches `link` from. */
export function relayLink(relay: string, link: string): string {
  const url = new URL(relay);
  url.searchParams.set("u", link);
  return url.href;
}

const CORS = { "access-control-allow-origin": "*" };
const fail = (status: number, message: string) => new Response(message, { status, headers: { ...CORS, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/** GET ?u=<link>: the recording at the link, streamed. */
export async function relayAudio(request: Request, fetcher: typeof fetch = fetch): Promise<Response> {
  if (request.method !== "GET") return fail(405, "Only GET is supported.");
  let link = new URL(request.url).searchParams.get("u") ?? "";
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let upstream: Response | undefined;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const problem = audioLinkProblem(link);
    if (problem) return fail(400, `The audio link ${problem}.`);
    try {
      upstream = await fetcher(link, { redirect: "manual", signal, headers: { accept: "audio/*, */*;q=0.5" } });
    } catch (e) {
      return fail(502, `Could not fetch the audio: ${(e as Error).message}`);
    }
    const next = upstream.status >= 300 && upstream.status < 400 ? upstream.headers.get("location") : null;
    if (!next) break;
    await upstream.body?.cancel();
    link = new URL(next, link).href;
    upstream = undefined;
  }
  if (!upstream) return fail(502, "The audio link redirects too many times.");
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel();
    // an expired signed link usually answers 403 or 404
    return fail(upstream.status === 403 || upstream.status === 404 || upstream.status === 410 ? 410 : 502, `The audio host answered ${upstream.status}.`);
  }
  const type = (upstream.headers.get("content-type") ?? "").split(";")[0].trim();
  if (type && !AUDIO_TYPE.test(type)) {
    await upstream.body.cancel();
    return fail(415, `The link is not audio (${type}).`);
  }
  const length = Number(upstream.headers.get("content-length") ?? NaN);
  if (length > MAX_AUDIO_BYTES) {
    await upstream.body.cancel();
    return fail(413, "The recording is too large.");
  }
  let seen = 0;
  const capped = upstream.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > MAX_AUDIO_BYTES) controller.error(new Error("The recording is too large."));
      else controller.enqueue(chunk);
    },
  }));
  return new Response(capped, {
    headers: {
      ...CORS,
      "content-type": type || "application/octet-stream",
      ...(Number.isFinite(length) && { "content-length": String(length) }),
      // for this viewer only: the link behind it expires, and nothing is kept here
      "cache-control": "private, max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}
