/**
 * Script + audio timing -> a function from time to what is on the canvas.
 *
 * Every element has a track: a list of segments, each animating the element for a while and leaving it in
 * a final state. A frame is each track's latest segment evaluated at that time. Actions only ever append
 * segments, so the result is a pure function of time and any frame can be rendered on its own.
 */
import { type Action, type CameraSpec, type ColorName, DEFAULT_CANVAS, type ElementSpec, type Enter, type FlowSpec, imageKey, type Motion, PALETTE, type SceneFill, type Point, type Script, type StepAudio, type TextAlign, type UpdateSpec, alignOffset } from "../shared/types.ts";
import { findPhrase, tokens } from "../shared/text.ts";
import { emojiKey, swapKey } from "../shared/images.ts";
import * as E from "./elements.ts";
import { axesImageKey, axesLayout } from "../shared/axes.ts";
import type { El, Rect } from "./elements.ts";
import { type Pt, clamp, dragEase, lerp, lerpColor, minJerk, partialPolyline, polylineLength, reversePath, subPath } from "./motion.ts";

/** Silence before the first step, between spoken steps, and after the last one. */
const LEAD_IN = 0.5;
const STEP_GAP = 0.35;
const TAIL = 1.0;
/** A step may start while the previous one's last stroke is finishing. */
const OVERLAP = 0.3;
/** A step is looked at this long before the next one begins, when its strokes have landed. */
const STEP_END = 0.05;
const SECONDS_PER_CHAR = 0.04;
const FADE = 0.4;
const POINTER_TRAIL = 0.22;
/** How long an element takes to travel along a path, unless told. */
const ALONG = 1.2;
/** How fast a sent dot runs along its path, in canvas units a second, and the least and most it takes. */
const SEND_SPEED = 700;
const SEND_TIME: [number, number] = [0.45, 1.6];
/** How much a pulse swells an element. */
const PULSE = 0.14;
const POP = 0.45;
/** A number that changes counts up or down to its new value for this long. */
const COUNT = 1.2;
/** Members of a crowd appear this far apart, and a crowd of any size within this long. */
const CROWD_GAP = 0.05;
const CROWD_TIME = 1.2;
/** Within a scene the view closes in by this much, ever more slowly, so that no picture stands quite still. */
const PUSH_IN = 0.05;
const PUSH_IN_TIME = 7;
const FLOW_SPEED = 170;
const FLOW_GAP = 90;
const BURST = 0.9;
const BURST_SPARKS = 14;
/** Captions cover the bottom of the picture: what a camera fits is kept above them. */
const CAPTION_SHARE = 0.14;

interface Seg {
  /** the step (0-based) whose action made it */
  step?: number;
  t0: number;
  t1: number;
  /** the element once the segment is over; null = removed */
  end: El | null;
  fn?: (t: number) => El;
}

interface ViewSeg {
  step: number;
  t0: number;
  t1: number;
  from: Rect;
  to: Rect;
}

interface PointerSeg {
  step: number;
  t0: number;
  t1: number;
  at: (u: number, time: number, upTo: number) => Pt | undefined;
  color?: string;
}

interface MotionSeg {
  step: number;
  t0: number;
  kind: Motion;
  /** where in its cycle it starts, so that a crowd does not move as one */
  phase: number;
}

interface FlowSeg {
  step: number;
  t0: number;
  t1: number;
  /** the line or arrow it runs along, or the path itself */
  id: string | null;
  path?: Pt[];
  spec: Omit<FlowSpec, "along">;
}

interface BurstSeg {
  step: number;
  t0: number;
  center: Pt;
  radius: number;
  colors: string[];
  emoji?: string;
}

/** What an arrow is attached to at each end, so it can follow when that element moves. */
interface Link {
  spec: ElementSpec;
  from: string | Pt;
  to: string | Pt;
}

export interface ImageInfo {
  fileId: string;
  width: number;
  height: number;
}

/** The picture of a formula in one colour, with its size in em; nothing for LaTeX the script does not use. */
export type FormulaFile = (tex: string, color: string) => ImageInfo | undefined;

export interface Pointer {
  x: number;
  y: number;
  trail: Pt[];
  alpha: number;
  color?: string;
}

export interface Frame {
  elements: El[];
  view: Rect;
  /** the laser pointer and any sent dots on their way */
  pointers: Pointer[];
  /** the scene's background, top and bottom; null for the canvas's own */
  fill: SceneFill | null;
  caption: string | null;
}

/** How far a timeline has got. */
export interface Schedule {
  /** When the narration of each step scheduled so far starts. */
  stepStarts: number[];
  /** When each of those steps ends: just before the next one begins, and for the last step the end of the video. */
  stepEnds: number[];
  /**
   * When everything each step does is over: its narration, and every action it started, the last of
   * which may run on into the next step. `frameAt(stepDone[i], i)` is the canvas as step i finishes.
   */
  stepDone: number[];
  duration: number;
}

export interface Timeline {
  schedule: Schedule;
  /** With upTo, include only actions through that step (0-based). */
  frameAt(t: number, upTo?: number): Frame;
}

const progress = (t: number, t0: number, t1: number) => (t1 > t0 ? clamp((t - t0) / (t1 - t0), 0, 1) : 1);
const asPt = (p: Point): Pt => ({ x: p[0], y: p[1] });
const list = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);

/** 0 to 1 with a small overshoot, for something that pops in. */
const popEase = (u: number) => 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;

/** A repeatable number from 0 to 1 for an id. */
const chance = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((Math.imul(h ^ (h >>> 15), 2246822507) ^ (h >>> 13)) >>> 0) / 4294967296;
};

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

