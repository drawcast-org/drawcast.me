// Shared code for make.mjs and eval.mjs: Claude calls that log their cost, the drawcast CLI,
// ElevenLabs narration, and the pipeline that turns a question into a video.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));

// Node's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY is set when the process starts.
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  const env = { ...process.env, NODE_USE_ENV_PROXY: "1" };
  const args = ["--disable-warning=UNDICI-EHPA", ...process.execArgv, ...process.argv.slice(1)];
  const r = spawnSync(process.execPath, args, { stdio: "inherit", env });
  process.exit(r.status ?? 1);
}

// Which model does which step. Override with flags (see make.mjs) and compare the runs with eval.mjs.
export const STEPS = {
  author: { model: "claude-opus-5-5", effort: "medium", maxTokens: 64000 },
  fix: { model: "claude-sonnet-5-5", effort: "low", maxTokens: 8000 },
  judge: { model: "claude-sonnet-5-5", effort: "low", maxTokens: 4000 },
};

// ElevenLabs credits per character, by model.
const ELEVEN_RATE = { eleven_v4: 1, eleven_v4_turbo: 0.5 };

export class Ledger {
  calls = [];
  eleven = { characters: 0, credits: 0, cachedTakes: 0 };

  // cost: what the call's tokens cost at Claude API list prices, as Claude Code reports it.
  add(step, model, usage, seconds, cost) {
    const u = {
      input: usage.input_tokens ?? 0,
      cacheWrite: usage.cache_creation_input_tokens ?? 0,
      cacheRead: usage.cache_read_input_tokens ?? 0,
      output: usage.output_tokens ?? 0,
    };
    const call = { step, model, ...u, seconds: Math.round(seconds), cost: cost ?? NaN };
    this.calls.push(call);
    log(`${step}: ${model}, ${call.seconds} s, ${tokens(u)} tokens, ${usd(cost)}`);
  }

  total(only = () => true) {
    const t = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, cost: 0, calls: 0 };
    for (const c of this.calls.filter(only)) {
      for (const k of ["input", "cacheWrite", "cacheRead", "output", "cost"]) t[k] += c[k];
      t.calls++;
    }
    return t;
  }

  table() {
    const head = ["step", "model", "input", "cache write", "cache read", "output", "sec", "cost"];
    const row = (c) => [c.step, c.model, c.input, c.cacheWrite, c.cacheRead, c.output, c.seconds, usd(c.cost)];
    const t = this.total();
    const rows = [head, ...this.calls.map(row), ["total", `${t.calls} calls`, t.input, t.cacheWrite, t.cacheRead, t.output, "", usd(t.cost)]];
    const text = rows.map((r) => r.map((v) => (typeof v === "number" ? v.toLocaleString("en-US") : String(v))));
    const width = head.map((_, i) => Math.max(...text.map((r) => r[i].length)));
    const lines = text.map((r) => r.map((v, i) => (i < 2 ? v.padEnd(width[i]) : v.padStart(width[i]))).join("  "));
    lines.splice(1, 0, width.map((w) => "-".repeat(w)).join("  "));
    if (this.calls.length) lines.splice(lines.length - 1, 0, lines[1]);
    const e = this.eleven;
    if (e.characters || e.cachedTakes)
      lines.push(`ElevenLabs: ${e.characters.toLocaleString("en-US")} characters, ${e.credits.toLocaleString("en-US")} credits (${e.cachedTakes} takes reused from cache)`);
    return lines.join("\n");
  }

  toJSON() {
    return { calls: this.calls, total: this.total(), elevenlabs: this.eleven };
  }
}

const usd = (n) => (Number.isNaN(n) ? "?" : `$${n.toFixed(3)}`);
const tokens = (u) => (u.input + u.cacheWrite + u.cacheRead).toLocaleString("en-US") + " in / " + u.output.toLocaleString("en-US") + " out";
export const log = (msg) => process.stderr.write(`[studio] ${msg}\n`);

