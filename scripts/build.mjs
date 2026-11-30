// Builds dist/: the CLI (Node) and the player page with Excalidraw and its fonts (browser).
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const { dependencies } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, "player"), { recursive: true });

// MathJax's SVG output imports its default font even when it is given another. That font is large and
// loads glyphs on demand; point the import at the TeX font, which src/math/typeset.ts uses anyway.
const oneMathFont = {
  name: "one-math-font",
  setup(b) {
    b.onResolve({ filter: /^#default-font\// }, (args) =>
      b.resolve(args.path.replace("#default-font/", "@mathjax/mathjax-tex-font/mjs/"), { kind: args.kind, resolveDir: root }),
    );
  },
};

await build({
  entryPoints: [path.join(root, "src/cli.ts")],
  outfile: path.join(dist, "cli.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22.12",
  // What npm installs next to the command stays outside it. MathJax is a devDependency and goes in: it
  // is imported on demand (see src/format/check.ts), so a script without formulas never runs it.
  external: Object.keys(dependencies),
  plugins: [oneMathFont],
  banner: { js: "#!/usr/bin/env node" },
});

await build({
  // the page that makes videos, and the page that plays a live stream; they share Excalidraw
  entryPoints: [path.join(root, "src/player/main.ts"), path.join(root, "src/player/live.ts")],
  outdir: path.join(dist, "player"),
  bundle: true,
  splitting: true,
  format: "esm",
  target: "chrome120",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
  loader: { ".woff2": "file" },
  logLevel: "warning",
});

// Excalidraw fetches its fonts at run time from EXCALIDRAW_ASSET_PATH; serve them from the page's own folder.
// Only the families a script can ask for: handwriting (with Xiaolai for Chinese), Nunito, and Cascadia.
const fonts = path.join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
for (const family of ["Excalifont", "Xiaolai", "Nunito", "Cascadia"]) {
  await cp(path.join(fonts, family), path.join(dist, "player/fonts", family), { recursive: true });
}

await writeFile(
  path.join(dist, "player/index.html"),
  `<!doctype html>
<meta charset="utf-8">
<title>drawcast</title>
<script>window.EXCALIDRAW_ASSET_PATH = "/";</script>
<script type="module" src="/main.js"></script>
`,
);

// The live page: the board, scaled to fit the window, under a bar that says what the stream is doing.
await writeFile(
  path.join(dist, "player/live.html"),
  `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='6' fill='%23e03131'/%3E%3C/svg%3E">
<title>drawcast live</title>
<style>
  :root { color-scheme: dark; --bg: #101114; --panel: #1a1b1f; --line: #2c2e33; --fg: #e9ecef; --muted: #909296; --live: #e03131; }
  * { box-sizing: border-box; }
  html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  body { display: flex; flex-direction: column; }
  header { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 16px; }
  #badge { flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 4px; background: #373a40; color: #c1c2c5; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; }
  #badge::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  #badge.on { background: var(--live); color: #fff; }
  #badge.on::before { animation: pulse 1.8s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.25; } }
  @media (prefers-reduced-motion: reduce) { #badge.on::before { animation: none; } }
  h1 { flex: 1; min-width: 0; margin: 0; overflow: hidden; font-size: 15px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
  #status { flex: none; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  #sound { flex: none; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); color: var(--fg); font: inherit; cursor: pointer; }
  #sound:hover { border-color: #5c5f66; }
  main { position: relative; flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; padding: 0 16px 16px; }
  canvas { display: block; max-width: 100%; max-height: 100%; border-radius: 6px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.45); }
  #waiting { position: absolute; margin: 0; color: #868e96; font-size: 18px; }
  #problem { position: fixed; left: 16px; right: 16px; bottom: 16px; margin: 0 auto; max-width: 900px; padding: 10px 14px; border: 1px solid #5c3c00; border-radius: 8px; background: #2b2000; color: #ffd43b; font: 13px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; white-space: pre-wrap; }
  [hidden] { display: none !important; }
  @media (max-width: 600px) { header { flex-wrap: wrap; gap: 8px; } #status { order: 3; width: 100%; } main { padding: 0 8px 8px; } }
</style>
<script>window.EXCALIDRAW_ASSET_PATH = "/";</script>
<header>
  <span id="badge">OFFLINE</span>
  <h1 id="title">drawcast live</h1>
  <span id="status" aria-live="polite">Connecting…</span>
  <button id="sound" type="button" hidden>Turn on sound</button>
</header>
<main id="screen"><p id="waiting" hidden>Waiting for the agent's first update</p></main>
<p id="problem" role="status" hidden></p>
<script type="module" src="/live.js"></script>
`,
);
