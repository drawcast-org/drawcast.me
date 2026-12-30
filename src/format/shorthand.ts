/**
 * Shorthands that make a script short to write, written out in full before `check` reads it. Everywhere:
 *
 * - `"pic": "server"`, `"person": "worried"` and `"emoji": "🐢"` are pictures (shared/pictures.ts). An `update` may
 *   give a picture a new one: `{"id": "mia", "person": "happy"}`. `"flip": true` makes it face the other way.
 * - `"copies": 20, "within": [x, y, w, h]` is a crowd: 20 of the element, spread over the area. Its id then stands
 *   for all of them. `[7, 3]` copies stand in even rows.
 * - An element's `type` may be left out where its other properties say it.
 * - What models carry over from CSS means what it does there: `"color": "#ffd43b"`, `fill`, `stroke`, an opacity
 *   from 0 to 1, an angle in degrees when it is too large for radians.
 * - An `at` phrase that is not in the step's `say`, or is spoken too early, is dropped: the action follows the last one.
 *
 * A step's `scene` clears the board onto a new background, or a place with its scenery (shared/scenery.ts). From then on:
 *
 * - Ids may be used again: in each scene, and in one scene after a `remove`.
 * - Colours that are readable on a dark background are chosen on one.
 * - Words are in front of everything, inside the frame, large enough for a small screen and clear of each other. `x`
 *   is their middle. Small ones sit on a chip, so that they can be read over any picture.
 * - A step's `title` is a heading at the top, which stays until the scene ends or another replaces it.
 * - An arrow leaves with the thing it is attached to.
 *
 * What is malformed is left as it is, for `check` to explain.
 */
import { emojiSvg } from "../shared/images.ts";
import { person, picture } from "../shared/pictures.ts";
import { scenery } from "../shared/scenery.ts";
import { findPhrase, tokens, widthEm } from "../shared/text.ts";
import { type ColorName, DEFAULT_CANVAS, PALETTE, SCENES, type SceneFill } from "../shared/types.ts";

type Json = Record<string, unknown>;
interface Box { x: number; y: number; w: number; h: number }
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === "string" && v !== "";

// ---------------------------------------------------------------- colour

/** Strokes and fills that stand out on a dark background, for the same names as PALETTE. */
const DARK: Record<ColorName, readonly [string, string]> = {
  red: ["#ff8787", "#c92a2a"],
  orange: ["#ffa94d", "#d9480f"],
  yellow: ["#ffd43b", "#e67700"],
  green: ["#69db7c", "#2b8a3e"],
  teal: ["#38d9a9", "#087f5b"],
  blue: ["#74c0fc", "#1864ab"],
  violet: ["#b197fc", "#5f3dc4"],
  pink: ["#faa2c1", "#a61e4d"],
  gray: ["#ced4da", "#495057"],
  black: ["#f1f3f5", "#343a40"],
};
const DARK_INK = "#1e1e1e";
const LIGHT_INK = "#f8f9fa";

/** Colour names models use that the palette does not have. */
const CSS: Record<string, string> = {
  white: "#ffffff", brown: "#8d5524", gold: "#ffd43b", purple: "#6741d9", grey: "#868e96", cyan: "#3bc9db", navy: "#1c2a5e", lime: "#94d82d",
  magenta: "#d6336c", skyblue: "#74c0fc", lightblue: "#a5d8ff", darkblue: "#1864ab", lightgreen: "#b2f2bb", darkgreen: "#2b8a3e", lightgray: "#dee2e6",
  darkgray: "#495057", tan: "#d2b48c", beige: "#f5ebdc", silver: "#ced4da", maroon: "#7b1e1e", indigo: "#4263eb", coral: "#ff8787", salmon: "#ffa8a8",
};

