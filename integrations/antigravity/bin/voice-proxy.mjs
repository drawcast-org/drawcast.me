/**
 * Zero-dependency OpenAI-compatible local TTS client and 16-bit PCM WAV stitcher
 * for the Drawcast Antigravity plugin.
 *
 * Supports any standard OpenAI `/v1/audio/speech` endpoint via environment variables:
 * - `DRAWCAST_TTS_URL` (e.g. `http://127.0.0.1:8080/v1/audio/speech` for `breeze-server` or Kokoro-FastAPI)
 * - `DRAWCAST_TTS_MODEL` (optional, default `"breeze-tts-2"`)
 * - `DRAWCAST_TTS_VOICE` (optional, default `"default"`)
 * - `DRAWCAST_TTS_API_KEY` (optional Bearer token; never logged or echoed)
 *
 * When `DRAWCAST_TTS_URL` is unset or unreachable, honestly reports `{ engine: "browser" }`
 * so the player falls back cleanly to browser speech synthesis.
 */

import { createHash } from "node:crypto";

export const MAX_TTS_CHUNK_CHARS = 380;
export const MAX_STEP_WAV_BYTES = 700_000; // base64 <= ~933 KB, safely under 1 MiB MCP App RPC cap
const PROBE_TIMEOUT_MS = 2_500;
const SYNTH_TIMEOUT_MS = 25_000;
const CACHE_LIMIT = 64;
const MIN_SAMPLE_RATE = 8_000;
const MAX_SAMPLE_RATE = 192_000;
const MIN_CHANNELS = 1;
const MAX_CHANNELS = 8;

const wavCache = new Map();

function cacheKey(endpoint, model, voice, text) {
  return createHash("sha256").update(`${endpoint}\0${model}\0${voice}\0${text}`).digest("hex");
}

function getCached(key) {
  const hit = wavCache.get(key);
  if (!hit) return null;
  wavCache.delete(key);
  wavCache.set(key, hit);
  return hit;
}

function putCached(key, value) {
  if (wavCache.has(key)) wavCache.delete(key);
  wavCache.set(key, value);
  while (wavCache.size > CACHE_LIMIT) {
    const oldest = wavCache.keys().next().value;
    wavCache.delete(oldest);
  }
}

export function clearVoiceCache() {
  wavCache.clear();
}

/**
 * Splits long narration text into natural sentence/clause chunks each <= `maxChars`.
 */
