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
