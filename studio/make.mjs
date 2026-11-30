// Make a narrated Drawcast video from a question and print what every Claude call cost.
//
//   node make.mjs "Why is the sky blue?" [--lang en|zh] [--voice eleven|silent|none] [--out runs/sky]
//                 [--fixes 2] [--look] [--script existing.drawcast.json]
//                 [--author-model claude-opus-5-5] [--author-effort medium]
//                 [--fix-model claude-sonnet-5-5] [--fix-effort low]
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { HERE, STEPS, log, makeVideo } from "./lib.mjs";

export const OPTIONS = {
  lang: { type: "string", default: "en" },
  voice: { type: "string" },
  out: { type: "string" },
  fixes: { type: "string", default: "2" },
  look: { type: "boolean", default: false },
  script: { type: "string" },
  "author-model": { type: "string" },
  "author-effort": { type: "string" },
  "fix-model": { type: "string" },
  "fix-effort": { type: "string" },
  "judge-model": { type: "string" },
  "judge-effort": { type: "string" },
};

// STEPS with any --<step>-model / --<step>-effort overrides applied.
export function stepsFrom(values) {
  const steps = structuredClone(STEPS);
  for (const name of Object.keys(steps)) {
    if (values[`${name}-model`]) steps[name].model = values[`${name}-model`];
    if (values[`${name}-effort`]) steps[name].effort = values[`${name}-effort`];
  }
  return steps;
}

export const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");

if (import.meta.url.endsWith(path.basename(process.argv[1] ?? ""))) {
  const { values, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true });
  const question = positionals.join(" ");
  if (!question && !values.script) {
    console.error('Usage: node make.mjs "your question" [--lang en|zh] [--voice eleven|silent|none] [--script file]');
    process.exit(2);
  }
  const slug = (question || path.basename(values.script, ".json")).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-|-$/g, "");
  const out = values.out ?? path.join(HERE, "runs", `${slug || "video"}-${stamp()}`);
  const run = await makeVideo({
    question,
    lang: values.lang,
    out,
    voice: values.voice ?? "eleven",
    fixes: Number(values.fixes),
    look: values.look,
    script: values.script,
    steps: stepsFrom(values),
  });
  console.log(`\n${run.ledger.table()}\n`);
  if (!run.ok) {
    console.log(`Failed: ${run.error}`);
    process.exit(1);
  }
  const { errors, warnings } = run.problems;
  if (run.video) console.log(`Video: ${run.video}`);
  console.log(`Layout: ${errors} error(s), ${warnings} warning(s) after ${run.fixPasses} fix pass(es). Sheets: ${run.sheets.map((s) => path.basename(s)).join(", ")}`);
  if (warnings) fs.writeFileSync(path.join(out, "warnings.txt"), run.problems.text), log(`warnings saved to ${path.join(out, "warnings.txt")}`);
}
