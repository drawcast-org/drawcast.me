import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { check } from "../src/format/check.ts";
import { narrationRequest } from "../src/narration/manifest.ts";
import { writeWav } from "../src/narration/wav.ts";
import { inlineScript } from "../src/page/html.ts";
import { citationUrl, parseCitation, renderInline, renderMarkdown, safeHref } from "../src/page/markdown.ts";
import { cueTokens, narrationHtml, tokenSpans } from "../src/page/narration.ts";
import { findBrowser, launchBrowser } from "../src/render/browser.ts";
import { findFfmpeg } from "../src/render/encode.ts";

const cli = path.join(import.meta.dirname, "../dist/cli.js");
const source = "https://github.com/o/r/blob/abc1234";

test("detail Markdown keeps raw HTML and unsafe links inert", () => {
  const html = renderMarkdown("Text <script>alert(1)</script> [x](javascript:alert(1)) [ok](https://e.com) [step](#step-2) [file](file:///etc/passwd)");
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(!/href="javascript/.test(html) && !/href="file/.test(html));
  assert.match(html, /<a href="https:\/\/e\.com" target="_blank" rel="noopener">ok<\/a>/);
  assert.match(html, /<a href="#step-2">step<\/a>/);
  assert.equal(safeHref("mailto:a@b.c"), "mailto:a@b.c");
  assert.equal(safeHref("#elsewhere"), null);
});

test("a fence that names a file becomes a cited excerpt numbered from its first line", () => {
  const html = renderMarkdown("```ts src/a/b.ts:41-42\nconst a = 1;\nconst b = `x\ny`;\n```", { source });
  assert.match(html, /href="https:\/\/github\.com\/o\/r\/blob\/abc1234\/src\/a\/b\.ts#L41-L42"/);
  assert.match(html, /lines 41–42/);
  assert.deepEqual([...html.matchAll(/data-n="(\d+)"/g)].map((m) => m[1]), ["41", "42", "43"]);
  // a highlighted string that spans lines is closed and reopened on each
  assert.equal((html.match(/<span/g) ?? []).length, (html.match(/<\/span>/g) ?? []).length);
  // without a source the path is still shown, unlinked
  assert.ok(!renderMarkdown("```ts src/a/b.ts:3\nx\n```").includes("<a "));
});

test("inline code that names a file and line links to it", () => {
  assert.deepEqual(parseCitation("src/render/encode.ts:101"), { path: "src/render/encode.ts", start: 101, end: 101 });
  assert.deepEqual(parseCitation("README.md:3-9"), { path: "README.md", start: 3, end: 9 });
  assert.equal(parseCitation("-r 30"), null);
  assert.equal(parseCitation("value.length"), null);
  assert.equal(citationUrl(source, { path: "a b/c.ts", start: 2, end: 2 }), `${source}/a%20b/c.ts#L2`);
  assert.match(renderInline("see `src/x.ts:7`", { source }), /<a class="cite" href="https:\/\/github\.com\/o\/r\/blob\/abc1234\/src\/x\.ts#L7"/);
  assert.equal(renderInline("`a/b`", { source }), "<code>a/b</code>");
});

test("phrases are linked where the timeline finds them, inside their sentence", () => {
  const step = {
    say: "The client asks the server. The server answers the client, and the client waits.",
    do: [
      { at: "client", add: { id: "client", type: "rectangle", x: 0, y: 0, width: 10, height: 10 } },
      { at: "server", add: { id: "server", type: "rectangle", x: 50, y: 0, width: 10, height: 10 } },
      { at: "server answers", pulse: "server" },
      { at: "client", point: "client" },
      { at: "client", pulse: "client" },
    ],
  };
  // a repeated phrase is taken from the previous action's phrase on, as the timeline takes it
  assert.deepEqual(cueTokens(step), [1, 4, 6, 9, 9]);
  const html = narrationHtml(step, 2);
  assert.equal((html.match(/class="sentence"/g) ?? []).length, 2);
  assert.match(html, /<a class="cue" href="#step-3" data-step="2" data-actions="3 4" data-ids="client">client<\/a>, and/);
  assert.match(html, /data-actions="2" data-ids="server">server answers</);
  assert.deepEqual(tokenSpans("It’s 1,000."), [{ start: 0, end: 4 }, { start: 5, end: 6 }, { start: 7, end: 10 }]);
});

test("the page script cannot close its own script element", () => {
  const js = inlineScript('const a = "</script><script>alert(1)</script>"; const b = /<!--x/;');
  assert.ok(!/<\/script/i.test(js) && !js.includes("<!--"));
  assert.equal(eval(`${js.replace("const a", "var a").replace("const b", "var b")}; a`), "</script><script>alert(1)</script>");
});

test("the checker validates page-only fields", async () => {
  const base = (extra = {}, step = {}, element = {}) => ({
    drawcast: 1, ...extra,
    steps: [{ say: "A box.", ...step, do: [{ at: "box", add: { id: "b", type: "rectangle", x: 100, y: 100, width: 100, height: 60, ...element } }] }],
  });
  const ok = await check(base({ summary: "See [step 1](#step-1).", source }, { title: "Box", detail: "```ts a/b.ts:1\nx\n```" }, { link: "https://e.com", note: "`x`" }), ".");
  assert.deepEqual(ok.errors, []);
  const errors = (await check(base({ summary: "[x](#step-4)", source: "github.com/x" }, { title: 3, detail: "" }, { link: "javascript:x", note: 4 }), ".")).errors.join("\n");
  for (const fragment of ['"summary" links to #step-4', '"source" must be an http(s) URL', '"title" must be text', '"detail" must be Markdown', '"link" must be an http(s)', '"note" must be text']) {
    assert.ok(errors.includes(fragment), `${fragment}\n${errors}`);
  }
});

