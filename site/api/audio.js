// Recorded narration for the chat player at https://drawcast.me/audio (vercel.json rewrites it here): streams a
// recording from the link a text-to-speech tool returned, and keeps nothing. See src/mcp/relay.ts.
import { handleAudio } from "./_lib/drawcast-mcp.js";

export const GET = handleAudio;