const CLAUDE = process.env.CLAUDE_CLI || "claude";

// Settings of the Claude Code session that launched this script, if any; each call sets its own.
const HOST_ONLY = ["CLAUDE_EFFORT", "MAX_THINKING_TOKENS", "CLAUDE_CODE_INCLUDE_PARTIAL_MESSAGES", "CLAUDE_CODE_TEE_SDK_STDOUT", "NODE_USE_ENV_PROXY"];

// One Claude call: a system prompt and one user message, sent through the Claude Code CLI so it runs on
// the account `claude` is signed in with (a Claude subscription needs no API key). No tools, settings,
// MCP servers or saved session. Returns the reply text.
export async function ask(ledger, step, cfg, system, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-"));
  try {
    fs.writeFileSync(path.join(dir, "system.md"), system);
    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
    const input = `${JSON.stringify({ type: "user", message: { role: "user", content: blocks } })}\n`;
    const args = [
      "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      "--model", cfg.model, ...(cfg.effort ? ["--effort", cfg.effort] : []),
      "--system-prompt-file", path.join(dir, "system.md"),
      "--tools", "", "--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence",
    ];
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !HOST_ONLY.includes(k)));
    env.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(cfg.maxTokens);
    const started = Date.now();
    const r = spawnSync(CLAUDE, args, { cwd: dir, env, input, encoding: "utf8", maxBuffer: 256 << 20 });
    if (r.error?.code === "ENOENT") throw new Error(`${step}: "${CLAUDE}" not found. Install Claude Code and sign in with \`claude\` (see README.md).`);
    if (r.error) throw r.error;
    const result = r.stdout
      .split("\n")
      .map((line) => { try { return JSON.parse(line); } catch { return null; } })
      .findLast((e) => e?.type === "result");
    if (!result) throw new Error(`${step}: claude exited with ${r.status} and no result:\n${(r.stderr || r.stdout).trim().slice(-2000)}`);
    const models = Object.keys(result.modelUsage ?? {}).join("+") || cfg.model;
    ledger.add(step, models, result.usage ?? {}, (Date.now() - started) / 1000, result.total_cost_usd);
    if (result.stop_reason === "refusal") throw new Error(`${step}: the model declined (${result.result || "no details"})`);
    if (result.stop_reason === "max_tokens") throw new Error(`${step}: the reply hit max_tokens (${cfg.maxTokens})`);
    if (result.is_error) throw new Error(`${step}: ${result.result || result.subtype}`);
    return result.result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export const prompt = (name) => fs.readFileSync(path.join(HERE, "prompts", `${name}.md`), "utf8");

// --- drawcast CLI ---------------------------------------------------------------------------------

const CLI = process.env.DRAWCAST_CLI || path.join(HERE, "node_modules/drawcast/dist/cli.js");

export function drawcast(args, cwd) {
  const { NODE_USE_ENV_PROXY, ...env } = process.env; // drawcast needs no network here
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, env, encoding: "utf8", maxBuffer: 64 << 20 });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim() };
}

let guideText;
export const guide = () => (guideText ??= drawcast(["guide", "full"]).out);

export function check(file) {
  const { ok, out } = drawcast(["check", path.basename(file)], path.dirname(file));
  const lines = out.split("\n");
  const errors = lines.filter((l) => l.startsWith("error")).length || (ok ? 0 : 1);
  const warnings = lines.filter((l) => l.startsWith("warning")).length;
  return { errors, warnings, text: out };
}

// One action per line, so the fixer can quote whole lines in its edits.
export function formatScript(script) {
  const j = JSON.stringify;
  const fields = (o) => Object.entries(o).map(([k, v]) => `${j(k)}: ${j(v)}`);
  const { steps = [], ...top } = script;
  const body = steps.map((step) => {
    const { do: actions, ...rest } = step;
    if (!Array.isArray(actions)) return `  ${j(step)}`;
    return `  {${[...fields(rest), '"do": ['].join(", ")}\n${actions.map((a) => `    ${j(a)}`).join(",\n")}\n  ]}`;
  });
  return `{${[...fields(top), '"steps": ['].join(", ")}\n${body.join(",\n")}\n]}\n`;
}

