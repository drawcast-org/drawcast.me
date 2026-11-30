// Run a question from evals/ through the pipeline, grade the result, and log cost and quality.
//
//   node eval.mjs [kyber-quantum] [--runs 1] [--voice silent|eleven|none] [--look] [--fixes 2]
//                 [--author-model ...] [--author-effort ...] [--fix-model ...] [--judge-model ...]
//
// Each run appends one line to evals/history.jsonl and prints the history, so a change to a prompt,
// a model or an effort level can be kept only if it costs less and still passes.
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { HERE, Ledger, ask, image, log, makeVideo, prompt, sayTexts } from "./lib.mjs";
import { OPTIONS, stamp, stepsFrom } from "./make.mjs";

const { values, positionals } = parseArgs({ options: { ...OPTIONS, runs: { type: "string", default: "1" } }, allowPositionals: true });
const name = positionals[0] ?? "kyber-quantum";
const testCase = JSON.parse(fs.readFileSync(path.join(HERE, "evals", `${name}.json`), "utf8"));
const steps = stepsFrom(values);
const historyFile = path.join(HERE, "evals", "history.jsonl");

for (let i = 0; i < Number(values.runs); i++) {
  const ledger = new Ledger();
  const out = path.join(HERE, "runs", `eval-${name}-${stamp()}`);
  log(`eval ${name}, run ${i + 1} of ${values.runs}: ${out}`);
  const run = await makeVideo({
    question: testCase.question,
    lang: testCase.lang,
    out,
    voice: values.voice ?? "silent",
    fixes: Number(values.fixes),
    look: values.look,
    steps,
    ledger,
  });
  const video = ledger.total();

  let grade = null;
  if (run.problems && !run.problems.errors) {
    try {
      grade = await judge(run, ledger);
    } catch (err) {
      log(`judge failed: ${err.message}`);
    }
  }
  fs.writeFileSync(path.join(out, "ledger.json"), JSON.stringify(ledger, null, 1));
  if (grade) fs.writeFileSync(path.join(out, "grade.json"), JSON.stringify(grade, null, 1));

  const covered = grade ? grade.points.filter((p) => p.covered).length : 0;
  const entry = {
    when: new Date().toISOString(),
    case: name,
    commit: commit(),
    prompts: promptsHash(),
    steps: Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, `${v.model}@${v.effort ?? "default"}`])),
    videoCost: round(video.cost),
    judgeCost: round(ledger.total().cost - video.cost),
    tokens: { input: video.input, cacheWrite: video.cacheWrite, cacheRead: video.cacheRead, output: video.output },
    calls: video.calls,
    seconds: ledger.calls.filter((c) => c.step !== "judge").reduce((a, c) => a + c.seconds, 0),
    fixPasses: run.fixPasses,
    errors: run.problems?.errors ?? null,
    warnings: run.problems?.warnings ?? null,
    coverage: grade ? `${covered}/${testCase.points.length}` : null,
    mistakes: grade ? grade.mistakes.length : null,
    visual: grade?.visual ?? null,
    pass: Boolean(run.ok && grade && covered / testCase.points.length >= testCase.pass.coverage && grade.mistakes.length <= testCase.pass.mistakes && grade.visual >= testCase.pass.visual && run.problems.warnings <= testCase.pass.warnings),
    out: path.relative(HERE, out),
    ...(run.error && { error: run.error.split("\n")[0] }),
  };
  fs.appendFileSync(historyFile, `${JSON.stringify(entry)}\n`);

  console.log(`\n${ledger.table()}\n`);
  if (grade) {
    for (const p of grade.points) console.log(`${p.covered ? "  covered" : "  MISSING"}  ${p.id}${p.note ? ` - ${p.note}` : ""}`);
    for (const m of grade.mistakes) console.log(`  MISTAKE  ${m}`);
    for (const v of grade.visual_issues ?? []) console.log(`  visual   ${v}`);
  }
  console.log(`\n${entry.pass ? "PASS" : "FAIL"}: video cost $${entry.videoCost.toFixed(3)} (judge $${entry.judgeCost.toFixed(3)}), coverage ${entry.coverage}, mistakes ${entry.mistakes}, visual ${entry.visual}/5, warnings ${entry.warnings}`);
  console.log(`Run folder: ${out}\n`);
}
printHistory();

async function judge(run, ledger) {
  const narration = sayTexts(run.file).map((s, i) => `${i + 1}. ${s}`).join("\n");
  const content = [
    ...run.sheets.map(image),
    {
      type: "text",
      text: [
        `Question: ${testCase.question}`,
        `Key points (id: point):\n${testCase.points.map((p) => `- ${p.id}: ${p.text}`).join("\n")}`,
        `Known wrong claims to watch for:\n${testCase.wrong.map((w) => `- ${w}`).join("\n")}`,
        `Narration, one line per step:\n${narration}`,
        `drawcast check after fixes:\n${run.problems.text}`,
        `The images above show the canvas at the end of each step, in order.`,
      ].join("\n\n"),
    },
  ];
  const reply = await ask(ledger, "judge", steps.judge, prompt("judge"), content);
  const json = reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1);
  return JSON.parse(json);
}

function printHistory() {
  if (!fs.existsSync(historyFile)) return;
  const rows = fs.readFileSync(historyFile, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.case === name).slice(-12);
  console.log(`History for ${name} (last ${rows.length}):`);
  console.log("when              commit    prompts   author                    fix                         video $   out tok  cover  wrong  vis  warn  result");
  for (const r of rows)
    console.log(
      [
        r.when.slice(0, 16).replace("T", " "),
        r.commit.padEnd(9),
        r.prompts,
        r.steps.author.padEnd(25),
        r.steps.fix.padEnd(27),
        `$${r.videoCost.toFixed(3)}`.padStart(7),
        String(r.tokens.output).padStart(8),
        String(r.coverage ?? "-").padStart(5),
        String(r.mistakes ?? "-").padStart(6),
        String(r.visual ?? "-").padStart(4),
        String(r.warnings ?? "-").padStart(5),
        ` ${r.pass ? "pass" : "FAIL"}${r.error ? ` (${r.error.slice(0, 40)})` : ""}`,
      ].join(" "),
    );
}

function commit() {
  try {
    const sha = execSync("git rev-parse --short HEAD", { cwd: HERE, encoding: "utf8" }).trim();
    const dirty = execSync("git status --porcelain -- prompts lib.mjs", { cwd: HERE, encoding: "utf8" }).trim();
    return dirty ? `${sha}+` : sha;
  } catch {
    return "?";
  }
}

function promptsHash() {
  const h = createHash("sha256");
  for (const f of fs.readdirSync(path.join(HERE, "prompts")).sort()) h.update(fs.readFileSync(path.join(HERE, "prompts", f)));
  return h.digest("hex").slice(0, 8);
}

function round(n) {
  return Math.round(n * 1000) / 1000;
}