export function splitTextForTts(rawText, maxChars = MAX_TTS_CHUNK_CHARS) {
  const text = String(rawText ?? "").replace(/\s+/g, " ").trim();
  if (!text) return [];
  if (text.length <= maxChars) return [text];

  const sentencePieces = text
    .split(/(?<=[。！？…!?\.]["'”’）\)]?)\s*/u)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  const pushPiece = (piece) => {
    if (piece.length <= maxChars) {
      const prev = chunks.at(-1);
      if (prev && prev.length + 1 + piece.length <= maxChars) {
        chunks[chunks.length - 1] = `${prev} ${piece}`;
      } else {
        chunks.push(piece);
      }
      return;
    }
    const clauses = piece
      .split(/(?<=[，；：、,;:])\s*/u)
      .map((c) => c.trim())
      .filter(Boolean);

    if (clauses.length > 1) {
      for (const clause of clauses) pushPiece(clause);
      return;
    }

    let rest = piece;
    while (rest.length > maxChars) {
      let cut = rest.lastIndexOf(" ", maxChars);
      if (cut < Math.floor(maxChars * 0.5)) cut = maxChars;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  };

  for (const s of sentencePieces) pushPiece(s);
  return chunks.filter(Boolean);
}

/**
 * Parses a RIFF/WAVE 16-bit PCM buffer by walking chunks safely, validating
 * `channels` (1..8), `sampleRate` (8000..192000), and `blockAlign`, and aligning
 * the PCM slice down to an exact `blockAlign` frame boundary.
 */
export function parseWav(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 44) throw new Error("WAV buffer is too short.");
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Invalid RIFF/WAVE header.");
  }

  let fmt = null;
  let pcmRaw = null;
  let offset = 12;

  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = Math.min(buf.length, bodyStart + size);

    if (id === "fmt " && bodyEnd - bodyStart >= 16) {
      fmt = {
        audioFormat: buf.readUInt16LE(bodyStart),
        channels: buf.readUInt16LE(bodyStart + 2),
        sampleRate: buf.readUInt32LE(bodyStart + 4),
        byteRate: buf.readUInt32LE(bodyStart + 8),
        blockAlign: buf.readUInt16LE(bodyStart + 12),
        bitsPerSample: buf.readUInt16LE(bodyStart + 14),
      };
    } else if (id === "data") {
      pcmRaw = buf.subarray(bodyStart, bodyEnd);
    }

    offset = bodyStart + size + (size % 2);
  }

  if (!fmt || !pcmRaw) throw new Error("WAV buffer missing fmt or data chunk.");
  if (fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) {
    throw new Error(`Unsupported WAV format (audioFormat=${fmt.audioFormat}, bits=${fmt.bitsPerSample}); expected 16-bit PCM.`);
  }
  if (fmt.channels < MIN_CHANNELS || fmt.channels > MAX_CHANNELS) {
    throw new Error(`Invalid WAV channel count (${fmt.channels}); expected ${MIN_CHANNELS}-${MAX_CHANNELS}.`);
  }
  if (fmt.sampleRate < MIN_SAMPLE_RATE || fmt.sampleRate > MAX_SAMPLE_RATE) {
    throw new Error(`Invalid WAV sample rate (${fmt.sampleRate}); expected ${MIN_SAMPLE_RATE}-${MAX_SAMPLE_RATE} Hz.`);
  }
  const blockAlign = fmt.channels * 2;
  if (fmt.blockAlign <= 0 || fmt.blockAlign !== blockAlign) {
    throw new Error(`Invalid WAV blockAlign (${fmt.blockAlign}); expected ${blockAlign}.`);
  }

  const alignedLen = pcmRaw.length - (pcmRaw.length % blockAlign);
  const pcmData = pcmRaw.subarray(0, alignedLen);
  const byteRate = fmt.sampleRate * blockAlign;
  const durationSec = byteRate > 0 ? pcmData.length / byteRate : 0;

  return {
    audioFormat: fmt.audioFormat,
    channels: fmt.channels,
    sampleRate: fmt.sampleRate,
    bitsPerSample: fmt.bitsPerSample,
    blockAlign,
    byteRate,
    pcmData,
    durationSec,
  };
}

/**
 * Writes a canonical 44-byte RIFF/WAVE header around 16-bit PCM sample bytes.
 */
export function buildWavBuffer(pcmData, { channels, sampleRate, bitsPerSample = 16 }) {
  if (channels < MIN_CHANNELS || channels > MAX_CHANNELS) {
    throw new Error(`Invalid WAV channel count (${channels}).`);
  }
  if (sampleRate < MIN_SAMPLE_RATE || sampleRate > MAX_SAMPLE_RATE) {
    throw new Error(`Invalid WAV sample rate (${sampleRate}).`);
  }
  const blockAlign = channels * (bitsPerSample / 8);
  const alignedLen = pcmData.length - (pcmData.length % blockAlign);
  const alignedPcm = alignedLen === pcmData.length ? pcmData : pcmData.subarray(0, alignedLen);
  const byteRate = sampleRate * blockAlign;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, 4, "ascii");
  header.writeUInt32LE(36 + alignedPcm.length, 4);
  header.write("WAVE", 8, 4, "ascii");
  header.write("fmt ", 12, 4, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36, 4, "ascii");
  header.writeUInt32LE(alignedPcm.length, 40);
  return Buffer.concat([header, alignedPcm]);
}

/**
 * Seamlessly stitches one or more compatible 16-bit PCM WAV buffers with optional silence padding.
 */
