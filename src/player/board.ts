/**
 * Painting a frame: the canvas Excalidraw draws, with the pointer and captions on top. The page that makes
 * videos and the page that plays a live stream both paint this way, so they show the same picture.
 */
import { convertToExcalidrawElements, exportToCanvas } from "@excalidraw/excalidraw";
import { type Formula, imageKey, type Step } from "../shared/types.ts";
import type { FormulaFile, Frame, ImageInfo, Pointer } from "./compile.ts";
import type { Rect } from "./elements.ts";

export const CAPTION_FONT = 'Nunito, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Xiaolai, sans-serif';
const LASER = "#e03131";

/** A canvas that frames are painted on. It remembers what it shows, so a frame that changes nothing costs nothing. */
export interface Surface {
  stage: HTMLCanvasElement;
  /** Excalidraw's picture of the elements, kept for the frames in which only the pointer or caption moves */
  board: HTMLCanvasElement | null;
  scene: Pick<Frame, "elements" | "view"> | null;
  frameKey: string;
}

export function surface(size: { width: number; height: number }): Surface {
  const stage = document.createElement("canvas");
  stage.width = size.width;
  stage.height = size.height;
  return { stage, board: null, scene: null, frameKey: "" };
}

/** Excalidraw exports exactly the rectangle of a frame element; this one stands for the camera. */
const cameraFrame = (view: Rect) => ({
  id: "drawcast-camera",
  type: "frame",
  x: view.x,
  y: view.y,
  width: view.w,
  height: view.h,
  angle: 0,
  name: null,
  strokeColor: "#000000",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  index: null,
  isDeleted: false,
  groupIds: [],
  frameId: null,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
});

/** Draws the elements as the camera sees them, at the output size. */
export type DrawBoard = (elements: readonly unknown[], view: Rect) => Promise<HTMLCanvasElement>;

export const boardDrawer = (assets: Assets, background: string, output: { width: number; height: number }): DrawBoard => (elements, view) =>
  exportToCanvas({
    elements: elements as any,
    appState: { exportBackground: true, viewBackgroundColor: background },
    files: assets.files as any,
    exportingFrame: cameraFrame(view) as any,
    getDimensions: () => ({ ...output, scale: output.width / view.w }),
  });

/**
 * Excalidraw ends every list of fonts with "Segoe UI Emoji", for emoji on Windows. That font also answers
 * for symbols it has no real glyph for: it draws ≠ as a hyphen, ∞ and ∫ as a degree sign, √ as Ã, and ↔ as
 * an emoji. A font declared here under the same name hides the installed one, and it is the installed one
 * limited to the emoji, so any other character the drawing fonts lack goes to a font the system picks for
 * it. Where there is no such font installed this does nothing, and nothing needed doing.
 */
let emojiOnly: Promise<unknown> | undefined;
function limitEmojiFont() {
  emojiOnly ??= (async () => {
    const face = new FontFace("Segoe UI Emoji", 'local("Segoe UI Emoji")', { unicodeRange: "U+200D, U+20E3, U+2600-27BF, U+2B00-2BFF, U+FE0F, U+1F000-1FAFF, U+E0020-E007F" });
    document.fonts.add(face);
    await face.load().catch(() => {});
  })();
  return emojiOnly;
}

/**
 * Text is measured when its element is built, so its font has to be there first: measured in a fallback
 * font, a label comes out too narrow and loses its last letters. Excalidraw loads the fonts (and, for
 * Chinese, only the slices of the font) that the elements it is asked to export need.
 */
