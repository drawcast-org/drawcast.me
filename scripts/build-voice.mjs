// Makes voice/mili, the Chinese voice that runs in the viewer's browser: mili-tts (https://github.com/kevinzhow/mili-tts,
// Apache-2.0), compiled to WebAssembly from a pinned commit, with its models from Hugging Face checked by SHA-256.
// The result is committed, so a normal build needs none of this. Run it only to take a newer version:
//
//   node scripts/build-voice.mjs
//
// Needs git, Rust with the wasm32-unknown-unknown target, and the wasm-bindgen command of the version below on PATH.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COMMIT = "03ea40c0c4fb2c9403ba76f497219a663e96d35f";
const WASM_BINDGEN = "0.2.130";
const WEIGHTS = "https://huggingface.co/kevinzhow/mili-tts/resolve/5e3e9c79d4d21f04d1265e3c804919a327c05246";
const MODELS = [
  { file: "suqing.gguf", from: "mili-tts-zh/mili-tts-zh-suqing-q8_0.gguf", sha256: "4bb9cca9b5d9ebbce627920893adddd4f0a4cd34e7c550fa536871c3f342db2b" },
  { file: "yomi.gguf", from: "mili-yomi-zh/mili-yomi-zh-q4_1.gguf", sha256: "7dc78a5d8e5f6b6b7859f724ca53c3cd6666f760fd0d9bf8d4330fc971e34476" },
];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "voice/mili");
const cargoHome = process.env.CARGO_HOME ?? path.join(homedir(), ".cargo");
const run = (command, args, options = {}) => execFileSync(command, args, { stdio: "inherit", ...options });

const found = execFileSync("wasm-bindgen", ["--version"], { encoding: "utf8" }).trim();
if (found !== `wasm-bindgen ${WASM_BINDGEN}`) throw new Error(`wasm-bindgen ${WASM_BINDGEN} is needed, and this is ${found}`);

await mkdir(out, { recursive: true });
const work = await mkdtemp(path.join(tmpdir(), "drawcast-voice-"));
try {
  const source = path.join(work, "mili-tts");
  run("git", ["init", "--quiet", source]);
  run("git", ["-C", source, "fetch", "--quiet", "--depth", "1", "https://github.com/kevinzhow/mili-tts.git", COMMIT]);
  run("git", ["-C", source, "-c", "core.autocrlf=false", "checkout", "--quiet", "FETCH_HEAD"]);

  // SIMD without the relaxed kind, which Safari does not have. Panic messages must not name this computer's folders.
  const target = path.join(work, "target");
  run("cargo", ["build", "--locked", "--release", "--target", "wasm32-unknown-unknown", "--target-dir", target], {
    cwd: path.join(source, "web/wasm"),
    env: { ...process.env, RUSTFLAGS: `-C target-feature=+simd128 --remap-path-prefix=${cargoHome}=/cargo --remap-path-prefix=${source}=/mili-tts` },
  });
  const glue = path.join(work, "glue");
  run("wasm-bindgen", ["--target", "web", "--remove-name-section", "--remove-producers-section", "--out-name", "mili", "--out-dir", glue,
    path.join(target, "wasm32-unknown-unknown/release/mili_web.wasm")]);
  await copyFile(path.join(glue, "mili_bg.wasm"), path.join(out, "mili.wasm"));
  for (const name of ["mili.js", "mili.d.ts"]) await writeFile(path.join(out, name), (await readFile(path.join(glue, name), "utf8")).replaceAll("\r\n", "\n"));
  for (const name of ["LICENSE", "NOTICE"]) await writeFile(path.join(out, name), (await readFile(path.join(source, name), "utf8")).replaceAll("\r\n", "\n"));

  // The English words it has a reading for. It spells any other word letter by letter.
  const english = await readFile(path.join(source, "zh_frontend/src/english.rs"), "utf8");
  const table = english.slice(english.indexOf("static LEXICON"));
  const words = [...table.slice(0, table.indexOf("\n];")).matchAll(/^\s*\("([^"]+)",/gm)].map((m) => m[1]).sort();
  if (words.length < 50) throw new Error("the list of English words was not found in zh_frontend/src/english.rs");
  await writeFile(path.join(out, "words.json"), `${JSON.stringify(words)}\n`);
} finally {
  await rm(work, { recursive: true, force: true });
}

for (const { file, from, sha256 } of MODELS) {
  const at = path.join(out, file);
  const right = (bytes) => createHash("sha256").update(bytes).digest("hex") === sha256;
  if (existsSync(at) && right(await readFile(at))) continue;
  const response = await fetch(`${WEIGHTS}/${from}`);
  if (!response.ok) throw new Error(`${from}: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!right(bytes)) throw new Error(`${from} is not the file that was expected`);
  await writeFile(at, bytes);
}
