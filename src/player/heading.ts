import { DEFAULT_CANVAS, type Script } from "../shared/types.ts";

const FONT = 'Excalifont, Xiaolai, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", cursive';

/** Scenes fill the frame with their own backgrounds, titles and all. */
export const hasScenes = (script: Script): boolean => script.steps.some((step) => step.scene);
/** The caption strip under a scene, dark like a cinema's. */
export const SCENE_STRIP = "#0b0d14";

export function scriptHeading(script: Script): string {
  if (hasScenes(script)) return "";
  return typeof script.title === "string" ? script.title.trim() : "";
}

export function headingBackground(background = DEFAULT_CANVAS.background): string {
  return background === "transparent" ? DEFAULT_CANVAS.background : background;
}

/** Paints the same heading in CSS-sized coordinates for the chat and for the video. */
export function drawHeading(pen: CanvasRenderingContext2D, text: string, background: string, width: number, height: number) {
  pen.fillStyle = DEFAULT_CANVAS.background;
  pen.fillRect(0, 0, width, height);
  pen.fillStyle = background;
  pen.fillRect(0, 0, width, height);
  const [r, g, b] = pen.getImageData(0, 0, 1, 1).data;
  pen.fillStyle = 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? "#fff" : "#1e1e1e";

  let size = Math.min(29, Math.max(15, width * 0.03));
  pen.font = `${size}px ${FONT}`;
  const textWidth = pen.measureText(text).width;
  const available = Math.max(1, width - 24);
  if (textWidth > available) {
    size *= available / textWidth;
    pen.font = `${size}px ${FONT}`;
  }
  pen.textAlign = "center";
  pen.textBaseline = "alphabetic";
  const { actualBoundingBoxDescent } = pen.measureText(text);
  pen.fillText(text, width / 2, height - 4 - actualBoundingBoxDescent);
}
