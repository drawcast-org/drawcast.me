/**
 * Recorded narration: each step's recording, fetched and laid end to end on the script's clock. The chat player
 * plays the track; the page that saves a video (src/player/export.ts) puts it in the file.
 */

/** How long to wait for the recordings before going on without them. */
export const RECORDING_TIMEOUT = 15_000;

/** Each step's recording, decoded; throws if any is missing, so the caller can do without them as a whole. */
export async function fetchRecordings(voice: (string | null)[], context: BaseAudioContext, signal?: AbortSignal): Promise<(AudioBuffer | null)[]> {
  const timeout = AbortSignal.timeout(RECORDING_TIMEOUT);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  return Promise.all(voice.map(async (src) => {
    if (combined.aborted) throw combined.reason;
    if (!src) return null;
    const response = await fetch(src, { signal: combined });
    if (!response.ok) throw new Error(`${response.status} ${await response.text().catch(() => "")}`.trim());
    const data = await response.arrayBuffer();
    if (combined.aborted) throw combined.reason;
    const clip = await context.decodeAudioData(data);
    if (combined.aborted) throw combined.reason;
    return clip;
  }));
}

/** One mono track as long as the script, each step's recording starting where its step starts. */
export function layTrack(context: BaseAudioContext, clips: (AudioBuffer | null)[], stepStarts: number[], length: number): AudioBuffer {
  const rate = context.sampleRate;
  const track = context.createBuffer(1, Math.max(1, Math.ceil(length * rate)), rate);
  const out = track.getChannelData(0);
  clips.forEach((clip, i) => {
    if (!clip) return;
    const at = Math.round(stepStarts[i] * rate);
    const channels = Array.from({ length: clip.numberOfChannels }, (_, c) => clip.getChannelData(c));
    for (let j = 0; j < clip.length && at + j < out.length; j++) {
      let sum = 0;
      for (const data of channels) sum += data[j];
      out[at + j] = sum / channels.length;
    }
  });
  return track;
}

/**
 * Encodes a mono/multi-channel AudioBuffer as a standard 16-bit PCM WAV Blob so the chat player can play it
 * through an HTMLAudioElement with pitch-preserving `playbackRate` (`preservesPitch = true`).
 */
export function encodeWav(track: { sampleRate: number; getChannelData(channel: number): Float32Array; length: number }): Blob {
  const samples = track.getChannelData(0);
  const sampleRate = Math.max(8000, Math.round(track.sampleRate));
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}