// Strip a code fence or prose around the JSON, and reformat it when it parses.
export function tidy(text) {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  const json = a >= 0 && b > a ? text.slice(a, b + 1) : text.trim();
  try {
    return formatScript(JSON.parse(json));
  } catch {
    return `${json}\n`;
  }
}

// The fixer answers with blocks of
//   <<<<<<< FIND
//   exact lines from the script
//   =======
//   replacement lines
//   >>>>>>> REPLACE
export function applyEdits(text, reply) {
  const failed = [];
  let applied = 0;
  for (const [, find, replace] of reply.matchAll(/<<<<<<< FIND\n([\s\S]*?)\n=======\n([\s\S]*?)\n?>>>>>>> REPLACE/g)) {
    const at = text.indexOf(find);
    if (at < 0 || text.indexOf(find, at + 1) >= 0) {
      failed.push(`${find.split("\n")[0].slice(0, 160)} (${at < 0 ? "not found" : "found more than once"})`);
      continue;
    }
    text = text.slice(0, at) + replace + text.slice(at + find.length);
    applied++;
  }
  return { text: tidy(text), applied, failed };
}

export const sayTexts = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")).steps.map((s) => s.say ?? "");
  } catch {
    return [];
  }
};

// --- ElevenLabs narration --------------------------------------------------------------------------

const VOICES = {
  en: { voice: "JBFqnCBsd6RMkjVDRZzb", model: "eleven_v4_turbo" }, // George, warm British storyteller
  zh: { voice: "4VZIsMPtgggwNg7OXbPY", model: "eleven_v4" }, // James Gao, calm standard Mandarin
};
const RATE = 24000;
const SETTINGS = { stability: 0.5, similarity_boost: 0.75, speed: 1.0 };
const TAKES = path.join(HERE, "runs", ".tts-cache");

async function synth(text, voice, model, lang, ledger) {
  const key = createHash("sha256").update(JSON.stringify([voice, model, SETTINGS, text])).digest("hex").slice(0, 16);
  const file = path.join(TAKES, `take-${key}.json`);
  if (fs.existsSync(file)) {
    ledger.eleven.cachedTakes++;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }
  // In a Claude Code cloud environment the proxy adds the key; elsewhere set ELEVENLABS_API_KEY.
  const apiKey = process.env.ELEVENLABS_API_KEY;
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}/with-timestamps?output_format=pcm_24000`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(apiKey && { "xi-api-key": apiKey }) },
    body: JSON.stringify({ text, model_id: model, language_code: lang, voice_settings: SETTINGS }),
  });
  if (!res.ok) throw new Error(`ElevenLabs returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const take = await res.json();
  fs.mkdirSync(TAKES, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(take));
  ledger.eleven.characters += text.length;
  ledger.eleven.credits += text.length * (ELEVEN_RATE[model] ?? 1);
  return take;
}

function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Free stand-in for a voice: silent WAVs timed from the text, so a draft renders without TTS credits.
export function silence(requestFile, dir, lang) {
  const req = JSON.parse(fs.readFileSync(requestFile, "utf8"));
  const msPerChar = /^(zh|ja)/.test(lang) ? 230 : 62;
  const sentences = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const [i, step] of req.steps.entries()) {
    if (!step.sentences.length) continue;
    const audio = `step-${i + 1}.wav`;
    let at = 0;
    for (const s of step.sentences) {
      const len = Math.max(1200, s.text.length * msPerChar);
      let pos = 0;
      const tokenStartsMs = s.tokens.map((t) => {
        const j = Math.max(pos, s.text.toLowerCase().indexOf(t.toLowerCase(), pos));
        pos = j + t.length;
        return Math.round(at + (j / s.text.length) * (len - 100));
      });
      sentences.push({ id: s.id, audio, startMs: at, endMs: at + len, tokenStartsMs });
      at += len + 250;
    }
    fs.writeFileSync(path.join(dir, audio), wav(Buffer.alloc(Math.round((at * RATE) / 1000) * 2)));
  }
  const result = path.join(dir, "result.json");
  fs.writeFileSync(result, JSON.stringify({ version: req.version, fingerprint: req.fingerprint, sentences }, null, 1));
  return result;
}

