// Puts the voice's model where site/api/speech.py loads it: Pokka (https://huggingface.co/bgub/pokka, Apache-2.0), 475 MB,
// at a pinned revision. Vercel runs it during the deployment's build. A copy that is already there is kept, so it can
// also be run by hand before trying the voice on your own computer:
//
//   node scripts/fetch-voice.mjs
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const REPO = "bgub/pokka";
const REVISION = "1d01f1defb43f71f35869675f0dd00be3a366ed1";
const FOLDER = "pokka-q8";
const WEIGHTS = "6283fb01fecf1e36088b493928cdfebee317fa2e717dec37798f9823c4264e90";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site", "api", "_voice");

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return response;
    } catch (e) {
      if (attempt === 4) throw new Error(`${url}: ${e.message}`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

const listed = await (await get(`https://huggingface.co/api/models/${REPO}/tree/${REVISION}/${FOLDER}?recursive=true`)).json();
const files = listed.filter((entry) => entry.type === "file");
if (!files.some((file) => file.path === `${FOLDER}/model.safetensors`)) throw new Error("the model was not found at its revision");

const waiting = [...files];
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let file = waiting.pop(); file; file = waiting.pop()) {
    const at = path.join(out, ...file.path.split("/").slice(1));
    if (existsSync(at) && (await stat(at)).size === file.size) continue;
    await mkdir(path.dirname(at), { recursive: true });
    const response = await get(`https://huggingface.co/${REPO}/resolve/${REVISION}/${file.path}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(`${at}.part`));
    await rename(`${at}.part`, at);
  }
}));

const weights = path.join(out, "model.safetensors");
if ((await sha256(weights)) !== WEIGHTS) {
  await rm(weights);
  throw new Error("the voice's model is not the file that was expected");
}
console.log(`The voice is ready: ${files.length} files, ${Math.round(files.reduce((n, file) => n + file.size, 0) / 2 ** 20)} MB.`);
