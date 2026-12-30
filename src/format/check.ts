/**
 * Checks a script before anything is spoken or drawn.
 *
 * Errors are things the renderer cannot act on (an arrow to an element that does not exist, a phrase the
 * narration never says). Warnings are things it can draw but a viewer would probably not want (two boxes
 * half on top of each other, a label too long for its shape). Whoever wrote the script usually cannot see
 * the picture, so every message says where the problem is and what would fix it.
 */
import { statSync } from "node:fs";
import path from "node:path";
import { DOMParser, onWarningStopParsing } from "@xmldom/xmldom";
import { findPhrase, tokens, widthEm } from "../shared/text.ts";
import { Plots, isPlotRef, type PlotRef } from "../shared/expr.ts";
import { axesLayout, axesPoint, isAxisRef } from "../shared/axes.ts";
import { partialPolyline, rotatePath, type Pt } from "../player/motion.ts";
import { arrowCourse, arrowLabelCenter, type ArrowEnd } from "../shared/arrows.ts";
import { type Slice, followingSlice, separateSlices, sliceBounds } from "../shared/slice.ts";
import type { ResolvedGeometry } from "./expand.ts";
import type { FormulaCache } from "../math/typeset.ts";
import { PLACE_NAMES } from "../shared/scenery.ts";
import { DEFAULT_CANVAS, type ElementSpec, MOTIONS, PALETTE, SCENES, type Point, type Script, type TextAlign, alignOffset, isShapeCenter } from "../shared/types.ts";

export interface Report {
  errors: string[];
  warnings: string[];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the checker remembers about an element on the canvas. */
interface Live {
  type: string;
  /** null for paths, whose extent is their points */
  box: Box | null;
  angle?: number;
  /** text, math: which point of the box `x` is */
  align?: TextAlign;
  fontSize?: number;
  fontFamily?: ElementSpec["fontFamily"];
  /** added with a label, which `update` may then change */
  labelled?: boolean;
  /** the font size of that label */
  labelSize?: number;
  /** an image without both width and height: where it is drawn, from its SVG's proportions, for composition only */
  extent?: Box;
  anchored?: boolean;
  opacity?: number;
  /** A line or pen stroke, in canvas coordinates, for moves along its path. */
  points?: Pt[];
  slice?: Pick<Slice, "start" | "share">;
  axes?: { spec: ElementSpec; offset: Point; strokes: Box[]; labels: Box[] };
  /** an arrow: what it runs between, to tell where it goes as the things at its ends move */
  arrow?: { from: string | [number, number]; to: string | [number, number]; via: Pt[]; rounded?: boolean };
}

type P = { x: number; y: number };

/** Where two segments cross, if they do, away from their ends. */
function crossing(a: P, b: P, c: P, d: P): P | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  const m = 0.04;
  return t > m && t < 1 - m && u > m && u < 1 - m ? { x: a.x + t * r.x, y: a.y + t * r.y } : null;
}

/** How long a stretch of the segment a-b lies inside the box (Liang-Barsky clipping). */
function insideLength(a: P, b: P, box: Box): number {
  let lo = 0;
  let hi = 1;
  const d = { x: b.x - a.x, y: b.y - a.y };
  for (const [p, q] of [[-d.x, a.x - box.x], [d.x, box.x + box.w - a.x], [-d.y, a.y - box.y], [d.y, box.y + box.h - a.y]]) {
    if (p === 0) {
      if (q < 0) return 0;
      continue;
    }
    const r = q / p;
    if (p < 0) lo = Math.max(lo, r);
    else hi = Math.min(hi, r);
  }
  return hi > lo ? (hi - lo) * Math.hypot(d.x, d.y) : 0;
}

const contains = (box: Box, p: P) => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;

function rotatedBox(b: Box, type: string, angle = 0): Box {
  if (!angle) return b;
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const extent = type === "ellipse" ? Math.hypot : type === "diamond" ? Math.max : (a: number, b: number) => a + b;
  const w = extent(c * b.w, s * b.h), h = extent(s * b.w, c * b.h);
  return { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h };
}

