/** Pictures a script makes from its own text: axes, and images given as inline SVG. No files are read. */
import { axesImageKey, axesSvg } from "./axes.ts";
import { imageKey, type Script } from "./types.ts";

function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/svg+xml;base64,${btoa(text)}`;
}

/** The key of the picture of an emoji that streams along a path or flies out of a burst. */
export const emojiKey = (emoji: string) => `\0emoji/${emoji}`;

/** The key of the picture an update puts in place of another. */
export const swapKey = (svg: string) => `\0swap/${svg}`;

/** A picture of an emoji. Its glyph is a little wider than its font size, and this fills the box without being cut. */
export function emojiSvg(emoji: string): string {
  return `<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200' viewBox='0 0 100 100'><text x='50' y='53' font-size='78' text-anchor='middle' dominant-baseline='central' font-family='"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'>${emoji.replace(/[<>&]/g, "")}</text></svg>`;
}

/** Each generated picture as a data URL, keyed as the player looks it up. */
export function generatedImages(script: Script): Record<string, string> {
  const images: Record<string, string> = {};
  for (const step of script.steps) for (const action of step.do ?? []) {
    for (const el of [action.add ?? []].flat()) {
      if (el.type === "axes") images[axesImageKey(el.id)] = svgDataUrl(axesSvg(el));
      if (el.type === "image" && el.svg !== undefined) images[imageKey(el)] = svgDataUrl(el.svg);
    }
    for (const { svg } of [action.update ?? []].flat()) if (svg) images[swapKey(svg)] = svgDataUrl(svg);
    for (const spec of [action.flow, action.burst]) {
      if (typeof spec === "object" && "emoji" in spec && spec.emoji) images[emojiKey(spec.emoji)] = svgDataUrl(emojiSvg(spec.emoji));
    }
  }
  return images;
}
