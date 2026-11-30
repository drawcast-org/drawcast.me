import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { push } from "./live/push.ts";
import { DEFAULT_PORT, serveLive } from "./live/server.ts";
import { isStream } from "./live/stream.ts";
import { packageRoot } from "./paths.ts";
import { ScriptError, exportNarration, loadScript, parseSteps, renderSnapshot, renderVideo } from "./render/render.ts";

const HELP = `drawcast: turn a narrated Excalidraw script into a video

Usage
  drawcast guide [topic ...]          quick start, selected topics, or the full script reference
  drawcast check <script>             find problems in a script without rendering it
  drawcast narration export <script>  write a sentence request for an external TTS provider
  drawcast snapshot <script>          save the canvas as a PNG, to look at the layout
  drawcast render <script>            render the MP4 from the script and recorded audio
  drawcast live play <stream>         play a live stream in the browser while an agent writes it
  drawcast live push <stream> [step]  add a step to a live stream: JSON, a file of it, or standard input

A live stream is a script written a step at a time, as JSON Lines: status.drawcast.jsonl. check,
snapshot and render take one too. "drawcast guide live" explains it.

Options
  -o, --output <file>     where to write (default: the script's name with .mp4 or .png)
  --narration <file>      render, snapshot: use a narration result JSON and its recordings
  --no-captions           render, snapshot: leave the captions out
  --fps <n>               render: frames per second (default 30)
  --width <px>            output width (default 1.5 x the canvas for video, canvas width for a still,
                          or 512 per tile for a sheet)
  --step <n>              snapshot: the canvas as step n is done (every action finished). Several:
                          2,5,9 or 3-6 or all, a file each
  --sheet                 snapshot: the steps (default all) on one picture, in a grid
  --at <seconds>          snapshot: the video at that moment, with pointer and captions
  --port <n>              live play: the port to serve the page on (default ${DEFAULT_PORT})
  -h, --help, -v, --version

Rendering uses an installed Chrome, Chromium or Edge (or DRAWCAST_BROWSER) and the ffmpeg that comes
with drawcast (or DRAWCAST_FFMPEG).`;

const log = (line: string) => process.stderr.write(`${line}\n`);

function printReport(report: { errors: string[]; warnings: string[] }) {
  for (const e of report.errors) log(`error    ${e}`);
  for (const w of report.warnings) log(`warning  ${w}`);
}

const withExtension = (file: string, ext: string) => path.join(path.dirname(file), `${path.basename(file).replace(/(\.drawcast)?\.jsonl?$/i, "")}${ext}`);

function number(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!value.trim() || !Number.isFinite(n)) throw new Error(`--${name} must be a number (got "${value}").`);
  return n;
}