export function concatWavBuffers(wavBuffers, gapMs = 60) {
  if (!Array.isArray(wavBuffers) || !wavBuffers.length) {
    throw new Error("concatWavBuffers requires at least one WAV buffer.");
  }
  const parsed = wavBuffers.map(parseWav);
  const first = parsed[0];
  for (let i = 1; i < parsed.length; i++) {
    const cur = parsed[i];
    if (
      cur.channels !== first.channels ||
      cur.sampleRate !== first.sampleRate ||
      cur.bitsPerSample !== first.bitsPerSample
    ) {
      throw new Error(
        `Incompatible WAV formats for concatenation (${first.sampleRate}Hz/${first.channels}ch vs ${cur.sampleRate}Hz/${cur.channels}ch).`,
      );
    }
  }

  const gapSamples = gapMs > 0 ? Math.round((first.sampleRate * gapMs) / 1000) : 0;
  const gapBuf = gapSamples > 0 ? Buffer.alloc(gapSamples * first.blockAlign) : null;
  const parts = [];
  for (let i = 0; i < parsed.length; i++) {
    if (i > 0 && gapBuf) parts.push(gapBuf);
    parts.push(parsed[i].pcmData);
  }
  const pcmData = Buffer.concat(parts);
  const wavBuffer = buildWavBuffer(pcmData, first);
  return {
    wavBuffer,
    durationSec: pcmData.length / first.byteRate,
    sampleRate: first.sampleRate,
    channels: first.channels,
    bitsPerSample: first.bitsPerSample,
  };
}

function getTtsConfig(options = {}) {
  const ttsUrl = String(options.ttsUrl ?? process.env.DRAWCAST_TTS_URL ?? "").trim();
  const ttsModel = String(options.ttsModel ?? process.env.DRAWCAST_TTS_MODEL ?? "breeze-tts-2").trim();
  const ttsVoice = String(options.ttsVoice ?? process.env.DRAWCAST_TTS_VOICE ?? "default").trim();
  const ttsApiKey = String(options.ttsApiKey ?? process.env.DRAWCAST_TTS_API_KEY ?? "").trim();
  return { ttsUrl, ttsModel, ttsVoice, ttsApiKey };
}

/**
 * Probes the configured OpenAI-compatible TTS endpoint (`DRAWCAST_TTS_URL`).
 * Returns `{ engine: "openai-tts", ... }` when reachable, otherwise honestly reports `{ engine: "browser" }`.
 */