async function needsPage(t) {
  if (!existsSync(path.join(import.meta.dirname, "../dist/page/page.js")) || !existsSync(cli)) return t.skip("requires the built CLI and page"), false;
  if (!(await findBrowser(false, () => {}))) return t.skip("requires a browser"), false;
  return true;
}

const pageScript = {
  drawcast: 1,
  title: "Two boxes",
  summary: "A **test** page.",
  steps: [
    { title: "First", say: "A box appears on the left.", detail: "`left` is at x 100.", do: [{ at: "box", add: { id: "left", type: "rectangle", x: 100, y: 200, width: 200, height: 100, label: "Left", note: "The first box", link: "https://example.com/left" } }] },
    { say: "Then a box appears on the right, and an arrow joins them.", do: [
      { at: "right", add: { id: "right", type: "rectangle", x: 800, y: 200, width: 200, height: 100, label: "Right" } },
      { at: "arrow", add: { id: "join", type: "arrow", from: "left", to: "right" } },
    ] },
  ],
};

test("a narrated page plays its recording and links phrases to the board", async (t) => {
  if (!(await needsPage(t))) return;
  if (!findFfmpeg()) return t.skip("requires ffmpeg");
  const dir = mkdtempSync(path.join(os.tmpdir(), "drawcast-page-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "two.drawcast.json");
  writeFileSync(file, JSON.stringify(pageScript));
  const request = narrationRequest(pageScript);
  const sentences = await Promise.all(request.steps.flatMap((s) => s.sentences).map(async (s, i) => {
    const samples = new Float32Array(16000 * (1 + i)).map((_, k) => 0.2 * Math.sin(k / 9));
    await writeWav(path.join(dir, `${s.id}.wav`), { samples, sampleRate: 16000 });
    return { id: s.id, audio: `${s.id}.wav` };
  }));
  writeFileSync(path.join(dir, "result.json"), JSON.stringify({ version: 1, fingerprint: request.fingerprint, sentences }));
  const output = path.join(dir, "two.html");
  const result = spawnSync(process.execPath, [cli, "render", file, "--narration", path.join(dir, "result.json"), "-o", output], { encoding: "utf8", timeout: 60000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /two\.html \([\d.]+ s narrated, [\d.]+ (kB|MB), written in/);
  const html = readFileSync(output, "utf8");
  // the text reads before any script runs, and the fonts travel inside the file
  assert.match(html, /<h1>Two boxes<\/h1>/);
  assert.match(html, /<h2 class="step-title">First<\/h2>/);
  assert.match(html, /<code>left<\/code> is at x 100/);
  assert.match(html, /data:font\/woff2;base64,/);
  assert.match(html, /id="dc-audio" data-type="audio\/mp4">AAAA/);

  const browser = await launchBrowser(() => {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(String(e)));
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("requestfailed", (r) => problems.push(`failed ${r.url().slice(0, 80)}`));
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(pathToFileURL(output).href + "#step-2");
  await page.waitForSelector(".stage.ready", { timeout: 20000 });
  const linked = await page.evaluate(() => window.drawcastPage.state);
  assert.equal(linked.active, 1);
  assert.equal(linked.upTo, 1);

  // the element under the pointer names the step that draws it and opens its link
  const box = await page.evaluate(() => window.drawcastPage.box("left"));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const card = await page.$eval("#dc-card", (el) => ({ text: el.textContent, hidden: el.hidden, href: el.querySelector("a.open")?.getAttribute("href") }));
  assert.equal(card.hidden, false);
  assert.match(card.text, /The first box/);
  assert.match(card.text, /Explained in step 1: First\./);
  assert.equal(card.href, "https://example.com/left");

  // a phrase plays from the moment it is spoken
  await page.click('a.cue[data-ids="join"]');
  const cue = await page.evaluate(() => {
    const { schedule, state } = window.drawcastPage;
    return { at: schedule.cues.find((c) => c.step === 1 && c.action === 1).t0, start: schedule.stepStarts[1], state };
  });
  assert.equal(cue.state.mode, "play");
  assert.ok(Math.abs(cue.state.t - Math.max(cue.start, cue.at - 0.35)) < 0.25, JSON.stringify(cue));
  await page.keyboard.press("Space");
  assert.equal((await page.evaluate(() => window.drawcastPage.state)).mode, "still");
  assert.deepEqual(problems, []);
});

test("a page without a recording plays silently with estimated timing", async (t) => {
  if (!(await needsPage(t))) return;
  const dir = mkdtempSync(path.join(os.tmpdir(), "drawcast-page-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "two.drawcast.json");
  writeFileSync(file, JSON.stringify(pageScript));
  const output = path.join(dir, "two.html");
  const result = spawnSync(process.execPath, [cli, "render", file, "-o", output], { encoding: "utf8", timeout: 60000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /plays silently, with estimated timing/);
  assert.match(result.stdout, /, silent, /);
  const html = readFileSync(output, "utf8");
  assert.ok(!html.includes('id="dc-audio"'));
  assert.match(html, /Play the animation/);
  const refused = spawnSync(process.execPath, [cli, "render", file, "-o", output, "--fps", "24"], { encoding: "utf8" });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /--fps applies to a video/);
});
