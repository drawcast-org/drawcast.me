// Builds dist/player: the player that plays a script inside a chat (src/player/live.ts) and the page that saves
// one as a video (src/player/export.ts, which drawcast.me/export loads), with Excalidraw and its fonts.
// scripts/build-site.mjs copies it to drawcast.me/player/, where the MCP App loads it.
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, "player"), { recursive: true });

await build({
  entryPoints: [path.join(root, "src/player/live.ts"), path.join(root, "src/player/export.ts")],
  outdir: path.join(dist, "player"),
  bundle: true,
  splitting: true,
  format: "esm",
  // phones a few years old, and the browser inside an app, which can be older than the phone's own
  target: ["chrome100", "firefox100", "safari15.4"],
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
