/**
 * The sound of a video, and the clock its picture keeps to.
 *
 * It plays through an `<audio>` element, which keeps the voice's pitch at any speed and is heard on a phone whose
 * ringer is off. Phones and the frames chats put in their apps are not all good at it: a seek can be answered late, with
 * the old time given until then, or never; the system can pause the sound; and the browser can refuse to begin. So
 * `time` gives a time only once the sound is where it was sent, and a sound that is stuck goes on as an audio buffer,
 * or else in silence. The picture never waits for longer than `PATIENCE`.
 */
import { encodeWav } from "./voice.ts";

interface PitchAudioElement extends HTMLAudioElement {
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
}

export interface SoundEvents {
  /** The browser wants a press before it lets the page make a sound. */
  blocked(): void;
  /** Something other than the page paused the sound: a call, headphones pulled out, the lock screen. */
  paused(): void;
  /** Something other than the page started it again. */
  resumed(): void;
}

/** How long the sound may take to do as it was told, in milliseconds, before it goes on another way. */
const PATIENCE = 2500;
/** A seek with no answer is asked for again after this long. */
const ASK_AGAIN = 900;
/** How far from where it was sent the sound may be, in seconds, and count as there. */
const NEAR = 0.3;

export class Sound {
  private track: AudioBuffer | null = null;
  private audio: PitchAudioElement | null = null;
  private url: string | null = null;
  /** Whether an audio element is no use here, so that the buffer plays instead. */
  private useBuffer = false;
  private source: AudioBufferSourceNode | null = null;
  /** Whether the buffer can't be heard either, so that time goes on in silence. */
  private silent = false;
  private wanted = false;
  private rate = 1;
  /** Where the element was sent, and when, until it is seen there. */
  private sent: { to: number; at: number; again: boolean } | null = null;
  /** The last time the element gave, and since when. */
  private last = { time: -1, since: 0 };
  /** Where the buffer or the silence started, on the script's clock, and what its own clock said then. */
  private from = { time: 0, clock: 0, since: 0 };
  private context: () => AudioContext;
  private on: SoundEvents;

  constructor(context: () => AudioContext, on: SoundEvents) {
    this.context = context;
    this.on = on;
  }

  /** Takes the sound to play, or null for a video without one. While it plays, the new sound goes on from `at`. */
  load(track: AudioBuffer | null, at = 0): void {
    const playing = this.wanted;
    this.stopBuffer();
    this.track = track;
    this.silent = !track;
    this.sent = null;
    if (track && !this.useBuffer) this.fill(track);
    else this.dropElement();
    if (playing) this.play(at);
  }

  /** One element for good: on a phone, the press that let it play holds for whatever it plays after. */
  private fill(track: AudioBuffer): void {
    const before = this.url;
    try {
      this.url = URL.createObjectURL(encodeWav(track));
      if (this.audio) this.audio.src = this.url;
      else this.audio = this.element(this.url);
      this.audio.preload = "auto";
      this.setRate(this.rate);
    } catch {
      this.useBuffer = true;
      this.dropElement();
    }
    if (before) URL.revokeObjectURL(before);
  }

  private element(url: string): PitchAudioElement {
    const audio = new Audio(url) as PitchAudioElement;
    // events come late, so each asks how things are now
    audio.addEventListener("pause", () => {
      if (audio === this.audio && audio.paused && !audio.ended && this.wanted) this.on.paused();
    });
    audio.addEventListener("playing", () => {
      if (audio === this.audio && !audio.paused && !this.wanted) this.on.resumed();
    });
    audio.addEventListener("loadedmetadata", () => {
      if (audio === this.audio && this.sent) this.put(this.sent.to);
    });
    audio.addEventListener("error", () => {
      if (audio === this.audio && audio.error) this.giveUpElement(this.sent?.to ?? this.last.time);
    });
    return audio;
  }

