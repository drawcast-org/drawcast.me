/**
 * The sound of a script: each step's, laid end to end on the script's clock. The chat player plays the track; the page
 * that saves a video (src/player/export.ts) puts it in the file.
 */

/** One mono track as long as the script, each step's sound starting where its step starts. */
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
  // a long script has millions of samples: written at once, not one call each, or a phone stops for them. Every
  // machine a browser runs on keeps the low byte first, as the file does.
  const out = new Int16Array(buffer, 44);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    out[i] = Math.round(clamped * (clamped < 0 ? 0x8000 : 0x7fff));
  }
  return new Blob([buffer], { type: "audio/wav" });
}