async function main(signal: AbortSignal): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      narration: { type: "string" },
      "no-captions": { type: "boolean" },
      fps: { type: "string" },
      width: { type: "string" },
      at: { type: "string" },
      step: { type: "string" },
      sheet: { type: "boolean" },
      port: { type: "string" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  const [command, argument] = positionals;
  const exporting = command === "narration" && argument === "export";
  const live = command === "live" ? argument : undefined;
  const file = exporting || live ? positionals[2] : argument;

  const version: string = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")).version;
  if (values.version) return console.log(version), 0;
  if (values.help || !command) return console.log(HELP), command || values.help ? 0 : 1;

  // Agents following an older guide still reach for these.
  const removed: Record<string, string> = {
    inspect: "render now checks the MP4 it writes. To look at frames, run drawcast snapshot <script> --narration result.json --sheet, or --at <seconds>.",
    setup: "rendering uses an installed Chrome, Chromium or Edge, or DRAWCAST_BROWSER, and the ffmpeg that comes with drawcast.",
  };
  if (removed[command]) throw new Error(`${command} was removed: ${removed[command]}`);
  if (!["guide", "check", "narration", "snapshot", "render", "live"].includes(command)) throw new Error(`Unknown command "${command}". Run drawcast --help.`);
  const takesScript = ["check", "snapshot", "render"].includes(command);
  if (command === "narration" && !exporting) throw new Error("Usage: drawcast narration export <script> [-o request.json]");
  if (command === "live" && live !== "play" && live !== "push") throw new Error("Usage: drawcast live play <stream> [--port n], or drawcast live push <stream> [step]");
  const maxArgs = live === "push" ? 4 : exporting || live ? 3 : takesScript ? 2 : 1;
  if (command !== "guide" && positionals.length > maxArgs) throw new Error(`Unexpected argument for ${command}: ${positionals[maxArgs]}.`);
  const allowed = command === "render" || command === "snapshot"
    ? ["output", "width", "no-captions", "narration", ...(command === "snapshot" ? ["sheet", "at", "step"] : ["fps"])]
    : exporting ? ["output"] : live === "play" ? ["port"] : [];
  for (const [option, value] of Object.entries(values)) {
    if (!allowed.includes(option)) throw new Error(`--${option} does not apply to ${command}.`);
    if (typeof value === "string" && !value.trim()) throw new Error(`--${option} needs a nonempty value.`);
  }

  switch (command) {
    case "guide": {
      const topics = ["practice", "script", "pie", "plots", "math", "elements", "actions", "layout", "narration", "live", "full"];
      const requested = new Set(positionals.slice(1));
      for (const topic of requested) {
        if (!topics.includes(topic)) throw new Error(`Unknown guide topic "${topic}". Choose from ${topics.join(", ")}.`);
      }
      let guide = readFileSync(path.join(packageRoot, "docs", requested.size ? "format.md" : "guide.md"), "utf8");
      if (requested.size && !requested.has("full")) {
        const sections = guide.replace(/\r\n/g, "\n").split(/(?=^## )/m);
        guide = [...requested].map((topic) => {
          const section = sections.find((s) => s.slice(0, s.indexOf("\n")).toLowerCase() === `## ${topic}`);
          if (!section) throw new Error(`Guide section "${topic}" is missing.`);
          return section.trimEnd();
        }).join("\n\n") + "\n";
      }
      process.stdout.write(`drawcast ${version}\n\n${guide}`);
      return 0;
    }

    case "narration":
      if (!file) throw new Error("Usage: drawcast narration export <script> [-o request.json]");
      {
        const loaded = await loadScript(file, signal);
        printReport(loaded.report);
        const output = values.output ?? withExtension(file, ".narration.request.json");
        await exportNarration(loaded, output);
        console.log(output);
        return 0;
      }
    case "live": {
      if (!file) throw new Error(`Which stream? Usage: drawcast live ${live} <stream>`);
      if (!isStream(file)) throw new Error(`A live stream is a .jsonl file, one step to a line, such as status.drawcast.jsonl (got ${file}).`);
      if (live === "play") {
        const port = number(values.port, "port");
        if (port !== undefined && !(Number.isInteger(port) && port >= 0 && port <= 65535)) throw new Error("--port must be a port number, 0 to 65535.");
        const { url, done } = await serveLive(file, { port, signal, log });
        log(`Playing ${file} live. Open the page below in a browser; Ctrl-C stops it.`);
        console.log(url);
        await done;
        return 0;
      }
      const given = positionals[3];
      if (given === undefined && process.stdin.isTTY) {
        throw new Error(`Give the step to push as JSON, a file of it, or on standard input: drawcast live push ${file} '{"say": "...", "do": [...]}'`);
      }
      const input = given === undefined || given === "-" ? await text(process.stdin) : /^\s*[[{]/.test(given) ? given : await readFile(given, { encoding: "utf8", signal });
      try {
        const pushed = await push(file, input, signal);
        printReport({ errors: [], warnings: pushed.warnings });
        const { steps } = pushed;
        const which = steps.length === 1 ? `step ${steps[0]}` : steps.length ? `steps ${steps[0]}-${steps.at(-1)}` : "";
        console.log(pushed.header ? `Started ${file}${which ? ` with ${which}` : ""}.` : `Pushed ${which} to ${file}.`);
        return 0;
      } catch (error) {
        if (error instanceof ScriptError) error.hint = `Nothing was pushed. Run "drawcast guide live" for the format.`;
        throw error;
      }
    }

    case "check":
    case "snapshot":
    case "render": {
      if (!file) throw new Error(`Which script? Usage: drawcast ${command} <script>`);
      if (!existsSync(file)) throw new Error(`${file} does not exist.`);
      if (values.output !== undefined && path.relative(file, values.output) === "") throw new Error("Choose an output file different from the input script.");
      const loaded = await loadScript(file, signal);
      printReport(loaded.report);
      const width = number(values.width, "width");

      if (command === "check") {
        console.log(loaded.report.warnings.length ? `${loaded.report.warnings.length} warning(s), no errors.` : "No problems found.");
        return 0;
      }
      const renderOptions = {
        narration: values.narration,
        signal,
        captions: values["no-captions"] ? false : undefined,
      };
      if (command === "snapshot") {
        const sheet = values.sheet ?? false;
        const steps = values.step !== undefined ? parseSteps(values.step, loaded.script.steps.length) : sheet ? parseSteps("all", loaded.script.steps.length) : undefined;
        // each kind of still gets its own name, so that looking at one does not overwrite another
        const kind = sheet ? ".sheet" : values.at !== undefined ? `.at${values.at}` : steps?.length === 1 ? `.step${steps[0]}` : "";
        const output = values.output ?? withExtension(file, `${kind}.png`);
        const { files, timing } = await renderSnapshot(loaded, { output, at: number(values.at, "at"), steps, sheet, width, ...renderOptions, log });
        for (const f of files) console.log(`${f.file} (${f.shows})`);
        console.log(timing);
        return 0;
      }
      const output = values.output ?? withExtension(file, ".mp4");
      const started = performance.now();
      const { duration } = await renderVideo(loaded, {
        output,
        width,
        fps: number(values.fps, "fps") ?? 30,
        ...renderOptions,
        log,
      });
      const wall = (ms: number) => `${(ms / 1000).toFixed(3)} s`;
      const totalMs = performance.now() - started;
      console.log(`${output} (${duration.toFixed(1)} s, rendered in ${wall(totalMs)})`);
      return 0;
    }

    default:
      throw new Error(`Unknown command "${command}". Run drawcast --help.`);
  }
}

const controller = new AbortController();
let interrupted = 0;
const stop = (signal: NodeJS.Signals) => {
  if (controller.signal.aborted) return;
  interrupted = signal === "SIGINT" ? 130 : 143;
  controller.abort(new Error(`Interrupted by ${signal}.`));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
main(controller.signal).then(
  (code) => { process.exitCode = interrupted || code; },
  (e) => {
    if (interrupted) e = controller.signal.reason;
    if (e instanceof ScriptError) {
      printReport(e.report);
      log(`\n${e.report.errors.length} error(s). ${e.hint}`);
    } else log(`drawcast: ${e instanceof Error ? e.message : e}`);
    process.exitCode = interrupted || 1;
  },
).finally(() => {
  process.off("SIGINT", stop);
  process.off("SIGTERM", stop);
});