// Reads a drawcast narration request, records one take per step, and writes step-N.wav and result.json.
export async function narrate(requestFile, dir, lang, ledger) {
  const voice = process.env.ELEVEN_VOICE || (VOICES[lang] ?? VOICES.en).voice;
  const model = process.env.ELEVEN_MODEL || (VOICES[lang] ?? VOICES.en).model;
  const req = JSON.parse(fs.readFileSync(requestFile, "utf8"));
  const sep = /^(zh|ja)/.test(lang) ? "" : " "; // CJK sentences need no space between them
  const sentences = [];
  fs.mkdirSync(dir, { recursive: true });
  for (const [i, step] of req.steps.entries()) {
    if (!step.sentences.length) continue;
    const takeText = step.sentences.map((s) => s.text).join(sep);
    const take = await synth(takeText, voice, model, lang, ledger);
    const pcm = Buffer.from(take.audio_base64, "base64");
    const audio = `step-${i + 1}.wav`;
    fs.writeFileSync(path.join(dir, audio), wav(pcm));
    const totalMs = (pcm.length / 2 / RATE) * 1000;
    const { characters: chars, character_start_times_seconds: starts, character_end_times_seconds: ends } = take.alignment;
    if (chars.join("") !== takeText || chars.length !== takeText.length) throw new Error(`step ${i + 1}: alignment text differs from the request`);

    const low = takeText.toLowerCase();
    const bounds = [];
    let offset = 0;
    for (const s of step.sentences) {
      const end = offset + s.text.length;
      const spoken = [];
      for (let k = offset; k < end; k++) if (!/[\p{P}\s]/u.test(chars[k])) spoken.push(k);
      const tokenMs = [];
      let pos = offset;
      for (const t of s.tokens) {
        const j = low.indexOf(t.toLowerCase(), pos);
        if (j < 0 || j + t.length > end) throw new Error(`token "${t}" not found in ${s.id}`);
        tokenMs.push(Math.round(starts[j] * 1000));
        pos = j + t.length;
      }
      bounds.push({ id: s.id, a: starts[spoken[0]] * 1000, b: ends[spoken.at(-1)] * 1000, tokenMs });
      offset = end + sep.length;
    }
    // Pad each sentence a little, without running into its neighbours, and keep token times inside it.
    bounds.forEach(({ id, a, b, tokenMs }, k) => {
      const lo = k === 0 ? 0 : (bounds[k - 1].b + a) / 2;
      const hi = k === bounds.length - 1 ? totalMs : (b + bounds[k + 1].a) / 2;
      const startMs = Math.trunc(Math.max(lo, a - 40));
      const endMs = Math.trunc(Math.min(hi, b + 180));
      let prev = startMs - 1;
      const tokenStartsMs = tokenMs.map((t) => (prev = Math.min(Math.max(t, prev + 1, startMs), endMs - 1)));
      sentences.push({ id, audio, startMs, endMs, tokenStartsMs });
    });
    log(`narration step ${i + 1}: ${(totalMs / 1000).toFixed(1)} s`);
  }
  const result = path.join(dir, "result.json");
  fs.writeFileSync(result, JSON.stringify({ version: req.version, fingerprint: req.fingerprint, sentences }, null, 1));
  return result;
}

// --- the pipeline ----------------------------------------------------------------------------------

const LANGUAGES = { en: "English", zh: "Simplified Chinese (Mandarin)" };