/** A colour as #rrggbb when it is one the palette does not name. */
function hexOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().toLowerCase();
  if (Object.hasOwn(PALETTE, name)) return null;
  if (Object.hasOwn(CSS, name)) return CSS[name];
  if (/^#[0-9a-f]{3}$/.test(name)) return `#${[...name.slice(1)].map((c) => c + c).join("")}`;
  return /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(name) ? name.slice(0, 7) : null;
}

/** 0 for black to 255 for white. */
const lightness = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16), 0);
/** The outline of a shape filled with a colour of its own: the same, darker. */
const darker = (hex: string) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.7).toString(16).padStart(2, "0")).join("")}`;

/** The two colours of a scene's background, top and bottom, or null when it does not say. */
export function sceneFill(scene: unknown): SceneFill | null {
  const value = isObject(scene) ? scene.background ?? scene.color : scene;
  if (typeof value === "string" && Object.hasOwn(SCENES, value)) return [...SCENES[value]];
  const pair = (Array.isArray(value) ? value : [value, value]).map(hexOf);
  return pair.length >= 1 && pair.every((c) => c !== null) ? [pair[0]!, pair.at(-1)!] : null;
}

/** The style properties as Drawcast spells them. `filled` is whether the element has an inside to colour. */
function style(given: Json, filled: boolean): Json {
  const { fill, stroke, ...el } = given;
  if (fill !== undefined && el.backgroundColor === undefined) el.backgroundColor = fill;
  if (stroke !== undefined && el.strokeColor === undefined) el.strokeColor = stroke;
  const hex = hexOf(el.color);
  if (hex) {
    delete el.color;
    if (filled) {
      el.backgroundColor ??= hex;
      el.strokeColor ??= darker(hex);
    } else el.strokeColor ??= hex;
  }
  for (const [key, side] of [["strokeColor", 0], ["backgroundColor", 1]] as const) {
    if (typeof el[key] === "string" && Object.hasOwn(PALETTE, el[key])) el[key] = PALETTE[el[key] as ColorName][side];
    else if (el[key] !== undefined && el[key] !== "transparent") el[key] = hexOf(el[key]) ?? (el[key] === "none" ? "transparent" : el[key]);
  }
  if (isNumber(el.opacity) && el.opacity > 0 && el.opacity <= 1) el.opacity *= 100;
  if (isNumber(el.angle) && Math.abs(el.angle) > 6.5) el.angle = (el.angle * Math.PI) / 180;
  if (isNumber(el.strokeWidth)) el.strokeWidth = Math.min(80, Math.max(0.5, el.strokeWidth));
  return el;
}

// ---------------------------------------------------------------- pictures and crowds

const PICTURE_KEYS = ["pic", "person", "pose", "emoji", "flip"];
const PICTURE_WIDTH = 170;
const PERSON_HEIGHT = 300;

/** The same picture facing the other way. */
function mirrored(svg: string): string {
  const [left, , width] = /viewBox\s*=\s*["']([^"']+)["']/.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number) ?? [];
  if (!isNumber(width)) return svg;
  return svg.replace(/(<svg[^>]*>)([\s\S]*)(<\/svg>\s*)$/, (_, open, inside, close) => `${open}<g transform='translate(${2 * left + width} 0) scale(-1 1)'>${inside}</g>${close}`);
}

/** The picture an element names and its proportions; null when it names none, or none that there is. */
function drawn(el: Json, who: string): { svg: string; aspect: number } | null {
  const found = facing(el, who);
  return found && el.flip === true ? { ...found, svg: mirrored(found.svg) } : found;
}

function facing(el: Json, who: string): { svg: string; aspect: number } | null {
  const color = typeof el.color === "string" ? hexOf(el.color) ?? el.color : undefined;
  if (el.person !== undefined) return person(String(el.person), who, color, typeof el.pose === "string" ? el.pose : undefined);
  if (typeof el.pic === "string") return picture(el.pic, color);
  return typeof el.emoji === "string" ? { svg: emojiSvg(el.emoji), aspect: 1 } : null;
}

/** Changes to the same thing in one list are one change. */
function merged(changes: unknown[]): unknown[] {
  const byId = new Map<string, Json>();
  return changes.filter((change) => {
    if (!isObject(change) || !isId(change.id)) return true;
    const before = byId.get(change.id);
    if (before) Object.assign(before, change);
    else byId.set(change.id, change);
    return !before;
  });
}

/** Repeatable, so that the same script always gives the same crowd. */
function random(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const MAX_COPIES = 80;
const MAX_GRID = 2 * MAX_COPIES;

/** Even rows of at most MAX_GRID in all. A larger grid keeps its shape with fewer in it: it stands for "many" anyway. */
function grid([cols, rows]: [number, number]): [number, number] {
  const share = Math.min(1, Math.sqrt(MAX_GRID / (cols * rows)));
  const across = Math.min(MAX_GRID, Math.max(1, Math.floor(cols * share)));
  return [across, Math.max(1, Math.min(Math.floor(rows * share), Math.floor(MAX_GRID / across)))];
}

/** Where each copy's top left corner goes: even rows, or a loose grid that looks scattered. */
function places(copies: number | [number, number], [x, y, w, h]: number[], width: number, height: number, seed: string): [number, number][] {
  const scattered = typeof copies === "number";
  const cols = scattered ? Math.min(copies, Math.max(1, Math.round(Math.sqrt((copies * w) / Math.max(1, h))))) : copies[0];
  const n = scattered ? copies : copies[0] * copies[1];
  const rows = Math.ceil(n / cols);
  const next = random(seed);
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const cell = { w: w / (scattered ? inRow : cols), h: h / rows };
    const slack = scattered ? [Math.max(0, cell.w - width) * 0.8, Math.max(0, cell.h - height) * 0.8] : [0, 0];
    return [
      Math.round(x + ((i % cols) + 0.5) * cell.w - width / 2 + (next() - 0.5) * slack[0]),
      Math.round(y + (row + 0.5) * cell.h - height / 2 + (next() - 0.5) * slack[1]),
    ];
  });
}

/** The type an element must be from the properties only that type has. */
function kind(el: Json): string | undefined {
  if (el.text !== undefined) return "text";
  if (el.svg !== undefined) return "image";
  if (el.tex !== undefined) return "math";
  if (el.from !== undefined && el.to !== undefined) return "arrow";
  if (el.points !== undefined || el.fn !== undefined) return "line";
  if (el.share !== undefined) return "slice";
  return el.width !== undefined && el.height !== undefined ? "rectangle" : undefined;
}

// ---------------------------------------------------------------- words in a scene

/** Words stay this far from the frame's edge, as the view closes in a little during a scene. */
const EDGE = 36;
const SMALLEST = 26;
/** Words up to this size sit on a chip. Larger ones are a headline or a number, and stand by themselves. */
const CHIP_SIZE = 60;
const TITLE = "scene-title";
const between = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, v)));
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function measure(text: string, fontSize: number, family: unknown, chip: boolean): { w: number; h: number; fontSize: number } {
  const lines = text.split("\n");
  const em = Math.max(0.5, ...lines.map((line) => widthEm(line, family as undefined)));
  const room = DEFAULT_CANVAS.width - 2 * EDGE;
  const size = Math.floor(Math.min(fontSize, room / (em * 1.08 + (chip ? 1 : 0))));
  return { fontSize: size, w: Math.round(em * size * (chip ? 1.08 : 1) + (chip ? size : 0)), h: Math.round(lines.length * size * 1.25 + (chip ? size * 0.35 : 0)) };
}

/** A chip's fill and the ink that can be read on it, from the colours asked for. */
function chipInk(el: Json): { backgroundColor: string; strokeColor: string } {
  const asked = typeof el.color === "string" && Object.hasOwn(PALETTE, el.color) ? PALETTE[el.color as ColorName][1]
    : hexOf(el.backgroundColor) ?? hexOf(el.color) ?? hexOf(el.strokeColor);
  const fill = asked && lightness(asked) > 40 ? asked : "#ffffff";
  return { backgroundColor: fill, strokeColor: lightness(fill) > 120 ? DARK_INK : LIGHT_INK };
}

export function writeOut(input: unknown): unknown {
  if (!isObject(input) || !Array.isArray(input.steps)) return input;
  let inScene = false;
  let dark = false;
  /** every id used so far, over the whole script */
  const taken = new Set<string>();
  /** of each id in the written-out script: its type, with a filled outline as a "slice"; and what its picture was named */
  const types = new Map<string, string>();
  const looks = new Map<string, Json>();
  // of this scene: what its ids are called in the written-out script, the members of its crowds, what its arrows are
  // attached to, its chips, and the room its words take
  let names = new Map<string, string>();
  let groups = new Map<string, string[]>();
  let arrows = new Map<string, unknown[]>();
  let chips = new Map<string, Json>();
  let words = new Map<string, Box>();
  let people = new Map<string, string>();

  /**
   * Who a person is: their name, or their id without the number that tells two scenes' ids apart ("mia2"). In one
   * scene only the first may drop it, so "p1" and "p2" stay two people.
   */
  const nameOf = (el: Json, id: string): string => {
    if (typeof el.label === "string" && el.label) return el.label.toLowerCase();
    const short = (id.replace(/[\d_.~-]+$/, "") || id).toLowerCase();
    if (!people.has(short)) people.set(short, id);
    return people.get(short) === id ? short : id.toLowerCase();
  };

  const filledIn = (id: unknown) => FILLED.includes(types.get(id as string) ?? "");
  const name = (id: unknown): unknown => (typeof id === "string" ? names.get(id) ?? id : id);
  /** One id where only one can go; for a crowd, its first. */
  const one = (id: unknown): unknown => (typeof id === "string" && groups.has(id) ? groups.get(id)![0] : name(id));
  /** An id or a list of ids, with each crowd's members in place of its id. */
  const many = (ids: unknown): unknown => {
    if (typeof ids === "string" && !groups.has(ids)) return name(ids);
    if (typeof ids !== "string" && !Array.isArray(ids)) return ids;
    return [ids].flat().flatMap((id) => (typeof id === "string" && groups.has(id) ? groups.get(id)! : [name(id)]));
  };
  /** A point may name a shape, a plot or axes first: ["slot"], ["loss", 2], ["scale", 1, 0.5]. */
  const point = (p: unknown): unknown => (Array.isArray(p) && typeof p[0] === "string" ? [one(p[0]), ...p.slice(1)] : p);
  const points = (list: unknown): unknown => (Array.isArray(list) ? list.map(point) : list);
  const end = (v: unknown): unknown => (typeof v === "string" ? one(v) : point(v));

  const claim = (wanted: string, type: string) => {
    let free = wanted;
    for (let n = 2; taken.has(free); n++) free = `${wanted}~${n}`;
    taken.add(free);
    types.set(free, type);
    return free;
  };

  /** Forgets what has left the board, so that its id can be used again, and names the arrows that leave with it. */
  const leave = (ids: unknown[]): string[] => {
    const gone = new Set(ids.filter((id): id is string => typeof id === "string"));
    for (const [arrow, ends] of arrows) if (gone.has(arrow) || ends.some((id) => typeof id === "string" && gone.has(id))) {
      gone.add(arrow);
      arrows.delete(arrow);
    }
    for (const [id, own] of names) if (gone.has(own)) names.delete(id);
    for (const [id, members] of groups) if (members.every((m) => gone.has(m))) groups.delete(id);
    for (const id of gone) {
      words.delete(id);
      chips.delete(id);
    }
    return [...gone];
  };

  /** On a dark background a colour name means a lighter stroke and a deeper fill, and the default ink is light. */
  const ink = (spec: Json, filled: boolean, fresh: boolean): Json => {
    if (!dark) return spec;
    const { color, ...rest } = spec;
    if (typeof color === "string" && Object.hasOwn(DARK, color)) {
      const [stroke, fill] = DARK[color as ColorName];
      return { ...rest, strokeColor: spec.strokeColor ?? stroke, ...(filled ? { backgroundColor: spec.backgroundColor ?? fill } : {}) };
    }
    return fresh && spec.strokeColor === undefined && color === undefined ? { ...spec, strokeColor: LIGHT_INK } : spec;
  };

  /** Moves words off words that are already there: down, or up when there is no room below. */
  const clear = (box: Box): Box => {
    const free = (b: Box) => ![...words.values()].some((other) => overlap(b, other));
    if (free(box)) return box;
    for (let d = 8; d <= 360; d += 8) for (const y of [box.y + d, box.y - d]) {
      const moved = { ...box, y };
      if (y >= 20 && y + box.h <= DEFAULT_CANVAS.height - 20 && free(moved)) return moved;
    }
    return box;
  };

  /** Words in a scene, on a chip unless they are large. */
  const wording = (el: Json, own: string): Json => {
    const text = String(el.text);
    const asked = Math.max(SMALLEST, isNumber(el.fontSize) ? el.fontSize : 34);
    const chip = asked <= CHIP_SIZE && /\p{L}/u.test(text);
    const { w, h, fontSize } = measure(text, asked, el.fontFamily, chip);
    const align = el.textAlign === "left" ? 0 : el.textAlign === "right" ? 1 : 0.5;
    const x = between((el.x as number) - w * align, EDGE, DEFAULT_CANVAS.width - EDGE - w);
    const box = clear({ x, y: between(el.y as number, 22, DEFAULT_CANVAS.height - 22 - h), w, h });
    words.set(own, box);
    if (!chip) return { ...ink(style(el, false), false, true), id: own, fontSize, x: Math.round(box.x + w * align), y: box.y, textAlign: el.textAlign ?? "center", front: true };
    const { text: _, textAlign, color, ...rest } = el;
    chips.set(own, { fontSize, fontFamily: el.fontFamily, middle: box.x + w / 2, w });
    types.set(own, "chip");
    return { ...style(rest, true), ...chipInk(el), id: own, type: "rectangle", x: box.x, y: box.y, width: w, height: h, label: text, fontSize, strokeWidth: 2, front: true };
  };

  const element = (value: unknown): unknown[] => {
    if (!isObject(value)) return [value];
    let el: Json = { ...value };
    const id = el.id;
    if (typeof el.svg === "string" && el.flip !== undefined) {
      const { flip, ...rest } = el;
      el = flip === true ? { ...rest, svg: mirrored(el.svg) } : rest;
    }
    const pictured = PICTURE_KEYS.some((key) => el[key] !== undefined) && el.svg === undefined && el.src === undefined;
    if (pictured) {
      const { pic, person: mood, pose, emoji, color, flip, ...rest } = el;
      const look = { ...(flip === true && { flip }), ...(pic !== undefined && { pic }), ...(mood !== undefined && { person: mood }), ...(pose !== undefined && { pose }), ...(emoji !== undefined && { emoji }), ...(color !== undefined && { color }) };
      const found = drawn(look, nameOf(el, String(id)));
      if (found) {
        // both sides given: the picture keeps its proportions inside them
        const { aspect } = found;
        let width = isNumber(el.width) ? el.width : isNumber(el.height) ? el.height * aspect : mood !== undefined ? PERSON_HEIGHT * aspect : PICTURE_WIDTH;
        if (isNumber(el.width) && isNumber(el.height)) {
          width = Math.min(el.width, el.height * aspect);
          if (isNumber(rest.x)) rest.x += (el.width - width) / 2;
          if (isNumber(rest.y)) rest.y += el.height - width / aspect;
        }
        el = { ...rest, type: "image", svg: found.svg, width: Math.round(width), height: Math.round(width / aspect), look };
      } else {
        // a prop there is no picture of still says what it is
        const side = isNumber(el.width) ? el.width : PICTURE_WIDTH;
        el = { width: side, height: side * 0.6, ...rest, ...(color !== undefined && { color }), type: "rectangle", label: rest.label ?? String(pic ?? emoji) };
      }
    }
    if (el.type === undefined) el.type = kind(el);
    const type = String(el.type);
    if (!isId(id)) return [el];

    if (inScene && type === "text" && typeof el.text === "string" && isNumber(el.x) && isNumber(el.y)) {
      const own = claim(id, "text");
      names.set(id, own);
      return [wording(el, own)];
    }
    if (inScene && el.label !== undefined) {
      el.fontSize = Math.max(SMALLEST, isNumber(el.fontSize) ? el.fontSize : 32);
      // the words on an arrow and under a picture stand on the background, not on a fill of their own colour
      if (type === "arrow" || type === "image") el.labelColor = dark ? LIGHT_INK : DARK_INK;
    }
    const shape = FILLED.includes(type) || (type === "line" && el.closed === true);
    el = ink(style(el, shape), shape, true);
    for (const key of ["from", "to"]) if (el[key] !== undefined) el[key] = end(el[key]);
    if (el.after !== undefined) el.after = one(el.after);
    if (el.on !== undefined) el.on = point(el.on);
    for (const key of ["points", "via"]) if (el[key] !== undefined) el[key] = points(el[key]);

    const { copies: asked, within, look, ...single } = el;
    const copies = Array.isArray(asked) && asked.length === 2 && asked.every((n) => Number.isInteger(n) && n > 0) ? grid(asked as [number, number]) : asked;
    const known = shape ? "slice" : type;
    const count = isNumber(copies) ? Math.min(MAX_COPIES, Math.round(copies)) : Array.isArray(copies) && copies.length === 2 && copies.every(isNumber) ? copies[0] * copies[1] : 0;
    const area = Array.isArray(within) && within.length === 4 && within.every(isNumber) ? within as number[] : null;
    if (area && Number.isInteger(count) && count >= 1 && count <= MAX_GRID) {
      const width = isNumber(el.width) ? el.width : isNumber(el.height) ? el.height : 30, height = isNumber(el.height) ? el.height : width;
      const members = places(Array.isArray(copies) ? copies as [number, number] : count, area, width, height, id).map(([x, y], i) => {
        const own = claim(`${id}.${i + 1}`, known);
        if (look) looks.set(own, look as Json);
        // each person in a crowd is somebody else
        if (isObject(look) && look.person !== undefined) looks.set(own, { ...look, who: own });
        const svg = isObject(look) && look.person !== undefined ? { svg: drawn(look, own)!.svg } : {};
        return { ...single, ...svg, id: own, x, y, width, height, batch: id };
      });
      groups.set(id, members.map((m) => m.id));
      return members;
    }
    const own = claim(id, known);
    names.set(id, own);
    if (look) looks.set(own, { ...look as Json, who: nameOf(el, id) });
    if (type === "arrow") arrows.set(own, [el.from, el.to]);
    return [{ ...single, id: own }];
  };

  /** The changes one entry of an update makes, split where its targets take them differently. */
  const update = (value: unknown): unknown[] => {
    if (!isObject(value)) return [value];
    const given = many(value.id);
    const ids = [given].flat();
    const along = typeof value.along === "string" ? one(value.along) : points(value.along);
    const base: Json = { ...value, ...(value.along === undefined ? {} : { along }) };
    const out: unknown[] = [];
    const plain: unknown[] = [];
    for (const id of ids) {
      const own = id as string;
      if (["dx", "dy", "x", "y", "along"].some((key) => value[key] !== undefined)) words.delete(own);
      const look = looks.get(own), chip = chips.get(own);
      if (look && [...PICTURE_KEYS, "color"].some((key) => value[key] !== undefined)) {
        const { pic, person: mood, pose, emoji, color, flip, ...rest } = base;
        const fresh: Json = { ...(pic === undefined && mood === undefined && emoji === undefined ? look : { ...(look.color !== undefined && { color: look.color }), ...(look.flip !== undefined && { flip: look.flip }), who: look.who }) };
        for (const [key, v] of Object.entries({ pic, person: mood, pose, emoji, color, flip })) if (v !== undefined) fresh[key] = v;
        const found = drawn(fresh, String(look.who ?? own));
        if (found) looks.set(own, fresh);
        out.push({ ...style(rest, false), id: own, ...(found ? { svg: found.svg } : {}) });
      } else if (chip) {
        const { text, color, fontSize: _, x, ...rest } = base;
        const change: Json = { ...style(rest, true), id: own };
        const middle = isNumber(x) ? x : chip.middle as number;
        if (typeof text === "string") {
          const { w } = measure(text, chip.fontSize as number, chip.fontFamily, true);
          change.label = text;
          change.width = w;
          if (value.dx === undefined && value.along === undefined) change.x = between(middle - w / 2, EDGE, DEFAULT_CANVAS.width - EDGE - w);
          chips.set(own, { ...chip, middle, w });
        } else if (isNumber(x)) change.x = x - (chip.w as number) / 2;
        if (color !== undefined) Object.assign(change, chipInk({ color }));
        out.push(change);
      } else plain.push(id);
    }
    if (!plain.length && ids.length) return out;
    const { pic: _p, person: _m, pose: _o, emoji: _e, flip: _f, ...rest } = base;
    const filled = plain.filter(filledIn);
    const parts = filled.length && filled.length < plain.length && value.color !== undefined && (dark || hexOf(value.color)) ? [filled, plain.filter((id) => !filled.includes(id))] : [plain];
    for (const part of parts) {
      const inside = part.length > 0 && part.every(filledIn);
      out.push(ink(style({ ...rest, id: parts.length === 1 && !out.length ? given : part.length === 1 ? part[0] : part }, inside), inside, false));
    }
    return out;
  };

  /** An action written out; before it, the removal of anything whose id it uses again. */
  const action = (value: unknown): unknown[] => {
    if (!isObject(value)) return [value];
    const a: Json = { ...value };
    const first: unknown[] = [];
    // written inside what is added, as models often do, these mean the action's own
    if (isObject(a.add) || isObject(a.update)) {
      const verb = isObject(a.add) ? "add" : "update";
      const { at, duration, ...rest } = a[verb] as Json;
      if (at !== undefined && a.at === undefined) a.at = at;
      if (duration !== undefined && a.duration === undefined) a.duration = duration;
      if (at !== undefined || duration !== undefined) a[verb] = rest;
    }
    if (a.add !== undefined) {
      if (inScene) {
        const again = [a.add].flat().flatMap((el) => (isObject(el) && isId(el.id) ? groups.get(el.id) ?? (names.has(el.id) ? [names.get(el.id)!] : []) : []));
        if (again.length) first.push({ ...(a.at === undefined ? {} : { at: a.at }), duration: 0.2, remove: leave(again) });
      }
      const added = [a.add].flat().flatMap(element);
      // typed letter by letter, a line in a scene would still be half there when the next thing happens
      if (inScene && a.enter === undefined) for (const el of added) if (isObject(el) && el.front) el.enter ??= "pop";
      a.add = added.length === 1 && !Array.isArray(a.add) ? added[0] : added;
    }
    if (a.update !== undefined) {
      const changes = merged([a.update].flat().flatMap(update));
      a.update = changes.length === 1 && !Array.isArray(a.update) ? changes[0] : changes;
    }
    if (a.pulse !== undefined) a.pulse = many(a.pulse);
    if (a.remove !== undefined) {
      a.remove = many(a.remove);
      if (inScene) {
        const gone = leave([a.remove].flat());
        if (gone.length > [a.remove].flat().length) a.remove = gone;
      }
    }
    if (a.point !== undefined) a.point = end(a.point);
    if (isObject(a.burst)) {
      const { color, ...spec } = a.burst;
      a.burst = { ...spec, from: end(spec.from), ...(color === undefined ? {} : { color: hexOf(color) ?? color }) };
    } else if (a.burst !== undefined) a.burst = end(a.burst);
    for (const verb of ["send", "flow"]) {
      if (a[verb] === undefined) continue;
      const spec: Json = isObject(a[verb]) ? { ...a[verb] as Json } : { along: a[verb] };
      // a stream may be given its path as points
      spec.along = Array.isArray(spec.along) && Array.isArray(spec.along[0]) ? points(spec.along) : many(spec.along);
      if (spec.color !== undefined) spec.color = hexOf(spec.color) ?? spec.color;
      a[verb] = spec;
    }
    if (isObject(a.camera) && a.camera.fit !== undefined && a.camera.fit !== "all") a.camera = { ...a.camera, fit: [many(a.camera.fit)].flat() };
    return [...first, a];
  };

  /** The scene's heading: a new one, or the one there with new words. */
  const heading = (title: string): Json => {
    const { w, h, fontSize } = measure(title, 42, undefined, true);
    const x = Math.round((DEFAULT_CANVAS.width - w) / 2), y = 24;
    const own = names.get(TITLE);
    const box = { x, y, w, h };
    if (own) {
      words.set(own, box);
      return { at: 0, update: { id: own, label: title, x, width: w } };
    }
    const id = claim(TITLE, "chip");
    names.set(TITLE, id);
    words.set(id, box);
    const colors = dark ? { backgroundColor: LIGHT_INK, strokeColor: DARK_INK } : { backgroundColor: "#22252b", strokeColor: "#ffffff" };
    return { at: 0, enter: "none", add: { id, type: "rectangle", x, y, width: w, height: h, label: title, fontSize, ...colors, strokeWidth: 2, roughness: 0, front: true } };
  };

  const steps = input.steps.map((value) => {
    if (!isObject(value)) return value;
    const { title, ...step } = value;
    const top: Json[] = [];
    if (step.scene !== undefined) {
      const place = typeof step.scene === "string" ? scenery(step.scene.trim().toLowerCase()) : null;
      const fill = place?.fill ?? sceneFill(step.scene);
      if (fill) {
        step.scene = fill;
        dark = (lightness(fill[0]) + lightness(fill[1])) / 2 < 120;
        inScene = true;
        names = new Map();
        groups = new Map();
        arrows = new Map();
        chips = new Map();
        words = new Map();
        people = new Map();
        if (place) top.push({ at: 0, enter: "none", add: { id: claim("scene-place", "image"), type: "image", svg: place.svg, x: 0, y: 0, width: DEFAULT_CANVAS.width, height: DEFAULT_CANVAS.height } });
      }
    }
    if (inScene && typeof title === "string" && title.trim()) top.push(heading(title.trim()));
    if (step.do !== undefined && !Array.isArray(step.do)) return step;
    const said = typeof step.say === "string" ? tokens(step.say) : [];
    let from = 0;
    const actions = ((step.do ?? []) as unknown[]).flatMap(action).map((a) => {
      if (!isObject(a) || typeof a.at !== "string") return a;
      const phrase = tokens(a.at);
      const found = phrase.length ? findPhrase(phrase, said, from) : -1;
      if (found >= 0) {
        from = found;
        return a;
      }
      const { at: _, ...rest } = a;
      return rest;
    });
    // the first action without a cue would follow the heading, which takes no time
    return step.do === undefined && !top.length ? step : { ...step, do: [...top, ...actions] };
  });
  return { ...input, steps };
}

const FILLED = ["rectangle", "ellipse", "diamond", "slice"];