/** When two texts differ only by a number in the same words, the text on the way from one to the other. */
function counting(from: string, to: string): ((u: number) => string) | null {
  const a = from.match(NUMBER), b = to.match(NUMBER);
  if (a?.length !== 1 || b?.length !== 1 || from === to || from.replace(NUMBER, "#") !== to.replace(NUMBER, "#")) return null;
  const [start, end] = [a[0], b[0]].map((n) => Number(n.replaceAll(",", "")));
  const decimals = b[0].split(".")[1]?.length ?? 0;
  const commas = a[0].includes(",") || b[0].includes(",");
  return (u) => to.replace(b[0], () => lerp(start, end, u).toLocaleString("en-US", { useGrouping: commas, minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
}

/** Where an element that keeps moving is at time `t`. A path only shifts; anything else may also turn or swell. */
function moved(el: El, m: MotionSeg, t: number): El {
  const s = t - m.t0;
  const k = clamp(s / 0.6, 0, 1);
  const wave = (seconds: number, shift = 0) => Math.sin((2 * Math.PI * s) / seconds + (m.phase + shift) * 2 * Math.PI) * k;
  const turn = (angle: number) => (el.points ? el : { ...el, angle: el.angle + angle });
  switch (m.kind) {
    case "float": return E.translate(el, 0, 9 * wave(3.2));
    case "sway": return turn(0.09 * wave(2.6));
    case "spin": return turn((s * 2 * Math.PI) / 5);
    case "shake": return E.translate(turn(0.05 * wave(0.23)), 5 * wave(0.17), 4 * wave(0.13, 0.3));
    case "wander": return E.translate(turn(0.12 * wave(3.7)), 16 * wave(4.3), 13 * wave(3.1, 0.25));
    case "blink": return { ...el, opacity: el.opacity * (1 - 0.65 * k * Math.sin(Math.PI * (s / 1.1 + m.phase)) ** 2) };
    case "beat": {
      if (el.points) return { ...el, strokeWidth: el.strokeWidth * (1 + 0.6 * Math.abs(wave(1.1))) };
      const scale = 1 + 0.09 * k * Math.max(0, Math.sin((2 * Math.PI * s) / 1.1)) ** 2;
      return E.centerOn({ ...el, width: el.width * scale, height: el.height * scale, ...(el.type === "text" ? { fontSize: el.fontSize * scale } : {}) }, E.center(el));
    }
    default: return el;
  }
}

/** Cut a string at `i` UTF-16 units without splitting a surrogate pair. */
const cut = (s: string, i: number) => {
  const code = s.charCodeAt(i - 1);
  return s.slice(0, code >= 0xd800 && code <= 0xdbff ? i + 1 : i);
};

/**
 * Excalidraw wraps a label by putting line breaks into it. Maps each position in the text as typed to the
 * position in the wrapped text, so a label can be typed out and wrap the way the finished one does.
 */
function wrapMap(original: string, wrapped: string): number[] {
  const map = [0];
  let j = 0;
  for (const c of original) {
    while (j < wrapped.length && wrapped[j] === "\n" && c !== "\n" && c !== " ") j++;
    if (j < wrapped.length && (wrapped[j] === c[0] || (c === " " && wrapped[j] === "\n"))) j += c.length;
    for (let k = 0; k < c.length; k++) map.push(j);
  }
  map[map.length - 1] = wrapped.length;
  return map;
}

class Builder {
  tracks = new Map<string, Seg[]>();
  order: string[] = [];
  indices = new Map<string, string>();
  /** elements on the canvas after everything compiled so far */
  cur = new Map<string, El>();
  labels = new Map<string, string>();
  links = new Map<string, Link>();
  /** the formulas on the canvas, as they are now: an update can change the LaTeX and the colour */
  math = new Map<string, ElementSpec>();
  plots = new Map<string, ReturnType<typeof E.parameterizedLine>>();
  views: ViewSeg[] = [];
  pulses: { step: number; t0: number; t1: number; ids: string[] }[] = [];
  pointers: PointerSeg[] = [];
  scenes: { step: number; t0: number; fill: SceneFill }[] = [];
  /** the labels of elements that are in front */
  fronts = new Set<string>();
  motions = new Map<string, MotionSeg[]>();
  flows: FlowSeg[] = [];
  bursts: BurstSeg[] = [];
  /** the step (0-based) being compiled */
  step = 0;
  /** when each element has finished being drawn in */
  drawn = new Map<string, number>();
  /** each element as it was added, to build its label again when the label changes */
  specs = new Map<string, ElementSpec>();
  /** whether captions cover the bottom of the picture */
  captions: boolean;
  canvas: Rect;
  images: Map<string, ImageInfo>;
  formula: FormulaFile;

  constructor(canvas: Rect, images: Map<string, ImageInfo>, formula: FormulaFile, captions: boolean) {
    this.canvas = canvas;
    this.captions = captions;
    this.images = images;
    this.formula = formula;
  }

  private seg(id: string, seg: Seg) {
    if (!this.tracks.has(id)) {
      this.tracks.set(id, []);
      this.indices.set(id, E.fractionalIndex(this.order.length));
      this.order.push(id);
    }
    const index = this.indices.get(id)!;
    const { fn, end } = seg;
    this.tracks.get(id)!.push({ ...seg, step: this.step, end: end && { ...end, index }, fn: fn && ((t) => ({ ...fn(t), index })) });
    if (end) this.cur.set(id, { ...end, index });
    else this.cur.delete(id);
  }

  /** Runs an action starting at `t0` and returns when it is over. */
  run(a: Action, t0: number): number {
    if (a.add) {
      let crowd: { id: string; t0: number; gap: number; n: number } | null = null;
      return list(a.add).reduce((t, spec) => {
        const before = t;
        if (spec.batch !== undefined) {
          if (crowd?.id !== spec.batch) {
            const size = list(a.add!).filter((other) => other.batch === spec.batch).length;
            crowd = { id: spec.batch, t0: t, gap: (spec.enter ?? a.enter) === "none" ? 0 : Math.min(CROWD_GAP, CROWD_TIME / size), n: 0 };
          }
          t = crowd.t0 + crowd.gap * crowd.n++;
        } else crowd = null;
        if (spec.type === "arrow") {
          for (const ref of [spec.from, spec.to]) if (typeof ref === "string") t = Math.max(t, this.drawn.get(ref) ?? t);
        }
        const enter = spec.enter ?? a.enter ?? (spec.batch === undefined ? "draw" : "pop");
        const end = this.add(spec, t, enter, a.duration);
        this.drawn.set(spec.id, end);
        if (spec.motion) this.move(spec.id, spec.motion, end, spec.batch !== undefined);
        return spec.batch === undefined ? end : Math.max(before, end);
      }, t0);
    }
    // Nothing is changed before it has been drawn: an action whose phrase is spoken while what it acts on
    // is still being drawn (or waits to be) starts once that is done, and does not get undone by the drawing.
    t0 = Math.max(t0, ...this.targets(a).map((id) => this.drawn.get(id) ?? t0));
    if (a.update) {
      let end = t0;
      for (const change of list(a.update)) {
        const counts = typeof change.text === "string" && list(change.id).some((id) => counting(this.cur.get(id)?.originalText ?? "", change.text!));
        end = Math.max(end, this.update(change, t0, a.duration ?? (change.along ? ALONG : counts ? COUNT : FADE)));
        if (change.motion) for (const id of list(change.id)) if (this.cur.has(id)) this.move(id, change.motion, t0, list(change.id).length > 1);
      }
      return end;
    }
    if (a.remove) return this.remove(list(a.remove), t0, a.duration ?? 0.3);
    if (a.camera) return this.camera(a.camera, t0, a.duration ?? 0.8);
    if (a.point) return this.point(a.point, t0, a.duration ?? 1.2);
    if (a.send) return this.send(a.send, t0, a.duration);
    if (a.pulse) return this.pulse(list(a.pulse), t0, a.duration ?? 0.6);
    if (a.flow) return this.flow(a.flow, t0);
    if (a.burst) return this.burst(a.burst, t0);
    return t0;
  }

  /** The ids an action other than `add` acts on, or follows. */
  private targets(a: Action): string[] {
    const ids = (v: unknown) => [v].flat().filter((x): x is string => typeof x === "string");
    if (a.update) return list(a.update).flatMap((change) => [...ids(change.id), ...ids(change.along)]);
    if (a.remove) return ids(a.remove);
    if (a.pulse) return ids(a.pulse);
    if (a.point) return ids(a.point);
    if (a.send) return ids(typeof a.send === "object" && !Array.isArray(a.send) ? a.send.along : a.send);
    if (a.flow) return ids(typeof a.flow === "object" && !Array.isArray(a.flow) ? a.flow.along : a.flow);
    if (a.burst) return ids(typeof a.burst === "object" && !Array.isArray(a.burst) ? a.burst.from : a.burst);
    if (a.camera && typeof a.camera === "object" && "fit" in a.camera && a.camera.fit !== "all") return a.camera.fit;
    return [];
  }

  // ---------------------------------------------------------------- add

  private end(ref: string | Point | undefined): E.End | null {
    if (Array.isArray(ref)) return asPt(ref);
    return (ref !== undefined && this.geometry(this.cur.get(ref))) || null;
  }

  private geometry(el?: El): El | undefined {
    if (el?.plotParameter === undefined) return el;
    return this.plots.get(el.id)!(el);
  }

  private build(spec: ElementSpec): El[] {
    switch (spec.type) {
      case "rectangle":
      case "ellipse":
      case "diamond":
        return E.makeShape(spec);
      case "slice":
        return E.makeSlice(spec);
      case "text":
        return [E.makeText(spec)];
      case "math": {
        const file = this.formula(spec.tex ?? "", spec.strokeColor ?? E.DEFAULT_STROKE);
        return file ? [E.makeMath(spec, file)] : [];
      }
      case "line":
        return [E.makeLine(spec)];
      case "axes": {
        const file = this.images.get(axesImageKey(spec.id));
        if (!file) return [];
        const { left, top, width, height } = axesLayout(spec);
        return [E.makeImage({ ...spec, x: spec.x! + left, y: spec.y! + top, width, height }, file.fileId)];
      }
      case "freedraw":
        return [E.makeFreedraw(spec)];
      case "arrow": {
        const from = this.end(spec.from);
        const to = this.end(spec.to);
        return from && to ? E.makeArrow(spec, from, to) : [];
      }
      case "image": {
        const file = this.images.get(imageKey(spec));
        if (!file) return [];
        const width = spec.width ?? (spec.height === undefined ? file.width : spec.height * file.width / file.height);
        return E.makeNamedImage({ ...spec, width, height: spec.height ?? (width * file.height) / file.width }, file.fileId);
      }
    }
  }

  private add(spec: ElementSpec, t0: number, enter: Enter, duration?: number): number {
    const [el, boundText] = this.build(spec);
    if (!el) return t0;
    const label: El | undefined = boundText && { ...boundText, opacity: el.opacity };
    if (spec.type === "arrow") {
      const ref = (r: string | Point) => (Array.isArray(r) ? asPt(r) : r);
      this.links.set(el.id, { spec, from: ref(spec.from!), to: ref(spec.to!) });
    }
    if (label) this.labels.set(el.id, label.id);
    if (label && spec.front) this.fronts.add(label.id);
    if (spec.type === "math") this.math.set(el.id, spec);
    if (spec.type === "line" && spec.p !== undefined) this.plots.set(el.id, E.parameterizedLine(spec, el));
    this.specs.set(el.id, spec);

    if (enter === "none" || (enter === "fade" && duration === 0)) {
      for (const e of [el, label]) if (e) this.seg(e.id, { t0, t1: t0, end: e });
      return t0;
    }
    // a picture pops in; scenery as wide as the board only fades
    if ((enter === "pop" || (enter === "draw" && spec.type === "image")) && !el.points && el.width < this.canvas.w * 0.7) {
      const t1 = t0 + (duration ?? POP);
      const c = E.center(el);
      this.seg(el.id, { t0, t1, end: el, fn: (t) => {
        const u = progress(t, t0, t1), scale = 0.5 + 0.5 * popEase(u);
        return E.centerOn({ ...el, width: el.width * scale, height: el.height * scale, opacity: el.opacity * clamp(u * 3, 0, 1), ...(el.type === "text" ? { fontSize: el.fontSize * scale } : {}) }, c);
      } });
      if (label) this.seg(label.id, { t0, t1, end: label, fn: (t) => ({ ...label, opacity: label.opacity * minJerk(progress(t, t0, t1)) }) });
      return t1;
    }
    if (enter === "fade" || enter === "pop" || spec.type === "image") {
      const t1 = t0 + (duration ?? FADE);
      for (const e of [el, label]) {
        if (e) this.seg(e.id, { t0, t1, end: e, fn: (t) => ({ ...e, opacity: e.opacity * minJerk(progress(t, t0, t1)) }) });
      }
      return t1;
    }
    if (spec.type === "math") {
      // written from left to right, about as fast as text of that width is typed
      const t1 = t0 + (duration ?? clamp((el.width / (spec.fontSize ?? 20)) * 0.07, 0.4, 2));
      this.seg(el.id, { t0, t1, end: el, fn: this.writing(el, t0, t1) });
      return t1;
    }

    // drawn: the element first, then its label typed into it
    const typed = label ?? (spec.type === "text" ? el : null);
    const typing = typed ? clamp([...typed.originalText].length * SECONDS_PER_CHAR, 0.25, 2.4) : 0;
    const drawing = typed === el ? 0 : this.strokeSeconds(el);
    const scale = duration === undefined ? 1 : duration / (drawing + typing);
    const tDrawn = t0 + drawing * scale;
    const t1 = tDrawn + typing * scale;
    if (typed !== el) this.seg(el.id, { t0, t1: tDrawn, end: el, fn: this.stroke(el, t0, tDrawn) });
    if (typed) this.seg(typed.id, { t0: tDrawn, t1, end: typed, fn: this.typing(typed, tDrawn, t1) });
    return t1;
  }

  private strokeSeconds(el: El): number {
    if (el.type === "freedraw") return clamp(polylineLength(E.absolutePoints(el)) / 600, 0.4, 2.2);
    if (el.points) return clamp(0.3 + polylineLength(E.absolutePoints(el)) / 1100, 0.35, 1.4);
    return clamp(0.3 + Math.hypot(el.width, el.height) / 1400, 0.4, 0.9);
  }

  /** The element being drawn: a shape dragged out from its corner, a path growing from its start. */
  private stroke(el: El, t0: number, t1: number): (t: number) => El {
    if (E.isSlice(el)) {
      return (t) => {
        const u = minJerk(progress(t, t0, t1));
        return { ...el, share: el.share * u, opacity: u > 0 ? el.opacity : 0 };
      };
    }
    if (!el.points) {
      return (t) => {
        const u = dragEase(progress(t, t0, t1));
        return { ...el, width: Math.max(1, el.width * u), height: Math.max(1, el.height * u) };
      };
    }
    const pts = E.scenePoints(el);
    const ease = el.type === "arrow" ? (u: number) => clamp(dragEase(u, 0.03), 0, 1) : minJerk;
    return (t) => ({
      ...E.withPath(el, partialPolyline(pts, ease(progress(t, t0, t1)))),
      angle: 0,
      // an arrow is attached, and a closed line filled, once the stroke arrives
      ...(el.type === "arrow" ? { endBinding: null } : {}),
      ...(el.type === "line" ? { backgroundColor: "transparent", closeSegments: false } : {}),
    });
  }

  private typing(el: El, t0: number, t1: number): (t: number) => El {
    const original: string = el.originalText;
    const map = wrapMap(original, el.text);
    return (t) => {
      const k = Math.floor(progress(t, t0, t1) * original.length);
      return { ...el, text: cut(el.text, map[k]), originalText: cut(original, k) };
    };
  }

  /** A formula being written: its picture is uncovered from the left, the way a line of text grows. */
  private writing(el: El, t0: number, t1: number): (t: number) => El {
    return (t) => {
      const u = Math.max(progress(t, t0, t1), 0.01);
      return { ...el, width: el.width * u, crop: { ...el.crop, width: el.crop.width * u } };
    };
  }

  // ---------------------------------------------------------------- update

  /** Which point of a text or a formula its `x` is; undefined for everything placed by its left edge. */
  private align(el: El): TextAlign | undefined {
    return this.math.get(el.id)?.textAlign ?? (el.type === "text" && !el.containerId ? el.textAlign : undefined);
  }

  private latest(id: string, t: number, upTo = Infinity): Seg | undefined {
    let latest: Seg | undefined;
    for (const seg of this.tracks.get(id) ?? []) {
      if ((seg.step ?? 0) <= upTo && seg.t0 <= t && (!latest || seg.t0 >= latest.t0)) latest = seg;
    }
    return latest;
  }

  private overlapping(id: string, t: number): Seg | undefined {
    const seg = this.latest(id, t);
    return seg && seg.t1 > t && seg.end ? seg : undefined;
  }

  private sample(id: string, t: number, upTo: number): El | undefined {
    const seg = this.latest(id, t, upTo);
    return seg && (t < seg.t1 && seg.fn ? seg.fn(t) : seg.end ?? undefined);
  }

  /** An overlapping update takes over only the properties it changes. Earlier animations can finish independently. */
  private animate(base: El, end: El, t0: number, t1: number, fn: (t: number) => El, transient: string[] = []): (t: number) => El {
    const previous = this.overlapping(base.id, t0);
    if (previous?.fn) {
      const changed = [...new Set([...Object.keys(end).filter((key) => end[key] !== base[key]), ...transient])];
      const current = fn;
      const finishes = t1;
      fn = (t) => {
        const behind = t < previous.t1 ? previous.fn!(t) : previous.end!;
        const front = t < finishes ? current(t) : end;
        const el = { ...behind };
        for (const key of changed) el[key] = front[key];
        return el;
      };
      t1 = Math.max(t1, previous.t1);
    }
    this.seg(base.id, { t0, t1, end, fn });
    return fn;
  }

  private update(u: UpdateSpec, t0: number, duration: number): number {
    const t1 = t0 + duration;
    const ease = (t: number) => minJerk(progress(t, t0, t1));
    /** each updated element as a function of time, for the labels and arrows that follow it */
    const moving = new Map<string, (t: number) => El>();
    /** the new label of each element whose label changes */
    const relabel = new Map<string, El>();

    for (const id of list(u.id)) {
      const base = this.cur.get(id);
      if (!base) continue;
      const start = this.overlapping(id, t0)?.fn?.(t0) ?? base;
      let target: El = { ...base };
      const spec = this.specs.get(id)!;
      if (u.p !== undefined) target.plotParameter = u.p;
      if (u.color && (["rectangle", "diamond", "ellipse", "slice"].includes(spec.type) || (spec.type === "line" && spec.closed))) {
        target.backgroundColor = PALETTE[u.color][1];
      }
      for (const key of E.STYLE_KEYS) if (u[key] !== undefined) target[key] = u[key];
      if (base.points) {
        target = E.translate(target, u.dx ?? 0, u.dy ?? 0);
        // an arrow that was moved by hand no longer follows its ends
        if (base.type === "arrow" && (u.dx || u.dy)) target.startBinding = target.endBinding = null;
      } else {
        target.y = (u.y ?? base.y) + (u.dy ?? 0);
        target.width = u.width ?? base.width;
        target.height = u.height ?? base.height;
      }
      const count = u.text !== undefined && base.type === "text" ? counting(base.originalText, u.text) : null;
      if ((u.text !== undefined || u.fontSize !== undefined) && base.type === "text" && !base.containerId) {
        const fontSize = u.fontSize ?? base.fontSize;
        const rebuilt = E.makeText({ id, type: "text", x: target.x, y: target.y, text: u.text ?? base.originalText, fontSize, fontFamily: E.fontName(base.fontFamily), textAlign: base.textAlign });
        target = { ...target, text: rebuilt.text, originalText: rebuilt.originalText, width: rebuilt.width, height: rebuilt.height, fontSize };
      }
      const swapped = u.svg && base.type === "image" ? this.images.get(swapKey(u.svg))?.fileId : undefined;
      if (swapped) target.fileId = swapped;
      const formula = this.math.get(id);
      const retypeset = formula && u.tex !== undefined && u.tex !== formula.tex;
      if (formula && (retypeset || u.strokeColor !== undefined || u.fontSize !== undefined)) {
        const spec = { ...formula, tex: u.tex ?? formula.tex, strokeColor: u.strokeColor ?? formula.strokeColor, fontSize: u.fontSize ?? formula.fontSize };
        const [rebuilt] = this.build(spec);
        if (rebuilt) {
          this.math.set(id, spec);
          target = { ...target, fileId: rebuilt.fileId, crop: rebuilt.crop, width: rebuilt.width, height: rebuilt.height };
        }
      }
      if (!base.points) {
        // `x` is the point the element was placed by, which for centred text or a centred formula is its
        // middle: that point stays put when the content, and with it the width, changes
        const align = this.align(base);
        target.x = (u.x ?? base.x + alignOffset(base.width, align)) - alignOffset(target.width, align) + (u.dx ?? 0);
      }
      // travelling: the element's middle follows the path, from where it is now, to the path's end
      let route: Pt[] | null = null;
      if (u.along !== undefined && !base.points) {
        const source = typeof u.along === "string" ? this.geometry(this.cur.get(u.along)) : null;
        const breaks = u.breaks && new Set(u.breaks);
        const all = Array.isArray(u.along) ? u.along.map((p, i) => ({ ...asPt(p), move: breaks?.has(i) })) : source?.points ? E.scenePoints(source) : null;
        if (all && all.length > 1) {
          const path = subPath(all, ...(u.span ?? [0, 1]));
          const here = E.center(start);
          route = Math.hypot(path[0].x - here.x, path[0].y - here.y) > 1 ? [here, ...path] : path;
          const last = route[route.length - 1];
          target.x = last.x - target.width / 2;
          target.y = last.y - target.height / 2;
        }
      }
      if (u.label !== undefined) {
        const old = this.cur.get(this.labels.get(id) ?? "");
        if (old) {
          const pts = base.points && E.absolutePoints(base);
          const geometry = pts ? { from: [pts[0].x, pts[0].y] as Point, to: [pts.at(-1)!.x, pts.at(-1)!.y] as Point } : { x: target.x, y: target.y, width: target.width, height: target.height };
          const [, rebuilt] = this.build({ ...spec, ...geometry, label: u.label });
          relabel.set(id, rebuilt ? { ...old, text: rebuilt.text, originalText: rebuilt.originalText, width: rebuilt.width, height: rebuilt.height } : { ...old, text: "", originalText: "", width: 0 });
        }
      }
      const blend = (t: number): El => {
        const k = ease(t);
        const width = lerp(start.width, target.width, k);
        const height = lerp(start.height, target.height, k);
        const on = route && partialPolyline(route, k).at(-1)!;
        return {
          ...target,
          x: on ? on.x - width / 2 : lerp(start.x, target.x, k),
          y: on ? on.y - height / 2 : lerp(start.y, target.y, k),
          width,
          height,
          opacity: lerp(start.opacity, target.opacity, k),
          angle: lerp(start.angle, target.angle, k),
          ...(u.p !== undefined ? { plotParameter: lerp(start.plotParameter ?? spec.p!, u.p, k) } : {}),
          strokeColor: lerpColor(start.strokeColor, target.strokeColor, k),
          backgroundColor: lerpColor(start.backgroundColor, target.backgroundColor, k),
          ...(base.type === "text" ? { fontSize: lerp(start.fontSize, target.fontSize, k) } : {}),
          ...(count ? { text: count(k), originalText: count(k) } : {}),
        };
      };
      let fn = blend;
      if (swapped) {
        fn = (t) => ({ ...blend(t), fileId: ease(t) < 0.5 ? base.fileId : swapped });
      } else if (retypeset) {
        // one picture cannot turn into another, so the old formula fades out and the new one in
        fn = (t) => {
          const k = ease(t);
          const shown = k < 0.5 ? base : target;
          return { ...shown, opacity: shown.opacity * Math.abs(1 - 2 * k) };
        };
      } else if (formula && target.fileId !== base.fileId) {
        // a formula's colour is in its picture: on the way from one colour to the other, each shade is a picture
        fn = (t) => {
          const el = blend(t);
          return { ...el, fileId: this.formula(formula.tex ?? "", el.strokeColor)?.fileId ?? el.fileId };
        };
      }
      const transient = [...(retypeset ? ["opacity"] : []), ...(route ? ["x", "y"] : [])];
      moving.set(id, this.animate(base, target, t0, t1, fn, transient));
    }

    for (const [id, fn] of moving) {
      const label = this.cur.get(this.labels.get(id) ?? "");
      if (!label) continue;
      // a label keeps its place in the middle of its shape (or, on an arrow, of its path)
      const next = relabel.get(id);
      // a label is drawn in its shape's stroke colour, and changes colour with it
      const color = (t: number) => (u.strokeColor !== undefined ? { strokeColor: lerpColor(label.strokeColor, u.strokeColor, ease(t)) } : {});
      const follow = (t: number) => {
        const el = fn(t);
        const angle = el.type === "arrow" ? label.angle : el.angle;
        if (!next) return { ...E.centerOn(label, E.labelCenter(el)), opacity: el.opacity, angle, ...color(t) };
        // the old words fade out and the new ones in
        const k = ease(t);
        return { ...E.centerOn(k < 0.5 ? label : next, E.labelCenter(el)), opacity: el.opacity * Math.abs(1 - 2 * k), angle, ...color(t) };
      };
      const end = this.cur.get(id)!;
      const finalLabel = { ...E.centerOn(next ?? label, E.labelCenter(end)), angle: end.type === "arrow" ? label.angle : end.angle, opacity: end.opacity, ...color(t1) };
      this.animate(label, finalLabel, t0, t1, follow, next ? ["opacity"] : []);
    }
    for (const [id, link] of this.links) {
      const base = this.cur.get(id);
      if (!base || ![base.startBinding, base.endBinding].some((binding) => binding && moving.has(binding.elementId))) continue;
      const arrow = this.attachedArrow(base, link, this.cur);
      this.cur.set(id, arrow);
      const label = this.cur.get(this.labels.get(id) ?? "");
      if (label) this.cur.set(label.id, E.centerOn(label, E.pathMiddle(arrow)));
    }
    return t1;
  }

  private attachedArrow(el: El, link: Link, elements: Map<string, El>): El {
    const pts = E.absolutePoints(el);
    const end = (binding: El | null, ref: string | Pt, fallback: Pt) =>
      (binding && elements.get(binding.elementId)) ?? (typeof ref === "string" ? fallback : ref);
    const from = end(el.startBinding, link.from, pts[0]);
    const to = end(el.endBinding, link.to, pts[pts.length - 1]);
    return {
      ...E.withPath(el, E.arrowCourse(from, to, (link.spec.via ?? []).map(asPt), link.spec.rounded)),
      startBinding: E.isPoint(from) ? null : el.startBinding,
      endBinding: E.isPoint(to) ? null : el.endBinding,
    };
  }

  /** Attach both ends to the shapes visible in this frame, including when separate actions move them at once. */
  private placed(elements: El[], t: number, upTo: number): Map<string, El> {
    const present = new Map<string, El>();
    for (const el of elements) {
      const drawn = this.geometry(el);
      if (drawn) present.set(el.id, drawn);
    }
    for (const pulse of this.pulses) {
      if (pulse.step > upTo || t <= pulse.t0 || t >= pulse.t1) continue;
      const swell = Math.sin(Math.PI * progress(t, pulse.t0, pulse.t1)) ** 2;
      const scale = 1 + PULSE * swell;
      for (const id of pulse.ids) {
        const el = present.get(id);
        if (!el) continue;
        if (el.points) present.set(id, { ...el, strokeWidth: el.strokeWidth * (1 + 1.5 * swell) });
        else present.set(id, E.centerOn({ ...el, width: el.width * scale, height: el.height * scale, ...(el.type === "text" ? { fontSize: el.fontSize * scale } : {}) }, E.center(el)));
      }
    }
    for (const [id, motions] of this.motions) {
      const el = present.get(id);
      if (!el) continue;
      let motion: MotionSeg | undefined;
      for (const m of motions) if (m.step <= upTo && m.t0 <= t) motion = m;
      if (motion) present.set(id, moved(el, motion, t));
    }
    for (const el of elements) {
      if (el.type !== "arrow" || !(el.startBinding || el.endBinding) || t < this.drawn.get(el.id)!) continue;
      present.set(el.id, this.attachedArrow(present.get(el.id)!, this.links.get(el.id)!, present));
    }
    for (const el of elements) {
      const owner = present.get(el.containerId ?? el.sliceId);
      if (owner) present.set(el.id, E.centerOn(present.get(el.id)!, E.labelCenter(owner)));
    }
    return present;
  }

  frameElements(elements: El[], t: number, upTo: number): El[] {
    return E.withBindings(E.visibleSegments([...this.placed(elements, t, upTo).values()].map(E.visibleSlice)));
  }

  /** A pointer samples its own target and any attached ends at each instant in its trail. */
  private pointerTarget(id: string, t: number, upTo: number): El | undefined {
    const el = this.sample(id, t, upTo);
    if (!el) return undefined;
    const ends = [el.startBinding, el.endBinding].flatMap((binding) => binding ? (this.sample(binding.elementId, t, upTo) ?? []) : []);
    return this.placed([el, ...ends], t, upTo).get(id);
  }

  // ---------------------------------------------------------------- remove

  private remove(ids: string[], t0: number, duration: number): number {
    const t1 = t0 + duration;
    const gone = ids.flatMap((id) => [id, this.labels.get(id) ?? ""]).filter((id) => this.cur.has(id));
    const removed = new Map(gone.map((id) => [id, this.sample(id, t0, this.step) ?? this.cur.get(id)!]));
    for (const [id, el] of removed) {
      this.seg(id, { t0, t1, end: null, fn: (t) => ({ ...el, opacity: el.opacity * (1 - minJerk(progress(t, t0, t1))) }) });
      this.labels.delete(id);
      this.math.delete(id);
    }
    // an arrow that pointed at something removed stays where it is, attached to nothing
    for (const [id, link] of this.links) {
      const arrow = this.cur.get(id);
      if (!arrow) continue;
      if (![link.from, link.to].some((end) => typeof end === "string" && removed.has(end))) continue;
      // Freeze exactly where the connection leaves the disappearing shape, even if a move was interrupted.
      const ends = new Map(removed);
      for (const ref of [link.from, link.to]) {
        if (typeof ref === "string" && !ends.has(ref)) {
          const el = this.sample(ref, t1, this.step);
          if (el) ends.set(ref, el);
        }
      }
      const pts = E.absolutePoints(this.attachedArrow(arrow, link, ends));
      if (typeof link.from === "string" && gone.includes(link.from)) link.from = pts[0];
      if (typeof link.to === "string" && gone.includes(link.to)) link.to = pts[pts.length - 1];
    }
    return t1;
  }

  // ---------------------------------------------------------------- scenes and what goes on by itself

  /** What was on the canvas leaves, the view returns to the whole board and the background changes. */
  scene(fill: SceneFill, t0: number) {
    const owned = new Set(this.labels.values());
    const ids = [...this.cur.keys()].filter((id) => !owned.has(id));
    if (ids.length) this.remove(ids, t0, 0);
    for (const flow of this.flows) flow.t1 = Math.min(flow.t1, t0);
    if (this.views.length || this.scenes.length) this.views.push({ step: this.step, t0, t1: t0, from: this.canvas, to: this.canvas });
    this.scenes.push({ step: this.step, t0, fill });
  }

  fillAt(t: number, upTo: number): SceneFill | null {
    let i = -1;
    this.scenes.forEach((scene, k) => { if (scene.step <= upTo && (scene.t0 <= t || k === 0)) i = k; });
    if (i < 0) return null;
    return this.scenes[i].fill;
  }

  private move(id: string, kind: Motion, t0: number, apart: boolean) {
    this.motions.set(id, [...(this.motions.get(id) ?? []), { step: this.step, t0, kind, phase: apart ? chance(id) : 0 }]);
  }

  private flow(value: NonNullable<Action["flow"]>, t0: number): number {
    const { along, ...spec } = typeof value === "object" && !Array.isArray(value) ? value : { along: value };
    if (Array.isArray(along) && Array.isArray(along[0])) {
      if (spec.count !== 0) this.flows.push({ step: this.step, t0, t1: Infinity, id: null, path: (along as Point[]).map(asPt), spec });
      return t0;
    }
    for (const id of list(along as string | string[])) {
      for (const flow of this.flows) if (flow.id === id) flow.t1 = Math.min(flow.t1, t0);
      if (spec.count !== 0) this.flows.push({ step: this.step, t0, t1: Infinity, id, spec });
    }
    return t0;
  }

  private burst(value: NonNullable<Action["burst"]>, t0: number): number {
    const { from, color, emoji } = typeof value === "object" && !Array.isArray(value) ? value : { from: value, color: undefined, emoji: undefined };
    const box = Array.isArray(from) ? { x: from[0], y: from[1], w: 0, h: 0 } : this.bounds([from]);
    if (!box) return t0;
    const hex = color && color in PALETTE ? PALETTE[color as ColorName][0] : color;
    this.bursts.push({
      step: this.step, t0, center: { x: box.x + box.w / 2, y: box.y + box.h / 2 }, radius: Math.min(220, Math.max(box.w, box.h) * 0.45),
      colors: hex ? [hex] : ["#ffa94d", "#ffd43b"], emoji,
    });
    return t0 + BURST;
  }

  /** A dot or a small emoji, `size` across, with its middle at `c`. */
  private mark(id: string, c: Pt, size: number, color: string, opacity: number, emoji?: string): El[] {
    const file = emoji && this.images.get(emojiKey(emoji));
    const box = { id, x: c.x - size / 2, y: c.y - size / 2, width: size, height: size, opacity: Math.round(opacity) };
    if (file) return [E.makeImage({ ...box, type: "image" }, file.fileId)];
    return E.makeShape({ ...box, type: "ellipse", strokeColor: color, backgroundColor: color, roughness: 0, strokeWidth: 1 });
  }

  /** The dots of every stream and the sparks of every burst at time `t`, over the elements as they are then. */
  marksAt(elements: El[], t: number, upTo: number): El[] {
    const marks: El[] = [];
    this.flows.forEach((flow, k) => {
      if (flow.step > upTo || t < flow.t0 || t >= flow.t1) return;
      const line = elements.find((el) => el.id === flow.id);
      if (!flow.path && (!line?.points || line.opacity <= 5)) return;
      const { color, emoji, reverse, speed = 1, size = emoji ? 36 : 16 } = flow.spec;
      const given = flow.path ?? E.scenePoints(line!);
      const pts = reverse ? reversePath(given) : given;
      const length = polylineLength(pts);
      if (length < 1) return;
      const hex = color && color in PALETTE ? PALETTE[color as ColorName][0] : color ?? line?.strokeColor ?? "#ffd43b";
      // a path that is not drawn shows faintly, so that its dots read as one stream
      if (flow.path) {
        const reach = partialPolyline(flow.path, clamp(((t - flow.t0) * FLOW_SPEED * speed) / length, 0.01, 1));
        marks.push(E.makeLine({ id: `flow-${k}`, type: "line", points: reach.map((p): Point => [p.x, p.y]), strokeColor: hex, strokeWidth: 3, roughness: 0, opacity: 30 }));
      }
      const count = flow.spec.count ?? clamp(Math.round(length / FLOW_GAP), 2, 14);
      const travelled = ((t - flow.t0) * FLOW_SPEED * speed) / length;
      for (let i = 0; i < count; i++) {
        const gone = travelled - i / count;
        if (gone < 0) continue;
        const u = gone % 1;
        const ends = clamp(Math.min(u, 1 - u) / 0.06, 0, 1);
        marks.push(...this.mark(`flow-${k}-${i}`, partialPolyline(pts, u).at(-1)!, size, hex, ends * (line?.opacity ?? 100), emoji));
      }
    });
    this.bursts.forEach((burst, k) => {
      if (burst.step > upTo || t < burst.t0 || t >= burst.t0 + BURST) return;
      const u = progress(t, burst.t0, burst.t0 + BURST), out = 1 - (1 - u) ** 3;
      for (let i = 0; i < BURST_SPARKS; i++) {
        const own = chance(`${k}/${i}`), angle = ((i + own * 0.7) / BURST_SPARKS) * 2 * Math.PI;
        const r = burst.radius + out * (70 + 90 * own);
        const size = (burst.emoji ? 40 : 18) * (1 - 0.6 * u) * (0.7 + 0.6 * own);
        marks.push(...this.mark(`burst-${k}-${i}`, { x: burst.center.x + r * Math.cos(angle), y: burst.center.y + r * Math.sin(angle) }, size, burst.colors[i % burst.colors.length], 100 * (1 - u * u), burst.emoji));
      }
    });
    return marks.map((el, i) => ({ ...el, index: E.fractionalIndex(this.order.length + elements.length + i) }));
  }

  // ---------------------------------------------------------------- camera and pointer

  /** The view, closing in a little by itself while a scene is watched. */
  viewAt(t: number, upTo: number): Rect {
    const view = this.cameraAt(t, upTo);
    let since = -1;
    for (const { step, t0 } of this.scenes) if (step <= upTo && t0 <= t) since = Math.max(since, t0);
    if (since < 0) return view;
    for (const { step, t0, t1 } of this.views) if (step <= upTo && t0 <= t) since = Math.max(since, t1);
    if (t <= since) return view;
    const k = PUSH_IN * (1 - Math.exp(-(t - since) / PUSH_IN_TIME));
    return { x: view.x + (view.w * k) / 2, y: view.y + (view.h * k) / 2, w: view.w * (1 - k), h: view.h * (1 - k) };
  }

  private cameraAt(t: number, upTo: number): Rect {
    let view: ViewSeg | undefined;
    for (const seg of this.views) {
      if (seg.step <= upTo && seg.t0 <= t && (!view || seg.t0 >= view.t0)) view = seg;
    }
    if (!view) return this.canvas;
    const k = minJerk(progress(t, view.t0, view.t1));
    return { x: lerp(view.from.x, view.to.x, k), y: lerp(view.from.y, view.to.y, k), w: lerp(view.from.w, view.to.w, k), h: lerp(view.from.h, view.to.h, k) };
  }

  private bounds(ids: string[]): Rect | null {
    const boxes = ids.flatMap((id) => [id, this.labels.get(id) ?? ""]).map((id) => this.geometry(this.cur.get(id))).filter((el): el is El => !!el).map(E.bbox);
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
  }

  private camera(spec: CameraSpec, t0: number, duration: number): number {
    const aspect = this.canvas.w / this.canvas.h;
    let to: Rect;
    if (spec === "reset") to = this.canvas;
    else if ("fit" in spec) {
      const b = this.bounds(spec.fit === "all" ? [...this.cur.keys()] : spec.fit);
      if (!b) return t0;
      const pad = spec.padding ?? 80;
      // the part of the picture above the captions is what has to hold it
      const clear = this.captions && !this.scenes.length ? 1 - CAPTION_SHARE : 1;
      const w = Math.max(1, b.w + pad * 2, ((b.h + pad * 2) * aspect) / clear);
      const h = w / aspect;
      to = { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - (h * clear) / 2, w, h };
    } else to = { x: spec.x, y: spec.y, w: spec.width, h: spec.width / aspect };
    if (this.scenes.length) {
      const w = Math.min(to.w, this.canvas.w), h = w / aspect;
      to = { x: clamp(to.x + (to.w - w) / 2, 0, this.canvas.w - w), y: clamp(to.y + (to.h - h) / 2, 0, this.canvas.h - h), w, h };
    }
    this.views.push({ step: this.step, t0, t1: t0 + duration, from: this.viewAt(t0, this.step), to });
    return t0 + duration;
  }

  /** A dot runs along each path, all of them at once: a message on its way. */
  private send(spec: NonNullable<Action["send"]>, t0: number, duration?: number): number {
    const { along, color, reverse } = typeof spec === "object" && !Array.isArray(spec) ? spec : { along: spec, color: undefined, reverse: false };
    const hex = color && color in PALETTE ? PALETTE[color as ColorName][0] : color;
    let end = t0;
    for (const id of list(along)) {
      const el = this.geometry(this.cur.get(id));
      if (!el?.points) continue;
      const t1 = t0 + (duration ?? clamp(polylineLength(E.absolutePoints(el)) / SEND_SPEED, ...SEND_TIME));
      // eased gently at both ends, so the dot sets off and arrives rather than blinking in and out
      const ease = (u: number) => 0.15 * minJerk(u) + 0.85 * u;
      this.pointers.push({ step: this.step, t0, t1, color: hex, at: (u, time, upTo) => {
        const target = this.pointerTarget(id, time, upTo);
        if (!target && this.plots.has(id)) return undefined;
        const pts = E.scenePoints(target ?? el);
        return partialPolyline(reverse ? reversePath(pts) : pts, ease(u)).at(-1)!;
      } });
      end = Math.max(end, t1);
    }
    return end;
  }

  /** Elements swell and settle back. A path's stroke thickens instead. */
  private pulse(ids: string[], t0: number, duration: number): number {
    const t1 = t0 + duration;
    this.pulses.push({ step: this.step, t0, t1, ids: [...new Set(ids.flatMap((id) => [id, this.labels.get(id) ?? ""]))] });
    return t1;
  }

  /** The laser pointer loops around its target one and a half times. */
  private point(target: string | Point, t0: number, duration: number): number {
    const b = Array.isArray(target) ? { x: target[0], y: target[1], w: 0, h: 0 } : this.bounds([target]);
    if (!b) return t0;
    const phase = -Math.PI * 0.75;
    this.pointers.push({
      step: this.step,
      t0,
      t1: t0 + duration,
      at: (u, time, upTo) => {
        const el = typeof target === "string" && this.pointerTarget(target, time, upTo);
        if (!el && typeof target === "string" && this.plots.has(target)) return undefined;
        const box = el ? E.bbox(el) : b;
        const rx = clamp(box.w * 0.3, 14, 80);
        const ry = clamp(box.h * 0.3, 10, 44);
        const th = phase + minJerk(u) * Math.PI * 3;
        return { x: box.x + box.w / 2 + rx * Math.cos(th), y: box.y + box.h / 2 + ry * Math.sin(th) };
      },
    });
    return t0 + duration;
  }
}

/** When `at` is spoken: the time of the first token of the phrase, searched from `from` onwards. */
function spokenAt(at: string, audio: StepAudio, from: number): { t: number; index: number } | null {
  const said = audio.tokens.map((w) => w.token);
  const phrase = tokens(at);
  const index = findPhrase(phrase, said, from);
  const found = index >= 0 ? index : findPhrase(phrase, said);
  return found >= 0 ? { t: audio.tokens[found].t, index: found } : null;
}

export function timeline(script: Script, images: Map<string, ImageInfo>, formula: FormulaFile, audio: (StepAudio | null)[]): Timeline {
  const size = { ...DEFAULT_CANVAS, ...script.canvas };
  const canvas: Rect = { x: 0, y: 0, w: size.width, h: size.height };
  const b = new Builder(canvas, images, formula, script.captions !== false && script.steps.some((s) => !!s.say?.trim()));
  const stepStarts: number[] = [];
  const stepEnds: number[] = [];
  const stepDone: number[] = [];
  const captions: { t0: number; t1: number; text: string }[] = [];
  let free = LEAD_IN; // when the next step may start speaking
  let busy = 0; // when the last animation ends
  if (audio.length !== script.steps.length) throw new Error("Expected audio timing for every step.");
  for (const voice of audio) {
    const step = script.steps[stepStarts.length];
    const start = Math.max(free, busy - OVERLAP);
    b.step = stepStarts.length;
    stepStarts.push(start);
    if (step.scene) b.scene(step.scene, start);
    let done = start;
    for (const c of voice?.captions ?? []) captions.push({ t0: start + c.t0, t1: start + c.t1, text: c.text });

    let next = start; // where an action without `at` starts
    let from = 0;
    for (const action of step.do ?? []) {
      let t0 = next;
      if (typeof action.at === "number") t0 = start + action.at;
      else if (typeof action.at === "string" && voice) {
        const hit = spokenAt(action.at, voice, from);
        if (hit) {
          t0 = start + hit.t;
          from = hit.index;
        }
      }
      next = b.run(action, t0);
      busy = Math.max(busy, next);
      done = Math.max(done, next + (action.point !== undefined || action.send !== undefined ? POINTER_TRAIL : 0));
    }
    const length = voice?.duration ?? step.duration ?? 0;
    stepDone.push(Math.max(done, start + length, stepDone.at(-1) ?? 0));
    free = voice ? start + length + STEP_GAP : Math.max(start + length, next);
    if (step.pause) free = Math.max(free, busy) + step.pause;
    stepEnds.push(Math.max(free, busy - OVERLAP) - STEP_END);
  }
  // a scene's words, and the labels of the chips they are on, are drawn last
  const inFront = (id: string) => !!b.specs.get(id)?.front || b.fronts.has(id);
  const stacked = b.order.some(inFront) ? [...b.order.filter((id) => !inFront(id)), ...b.order.filter(inFront)] : b.order;
  const tracks = stacked.map((id) => b.tracks.get(id)!.sort((x, y) => x.t0 - y.t0));
  const duration = Math.max(free, busy) + TAIL;
  stepEnds[stepEnds.length - 1] = duration;

  const pointersAt = (t: number, upTo: number): Pointer[] =>
    b.pointers
      .filter((p) => p.step <= upTo && t >= p.t0 && t <= p.t1 + POINTER_TRAIL)
      .flatMap((s) => {
        const u = (time: number) => progress(time, s.t0, s.t1);
        const position = s.at(u(t), Math.min(t, s.t1), upTo);
        if (!position) return [];
        const trail: Pt[] = [];
        for (let k = 8; k >= 1; k--) {
          const earlier = t - (k / 8) * POINTER_TRAIL;
          if (earlier >= s.t0) {
            const previous = s.at(u(earlier), Math.min(earlier, s.t1), upTo);
            if (previous) trail.push(previous);
          }
        }
        const alpha = clamp(Math.min((t - s.t0) / 0.12, (s.t1 + POINTER_TRAIL - t) / POINTER_TRAIL), 0, 1);
        return [{ ...position, trail, alpha, color: s.color }];
      });

  const frameAt = (t: number, upTo = Infinity): Frame => {
    const els: El[] = [];
    for (const segs of tracks) {
      let seg: Seg | null = null;
      for (const s of segs) {
        if (s.t0 > t) break;
        if ((s.step ?? 0) <= upTo) seg = s;
      }
      const el = seg && (t < seg.t1 && seg.fn ? seg.fn(t) : seg.end);
      if (el) els.push(el);
    }
    const lastCaption = upTo === Infinity ? Infinity : (stepEnds[upTo] ?? Infinity);
    const placed = b.frameElements(els, t, upTo);
    const marks = b.marksAt(placed, t, upTo);
    // under a scene's words, whose order on the canvas follows their place in the list
    const words = placed.findIndex((el) => inFront(el.id));
    const elements = words < 0 ? [...placed, ...marks] : [...placed.slice(0, words), ...marks, ...placed.slice(words)];
    return {
      elements: words < 0 && !marks.length ? placed : words < 0 ? elements : elements.map((el, i) => ({ ...el, index: E.fractionalIndex(i) })),
      fill: b.fillAt(t, upTo),
      view: b.viewAt(t, upTo),
      pointers: pointersAt(t, upTo),
      caption: captions.find((c) => t >= c.t0 && t < c.t1 && c.t0 < lastCaption)?.text ?? null,
    };
  };

  return { schedule: { duration, stepStarts, stepEnds, stepDone }, frameAt };
}