export async function loadFonts(steps: Step[]) {
  await limitEmojiFont();
  const actions = steps.flatMap((s) => s.do ?? []);
  const specs = actions.flatMap((a) => a.add ?? []);
  const texts = [
    ...specs.filter((s) => s.label || s.text).map((s) => ({ text: `${s.label ?? ""}${s.text ?? ""}`, fontFamily: { hand: 5, normal: 6, code: 3 }[s.fontFamily ?? "hand"] })),
    ...actions.flatMap((a) => a.update ?? []).map((u) => ({ text: `${u.text ?? ""}${u.label ?? ""}`, fontFamily: 5 })),
  ].filter((t) => t.text);
  if (texts.length) {
    const probes = convertToExcalidrawElements(texts.map((t, i) => ({ type: "text", x: 0, y: i * 40, ...t })) as any);
    await exportToCanvas({ elements: probes, files: null, getDimensions: () => ({ width: 8, height: 8, scale: 1 }) });
  }
  const said = steps.map((s) => s.say ?? "").join("") || "A";
  await document.fonts.load(`500 24px ${CAPTION_FONT}`, said).catch(() => []);
}

/** Chromium crops a viewBox-only SVG when Excalidraw draws its natural-size source rectangle. */
function inlineSvgForCanvas(svg: string, originalUrl: string, width: number): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (!(root instanceof SVGSVGElement) || root.hasAttribute("width") || root.hasAttribute("height")) return originalUrl;
  const box = root.viewBox.baseVal;
  if (!box || box.width <= 0 || box.height <= 0 || width <= 0) return originalUrl;
  // One concrete dimension gives the image a viewport. The viewBox supplies its aspect ratio and origin.
  root.setAttribute("width", String(width));
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`;
}

/**
 * The pictures a page draws with, as Excalidraw files: images, and formulas in each colour they are shown
 * in. A live stream adds to them as its steps arrive.
 */
export class Assets {
  readonly files: Record<string, unknown> = {};
  /** image source -> its file */
  readonly images = new Map<string, ImageInfo>();
  private readonly math: Record<string, Formula> = {};
  private readonly formulaIds = new Map<string, string>();
  private imageCount = 0;

  /**
   * A formula is an image like any other, except that it comes in whatever colour it is asked for: its
   * picture is drawn in `currentColor`, and each colour of it is a file of its own.
   */
  readonly formula: FormulaFile = (tex, color) => {
    const formula = this.math[tex];
    if (!formula) return undefined;
    const key = JSON.stringify([tex, color]);
    let fileId = this.formulaIds.get(key);
    if (!fileId) {
      fileId = `math-${this.formulaIds.size}`;
      this.formulaIds.set(key, fileId);
      const svg = formula.svg.replace("<svg ", `<svg color="${color}" `);
      this.files[fileId] = { id: fileId, dataURL: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, mimeType: "image/svg+xml", created: 1 };
    }
    return { fileId, width: formula.width, height: formula.height };
  };

  addMath(math: Record<string, Formula>) {
    Object.assign(this.math, math);
  }

  /** Decodes images (`src` -> data URL) that `steps` draw and that are not loaded yet. */
  async addImages(sources: Record<string, string>, steps: Step[]): Promise<void> {
    const specs = steps.flatMap((s) => s.do ?? []).flatMap((a) => a.add ?? []);
    const inline = new Map(specs.filter((spec) => spec.svg).map((spec) => [imageKey(spec), spec]));
    const fresh = Object.entries(sources).filter(([src]) => !this.images.has(src));
    const first = this.imageCount;
    this.imageCount += fresh.length;
    await Promise.all(
      fresh.map(async ([src, dataURL], i) => {
        const img = new Image();
        img.src = dataURL;
        await img.decode();
        const fileId = `image-${first + i}`;
        const spec = inline.get(src);
        const canvasUrl = spec?.svg ? inlineSvgForCanvas(spec.svg, dataURL, spec.width ?? img.naturalWidth) : dataURL;
        this.files[fileId] = { id: fileId, dataURL: canvasUrl, mimeType: dataURL.slice(5, dataURL.indexOf(";")), created: 1 };
        this.images.set(src, { fileId, width: img.naturalWidth, height: img.naturalHeight });
      }),
    );
  }
}

function drawPointer(g: CanvasRenderingContext2D, p: Pointer, view: Rect) {
  const k = g.canvas.width / view.w;
  const unit = g.canvas.height / 1080;
  const screen = (q: { x: number; y: number }) => ({ x: (q.x - view.x) * k, y: (q.y - view.y) * k });
  const pts = [...p.trail, p].map(screen);
  g.save();
  g.lineCap = "round";
  const color = p.color ?? LASER;
  g.strokeStyle = color;
  for (let i = 1; i < pts.length; i++) {
    g.globalAlpha = p.alpha * 0.6 * (i / pts.length);
    g.lineWidth = unit * (2 + (5 * i) / pts.length);
    g.beginPath();
    g.moveTo(pts[i - 1].x, pts[i - 1].y);
    g.lineTo(pts[i].x, pts[i].y);
    g.stroke();
  }
  const head = pts[pts.length - 1];
  g.globalAlpha = p.alpha;
  g.shadowColor = color;
  g.shadowBlur = unit * 14;
  g.fillStyle = color;
  g.beginPath();
  g.arc(head.x, head.y, unit * 6, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function drawCaption(g: CanvasRenderingContext2D, text: string) {
  const { width: W, height: H } = g.canvas;
  const size = Math.round(H / 38);
  const lineHeight = Math.round(size * 1.4);
  g.save();
  g.font = `500 ${size}px ${CAPTION_FONT}`;
  g.textBaseline = "middle";

  // break between words, or anywhere in Chinese
  const pieces = text.match(/[　-〿㐀-鿿＀-￯]|[^\s　-〿㐀-鿿＀-￯]+\s*/g) ?? [text];
  const rows: string[] = [""];
  for (const piece of pieces) {
    const row = rows[rows.length - 1];
    if (row && g.measureText((row + piece).trimEnd()).width > W * 0.7) rows.push(piece);
    else rows[rows.length - 1] = row + piece;
  }
  const widths = rows.map((r) => g.measureText(r.trimEnd()).width);
  const boxW = Math.max(...widths) + size * 1.6;
  const boxH = rows.length * lineHeight + size * 0.8;
  const boxY = H - size - boxH;
  g.fillStyle = "rgba(20, 20, 24, 0.82)";
  g.beginPath();
  g.roundRect((W - boxW) / 2, boxY, boxW, boxH, size * 0.5);
  g.fill();
  g.fillStyle = "#ffffff";
  rows.forEach((row, i) => g.fillText(row.trimEnd(), (W - widths[i]) / 2, boxY + size * 0.4 + lineHeight * (i + 0.5)));
  g.restore();
}

/** Paints a frame on a surface. False when the surface shows that very picture already. */
export async function paintFrame(s: Surface, f: Frame, drawBoard: DrawBoard): Promise<boolean> {
  const before = s.scene;
  // Settled tracks reuse their element. A plotted line can have hundreds of points;
  // compare its contents only when the timeline actually produces a different object.
  const unchanged = before &&
    f.view.x === before.view.x && f.view.y === before.view.y &&
    f.view.w === before.view.w && f.view.h === before.view.h &&
    f.elements.length === before.elements.length &&
    f.elements.every((el, i) => el === before.elements[i] || JSON.stringify(el) === JSON.stringify(before.elements[i]));
  const overlay = JSON.stringify([f.pointers, f.caption]);
  if (unchanged && overlay === s.frameKey) return false;
  if (!unchanged) {
    // nothing is remembered until the new board is there, in case drawing it fails
    s.scene = null;
    s.board = await drawBoard(f.elements, f.view);
  }
  const g = s.stage.getContext("2d", { alpha: false })!;
  g.drawImage(s.board!, 0, 0);
  for (const p of f.pointers) drawPointer(g, p, f.view);
  if (f.caption) drawCaption(g, f.caption);
  s.scene = { elements: f.elements, view: f.view };
  s.frameKey = overlay;
  return true;
}