export async function getVoiceStatus(options = {}) {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const cfg = getTtsConfig(options);

  if (!cfg.ttsUrl) {
    return {
      engine: "browser",
      label: "Browser voice",
      ready: true,
      details: "DRAWCAST_TTS_URL is not configured; using browser speech synthesis.",
    };
  }

  let origin;
  try {
    const parsedUrl = new URL(cfg.ttsUrl);
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return {
        engine: "browser",
        label: "Browser voice",
        ready: true,
        details: "DRAWCAST_TTS_URL must use http:// or https://; using browser speech synthesis.",
      };
    }
    origin = parsedUrl.origin;
  } catch {
    return {
      engine: "browser",
      label: "Browser voice",
      ready: true,
      details: "DRAWCAST_TTS_URL is not a valid URL; using browser speech synthesis.",
    };
  }

  try {
    const probeHeaders = cfg.ttsApiKey ? { authorization: `Bearer ${cfg.ttsApiKey}` } : undefined;
    const healthRes = await fetchImpl(`${origin}/health`, {
      method: "GET",
      ...(probeHeaders ? { headers: probeHeaders } : {}),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    // Accept 2xx health, 401/403 (auth-gated gateways), or 404/405 (endpoints that only expose /v1/audio/speech).
    if (
      healthRes.ok ||
      healthRes.status === 401 ||
      healthRes.status === 403 ||
      healthRes.status === 404 ||
      healthRes.status === 405
    ) {
      return {
        engine: "openai-tts",
        label: cfg.ttsModel ? `Local TTS (${cfg.ttsModel})` : "OpenAI-compatible TTS",
        ready: true,
        model: cfg.ttsModel || null,
        details: `${cfg.ttsUrl} (model: ${cfg.ttsModel}, voice: ${cfg.ttsVoice})`,
      };
    }
    return {
      engine: "browser",
      label: "Browser voice",
      ready: true,
      details: `DRAWCAST_TTS_URL returned HTTP ${healthRes.status}; falling back to browser voice.`,
    };
  } catch (err) {
    return {
      engine: "browser",
      label: "Browser voice",
      ready: true,
      details: `DRAWCAST_TTS_URL unreachable (${err?.cause?.code || err?.message || "offline"}); falling back to browser voice.`,
    };
  }
}

async function fetchOpenAiTtsChunk(chunkText, cfg, fetchImpl) {
  const headers = {
    "content-type": "application/json",
    accept: "audio/wav, application/octet-stream",
  };
  if (cfg.ttsApiKey) headers.authorization = `Bearer ${cfg.ttsApiKey}`;
  const res = await fetchImpl(cfg.ttsUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: cfg.ttsModel,
      voice: cfg.ttsVoice,
      input: chunkText,
      response_format: "wav",
    }),
    signal: AbortSignal.timeout(SYNTH_TIMEOUT_MS),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const safeErr = cfg.ttsApiKey ? errText.replaceAll(cfg.ttsApiKey, "[redacted]") : errText;
    throw new Error(`TTS endpoint HTTP ${res.status}: ${safeErr.slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/**
 * Synthesizes a single Drawcast step's narration text via `DRAWCAST_TTS_URL` into a
 * base64 16-bit PCM WAV clip (<1 MiB), auto-splitting long sentences and stitching PCM cleanly.
 */
export async function synthesizeVoiceStep(rawText, options = {}) {
  const text = String(rawText ?? "").replace(/\s+/g, " ").trim();
  if (!text) {
    return { ok: false, engine: "browser", label: "Browser voice", error: "text must be a non-empty string." };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const maxWavBytes = options.maxWavBytes ?? MAX_STEP_WAV_BYTES;
  const cfg = getTtsConfig(options);

  const status = options.status ?? (await getVoiceStatus(options));
  if (status.engine === "browser") {
    return {
      ok: false,
      engine: "browser",
      label: status.label,
      error: status.details || "Local TTS is unavailable; falling back to browser voice.",
    };
  }

  const key = cacheKey(cfg.ttsUrl, cfg.ttsModel, cfg.ttsVoice, text);
  if (!options.bypassCache) {
    const hit = getCached(key);
    if (hit) return { ok: true, ...hit, cached: true };
  }

  const chunks = splitTextForTts(text, MAX_TTS_CHUNK_CHARS);
  const wavBuffers = [];
  try {
    for (const chunk of chunks) {
      wavBuffers.push(await fetchOpenAiTtsChunk(chunk, cfg, fetchImpl));
    }
  } catch (err) {
    return {
      ok: false,
      engine: "browser",
      label: "Browser voice",
      error: `TTS synthesis failed: ${err?.message || String(err)}`,
    };
  }

  let stitched;
  try {
    if (wavBuffers.length === 1) {
      const parsed = parseWav(wavBuffers[0]);
      stitched = { ...parsed, wavBuffer: buildWavBuffer(parsed.pcmData, parsed) };
    } else {
      stitched = concatWavBuffers(wavBuffers);
    }
  } catch (err) {
    return {
      ok: false,
      engine: "browser",
      label: "Browser voice",
      error: `WAV assembly failed: ${err?.message || String(err)}`,
    };
  }

  if (stitched.wavBuffer.length > maxWavBytes) {
    return {
      ok: false,
      engine: status.engine,
      label: status.label,
      oversized: true,
      byteLength: stitched.wavBuffer.length,
      durationSec: Number(stitched.durationSec.toFixed(3)),
      error: `Synthesized WAV (${stitched.wavBuffer.length} bytes) exceeds ${maxWavBytes}-byte MCP RPC budget; split into shorter clauses.`,
    };
  }

  const entry = {
    engine: status.engine,
    label: status.label,
    mime: "audio/wav",
    base64: stitched.wavBuffer.toString("base64"),
    durationSec: Number(stitched.durationSec.toFixed(3)),
    byteLength: stitched.wavBuffer.length,
    sampleRate: stitched.sampleRate,
    channels: stitched.channels,
  };
  if (!options.bypassCache) putCached(key, entry);
  return { ok: true, ...entry, cached: false };
}
