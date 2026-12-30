/**
 * A script sent over MCP, made ready for the player in the chat. There are no files beside it, so images
 * must be inline SVG, and there is no recorded narration: the player times each sentence by estimate.
 */
import { check, type Report } from "../format/check.ts";
import { expand, type ResolvedGeometry } from "../format/expand.ts";
import { writeOut } from "../format/shorthand.ts";
import type { PrepareRequest } from "../player/main.ts";
import { typesetFormulas } from "../math/formulas.ts";
import type { FormulaCache } from "../math/typeset.ts";
import { generatedImages } from "../shared/images.ts";
import { DEFAULT_CANVAS, type Script } from "../shared/types.ts";

/** Wide enough for a sharp picture in a chat, small enough to paint every frame live. */
export const PREVIEW_WIDTH = 1280;

export interface Preview {
  report: Report;
  /** Present when the script has no errors. */
  request?: PrepareRequest;
}

/** Image elements that point at a file, which a script sent over MCP cannot bring along. */
function fileImages(input: unknown): string[] {
  const steps = (input as { steps?: unknown })?.steps;
  if (!Array.isArray(steps)) return [];
  const found: string[] = [];
  steps.forEach((step, i) => {
    const actions = (step as { do?: unknown })?.do;
    if (!Array.isArray(actions)) return;
    for (const action of actions) {
      const add = (action as { add?: unknown })?.add;
      for (const el of [add ?? []].flat() as { type?: unknown; src?: unknown; id?: unknown }[]) {
        if (el?.type === "image" && el.src !== undefined) {
          found.push(`step ${i + 1}: image ${JSON.stringify(el.id ?? "")} uses "src". Here images must be inline: give the SVG markup in "svg" instead.`);
        }
      }
    }
  });
  return found;
}

export async function preparePreview(given: unknown): Promise<Preview> {
  const input = writeOut(given);
  const files = fileImages(input);
  if (files.length) return { report: { errors: files, warnings: [] } };
  const geometry: ResolvedGeometry = new WeakMap();
  // Validation and playback reuse formulas only within this request.
  const formulas: FormulaCache = { results: new Map() };
  // no image is read from disk: fileImages turned away every "src"
  const report = await check(input, "/", geometry, formulas, { readability: true });
  if (report.errors.length) return { report };
  const script = expand(input as Script, geometry);
  const canvas = { ...DEFAULT_CANVAS, ...script.canvas };
  const width = PREVIEW_WIDTH;
  const height = Math.max(1, Math.round((width * canvas.height) / canvas.width));
  const math = await typesetFormulas(script, formulas);
  return { report, request: { script, images: generatedImages(script), math, output: { width, height } } };
}
