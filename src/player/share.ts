/**
 * How the chat player hands a script to the watch or export page. The player's
 * request travels in the fragment of the link (after `#`), which browsers never send to a server, so the script
 * goes from the chat to the new tab without passing through drawcast.me.
 */
import type { PrepareRequest } from "./main.ts";

/** What show_drawcast sends: optional recorded `voice` links per step and optional initial playback `speed`. */
export type LiveRequest = PrepareRequest & { voice?: (string | null)[]; speed?: number };

/** Where the page that saves a video is served, relative to the player's own folder (`/player/`). */
export const EXPORT_PAGE = "../export";

/** Where a shared whiteboard can be played outside the chat. */
export const WATCH_PAGE = "../watch";

/** Browsers take links of about 2 MB; a script with large inline images can be longer than that. */
export const MAX_LINK = 1_900_000;

function base64url(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unbase64url(text: string): Uint8Array {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const squeeze = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

/** The request as the text of a link's fragment: JSON, gzipped, in URL-safe base64. */
export async function packRequest(request: LiveRequest): Promise<string> {
  return base64url(await squeeze(new TextEncoder().encode(JSON.stringify(request)), new CompressionStream("gzip")));
}

/** The request back from the text `packRequest` made. Throws when the text is not one. */
export async function unpackRequest(text: string): Promise<LiveRequest> {
  const json = new TextDecoder().decode(await squeeze(unbase64url(text), new DecompressionStream("gzip")));
  const request = JSON.parse(json) as LiveRequest;
  if (!Array.isArray(request?.script?.steps) || !request.output) throw new Error("the link does not hold a whiteboard script");
  return request;
}

/** A file name for the video, from the script's title: whatever the title says, less what file systems refuse. */
export function videoFileName(title: string | undefined): string {
  const name = (title ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim();
  return `${name || "drawcast"}.mp4`;
}
