/** A script as an interactive page: one HTML file with the player, the narration and the fonts it needs. */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { importNarration } from "../narration/manifest.ts";
import { SAMPLE_RATE, estimateNarration } from "../narration/timing.ts";
import { elementNotes, type PageData, pageHtml, stepLabel } from "../page/html.ts";
import { packageRoot } from "../paths.ts";
import { publishFile, writeFileAtomic } from "../shared/files.ts";
import { requireFfmpeg } from "./encode.ts";
import { type Player, openPlayer } from "./player.ts";
import { type Loaded, playerRequest, prepareOutputs, writeAudio } from "./render.ts";

const run = promisify(execFile);

export interface PageOptions {
  narration?: string;
  output: string;
  signal?: AbortSignal;
  log: (line: string) => void;
}

/** Text the page sets in the board's fonts, so their slices for it come along. */
function pageText(loaded: Loaded): { hand: string; text: string } {
  const { script } = loaded;
  const strip = (md = "") => md.replace(/```[\s\S]*?```/g, " ").replace(/[#*_`>|[\]()-]/g, " ");
  const hand = [script.title ?? "Drawcast", ...script.steps.map((s, i) => `${s.title ?? ""} ${i + 1}`), "0123456789"].join(" ");
  const notes = script.steps.flatMap((s) => (s.do ?? []).flatMap((a) => [a.add ?? []].flat().map((el) => `${el.note ?? ""} ${el.label ?? ""} ${el.text ?? ""}`)));
  const text = [script.summary, ...script.steps.flatMap((s) => [s.say, s.title, strip(s.detail)]), ...notes, "Whiteboard walkthrough · steps narrated Play the narration animation Hide Show details Scroll Click 0123456789:×"].map((t) => strip(t ?? "")).join(" ");
  return { hand, text };
}

/** The page's player, with each font file it needs written into it in place of its path. */
async function playerBundle(fonts: string[]): Promise<string> {
  let bundle = await readFile(path.join(packageRoot, "dist", "page", "page.js"), "utf8");
  for (const font of fonts) {
    const literal = JSON.stringify(`./${font}`);
    if (!bundle.includes(literal)) continue;
    const data = await readFile(path.join(packageRoot, "dist", "player", font));
    bundle = bundle.split(literal).join(JSON.stringify(`data:font/woff2;base64,${data.toString("base64")}`));
  }
  return bundle;
}

export async function renderPage(loaded: Loaded, o: PageOptions): Promise<{ duration: number; bytes: number; voiced: boolean }> {
  const { script } = loaded;
  const { signal } = o;
  signal?.throwIfAborted();
  const spoken = script.steps.some((step) => step.say?.trim());
  if (spoken && !o.narration) o.log("No --narration given: the page plays silently, with estimated timing.");
  const imported = o.narration ? await importNarration(script, o.narration, true, signal) : undefined;
  await prepareOutputs(loaded, [o.output], imported?.inputs);
  const narration = imported ?? estimateNarration(script);
  const voiced = !!imported && imported.clips.some(Boolean);
  const ffmpeg = voiced ? requireFfmpeg() : null;
  const request = await playerRequest(loaded, undefined, false, undefined, signal);
  const work = await mkdtemp(path.join(path.dirname(path.resolve(o.output)), ".drawcast-"));
  let player: Player | undefined;
  try {
    player = await openPlayer(request, o.log, signal);
    const schedule = await player.load(narration.steps);
    const cover = script.cover === false ? 1 : script.cover ?? 1;
    const poster = await player.stepImage(cover, "image/webp");
    const text = pageText(loaded);
    await player.probeFonts([{ family: "Excalifont", text: text.hand }, { family: "Nunito", text: text.text }]);
    const bundle = await playerBundle(player.fontFiles());
    await player.close();
    player = undefined;

    let audio: Buffer | undefined;
    if (voiced) {
      const pcm = path.join(work, "audio.pcm");
      const m4a = path.join(work, "audio.m4a");
      await writeAudio(pcm, Math.ceil(schedule.duration * SAMPLE_RATE), schedule.stepStarts, imported!.clips, signal);
      // Speech needs little: mono AAC at 64 kb/s keeps a ten-minute walkthrough near 5 MB.
      await run(ffmpeg!, ["-v", "error", "-y", "-f", "s16le", "-ar", String(SAMPLE_RATE), "-ac", "1", "-i", pcm, "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", m4a], { signal });
      audio = await readFile(m4a);
    }
    const version: string = JSON.parse(await readFile(path.join(packageRoot, "package.json"), "utf8")).version;
    const data: PageData = {
      version,
      script,
      images: request.images,
      math: request.math,
      audio: narration.steps,
      voiced,
      labels: script.steps.map(stepLabel),
      notes: elementNotes(script),
    };
    const css = await readFile(path.join(packageRoot, "dist", "page", "page.css"), "utf8");
    const html = pageHtml({ data, schedule, bundle, css, audio, poster });
    const staged = path.join(work, "page.html");
    await writeFileAtomic(staged, Buffer.from(html));
    await publishFile(staged, o.output, signal);
    return { duration: schedule.duration, bytes: Buffer.byteLength(html), voiced };
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    try { await player?.close(); } finally { await rm(work, { recursive: true, force: true }); }
  }
}