// question -> script (author) -> drawcast check -> fixes -> snapshot -> narration -> render.
// voice: "eleven" (ElevenLabs), "silent" (estimated timing, no audio, free) or "none" (no video).
// Returns what happened; ledger.json in the output folder has every call's tokens and cost.
export async function makeVideo(o) {
  const { question, lang = "en", voice = "silent", fixes = 2, look = false, steps = STEPS } = o;
  const out = path.resolve(o.out);
  const ledger = o.ledger ?? new Ledger();
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, "video.drawcast.json");
  const run = { out, file, lang, ok: false, fixPasses: 0, problems: null, sheets: [], video: null };
  try {
    let text;
    if (o.script) text = tidy(fs.readFileSync(o.script, "utf8"));
    else {
      const user = `Question: ${question}\nLanguage: ${LANGUAGES[lang] ?? lang}. Write all narration and on-screen text in it.`;
      text = tidy(await ask(ledger, "author", steps.author, `${prompt("author")}\n\n# Drawcast reference\n\n${guide()}`, user));
    }

    let notes = "";
    for (;;) {
      fs.writeFileSync(file, text);
      run.problems = check(file);
      const { errors, warnings } = run.problems;
      log(`check: ${errors} error(s), ${warnings} warning(s)`);
      if ((!errors && !warnings) || run.fixPasses >= fixes) break;
      run.fixPasses++;
      const content = [];
      if (look && !errors) {
        drawcast(["snapshot", path.basename(file), "--sheet", "-o", "fix-sheet.png"], path.dirname(file));
        for (const png of sheetsIn(out, "fix-sheet")) content.push(image(png));
      }
      content.push({ type: "text", text: `Script:\n${text}\nProblems from drawcast check:\n${run.problems.text}${notes}` });
      const reply = await ask(ledger, `fix ${run.fixPasses}`, steps.fix, `${prompt("fix")}\n\n# Drawcast reference\n\n${guide()}`, content);
      const edit = applyEdits(text, reply);
      log(`fix ${run.fixPasses}: applied ${edit.applied} edit(s)${edit.failed.length ? `, ${edit.failed.length} did not match` : ""}`);
      text = edit.text;
      notes = edit.failed.length ? `\nThese edits from your last answer did not apply:\n${edit.failed.join("\n")}\n` : "";
    }
    if (run.problems.errors) throw new Error(`the script still has errors:\n${run.problems.text}`);

    drawcast(["snapshot", path.basename(file), "--sheet", "-o", "sheet.png"], path.dirname(file));
    run.sheets = sheetsIn(out, "sheet");

    if (voice === "none") return (run.ok = true), run; // stop at the snapshot sheets
    const request = path.join(out, "request.json");
    const exp = drawcast(["narration", "export", path.basename(file), "-o", "request.json"], out);
    if (!exp.ok) throw new Error(exp.out);
    const narration = voice === "eleven" ? await narrate(request, path.join(out, "narration"), lang, ledger) : silence(request, path.join(out, "narration"), lang);
    const video = path.join(out, "video.mp4");
    const r = drawcast(["render", path.basename(file), "--narration", path.relative(out, narration), "-o", "video.mp4"], out);
    if (!r.ok) throw new Error(r.out);
    log(r.out.split("\n").at(-1));
    run.video = video;
    run.ok = true;
  } catch (err) {
    run.error = err.message;
    log(`failed: ${err.message}`);
  } finally {
    run.ledger = ledger;
    fs.writeFileSync(path.join(out, "ledger.json"), JSON.stringify(ledger, null, 1));
  }
  return run;
}

function sheetsIn(dir, stem) {
  return fs
    .readdirSync(dir)
    .filter((f) => f === `${stem}.png` || new RegExp(`^${stem}-\\d+\\.png$`).test(f))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map((f) => path.join(dir, f));
}

export const image = (png) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: fs.readFileSync(png).toString("base64") } });
