/**
 * Drawing a frame's elements, shared by the video player and the interactive page so that both show the
 * same picture. Excalidraw draws the canvas; the laser pointer and sent dots are painted on top.
 */
import { convertToExcalidrawElements, exportToCanvas } from "@excalidraw/excalidraw";
import { DEFAULT_CANVAS, imageKey, type Formula, type Script } from "../shared/types.ts";
import type { FormulaFile, ImageInfo, Pointer } from "./compile.ts";
import type { Rect } from "./elements.ts";

export const CAPTION_FONT = 'Nunito, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Xiaolai, sans-serif';
const LASER = "#e03131";

/** What a script draws with: its images and formulas as Excalidraw files, and its background. */
export interface BoardAssets {
  files: Record<string, unknown>;
  images: Map<string, ImageInfo>;
  formula: FormulaFile;
  background: string;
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

/** Excalidraw's picture of `elements` as seen through `view`, `size` pixels large. */
export const drawBoard = (assets: BoardAssets, elements: readonly unknown[], view: Rect, size: { width: number; height: number }) =>
  exportToCanvas({
    elements: elements as any,
    appState: { exportBackground: true, viewBackgroundColor: assets.background },
    files: assets.files as any,
    exportingFrame: cameraFrame(view) as any,
    getDimensions: () => ({ ...size, scale: size.width / view.w }),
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
    // A face that failed to load would make every later font load that needs its characters fail too.
    await face.load().catch(() => document.fonts.delete(face));
  })();
  return emojiOnly;
}

/**
 * Text is measured when its element is built, so its font has to be there first: measured in a fallback
 * font, a label comes out too narrow and loses its last letters. Excalidraw loads the fonts (and, for
 * Chinese, only the slices of the font) that the elements it is asked to export need.
 */
export async function loadFonts(script: Script, captions = true) {
  await limitEmojiFont();
  const actions = script.steps.flatMap((s) => s.do ?? []);
  const specs = actions.flatMap((a) => a.add ?? []);
  const texts = [
    ...specs.filter((s) => s.label || s.text).map((s) => ({ text: `${s.label ?? ""}${s.text ?? ""}`, fontFamily: { hand: 5, normal: 6, code: 3 }[s.fontFamily ?? "hand"] })),
    ...actions.flatMap((a) => a.update ?? []).map((u) => ({ text: `${u.text ?? ""}${u.label ?? ""}`, fontFamily: 5 })),
  ].filter((t) => t.text);
  if (texts.length) {
    const probes = convertToExcalidrawElements(texts.map((t, i) => ({ type: "text", x: 0, y: i * 40, ...t })) as any);
    await exportToCanvas({ elements: probes, files: null, getDimensions: () => ({ width: 8, height: 8, scale: 1 }) });
  }
  if (!captions) return;
  const said = script.steps.map((s) => s.say ?? "").join("") || "A";
  await document.fonts.load(`500 24px ${CAPTION_FONT}`, said).catch(() => []);
}

/**
 * A formula is an image like any other, except that it comes in whatever colour it is asked for: its
 * picture is drawn in `currentColor`, and each colour of it is a file of its own.
 */
function formulaFiles(math: Record<string, Formula>, files: Record<string, unknown>): FormulaFile {
  const ids = new Map<string, string>();
  return (tex, color) => {
    const formula = math[tex];
    if (!formula) return undefined;
    const key = JSON.stringify([tex, color]);
    let fileId = ids.get(key);
    if (!fileId) {
      fileId = `math-${ids.size}`;
      ids.set(key, fileId);
      const svg = formula.svg.replace("<svg ", `<svg color="${color}" `);
      files[fileId] = { id: fileId, dataURL: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, mimeType: "image/svg+xml", created: 1 };
    }
    return { fileId, width: formula.width, height: formula.height };
  };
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

async function loadImages(script: Script, sources: Record<string, string>, files: Record<string, unknown>): Promise<Map<string, ImageInfo>> {
  const out = new Map<string, ImageInfo>();
  const specs = script.steps.flatMap((s) => s.do ?? []).flatMap((a) => a.add ?? []);
  const inline = new Map(specs.filter((spec) => spec.svg).map((spec) => [imageKey(spec), spec]));
  await Promise.all(
    Object.entries(sources).map(async ([src, dataURL], i) => {
      const img = new Image();
      img.src = dataURL;
      await img.decode();
      const fileId = `image-${i}`;
      const spec = inline.get(src);
      const canvasUrl = spec?.svg ? inlineSvgForCanvas(spec.svg, dataURL, spec.width ?? img.naturalWidth) : dataURL;
      files[fileId] = { id: fileId, dataURL: canvasUrl, mimeType: dataURL.slice(5, dataURL.indexOf(";")), created: 1 };
      out.set(src, { fileId, width: img.naturalWidth, height: img.naturalHeight });
    }),
  );
  return out;
}

/** Loads a script's images, formulas and fonts. `captions` also loads the caption font. */
export async function prepareBoard(script: Script, images: Record<string, string>, math: Record<string, Formula>, captions = true): Promise<BoardAssets> {
  const files: Record<string, unknown> = {};
  // one set of formula pictures for the page: a timeline made later asks for the same ones by the same names
  const formula = formulaFiles(math, files);
  const [loaded] = await Promise.all([loadImages(script, images, files), loadFonts(script, captions)]);
  return { files, images: loaded, formula, background: script.canvas?.background ?? DEFAULT_CANVAS.background };
}

/** Paints the laser pointer or a sent dot, with its fading trail, on a canvas showing `view`. */
export function drawPointer(g: CanvasRenderingContext2D, p: Pointer, view: Rect) {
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