function sliceAt(b: Box, el: Pick<Live, "slice" | "angle">): Slice | undefined {
  return el.slice && { x: b.x, y: b.y, width: b.w, height: b.h, angle: el.angle, ...el.slice };
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (p: Box, q: Box) => p.x >= q.x && p.y >= q.y && p.x + p.w <= q.x + q.w && p.y + p.h <= q.y + q.h;

/** Clearance for peers on the same row or column. Diagonal gaps are left to composition. */
function peerGap(a: Box, b: Box) {
  const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (y >= Math.min(a.h, b.h) / 2 && x <= 0) return -x;
  if (x >= Math.min(a.w, b.w) / 2 && y <= 0) return -y;
  return Infinity;
}

/** Require a substantial common area because the checker's glyph bounds are approximate. */
function labelsCoverEachOther(a: Box, b: Box) {
  if (!a.w || !b.w) return false;
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w >= Math.min(a.w, b.w) / 2 && h >= Math.min(a.h, b.h) / 2;
}

type Mark = Box & { angle?: number };

/** Project onto each rectangle's two edges. A gap on any of those axes separates the marks. */
function marksOverlap(a: Mark, b: Mark) {
  if (!a.angle && !b.angle) return overlaps(a, b);
  const dx = b.x + b.w / 2 - a.x - a.w / 2, dy = b.y + b.h / 2 - a.y - a.h / 2;
  const radius = (r: Mark, direction: number) => {
    const relative = direction - (r.angle ?? 0);
    return (Math.abs(Math.cos(relative)) * r.w + Math.abs(Math.sin(relative)) * r.h) / 2;
  };
  for (const angle of [a.angle ?? 0, b.angle ?? 0]) {
    for (const direction of [angle, angle + Math.PI / 2]) {
      if (Math.abs(dx * Math.cos(direction) + dy * Math.sin(direction)) >= radius(a, direction) + radius(b, direction)) return false;
    }
  }
  return true;
}

/** The axes image is transparent around its rules, ticks, and labels. */
function axesMarks(axes: NonNullable<Live["axes"]>, box: Box, angle = 0, labelsOnly = false): Mark[] {
  const origin = { x: box.x - axes.offset[0], y: box.y - axes.offset[1] };
  const center = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const marks = labelsOnly ? axes.labels : [...axes.labels, ...axes.strokes];
  return marks.map((mark) => {
    const world = { ...mark, x: origin.x + mark.x, y: origin.y + mark.y };
    if (!angle) return world;
    const [mid] = rotatePath([{ x: world.x + world.w / 2, y: world.y + world.h / 2 }], angle, center);
    return { ...world, x: mid.x - world.w / 2, y: mid.y - world.h / 2, angle };
  });
}

const SHAPES = ["rectangle", "ellipse", "diamond"];
const TYPES = [...SHAPES, "slice", "text", "math", "arrow", "line", "freedraw", "image", "axes"];
const STYLE = ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity", "angle", "color"];
const ELEMENT_KEYS: Record<string, string[]> = {
  rectangle: ["x", "y", "width", "height", "rounded", "label", "fontSize", "fontFamily", "on"],
  ellipse: ["x", "y", "width", "height", "label", "fontSize", "fontFamily", "on"],
  slice: ["center", "radius", "start", "after", "share", "label", "fontSize", "fontFamily"],
  diamond: ["x", "y", "width", "height", "rounded", "label", "fontSize", "fontFamily", "on"],
  text: ["x", "y", "text", "fontSize", "fontFamily", "textAlign"],
  math: ["x", "y", "tex", "fontSize", "textAlign"],
  arrow: ["from", "to", "via", "rounded", "label", "fontSize", "fontFamily", "startArrowhead", "endArrowhead"],
  line: ["points", "closed", "rounded", "fn", "p", "domain", "range", "x", "y", "width", "height"],
  freedraw: ["points"],
  image: ["x", "y", "width", "height", "src", "svg", "on", "label", "fontSize", "fontFamily"],
  axes: ["x", "y", "width", "height", "domain", "range", "xTicks", "yTicks", "xLabel", "yLabel", "fontSize"],
};
const ENUMS: Record<string, readonly unknown[]> = {
  fillStyle: ["solid", "hachure", "cross-hatch", "zigzag"],
  strokeStyle: ["solid", "dashed", "dotted"],
  fontFamily: ["hand", "normal", "code"],
  textAlign: ["left", "center", "right"],
  startArrowhead: ["arrow", "triangle", "bar", "dot", null],
  endArrowhead: ["arrow", "triangle", "bar", "dot", null],
  enter: ["draw", "pop", "fade", "none"],
  motion: MOTIONS,
  color: Object.keys(PALETTE),
};
const VERBS = ["add", "update", "remove", "camera", "point", "send", "pulse", "flow", "burst"];
const PATHS = ["arrow", "line", "freedraw"];
const IMAGE_TYPES = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"];
const COLOR = /^(transparent|#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8})$/i;
const LINE_HEIGHT = 1.25;

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isColor = (v: unknown): v is string => typeof v === "string" && COLOR.test(v);
const isPoint = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNumber);
const isCoordinate = (v: unknown) => isPoint(v) || isPlotRef(v) || isAxisRef(v) || isShapeCenter(v);
const increasing = (v: unknown): v is [number, number] => isPoint(v) && v[0] < v[1] && Number.isFinite(v[1] - v[0]);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const quote = (v: unknown) => JSON.stringify(v);
const span = (b: Box) => `x ${Math.round(b.x)} to ${Math.round(b.x + b.w)}, y ${Math.round(b.y)} to ${Math.round(b.y + b.h)}`;

function textBox(text: string, fontSize: number, family?: ElementSpec["fontFamily"]): { w: number; h: number } {
  const lines = text.split("\n");
  return { w: lines.reduce((width, line) => Math.max(width, widthEm(line, family)), 0) * fontSize, h: lines.length * fontSize * LINE_HEIGHT };
}

/** How much of a shape's width a label can use before it wraps. */
const LABEL_ROOM: Record<string, number> = { rectangle: 1, ellipse: 0.7, diamond: 0.5 };

/**
 * LaTeX where it is shown or spoken letter for letter: a common command, a group raised or lowered, or a
 * pair of dollar signs around something. Prices do not count: "$5 to $10" has a space before its second sign.
 */
const TEX_COMMANDS =
  "frac|sqrt|sum|prod|lim|cdot|times|pm|leq?|geq?|neq?|approx|equiv|infty|partial|nabla|rightarrow|leftarrow|Rightarrow|Leftarrow|leftrightarrow|mapsto|forall|exists|" +
  "alpha|beta|gamma|delta|epsilon|varepsilon|zeta|theta|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Pi|Sigma|Phi|Psi|Omega|" +
  "mathbf|mathbb|mathcal|mathrm|ldots|cdots";
const LATEX = new RegExp(`\\\\(?:${TEX_COMMANDS})(?![a-zA-Z])|[\\^_]\\{|\\$(?![\\s$])[^$\\n]*(?<![\\s$])\\$(?!\\d)`);

/** A tab, line break or other control character: what JSON makes of `\t`, `\n`, `\f`, `\b` and `\r`. */
const CONTROL = /[\u0000-\u001f]/;

export async function check(input: unknown, baseDir: string, geometry?: ResolvedGeometry, formulaCache?: FormulaCache, { readability = false } = {}): Promise<Report> {
  // MathJax is large and most scripts have no formulas, so it is loaded only for those that do
  const typeset = JSON.stringify(input ?? null).includes('"type":"math"') ? (await import("../math/typeset.ts")).typeset : null;
  const errors: string[] = [];
  const warnings: string[] = [];
  const fail = (where: string, message: string) => errors.push(`${where}: ${message}`);
  const warn = (where: string, message: string) => warnings.push(`${where}: ${message}`);

  const unknownKeys = (where: string, value: Record<string, unknown>, allowed: string[]) => {
    for (const key of Object.keys(value)) {
      if (allowed.includes(key)) continue;
      // the commonest slip: a property of the action written inside what it adds or changes
      if (["at", "duration"].includes(key) && where.includes(", action ")) {
        const verb = VERBS.find((v) => where.includes(`(${v}`)) ?? "add";
        fail(where, `${quote(key)} belongs on the action, beside "${verb}": { "at": "...", "duration": 1.5, "${verb}": ... }.`);
      } else fail(where, `unknown property ${quote(key)}. Allowed: ${allowed.join(", ")}.`);
    }
  };

  /** Text and labels are drawn as typed, so LaTeX in one is a formula in the wrong place. */
  const plainText = (where: string, name: string, value: unknown) => {
    if (typeof value === "string" && LATEX.test(value)) {
      warn(where, `the ${name} ${quote(value)} looks like LaTeX, which is drawn there as typed. Put the formula in a "math" element, or type the symbol itself (α, ≤, →, x²).`);
    }
  };

  /** The size of a formula at a font size, or null (and an error) when its LaTeX cannot be typeset. */
  const formulaBox = (where: string, tex: unknown, fontSize: number): { w: number; h: number } | null => {
    if (typeof tex !== "string" || !tex.trim()) return fail(where, `needs "tex", the formula in LaTeX.`), null;
    if (CONTROL.test(tex)) {
      return fail(where, `"tex" has a tab, line break or other control character in it, which is what JSON makes of "\\t", "\\n", "\\f", "\\b" and "\\r". Write every backslash of the LaTeX twice: "\\\\theta", "\\\\frac{a}{b}".`), null;
    }
    try {
      const formula = typeset!(tex, formulaCache);
      return { w: formula.width * fontSize, h: formula.height * fontSize };
    } catch (e) {
      return fail(where, `the formula ${quote(tex)} could not be typeset: ${(e as Error).message}.`), null;
    }
  };

  if (!isObject(input)) return { errors: [`script: must be a JSON object: {"drawcast": 1, "title": "...", "steps": [...]}.`], warnings };
  const script = input as Partial<Script> & Record<string, unknown>;
  unknownKeys("script", script, ["drawcast", "title", "canvas", "captions", "cover", "steps"]);
  if (script.drawcast !== 1) fail("script", `"drawcast" must be 1, the version of the format (got ${quote(script.drawcast)}).`);
  if (script.title !== undefined && typeof script.title !== "string") fail("script", `"title" must be text.`);
  if (script.captions !== undefined && typeof script.captions !== "boolean") fail("script", `"captions" must be true or false.`);

  const canvas = { ...DEFAULT_CANVAS, ...(isObject(script.canvas) ? script.canvas : {}) };
  if (script.canvas !== undefined) {
    if (!isObject(script.canvas)) fail("canvas", "must be an object.");
    else unknownKeys("canvas", script.canvas, ["width", "height", "background"]);
    if (![canvas.width, canvas.height].every((n) => isNumber(n) && n >= 100 && n <= 8000)) {
      fail("canvas", "width and height must be numbers between 100 and 8000.");
      canvas.width = DEFAULT_CANVAS.width;
      canvas.height = DEFAULT_CANVAS.height;
    }
    if (!isColor(canvas.background)) fail("canvas", `background must be a hex colour like "#ffffff".`);
  }
  if (!Array.isArray(script.steps) || !script.steps.length) return { errors: [...errors, `script: "steps" must be a list with at least one step.`], warnings };

  if (script.cover !== undefined && script.cover !== false && !(Number.isInteger(script.cover) && script.cover >= 1 && script.cover <= script.steps.length)) {
    fail("script", `"cover" must be the number of a step, 1 to ${script.steps.length}, or false for no cover (got ${quote(script.cover)}).`);
  }

  const live = new Map<string, Live>();
  const plots = new Plots();
  /** Where a point of a plot, `["loss", -2.4]`, is on the canvas; null (and an error) when it is not one. */
  const plotPoint = (where: string, name: string, ref: [string, number]): [number, number] | null => {
    if (!plots.has(ref[0])) return fail(where, `${name} ${quote(ref)} names ${quote(ref[0])}, which is not a plot (a line with "fn") on the canvas.`), null;
    return plots.point(ref) ?? (fail(where, `${name} ${quote(ref)}: the plot ${quote(ref[0])} has no value at x = ${ref[1]}.`), null);
  };
  /** A point as given, `[x, y]` or a point of a plot, in canvas coordinates; null when it is neither. */
  const anyPoint = (where: string, name: string, v: unknown): Point | null => {
    if (isPoint(v)) return v;
    if (isPlotRef(v)) return plotPoint(where, name, v);
    if (isShapeCenter(v)) {
      const target = live.get(v[0]);
      if (!target?.box || !SHAPES.includes(target.type)) return fail(where, `${name} ${quote(v)} needs a rectangle, ellipse or diamond already on the canvas.`), null;
      const { x, y, w, h } = target.box;
      const center: Point = [x + w / 2, y + h / 2];
      geometry?.set(v, center);
      return center;
    }
    if (!isAxisRef(v)) return null;
    const [id, x, y] = v, el = live.get(id);
    if (!el?.axes || !el.box) return fail(where, `${name} ${quote(v)} needs an axes element named ${quote(id)} already on the canvas.`), null;
    const { spec, offset } = el.axes;
    if (x < spec.domain![0] || x > spec.domain![1] || y < spec.range![0] || y > spec.range![1]) {
      return fail(where, `${name} ${quote(v)} is outside the axes domain ${quote(spec.domain)} or range ${quote(spec.range)}.`), null;
    }
    const value = axesPoint(spec, offset, el.box, el.angle ?? 0, x, y);
    geometry?.set(v, value);
    return value;
  };
  const used = new Set<string>();
  /** whether a step has opened a scene, in which layout is looked after when the script is written out */
  let inScene = false;
  const steps = script.steps as unknown[];
  const movesCamera = steps.some((s) => isObject(s) && Array.isArray(s.do) && s.do.some((a) => isObject(a) && a.camera !== undefined));
  // the chat gives the captions a strip of their own; elsewhere they cover the bottom of the picture
  const captions = !readability && script.captions !== false && steps.some((s) => isObject(s) && typeof s.say === "string");
  /** captions cover the bottom of the picture */
  const floor = canvas.height * (captions ? 0.86 : 1);
  const minGap = 24 * canvas.width / DEFAULT_CANVAS.width;

  // In a chat the whiteboard is often shown about 700 px wide. Where the camera looks, and what is in that
  // view when each scene ends, tells whether the text can be read there and whether the picture fills it.
  let view: Box = { x: 0, y: 0, w: canvas.width, h: canvas.height };
  /** the step whose changes the current scene ends on; null when nothing changed since the last check */
  let sceneEnd: string | null = null;
  const extentOf = (el: Live): Box | null => {
    if (el.box) {
      const slice = sliceAt(el.box, el);
      return slice ? sliceBounds(slice) : rotatedBox(el.box, el.type, el.angle);
    }
    if (el.extent) return el.extent;
    const points = el.points?.length ? el.points : el.arrow ? course(el.arrow) : null;
    if (!points?.length) return null;
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  const checkScene = () => {
    if (!readability || !sceneEnd || inScene) return;
    const where = `${sceneEnd} (the view as this scene ends)`;
    sceneEnd = null;
    const room = { ...view, h: view.h * (captions ? 0.86 : 1) };
    const seen: { id: string; el: Live; box: Box }[] = [];
    for (const [id, el] of live) {
      if ((el.opacity ?? 100) <= 15) continue;
      const box = extentOf(el);
      if (box && overlaps({ ...box, w: Math.max(box.w, 1), h: Math.max(box.h, 1) }, room)) seen.push({ id, el, box });
    }
    // sizes as they come out on a 1280-wide frame
    const scale = DEFAULT_CANVAS.width / view.w;
    const small = seen.filter(({ el }) => {
      const size = el.type === "text" || el.type === "math" ? el.fontSize ?? 20 : el.labelSize;
      return size !== undefined && size * scale < 24;
    });
    if (small.length) {
      const names = small.slice(0, 5).map(({ id }) => quote(id)).join(", ") + (small.length > 5 ? ` and ${small.length - 5} more` : "");
      warn(where, `the text of ${names} comes out under 24 px on a 1280 px frame, and the chat often shows the whiteboard about 700 px wide, where it is too small to read. Use fontSize 28 to 36 for labels and names, and 24 or more on arrows${scale < 1 ? `, or show a smaller area: this view is ${Math.round(view.w)} units wide` : ""}.`);
    }
    // a picture of three or more drawn things huddled in a corner of an empty frame
    const drawn = seen.filter(({ el }) => el.type !== "text" && el.type !== "math");
    if (drawn.length >= 3) {
      const clip = seen.map(({ box }) => ({
        x0: Math.max(box.x, room.x), y0: Math.max(box.y, room.y),
        x1: Math.min(box.x + box.w, room.x + room.w), y1: Math.min(box.y + box.h, room.y + room.h),
      }));
      const x0 = Math.min(...clip.map((b) => b.x0)), y0 = Math.min(...clip.map((b) => b.y0));
      const x1 = Math.max(...clip.map((b) => b.x1)), y1 = Math.max(...clip.map((b) => b.y1));
      // a row across the frame, or a column down it, uses it; a cluster that spans neither does not
      if ((x1 - x0) / room.w < 0.55 && (y1 - y0) / room.h < 0.55) {
        const r = (n: number) => Math.round(n);
        warn(where, `the picture spans only x ${r(x0)} to ${r(x1)} and y ${r(y0)} to ${r(y1)} of a view ${r(room.w)} by ${r(room.h)}, so in the chat it comes out small with the rest of the frame empty. Make the shapes larger and spread them over x ${r(room.x + room.w * 0.08)} to ${r(room.x + room.w * 0.92)} and y ${r(room.y + room.h * 0.12)} to ${r(room.y + room.h * 0.95)}, or end the scene on a "camera" that fits them.`);
      }
    }
  };

  const checkReadability = (where: string, changed: Set<string>, moved: boolean) => {
    if (inScene) return;
    const checked = new Set<string>();
    for (const id of changed) {
      checked.add(id);
      const el = live.get(id);
      if (!el?.box || el.opacity === 0 || el.anchored || el.slice || el.axes || PATHS.includes(el.type)) continue;
      const a = rotatedBox(el.box, el.type, el.angle);
      for (const [otherId, other] of live) {
        if (checked.has(otherId) || !other.box || other.opacity === 0 || other.anchored || other.slice || other.axes || PATHS.includes(other.type)) continue;
        const b = rotatedBox(other.box, other.type, other.angle);
        const labels = el.type === "text" && other.type === "text";
        if (overlaps(a, b)) {
          if (labels && !el.angle && !other.angle && labelsCoverEachOther(a, b)) {
            fail(where, `labels ${quote(id)} and ${quote(otherId)} cover each other. Move one label or shorten its text.`);
          } else if (labels || (moved && el.labelled && other.labelled && !inside(a, b) && !inside(b, a))) {
            warn(where, `${quote(id)} and ${quote(otherId)} overlap. Move one element clear or shorten the label.`);
          }
          continue;
        }
        const peers = labels || (el.labelled && other.labelled && SHAPES.includes(el.type) && SHAPES.includes(other.type));
        if (!peers || el.angle || other.angle) continue;
        const gap = peerGap(a, b);
        if (gap < minGap) {
          warn(where, `${quote(id)} and ${quote(otherId)} are only ${Math.floor(gap)} units apart. Leave about ${Math.round(40 * canvas.width / DEFAULT_CANVAS.width)} units between separate elements.`);
        }
      }
    }
    // a line, curve or pen stroke drawn through words: the name sits on a pipe, a wave runs through its label
    const stroked = (el: Live) => (el.type === "line" || el.type === "freedraw") && !!el.points?.length && el.opacity !== 0;
    const written = (el: Live) => el.type === "text" && !!el.box && el.opacity !== 0 && !el.angle;
    const reported = new Set<string>();
    for (const id of changed) {
      const el = live.get(id);
      if (!el || !(stroked(el) || written(el))) continue;
      for (const [otherId, other] of live) {
        if (otherId === id) continue;
        const [textId, text, lineId, line] = written(el) && stroked(other) ? [id, el, otherId, other] : stroked(el) && written(other) ? [otherId, other, id, el] : [];
        if (!text || !line || reported.has(`${textId} ${lineId}`)) continue;
        const box = text.box!;
        const inner = { x: box.x + 2, y: box.y + 2, w: box.w - 4, h: box.h - 4 };
        const points = line.points!;
        let through = 0;
        for (let i = 1; i < points.length; i++) if (!points[i].move) through += insideLength(points[i - 1], points[i], inner);
        if (through > 8) {
          reported.add(`${textId} ${lineId}`);
          warn(where, `the ${line.type} ${quote(lineId)} runs through the text ${quote(textId)}, which is hard to read with a stroke across it. Move the text beside the ${line.type === "freedraw" ? "stroke" : "line"}, with a gap of about 20.`);
        }
      }
    }
  };

  const checkStyle = (where: string, el: Record<string, unknown>) => {
    for (const key of ["strokeColor", "backgroundColor"]) {
      if (el[key] !== undefined && !isColor(el[key])) fail(where, `${key} must be a hex colour like "#1971c2" or "transparent" (got ${quote(el[key])}).`);
    }
    for (const [key, allowed] of Object.entries(ENUMS)) {
      if (el[key] !== undefined && !allowed.includes(el[key])) fail(where, `${key} must be one of ${allowed.map(quote).join(", ")} (got ${quote(el[key])}).`);
    }
    for (const [key, lo, hi] of [["strokeWidth", 0.5, 80], ["roughness", 0, 3], ["opacity", 0, 100], ["fontSize", 8, 400]] as const) {
      if (el[key] !== undefined && !(isNumber(el[key]) && el[key] >= lo && el[key] <= hi)) fail(where, `${key} must be a number from ${lo} to ${hi}.`);
    }
    if (el.angle !== undefined && !isNumber(el.angle)) fail(where, "angle must be a number (radians).");
  };

  /** The colour or emoji of what streams along a path or flies out of a burst. */
  const checkMark = (where: string, spec: Record<string, unknown>) => {
    if (spec.color !== undefined && !(typeof spec.color === "string" && (Object.hasOwn(PALETTE, spec.color) || isColor(spec.color)))) fail(where, `"color" must be a colour name (${Object.keys(PALETTE).join(", ")}) or a hex colour.`);
    if (spec.emoji !== undefined && !(typeof spec.emoji === "string" && spec.emoji.trim())) fail(where, `"emoji" must be an emoji.`);
  };

  /** An arrow end or a pointer target: an element on the canvas, or a point. */
  const checkRef = (where: string, name: string, ref: unknown, attachable = false): boolean => {
    if (isCoordinate(ref)) return !!anyPoint(where, name, ref);
    if (typeof ref !== "string") return fail(where, `${name} must be an element id or a point [x, y].`), false;
    const target = live.get(ref);
    if (!target) return fail(where, `${name} refers to ${quote(ref)}, which is not on the canvas at this point (never added, or already removed).`), false;
    if (attachable && target.slice) return fail(where, `${name} refers to a slice. Give a point [x, y] on its edge.`), false;
    if (attachable && PATHS.includes(target.type)) return fail(where, `${name} refers to ${quote(ref)}, a ${target.type}; arrows attach to shapes, text, math and images. Give a point [x, y] instead.`), false;
    return true;
  };

  const place = (where: string, id: string, type: string, base: Box | null, anchor: Omit<Live, "type" | "box"> = {}, onAxes?: string) => {
    const slice = base && sliceAt(base, anchor);
    const box = slice ? sliceBounds(slice) : base && rotatedBox(base, type, anchor.angle);
    if (box && !movesCamera && !inScene && (!readability || type === "text" || type === "math")) {
      if (box.x < 0 || box.y < 0 || box.x + box.w > canvas.width || box.y + box.h > canvas.height) {
        warn(where, `extends past the canvas (${canvas.width} x ${canvas.height}); it spans ${span(box)}.`);
      } else if (!readability && box.y + box.h > floor) {
        warn(where, `sits under the captions, which cover the canvas below y ${Math.round(floor)}; it spans ${span(box)}. Move it up, or set "captions": false.`);
      }
    }
    // a plot's box is its axes' room: things sit on its curve on purpose
    if (box && type !== "line") {
      for (const [otherId, other] of live) {
        if (!other.box || other.type === "line") continue;
        // pictures may touch, stack and sit in scenery: only words and scales have to stay clear, and in a scene the
        // words are already drawn in front and moved clear of each other
        if (readability && (inScene || !(anchor.labelled && other.labelled)) && ![type, other.type].some((t) => t === "math" || t === "axes")) continue;
        if (readability && (anchor.opacity === 0 || other.opacity === 0 || (type === "text" && other.type === "text"))) continue;
        const a = box;
        const otherSlice = sliceAt(other.box, other);
        if (slice && otherSlice && separateSlices(slice, otherSlice)) continue;
        const o = otherSlice ? sliceBounds(otherSlice) : rotatedBox(other.box, other.type, other.angle);
        if (!overlaps(a, o)) continue;
        if (anchor.axes || other.axes) {
          if (anchor.axes && !other.axes && SHAPES.includes(other.type) && inside(a, o)) continue;
          if (other.axes && !anchor.axes && SHAPES.includes(type) && inside(o, a)) continue;
          const left = anchor.axes ? axesMarks(anchor.axes, base!, anchor.angle) : [a];
          const right = other.axes ? axesMarks(other.axes, other.box, other.angle, otherId === onAxes) : [o];
          if (left.some((mark) => right.some((item) => marksOverlap(mark, item)))) {
            warn(where, `${quote(anchor.axes ? otherId : id)} overlaps a stroke or label of axes ${quote(anchor.axes ? id : otherId)}. Move it clear of the scale.`);
          }
        } else if (!inside(a, o) && !inside(o, a)) warn(where, `partly overlaps ${quote(otherId)} (${span(o)}); this one spans ${span(a)}. Separate them, or put one fully inside the other.`);
      }
    }
    live.set(id, { type, box: base, ...anchor });
  };

  const addElement = (where: string, value: unknown) => {
    if (!isObject(value)) return fail(where, "an element must be an object.");
    let el = value as Record<string, unknown> & Partial<ElementSpec>;
    const type = el.type;
    if (typeof type !== "string" || !TYPES.includes(type)) return fail(where, `"type" must be one of ${TYPES.join(", ")} (got ${quote(el.type)}).`);
    const styles = type === "axes" ? ["color", "strokeColor", "strokeWidth", "opacity", "angle"] : STYLE;
    unknownKeys(where, el, ["id", "type", ...ELEMENT_KEYS[type], ...styles, "enter", "motion", "batch", "front", "labelColor"]);
    checkStyle(where, el);
    for (const key of ["rounded", "closed"]) {
      if (el[key] !== undefined && typeof el[key] !== "boolean") fail(where, `${key} must be true or false.`);
    }
    if (el.label !== undefined && typeof el.label !== "string") fail(where, `"label" must be text.`);
    if (typeof el.id !== "string" || !el.id) return fail(where, `needs an "id".`);
    if (used.has(el.id)) fail(where, `the id ${quote(el.id)} is already used; every element needs its own.`);
    used.add(el.id);
    const id = el.id;

    const need = (keys: string[]) => {
      const missing = keys.filter((k) => !isNumber(el[k]));
      if (missing.length) fail(where, `needs numeric ${missing.join(", ")}.`);
      return !missing.length;
    };
    let box: Box | null = null;
    let anchor: Pick<Live, "align" | "fontSize" | "fontFamily" | "points" | "axes" | "slice" | "extent"> = {};
    plainText(where, "label", el.label);

    if (el.on !== undefined) {
      const at = isShapeCenter(el.on) || isPlotRef(el.on) || isAxisRef(el.on) ? anyPoint(where, "on", el.on) : (fail(where, `"on" needs a shape center ["id"], plot point ["plot", x] or axes reading ["axes", x, y].`), null);
      if (!at) return;
      if (!isNumber(el.width) || !isNumber(el.height)) return fail(where, `"on" puts the element's middle on the point, so it needs width and height.`);
      if (el.x !== undefined || el.y !== undefined) fail(where, `"on" says where the element goes; leave out x and y.`);
      el = { ...el, x: at[0] - el.width / 2, y: at[1] - el.height / 2 };
    }
    if (SHAPES.includes(type)) {
      if (!need(["x", "y", "width", "height"])) return;
      if (el.width! <= 0 || el.height! <= 0) return fail(where, "width and height must be positive.");
      box = { x: el.x!, y: el.y!, w: el.width!, h: el.height! };
      if (typeof el.label === "string" && el.label) {
        const fontSize = isNumber(el.fontSize) ? el.fontSize : 20;
        const room = Math.max(10, el.width! * LABEL_ROOM[type] - 20);
        const lines = el.label.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil((widthEm(line, el.fontFamily) * fontSize) / room)), 0);
        if (!el.front && lines * fontSize * LINE_HEIGHT + 12 > el.height! * (type === "rectangle" ? 1 : 0.75)) {
          warn(where, `the label ${quote(el.label)} needs about ${lines} line(s) and will not fit; make the shape wider or taller, or shorten the label.`);
        }
      }
    } else if (type === "slice") {
      if (el.after !== undefined) {
        if (el.center !== undefined || el.radius !== undefined || el.start !== undefined) {
          return fail(where, '"after" supplies the center, radius and start. Leave those properties out.');
        }
        if (typeof el.after !== "string" || !el.after) return fail(where, '"after" needs the id of a slice already on the canvas.');
        if (!checkRef(where, "after", el.after)) return;
        const previous = live.get(el.after)!;
        const slice = previous.box && sliceAt(previous.box, previous);
        if (!slice) return fail(where, `"after" needs a slice. ${quote(el.after)} is a ${previous.type}.`);
        const placement = followingSlice(slice);
        geometry?.set(value, placement);
        el = { ...el, ...placement };
      }
      if (!isPoint(el.center)) return fail(where, 'A slice needs "center": [x, y] in canvas coordinates.');
      if (!isNumber(el.radius) || el.radius <= 0 || !Number.isFinite(2 * el.radius)) return fail(where, 'A slice needs a positive finite radius.');
      if (!isNumber(el.share) || el.share <= 0 || el.share > 100) return fail(where, '"share" must be greater than 0 and at most 100 percent.');
      if (el.start !== undefined && !(isNumber(el.start) && el.start >= 0 && el.start <= 100)) return fail(where, '"start" must be a percentage from 0 to 100 clockwise from twelve o\'clock.');
      box = { x: el.center[0] - el.radius, y: el.center[1] - el.radius, w: 2 * el.radius, h: 2 * el.radius };
      anchor.slice = { start: el.start ?? 0, share: el.share };
    } else if (type === "axes") {
      if (!need(["x", "y", "width", "height"])) return;
      if (el.width! <= 0 || el.height! <= 0) return fail(where, "width and height must be positive.");
      if (!increasing(el.domain) || !increasing(el.range)) return fail(where, 'axes need increasing "domain" and "range" pairs with finite spans.');
      for (const [ticks, limits] of [["xTicks", el.domain], ["yTicks", el.range]] as const) {
        const values = el[ticks];
        if (values !== undefined && !(Array.isArray(values) && values.every((v) => isNumber(v) && v >= limits[0] && v <= limits[1]) && new Set(values).size === values.length)) {
          return fail(where, `${ticks} must be a list of distinct finite numbers between ${limits[0]} and ${limits[1]}.`);
        }
      }
      for (const field of ["xLabel", "yLabel"] as const) {
        const text = el[field];
        if (text !== undefined && (typeof text !== "string" || !text.trim() || CONTROL.test(text))) return fail(where, `${field} must be a single line of text.`);
        plainText(where, field, text);
      }
      const layout = axesLayout(el as ElementSpec);
      anchor.axes = { spec: el as ElementSpec, offset: [layout.left, layout.top], strokes: layout.strokes, labels: layout.labels };
      const nx = el.xTicks?.length ?? 0, ny = el.yTicks?.length ?? 0;
      const xLabels = layout.labels.slice(0, nx).sort((a, b) => a.x - b.x);
      const yLabels = layout.labels.slice(nx, nx + ny).sort((a, b) => a.y - b.y);
      if (xLabels.some((l, i) => i && l.x < xLabels[i-1].x + xLabels[i-1].w + 2)) warn(where, "x tick labels overlap. Use fewer xTicks or widen the plot.");
      if (yLabels.some((l, i) => i && l.y < yLabels[i-1].y + yLabels[i-1].h + 2)) warn(where, "y tick labels overlap. Use fewer yTicks or increase the plot height.");
      box = { x: el.x! + layout.left, y: el.y! + layout.top, w: layout.width, h: layout.height };
    } else if (type === "text") {
      if (typeof el.text !== "string" || !el.text.trim()) return fail(where, `needs "text".`);
      if (!need(["x", "y"])) return;
      plainText(where, "text", el.text);
      const fontSize = isNumber(el.fontSize) ? el.fontSize : 20;
      const size = textBox(el.text, fontSize, el.fontFamily);
      anchor = { align: el.textAlign, fontSize, fontFamily: el.fontFamily };
      box = { x: el.x! - alignOffset(size.w, el.textAlign), y: el.y!, ...size };
    } else if (type === "math") {
      const fontSize = isNumber(el.fontSize) ? el.fontSize : 20;
      const size = formulaBox(where, el.tex, fontSize);
      if (!need(["x", "y"]) || !size) return;
      anchor = { align: el.textAlign, fontSize };
      box = { x: el.x! - alignOffset(size.w, el.textAlign), y: el.y!, ...size };
    } else if (type === "image") {
      if ((el.src === undefined) === (el.svg === undefined)) return fail(where, 'an image needs exactly one of "src" (a file path) or "svg" (an SVG document).');
      if (el.svg !== undefined) {
        if (typeof el.svg !== "string" || !el.svg.trim()) return fail(where, '"svg" must be a nonempty string containing an SVG document.');
        try {
          const root = new DOMParser({ onError: onWarningStopParsing }).parseFromString(el.svg, "application/xml").documentElement;
          if (root?.localName !== "svg" || root.namespaceURI !== "http://www.w3.org/2000/svg") {
            return fail(where, '"svg" needs an <svg> root in the SVG namespace. Add xmlns="http://www.w3.org/2000/svg" to the root.');
          }
        } catch {
          return fail(where, '"svg" must contain well-formed XML. Check its tags, attributes and escaping.');
        }
      } else {
        if (typeof el.src !== "string") return fail(where, '"src" must be the path of an image file.');
        if (!IMAGE_TYPES.includes(path.extname(el.src).toLowerCase())) return fail(where, `src must be one of ${IMAGE_TYPES.join(", ")}.`);
        try {
          if (!statSync(path.resolve(baseDir, el.src)).isFile()) return fail(where, `the image ${quote(el.src)} must be a file.`);
        } catch {
          return fail(where, `the image ${quote(el.src)} was not found or could not be accessed (paths are relative to the script).`);
        }
      }
      for (const key of ["width", "height"] as const) {
        if (el[key] !== undefined && !(isNumber(el[key]) && el[key] > 0)) fail(where, `${key} must be a positive number.`);
      }
      if (!need(["x", "y"])) return;
      // Without intrinsic proportions, overlap checks need both dimensions.
      if (isNumber(el.width) && isNumber(el.height)) box = { x: el.x!, y: el.y!, w: el.width, h: el.height };
      else if (typeof el.svg === "string") {
        const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(el.svg);
        const [vw, vh] = vb ? [Number(vb[1]), Number(vb[2])] : [0, 0];
        if (vw > 0 && vh > 0) {
          const w = isNumber(el.width) ? el.width : isNumber(el.height) ? (el.height * vw) / vh : vw;
          anchor.extent = { x: el.x!, y: el.y!, w, h: (w * vh) / vw };
        }
      }
    } else if (type === "arrow") {
      const ok = [checkRef(where, "from", el.from, true), checkRef(where, "to", el.to, true)];
      if (ok.every(Boolean) && typeof el.from === "string" && el.from === el.to) fail(where, "an arrow cannot start and end on the same element.");
      if (el.via !== undefined && !(Array.isArray(el.via) && el.via.every(isCoordinate))) fail(where, `"via" needs a list of canvas points, shape centers, plot points or axes readings.`);
      else if (ok.every(Boolean)) {
        const end = (r: unknown) => (typeof r === "string" ? r : anyPoint(where, "an end", r) ?? [0, 0]);
        const arrow = { from: end(el.from), to: end(el.to), via: pathPoints(where, "via", el.via ?? []), rounded: el.rounded === true };
        const labelled = typeof el.label === "string" && !!el.label;
        place(where, id, type, null, { labelled, labelSize: labelled ? (isNumber(el.fontSize) ? el.fontSize : 16) : undefined, arrow });
        crossings(where, id);
        // a label sits on the middle of the arrow: on a short one it covers the shaft and the head
        const path = course(arrow);
        if (path && typeof el.label === "string" && el.label) {
          const center = arrowLabelCenter(path);
          const { w, h } = textBox(el.label, isNumber(el.fontSize) ? el.fontSize : 16, el.fontFamily);
          const label = { x: center.x - w / 2, y: center.y - h / 2, w, h };
          let length = 0, covered = 0;
          for (let i = 1; i < path.length; i++) {
            length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
            covered += insideLength(path[i - 1], path[i], label);
          }
          if (length - covered < 50 && !inScene) {
            warn(where, `the label ${quote(el.label)} spans about ${Math.round(covered)} of the arrow's ${Math.round(length)} units: it will cover the arrow. Move the ends apart, or put the label beside the arrow.`);
          }
        }
        return;
      }
    } else if (type === "line" && el.fn !== undefined) {
      if (typeof el.fn !== "string") return fail(where, `"fn" must be a function of x, such as "x^2 / 4".`);
      if (!need(["x", "y", "width", "height"])) return;
      if (el.width! <= 0 || el.height! <= 0) return fail(where, "width and height must be positive.");
      if (el.points !== undefined) fail(where, `a plot uses "fn" to generate its points. Give either "fn" or "points".`);
      const pair = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(isNumber) && v[0] < v[1];
      if (!pair(el.domain)) return fail(where, `a plot needs "domain": [from, to], the x values its box spans, smaller first.`);
      if (el.range !== undefined && !pair(el.range)) return fail(where, `"range" must be [bottom, top], the y values its box spans, smaller first.`);
      if (el.p !== undefined && !isNumber(el.p)) return fail(where, '"p" must be a finite number.');
      if (el.p !== undefined && !el.range) return fail(where, 'A plot with "p" needs a fixed "range" so its scale stays the same as it changes.');
      try {
        const segments = plots.add({ ...el, angle: isNumber(el.angle) ? el.angle : 0 } as ElementSpec);
        if (!segments.length) return fail(where, `"${el.fn}" has no values to draw across ${quote(el.domain)}${el.range ? ` within ${quote(el.range)}` : ""}.`);
        anchor.points = segments.flatMap((segment, i) => segment.map(([x, y], j) => ({ x, y, move: i > 0 && j === 0 })));
      } catch (e) {
        return fail(where, `"fn" could not be read: ${(e as Error).message}. Write it as on paper: x^2 / 4, 2 sin(x), exp(-x^2), sqrt(x) + 1.`);
      }
      box = { x: el.x!, y: el.y!, w: el.width!, h: el.height! };
    } else {
      const plotOnly = ["x", "y", "width", "height", "domain", "range", "p"].filter((k) => el[k] !== undefined);
      if (plotOnly.length) fail(where, `${plotOnly.join(", ")} are for a plot, a line with "fn". A line is placed by its "points".`);
      const min = el.closed ? 3 : 2;
      if (!Array.isArray(el.points) || el.points.length < min || !el.points.every(isCoordinate)) return fail(where, `needs "points": at least ${min} canvas points [x, y], shape centers [id], plot points [id, x] or axes points [id, x, y].`);
      anchor.points = pathPoints(where, "a point", el.points);
      if (el.closed && anchor.points.length) anchor.points.push(anchor.points[0]);
    }
    place(where, id, type, box, {
      ...anchor,
      angle: isNumber(el.angle) ? el.angle : 0,
      labelled: typeof el.label === "string" && !!el.label,
      labelSize: typeof el.label === "string" && el.label ? (isNumber(el.fontSize) ? el.fontSize : 20) : undefined,
      anchored: el.on !== undefined,
      opacity: isNumber(el.opacity) ? el.opacity : undefined,
    }, isAxisRef(el.on) ? el.on[0] : undefined);
  };

  const pathPoints = (where: string, name: string, refs: unknown[]): Pt[] => {
    const valid = refs.map((ref) => anyPoint(where, name, ref));
    return valid.every(Boolean) ? plots.path(refs.map((r, i) => isPlotRef(r) ? r : valid[i]!)) : [];
  };

  /** Resolve the arrow using the same outline and curve geometry the player draws. */
  const course = (arrow: NonNullable<Live["arrow"]>): P[] | null => {
    const end = (ref: string | [number, number]): ArrowEnd | null => {
      if (Array.isArray(ref)) return { x: ref[0], y: ref[1] };
      const el = live.get(ref);
      if (!el?.box) return null;
      return { type: el.type, angle: el.angle, x: el.box.x, y: el.box.y, width: el.box.w, height: el.box.h };
    };
    const from = end(arrow.from);
    const to = end(arrow.to);
    return from && to ? arrowCourse(from, to, arrow.via, arrow.rounded) : null;
  };

  /** Warns when a new arrow crosses an arrow already there, or runs through something that is not one of its ends. */
  const crossings = (where: string, id: string) => {
    if (inScene) return;
    const mine = live.get(id)!.arrow!;
    const path = course(mine);
    if (!path) return;
    const ends = [mine.from, mine.to].filter((r): r is string => typeof r === "string");
    for (const [otherId, other] of live) {
      if (otherId === id) continue;
      if (other.arrow) {
        const shared = [other.arrow.from, other.arrow.to].some((r) => typeof r === "string" && ends.includes(r));
        const theirs = course(other.arrow);
        if (shared || !theirs) continue;
        for (let i = 1; i < path.length; i++) {
          for (let j = 1; j < theirs.length; j++) {
            const at = crossing(path[i - 1], path[i], theirs[j - 1], theirs[j]);
            if (at) {
              warn(where, `crosses the arrow ${quote(otherId)} at about (${Math.round(at.x)}, ${Math.round(at.y)}). Move an element so they do not cross, or route one around the other with "via".`);
              return;
            }
          }
        }
      } else if (other.box && !ends.includes(otherId) && ["rectangle", "ellipse", "diamond", "text", "math", "image"].includes(other.type)) {
        // a container of either end, something the arrow starts or ends inside, or a part of one of its ends, is not in its way
        if (contains(other.box, path[0]) || contains(other.box, path[path.length - 1])) continue;
        const o = other.box;
        const within = (b: Box | null | undefined) => !!b && o.x >= b.x && o.y >= b.y && o.x + o.w <= b.x + b.w && o.y + o.h <= b.y + b.h;
        if (ends.some((end) => within(live.get(end)?.box))) continue;
        const shrunk = { x: other.box.x + 4, y: other.box.y + 4, w: other.box.w - 8, h: other.box.h - 8 };
        if (path.slice(1).some((p, i) => insideLength(path[i], p, shrunk) > 6)) {
          warn(where, `runs through ${quote(otherId)} (${span(other.box)}), which is not one of its ends. Move it, or route the arrow around it with "via".`);
        }
      }
    }
  };

  const checkUpdate = (where: string, u: unknown, seen?: Set<string>, changed?: Set<string>) => {
    if (!isObject(u)) return fail(where, `each update must be an object with an "id".`);
    unknownKeys(where, u, ["id", "x", "y", "dx", "dy", "width", "height", "p", "text", "tex", "label", "along", "span", "fontSize", "motion", "svg", ...STYLE]);
    checkStyle(where, u);
    plainText(where, "text", u.text);
    const ids = Array.isArray(u.id) ? u.id : [u.id];
    if (!ids.length) fail(where, `"update" needs at least one element id.`);
    for (const key of ["x", "y", "dx", "dy", "p"]) if (u[key] !== undefined && !isNumber(u[key])) fail(where, `${key} must be a number.`);
    for (const key of ["width", "height"]) if (u[key] !== undefined && !(isNumber(u[key]) && u[key] > 0)) fail(where, `${key} must be a positive number.`);
    for (const key of ["text", "label"]) if (u[key] !== undefined && typeof u[key] !== "string") fail(where, `"${key}" must be text.`);
    if (u.label !== undefined) plainText(where, "label", u.label);
    /** with `along`: where the travel ends, which is where each element's middle is afterwards */
    let arrival: P | null = null;
    if (u.along !== undefined) {
      let route: Pt[] | null = null;
      if (Array.isArray(u.along) && u.along.length >= 2 && u.along.every(isCoordinate)) {
        route = pathPoints(where, "along", u.along);
      }
      else if (typeof u.along === "string" && checkRef(where, "along", u.along)) {
        const path = live.get(u.along)!;
        if (!PATHS.includes(path.type)) fail(where, `"along" names ${quote(u.along)}, a ${path.type}; it must be an arrow or a line to travel along, or points [[x, y], ...].`);
        else {
          route = path.arrow ? course(path.arrow) : path.points ?? null;
          if (route && path.angle) route = rotatePath(route, path.angle);
        }
      } else if (typeof u.along !== "string") fail(where, `"along" must be the id of an arrow or line, or at least two points [[x, y], ...].`);
      if (u.span !== undefined && !(Array.isArray(u.span) && u.span.length === 2 && u.span.every(isNumber) && 0 <= u.span[0] && u.span[0] < u.span[1] && u.span[1] <= 1)) {
        fail(where, `"span" must be [from, to], fractions of the path between 0 and 1, smaller first.`);
      }
      if (route?.length) arrival = partialPolyline(route, Array.isArray(u.span) && isNumber(u.span[1]) ? u.span[1] : 1).at(-1)!;
      if (["x", "y", "dx", "dy"].some((k) => u[k] !== undefined)) fail(where, `"along" says where the element ends up; leave out x, y, dx and dy.`);
    } else if (u.span !== undefined) fail(where, `"span" only goes with "along".`);
    for (const target of ids) {
      if (typeof target === "string" && seen) {
        if (seen.has(target)) {
          fail(where, `element ${quote(target)} is updated twice in this list. Combine its changes in one entry.`);
          continue;
        }
        seen.add(target);
      }
      if (!checkRef(where, "id", typeof target === "string" ? target : undefined) || typeof target !== "string") continue;
      const el = live.get(target)!;
      const previousAngle = el.angle;
      const wasVisible = el.opacity !== 0;
      if (isNumber(u.opacity)) el.opacity = u.opacity;
      if (el.slice && ["x", "y", "width", "height"].some((key) => u[key] !== undefined)) {
        fail(where, "Set the center and radius when adding a slice. Move it with dx and dy or along a path.");
      }
      if (el.type === "axes" && ["x", "y", "width", "height", "strokeWidth", "strokeColor", "color", "fillStyle", "strokeStyle", "backgroundColor", "roughness"].some((key) => u[key] !== undefined)) {
        fail(where, "Set the scale, position and stroke on the axes when adding them. Use dx and dy to move the complete chart axes.");
      }
      if (PATHS.includes(el.type) && ["x", "y", "width", "height"].some((k) => u[k] !== undefined)) {
        fail(where, `${quote(target)} is a ${el.type}; move it with dx and dy (x, y, width and height are for shapes, text and images).`);
      }
      if (u.text !== undefined && el.type !== "text") {
        fail(where, `"text" can only replace the content of a text element; ${quote(target)} is a ${el.type}${el.type === "math" ? `, whose formula is replaced with "tex"` : ""}.`);
      }
      if (u.svg !== undefined && el.type !== "image") fail(where, `only a picture can become another picture; ${quote(target)} is a ${el.type}.`);
      if (u.tex !== undefined && el.type !== "math") fail(where, `"tex" can only replace the formula of a math element; ${quote(target)} is a ${el.type}.`);
      if (el.type === "math" && (u.width !== undefined || u.height !== undefined)) fail(where, `${quote(target)} is a formula, which cannot be stretched: its size is the fontSize it was added with.`);
      if (u.label !== undefined && !el.labelled) {
        fail(where, `${quote(target)} was added without a label, so there is none to change. Give it one when it is added${el.type === "text" ? `; a text element changes with "text"` : ""}.`);
      }
      if (u.fontSize !== undefined && !["text", "math"].includes(el.type)) {
        fail(where, `"fontSize" changes the size of a text or math element; ${quote(target)} is a ${el.type}${SHAPES.includes(el.type) ? ", which changes size with width and height" : ""}.`);
      }
      if (u.along !== undefined && PATHS.includes(el.type)) fail(where, `${quote(target)} is a ${el.type}, which cannot travel; use a shape, text or image. To send something along an arrow, use "send".`);
      const dx = isNumber(u.dx) ? u.dx : 0;
      const dy = isNumber(u.dy) ? u.dy : 0;
      if (isNumber(u.p)) {
        const segments = plots.setParameter(target as string, u.p);
        if (!segments) fail(where, `"p" changes a plot added with a starting "p"; ${quote(target)} has none.`);
        else if (!segments.length) fail(where, `${quote(target)} has no visible values at p = ${u.p}. Check its range.`);
        else el.points = segments.flatMap((segment, i) => segment.map(([x, y], j) => ({ x, y, move: i > 0 && j === 0 })));
      }
      if (isNumber(u.angle)) el.angle = u.angle;
      plots.move(target as string, dx, dy, isNumber(u.angle) ? u.angle : undefined);
      if (el.arrow && (dx || dy)) {
        const path = course(el.arrow);
        if (path) el.arrow = { from: [path[0].x + dx, path[0].y + dy], to: [path.at(-1)!.x + dx, path.at(-1)!.y + dy], via: path.slice(1, -1).map((p) => ({ x: p.x + dx, y: p.y + dy })) };
      }
      if (el.points && (dx || dy)) el.points = el.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
      const fontSize = isNumber(u.fontSize) ? u.fontSize : el.fontSize;
      const formula = el.type === "math" && u.tex !== undefined ? formulaBox(where, u.tex, fontSize ?? 20) : null;
      if (el.box) {
        const b = el.box;
        const text = el.type === "text" && typeof u.text === "string" ? textBox(u.text, fontSize ?? 20, el.fontFamily) : null;
        const scale = el.fontSize && fontSize ? fontSize / el.fontSize : 1;
        const w = formula?.w ?? text?.w ?? (isNumber(u.width) ? u.width : b.w * scale);
        const h = formula?.h ?? text?.h ?? (isNumber(u.height) ? u.height : b.h * scale);
        // `x` is the point the element was placed by, which for centred text is its middle
        const x = isNumber(u.x) ? u.x : b.x + alignOffset(b.w, el.align);
        el.box = {
          x: arrival ? arrival.x - w / 2 : x - alignOffset(w, el.align) + dx,
          y: arrival ? arrival.y - h / 2 : (isNumber(u.y) ? u.y : b.y) + dy,
          w, h,
        };
        if (changed && (el.box.x !== b.x || el.box.y !== b.y || w !== b.w || h !== b.h || el.angle !== previousAngle || (!wasVisible && el.opacity !== 0))) {
          changed.add(target);
        }
        if (el.fontSize !== undefined) el.fontSize = fontSize;
      }
    }
  };

  steps.forEach((value, si) => {
    const at = `step ${si + 1}`;
    if (!isObject(value)) return fail(at, "a step must be an object.");
    unknownKeys(at, value, ["scene", "say", "do", "pause", "duration"]);
    if (value.scene !== undefined) {
      if (Array.isArray(value.scene)) {
        checkScene();
        inScene = true;
        live.clear();
        view = { x: 0, y: 0, w: canvas.width, h: canvas.height };
      } else fail(at, `"scene" must be one of ${[...PLACE_NAMES, ...Object.keys(SCENES)].map(quote).join(", ")}, or [top, bottom] as two hex colours (got ${quote(value.scene)}).`);
    }
    const say = value.say;
    if (say !== undefined && (typeof say !== "string" || !tokens(say).length)) fail(at, `"say" must be text with at least one word.`);
    else if (typeof say === "string" && LATEX.test(say)) {
      warn(at, `"say" has LaTeX in it: the voice says only the letters and numbers of it, and the captions show it as typed. Write the formula the way it is said ("x squared"), and show it in a "math" element.`);
    }
    if (value.do !== undefined && !Array.isArray(value.do)) fail(at, `"do" must be a list of actions.`);
    for (const key of ["pause", "duration"]) {
      if (value[key] !== undefined && !(isNumber(value[key]) && value[key] >= 0 && value[key] <= 60)) fail(at, `"${key}" must be a number of seconds from 0 to 60.`);
    }
    if (say !== undefined && value.duration !== undefined) fail(at, `"duration" is for steps without "say"; a spoken step lasts as long as its narration.`);
    const actions = Array.isArray(value.do) ? value.do : [];
    if (say === undefined && !actions.length && value.duration === undefined) fail(at, `has nothing to say or do. Give it "say", "do" or "duration".`);

    const said = typeof say === "string" ? tokens(say) : [];
    let anchor = 0;
    let offset = 0;
    actions.forEach((raw, ai) => {
      if (!isObject(raw)) return fail(`${at}, action ${ai + 1}`, "an action must be an object.");
      const verbs = VERBS.filter((v) => raw[v] !== undefined);
      const id = isObject(raw.add) ? raw.add.id : isObject(raw.update) ? raw.update.id : (raw.remove ?? raw.point ?? raw.pulse ?? (isObject(raw.send) ? raw.send.along : raw.send));
      const where = `${at}, action ${ai + 1}${verbs.length === 1 ? ` (${verbs[0]}${typeof id === "string" ? ` ${quote(id)}` : ""})` : ""}`;
      unknownKeys(where, raw, ["at", "duration", "enter", ...VERBS]);
      if (verbs.length !== 1) return fail(where, `needs exactly one of ${VERBS.join(", ")}.`);
      if (raw.enter !== undefined && !raw.add) fail(where, `"enter" only applies to "add".`);
      checkStyle(where, { enter: raw.enter });
      if (raw.duration !== undefined && !(isNumber(raw.duration) && raw.duration >= 0 && raw.duration <= 60)) fail(where, `"duration" must be a number of seconds from 0 to 60.`);

      if (typeof raw.at === "string") {
        const phrase = tokens(raw.at);
        if (typeof say !== "string") fail(where, `"at": ${quote(raw.at)} names a spoken phrase, but this step has no "say". Use seconds instead.`);
        else if (!phrase.length || findPhrase(phrase, said) < 0) fail(where, `"at": ${quote(raw.at)} is not in this step's "say". Copy a word or short phrase from it exactly.`);
        else {
          const found = findPhrase(phrase, said, anchor);
          if (found < 0) fail(where, `"at": ${quote(raw.at)} is spoken before the previous action's phrase. Actions run in the order listed: reorder them, pick a later phrase, or reword "say".`);
          else anchor = found;
        }
      } else if (isNumber(raw.at)) {
        if (raw.at < offset) fail(where, `"at": ${raw.at} is earlier than the previous action's ${offset}. Actions must be listed in the order they happen.`);
        offset = Math.max(offset, raw.at);
      } else if (raw.at !== undefined) fail(where, `"at" must be a phrase from "say" or a number of seconds.`);

      if (raw.add !== undefined || raw.update !== undefined || raw.remove !== undefined) sceneEnd = at;
      if (raw.add !== undefined) {
        if (Array.isArray(raw.add) && !raw.add.length) fail(where, `"add" needs at least one element.`);
        const elements = Array.isArray(raw.add) ? raw.add : [raw.add];
        const added = readability ? new Set<string>() : undefined;
        for (const el of elements) {
          addElement(where, el);
          if (added && isObject(el) && typeof el.id === "string") added.add(el.id);
        }
        if (added) checkReadability(where, added, false);
      } else if (raw.update !== undefined) {
        const changed = readability ? new Set<string>() : undefined;
        if (Array.isArray(raw.update)) {
          if (!raw.update.length) fail(where, `"update" needs at least one change.`);
          const seen = new Set<string>();
          raw.update.forEach((u, i) => checkUpdate(`${where}, entry ${i + 1}`, u, seen, changed));
        } else checkUpdate(where, raw.update, undefined, changed);
        if (changed?.size) checkReadability(where, changed, true);
      } else if (raw.remove !== undefined) {
        const ids = Array.isArray(raw.remove) ? raw.remove : [raw.remove];
        if (!ids.length) fail(where, `"remove" needs at least one element id.`);
        for (const target of ids) {
          if (typeof target === "string" && checkRef(where, "remove", target)) {
            for (const { arrow } of live.values()) {
              if (!arrow || (arrow.from !== target && arrow.to !== target)) continue;
              const path = course(arrow);
              if (!path) continue;
              if (arrow.from === target) arrow.from = [path[0].x, path[0].y];
              if (arrow.to === target) arrow.to = [path.at(-1)!.x, path.at(-1)!.y];
            }
            live.delete(target);
            plots.remove(target);
          } else if (typeof target !== "string") fail(where, `"remove" needs an element id.`);
        }
      } else if (raw.camera !== undefined) {
        const c = raw.camera;
        const aspect = canvas.width / canvas.height;
        // a move to another part of the board ends the scene in view; a closer or wider look at it does not
        const before = view;
        const moveTo = (next: Box) => {
          const ox = Math.min(before.x + before.w, next.x + next.w) - Math.max(before.x, next.x);
          const oy = Math.min(before.y + before.h, next.y + next.h) - Math.max(before.y, next.y);
          const shared = ox > 0 && oy > 0 ? (ox * oy) / Math.min(before.w * before.h, next.w * next.h) : 0;
          if (shared < 0.5) checkScene();
          view = next;
        };
        if (c === "reset") return void moveTo({ x: 0, y: 0, w: canvas.width, h: canvas.height });
        if (!isObject(c)) return fail(where, `"camera" must be "reset", { x, y, width } or { fit }.`);
        if (c.fit !== undefined) {
          unknownKeys(where, c, ["fit", "padding"]);
          if (c.padding !== undefined && !(isNumber(c.padding) && c.padding >= 0)) fail(where, `"padding" must be a nonnegative number.`);
          if (c.fit !== "all" && !(Array.isArray(c.fit) && c.fit.length)) return fail(where, `"fit" must be "all" or a list of element ids.`);
          if (Array.isArray(c.fit)) for (const target of c.fit) checkRef(where, "fit", typeof target === "string" ? target : undefined);
          // the same view the player fits: the boxes, padded, above the captions
          const ids = c.fit === "all" ? [...live.keys()] : (c.fit as unknown[]).filter((t): t is string => typeof t === "string");
          const boxes = ids.map((id) => live.get(id)).flatMap((el) => (el ? [extentOf(el)] : [])).filter((b): b is Box => !!b);
          if (boxes.length) {
            const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
            const b = { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
            const pad = isNumber(c.padding) ? c.padding : 80;
            const clear = captions ? 0.86 : 1;
            const w = Math.max(1, b.w + pad * 2, ((b.h + pad * 2) * aspect) / clear);
            moveTo({ x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - (w / aspect * clear) / 2, w, h: w / aspect });
          }
        } else {
          unknownKeys(where, c, ["x", "y", "width"]);
          if (!(isNumber(c.x) && isNumber(c.y) && isNumber(c.width) && c.width > 0)) fail(where, `"camera" needs numeric x, y and a positive width (the height follows from the canvas).`);
          else moveTo({ x: c.x, y: c.y, w: c.width, h: c.width / aspect });
        }
      } else if (raw.send !== undefined) {
        const s = raw.send;
        const spec = isObject(s) ? s : { along: s };
        if (isObject(s)) {
          unknownKeys(where, s, ["along", "color", "reverse"]);
          if (s.reverse !== undefined && typeof s.reverse !== "boolean") fail(where, `"reverse" must be true or false.`);
          if (s.color !== undefined && !(typeof s.color === "string" && (Object.hasOwn(PALETTE, s.color) || isColor(s.color)))) fail(where, `"color" must be a colour name (${Object.keys(PALETTE).join(", ")}) or a hex colour.`);
        }
        const ids = Array.isArray(spec.along) ? spec.along : [spec.along];
        if (!ids.length) fail(where, `"send" needs the id of an arrow or line, or a list of them.`);
        for (const target of ids) {
          if (!checkRef(where, "send", typeof target === "string" ? target : undefined)) continue;
          const el = live.get(target as string)!;
          if (!PATHS.includes(el.type)) fail(where, `"send" runs along arrows and lines; ${quote(target)} is a ${el.type}. To move it, use "update" with "along".`);
        }
      } else if (raw.flow !== undefined) {
        const f = raw.flow;
        const spec: Record<string, unknown> = isObject(f) ? f : { along: f };
        unknownKeys(where, spec, ["along", "color", "emoji", "count", "size", "speed", "reverse"]);
        checkMark(where, spec);
        if (spec.reverse !== undefined && typeof spec.reverse !== "boolean") fail(where, `"reverse" must be true or false.`);
        for (const [key, lo, hi] of [["count", 0, 40], ["size", 2, 200], ["speed", 0.1, 8]] as const) {
          if (spec[key] !== undefined && !(isNumber(spec[key]) && spec[key] >= lo && spec[key] <= hi)) fail(where, `${key} must be a number from ${lo} to ${hi}.`);
        }
        if (Array.isArray(spec.along) && Array.isArray(spec.along[0])) {
          if (spec.along.length < 2 || !spec.along.every(isPoint)) fail(where, `"flow" along points needs at least two, [[x, y], ...].`);
          return;
        }
        const ids = [spec.along].flat();
        if (!ids.length) fail(where, `"flow" needs the id of an arrow or line, or a list of them.`);
        for (const target of ids) {
          if (!checkRef(where, "flow", typeof target === "string" ? target : undefined)) continue;
          if (!PATHS.includes(live.get(target as string)!.type)) fail(where, `"flow" streams along arrows and lines; ${quote(target)} is a ${live.get(target as string)!.type}.`);
        }
      } else if (raw.burst !== undefined) {
        const spec: Record<string, unknown> = isObject(raw.burst) ? raw.burst : { from: raw.burst };
        unknownKeys(where, spec, ["from", "color", "emoji"]);
        checkMark(where, spec);
        checkRef(where, "burst", spec.from);
      } else if (raw.pulse !== undefined) {
        const ids = Array.isArray(raw.pulse) ? raw.pulse : [raw.pulse];
        if (!ids.length) fail(where, `"pulse" needs at least one element id.`);
        for (const target of ids) checkRef(where, "pulse", typeof target === "string" ? target : undefined);
      } else checkRef(where, "point", raw.point);
    });
  });

  checkScene();
  if (!used.size) warnings.push("script: nothing is ever drawn.");
  return { errors, warnings };
}