  /** Resolves when the sound can start at once, or soon after: some phones load nothing before a press. */
  ready(): Promise<void> {
    const { audio } = this;
    if (!audio || audio.readyState >= 3) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 700);
      for (const event of ["canplay", "error"]) {
        audio.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once: true });
      }
    });
  }

  play(at: number): void {
    this.wanted = true;
    const { audio } = this;
    if (!audio) return this.playBuffer(at);
    this.go(at);
    // an old browser returns nothing
    (audio.play() as Promise<void> | undefined)?.catch((e: DOMException) => {
      if (audio !== this.audio || !this.wanted) return;
      if (e?.name === "NotAllowedError") {
        this.wanted = false;
        this.on.blocked();
      } else if (e?.name === "NotSupportedError") this.giveUpElement(at);
      // any other says that a later call took the place of this one
    });
  }

  pause(): void {
    this.wanted = false;
    this.audio?.pause();
    this.stopBuffer();
  }

  /** Moves a sound that is playing. It is not paused for it: many pauses in a row are what a phone's audio trips over. */
  seek(to: number): void {
    if (!this.wanted) return;
    if (!this.audio) this.playBuffer(to);
    else if (this.audio.paused) this.play(to);
    else this.go(to);
  }

  setRate(rate: number, now = performance.now()): void {
    const { audio } = this;
    if (audio) {
      audio.preservesPitch = audio.mozPreservesPitch = audio.webkitPreservesPitch = true;
      // a new source starts at the default
      audio.defaultPlaybackRate = audio.playbackRate = rate;
      this.rate = rate;
      return;
    }
    const at = this.wanted ? this.time(now) : null;
    this.rate = rate;
    if (at !== null) this.playBuffer(at);
  }

  /** Where the sound is, or null while it is not yet where it was sent. */
  time(now: number): number | null {
    if (!this.audio) return this.bufferTime(now);
    const { audio, sent } = this;
    const time = audio.currentTime;
    if (sent) {
      const waited = now - sent.at;
      const latest = sent.to + NEAR + Math.max(0, waited / 1000) * this.rate;
      const there = !audio.seeking && audio.readyState >= 2 && time >= sent.to - NEAR && time <= latest;
      if (!there) {
        if (waited > PATIENCE) return this.giveUpElement(sent.to);
        if (waited > ASK_AGAIN && !sent.again) {
          sent.again = true;
          this.put(sent.to);
        }
        return null;
      }
      this.sent = null;
      this.last = { time, since: now };
    }
    if (audio.ended) return this.track!.duration;
    if (time !== this.last.time) this.last = { time, since: now };
    // it says that it plays, but it does not move
    else if (now - this.last.since > PATIENCE) return this.giveUpElement(time);
    return audio.paused ? null : time;
  }

  dispose(): void {
    this.pause();
    this.dropElement();
    this.track = null;
    this.silent = true;
  }

  private go(to: number): void {
    const { audio } = this;
    if (!audio) return;
    if (!this.sent && !audio.seeking && audio.readyState >= 2 && Math.abs(audio.currentTime - to) < 0.02) {
      // already there, so the wait for it to move starts now
      this.last = { time: audio.currentTime, since: performance.now() };
      return;
    }
    this.sent = { to, at: performance.now(), again: false };
    this.put(to);
  }

  private put(to: number): void {
    try {
      this.audio!.currentTime = to;
    } catch {
      // nothing is loaded yet: loadedmetadata puts it there
    }
  }

  private giveUpElement(at: number): number | null {
    console.warn("drawcast: the audio element is stuck, so the sound goes on without it");
    this.useBuffer = true;
    this.dropElement();
    const to = Math.max(0, at);
    if (this.wanted) this.playBuffer(to);
    return this.wanted ? to : null;
  }

  private dropElement(): void {
    const { audio, url } = this;
    this.audio = this.url = this.sent = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (url) URL.revokeObjectURL(url);
  }

  private playBuffer(at: number): void {
    this.stopBuffer();
    const since = performance.now();
    this.from = { time: at, clock: since / 1000, since };
    if (this.silent || !this.track) return;
    try {
      const context = this.context();
      // an iPhone with its ringer off would play this in silence
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "playback";
      if (context.state !== "running") void context.resume().catch(() => {});
      this.from.clock = context.currentTime;
      if (at >= this.track.duration) return;
      const source = context.createBufferSource();
      source.buffer = this.track;
      source.playbackRate.value = this.rate;
      source.connect(context.destination);
      source.start(0, at);
      this.source = source;
    } catch {
      this.silent = true;
      this.from.clock = since / 1000;
    }
  }

  private bufferTime(now: number): number | null {
    const { from, rate } = this;
    if (!this.silent && this.track) {
      const context = this.context();
      if (context.state === "running") return from.time + Math.max(0, context.currentTime - from.clock) * rate;
      if (now - from.since <= PATIENCE) return null;
      this.stopBuffer();
      this.silent = true;
      from.clock = now / 1000;
    }
    // a frame's time can be from just before this began
    return from.time + Math.max(0, now / 1000 - from.clock) * rate;
  }

  private stopBuffer(): void {
    const { source } = this;
    this.source = null;
    if (!source) return;
    try {
      source.stop();
    } catch {
      // it has stopped by itself
    }
    source.disconnect();
  }
}
