// Builds dist/player: the player that plays a script inside a chat (src/player/live.ts) and the page that saves
// one as a video (src/player/export.ts, which drawcast.me/export loads), with Excalidraw and its fonts.
// scripts/build-site.mjs copies it to drawcast.me/player/, where the MCP App loads it.
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
  target: "chrome120",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' },
  loader: { ".woff2": "file" },
  logLevel: "warning",
});

// The player's own voices (voice/, see its README): their worker as one classic script, and their files under names that
// change with their contents, so a browser can keep each for good. voice.json says which belong together, and their sizes.
const worker = await build({
  entryPoints: [path.join(root, "src/player/speech-worker.ts")],
  bundle: true,
  format: "iife",
  target: "chrome120",
  minify: true,
  write: false,
  // mili's glue would look for its .wasm beside itself, but the worker is always handed the bytes
  define: { "import.meta.url": '""' },
  logLevel: "warning",
});
await mkdir(path.join(dist, "player/voice"));
async function add(name, extension, bytes) {
  const file = `voice/${name}-${createHash("sha256").update(bytes).digest("hex").slice(0, 10)}.${extension}`;
  await writeFile(path.join(dist, "player", file), bytes);
  return [file, bytes.length];
}
const voice = (name) => readFile(path.join(root, "voice", name));
await writeFile(path.join(dist, "player/voice.json"), JSON.stringify({
  worker: await add("worker", "js", Buffer.from(worker.outputFiles[0].contents)),
  chinese: {
    wasm: await add("mili", "wasm", await voice("mili/mili.wasm")),
    yomi: await add("yomi", "gguf", await voice("mili/yomi.gguf")),
    voice: await add("suqing", "gguf", await voice("mili/suqing.gguf")),
  },
  english: {
    wasm: await add("darian", "wasm", await voice("darian/darian.wasm")),
    voice: await add("clear", "bin", await voice("darian/clear.bin")),
    lexicon: await add("english", "lex", await voice("darian/english.lex")),
    config: await add("clear", "json", await voice("darian/clear.json")),
  },
}));
for (const name of ["mili/LICENSE", "mili/NOTICE", "darian/LICENSE", "darian/CMUDICT-LICENSE"]) {
  await cp(path.join(root, "voice", name), path.join(dist, "player/voice", `${name.replace("/", "-")}.txt`));
}

// Excalidraw fetches its fonts at run time from EXCALIDRAW_ASSET_PATH; serve them from the page's own folder.
// Only the families a script can ask for: handwriting (with Xiaolai for Chinese), Nunito, and Cascadia.
const fonts = path.join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
for (const family of ["Excalifont", "Xiaolai", "Nunito", "Cascadia"]) {
  await cp(path.join(fonts, family), path.join(dist, "player/fonts", family), { recursive: true });
}
