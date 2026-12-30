/** Scenes and the shorthands that make a script short to write (src/format/shorthand.ts), and how the player moves them. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { build } from "esbuild";
import { writeOut } from "../src/format/shorthand.ts";
import { preparePreview } from "../src/mcp/prepare.ts";
import { MOODS, PICTURE_NAMES, POSES, person, picture } from "../src/shared/pictures.ts";
import { PLACE_NAMES } from "../src/shared/scenery.ts";
import { findBrowser, launchBrowser } from "./browser.ts";

const script = (...steps) => ({ drawcast: 1, steps });
const actions = (written, step = 0) => written.steps[step].do;
const added = (written, step = 0) => actions(written, step).flatMap((a) => a.add ?? []);
const find = (written, id, step = 0) => added(written, step).find((el) => el.id === id);

test("every ready-made picture, person and place can be drawn", async () => {
  const pictures = PICTURE_NAMES.map((pic, i) => ({ id: `p${i}`, pic, x: 10, y: 10 }));
  const people = MOODS.flatMap((mood) => POSES.map((pose) => ({ id: `${mood}-${pose}`, person: mood, pose, x: 10, y: 10 })));
  const { report } = await preparePreview(script(
    { scene: "sky", do: [{ enter: "none", add: [...pictures, ...people] }] },
    ...PLACE_NAMES.map((scene) => ({ scene, duration: 1 })),
  ));
  assert.deepEqual(report, { errors: [], warnings: [] });
});

test("a picture keeps its proportions, faces the other way on request, and changes in an update", () => {
  const written = writeOut(script({ scene: "sky", do: [
    { add: [{ id: "db", pic: "database", x: 0, y: 0, height: 240 }, { id: "a", pic: "car", x: 0, y: 0 }, { id: "b", pic: "car", flip: true, x: 0, y: 0 }] },
    { update: { id: "db", color: "red" } },
  ] }));
  const db = find(written, "db");
  assert.equal(db.type, "image");
  assert.deepEqual([db.width, db.height], [200, 240]);
  assert.notEqual(find(written, "a").svg, find(written, "b").svg);
  const change = actions(written).at(-1).update;
  assert.equal(change.svg, picture("database", "red").svg);
  assert.equal(change.color, undefined);
});

test("a prop there is no picture of is a box with its name, not an error", async () => {
  const given = script({ scene: "sky", do: [{ add: { id: "x", pic: "flux capacitor", x: 100, y: 200, width: 200 } }] });
  const box = find(writeOut(given), "x");
  assert.deepEqual([box.type, box.label], ["rectangle", "flux capacitor"]);
  assert.deepEqual((await preparePreview(given)).report.errors, []);
});

test("one person keeps their looks between scenes, and two people in a scene differ", () => {
  const who = (id, more = {}) => ({ id, person: "calm", x: 0, y: 0, ...more });
  const written = writeOut(script(
    { scene: "sky", do: [{ add: [who("mia"), who("p1"), who("p2")] }] },
    { scene: "night", do: [{ add: [who("mia2"), who("someone", { label: "Mia" })] }] },
  ));
  assert.equal(find(written, "mia").svg, find(written, "mia2", 1).svg);
  assert.equal(find(written, "mia").svg, find(written, "someone", 1).svg);
  assert.notEqual(find(written, "p1").svg, find(written, "p2").svg);
  assert.equal(person("happy", "mia").svg, person("happy", "mia").svg);
});

test("what models write from CSS means what it does there", () => {
  const written = writeOut(script({ do: [
    { add: [
      { id: "sea", type: "rectangle", x: 0, y: 0, width: 10, height: 10, color: "#1864ab", opacity: 0.9 },
      { id: "wave", points: [[0, 0], [9, 9]], color: "white", angle: 90 },
      { id: "box", type: "rectangle", x: 0, y: 0, width: 10, height: 10, fill: "#fff", stroke: "red" },
    ] },
    { update: { id: "sea", opacity: 1 } },
  ] }));
  const sea = find(written, "sea");
  assert.equal(sea.backgroundColor, "#1864ab");
  assert.equal(sea.opacity, 90);
  assert.equal(actions(written)[1].update.opacity, 100);
  const wave = find(written, "wave");
  assert.deepEqual([wave.type, wave.strokeColor], ["line", "#ffffff"]);
  assert.ok(Math.abs(wave.angle - Math.PI / 2) < 1e-9);
  const box = find(written, "box");
  assert.deepEqual([box.backgroundColor, box.strokeColor], ["#ffffff", "#e03131"]);
});

test("a script without scenes or shorthands is left as it is", async () => {
  for (const name of ["binary-search", "cache", "dns", "gaussian-integral", "pythagoras"]) {
    const example = JSON.parse(await readFile(path.join(import.meta.dirname, "..", "examples", `${name}.drawcast.json`), "utf8"));
    assert.deepEqual(writeOut(example), example, name);
  }
});

test("copies make a crowd that stays inside its area and answers to one id", async () => {
  const given = script({ scene: "sky", do: [
    { add: { id: "dot", type: "ellipse", copies: 20, within: [100, 200, 400, 300], width: 20 } },
    { add: { id: "row", type: "ellipse", copies: [5, 2], within: [0, 0, 500, 200], width: 20 } },
    { update: { id: "dot", color: "red" } },
    { pulse: "row.3" },
    { remove: ["dot", "row"] },
  ] });
  const written = writeOut(given);
  const dots = added(written).filter((el) => el.batch === "dot");
  assert.equal(dots.length, 20);
  assert.ok(dots.every((d) => d.x >= 100 && d.y >= 200 && d.x + 20 <= 500 && d.y + 20 <= 500));
  assert.equal(new Set(dots.map((d) => `${d.x},${d.y}`)).size, 20);
  assert.equal(added(written).filter((el) => el.batch === "row" && el.y === 40).length, 5);
  assert.equal(actions(written).find((a) => a.update).update.id.length, 20);
  assert.equal(actions(written).at(-1).remove.length, 30);
  assert.deepEqual((await preparePreview(given)).report, { errors: [], warnings: [] });
  assert.deepEqual(writeOut(given), written, "the same script always gives the same crowd");
});

test("ids may be used again in the next scene, and in one scene after they have left or in place of themselves", async () => {
  const hare = (x) => ({ add: { id: "hare", emoji: "🐇", x, y: 300 } });
  const given = script(
    { scene: "meadow", do: [hare(100), { remove: "hare" }, hare(500), hare(700)] },
    { scene: "night", do: [hare(100), { update: { id: "hare", dx: 50 } }] },
  );
  const { report } = await preparePreview(given);
  assert.deepEqual(report, { errors: [], warnings: [] });
  const written = writeOut(given);
  assert.equal(actions(written, 1).at(-1).update.id, find(written, "hare~4", 1).id);
});

test("words in a scene are in front, inside the frame, large enough and clear of each other", () => {
  const text = (id, words, x, y, more = {}) => ({ id, text: words, x, y, ...more });
  const written = writeOut(script({ scene: "night", title: "1. The start", do: [
    { add: [text("left", "about twenty checks", 10, 300), text("low", "Bottom", 640, 719, { fontSize: 12 }), text("a", "First name", 600, 400), text("b", "Second name", 620, 405), text("big", "42 km", 640, 200, { fontSize: 90 })] },
  ] }));
  const words = added(written).filter((el) => el.front);
  assert.equal(words.length, 6, "the title, four chips and a headline");
  const chips = words.filter((el) => el.type === "rectangle");
  for (const chip of chips) {
    assert.ok(chip.x >= 0 && chip.x + chip.width <= 1280 && chip.y >= 0 && chip.y + chip.height <= 720, chip.id);
    assert.ok(chip.fontSize >= 26, chip.id);
    for (const other of chips) if (other !== chip) {
      assert.ok(chip.x >= other.x + other.width || other.x >= chip.x + chip.width || chip.y >= other.y + other.height || other.y >= chip.y + chip.height, `${chip.id} is clear of ${other.id}`);
    }
  }
  const big = find(written, "big");
  assert.deepEqual([big.type, big.textAlign, big.strokeColor], ["text", "center", "#f8f9fa"], "a headline stands alone, in light ink on a dark scene");
});

test("a grid of more than can be drawn keeps its shape with fewer in it", () => {
  const made = (copies) => added(writeOut(script({ do: [{ add: { id: "page", type: "rectangle", copies, within: [40, 90, 1200, 500], width: 24, height: 34 } }] })), 0);
  assert.equal(made([12, 8]).length, 96);
  const many = made([18, 10]);
  assert.ok(many.length > 120 && many.length <= 160, String(many.length));
  assert.ok(many.every((el) => Number.isFinite(el.x) && Number.isFinite(el.y)));
  assert.ok(made([400, 1]).length <= 160 && made([1, 400]).length <= 160);
});

test("a name over a labelled box in a scene is no reason to send the script again", async () => {
  const { report } = await preparePreview(script({ scene: "grid", title: "Two boxes", do: [{ add: [
    { id: "a", type: "rectangle", x: 200, y: 200, width: 300, height: 200, label: "Server", color: "blue" },
    { id: "b", type: "rectangle", x: 450, y: 300, width: 300, height: 200, label: "Client", color: "teal" },
    { id: "name", text: "Busy", x: 480, y: 210 },
  ] }] }));
  assert.deepEqual(report, { errors: [], warnings: [] });
});

test("a title is one heading that later steps change, and a new scene starts without it", () => {
  const written = writeOut(script({ scene: "sky", title: "One", say: "Hello there." }, { title: "Two", say: "Hello again." }, { scene: "night", say: "Goodbye now." }));
  const heading = added(written, 0).find((el) => el.label === "One");
  assert.equal(actions(written, 1)[0].update.id, heading.id);
  assert.equal(actions(written, 1)[0].update.label, "Two");
  assert.ok(!added(written, 2).some((el) => el.label));
  assert.ok(written.steps.every((step) => step.title === undefined));
});

test("in a scene an arrow leaves with the thing it is attached to", () => {
  const box = (id, x) => ({ id, type: "rectangle", x, y: 0, width: 50, height: 50 });
  const steps = [{ do: [{ add: [box("a", 0), box("b", 300), { id: "ab", from: "a", to: "b" }] }, { remove: "a" }] }];
  assert.deepEqual(actions(writeOut(script(...steps)))[1].remove, "a");
  assert.deepEqual(actions(writeOut(script({ scene: "sky", ...steps[0] }))).at(-1).remove, ["a", "ab"]);
});

test("a cue that is not spoken, or spoken too early, does not stop the video", async () => {
  const box = (id) => ({ id, type: "rectangle", x: 0, y: 0, width: 50, height: 50 });
  const given = script({ say: "First the sun, then the rain.", do: [{ at: "rain", add: box("a") }, { at: "sun", add: box("b") }, { at: "snow", add: box("c") }] });
  assert.deepEqual(actions(writeOut(given)).map((a) => a.at), ["rain", undefined, undefined]);
  assert.deepEqual((await preparePreview(given)).report.errors, []);
});

test("changes to one thing in a list are one change", async () => {
  const given = script({ scene: "sky", do: [{ add: { id: "a", pic: "sun", x: 0, y: 0 } }, { update: [{ id: "a", dx: 5 }, { id: "a", motion: "spin" }] }] });
  const change = actions(writeOut(given)).at(-1).update;
  assert.deepEqual([change].flat().map(({ id, dx, motion }) => ({ id, dx, motion })), [{ id: "a", dx: 5, motion: "spin" }]);
  assert.deepEqual((await preparePreview(given)).report.errors, []);
});

test("the check explains a scene, motion or flow it does not know", async () => {
  const errors = async (step) => (await preparePreview(script(step))).report.errors.join("\n");
  assert.match(await errors({ scene: "moonbase", say: "Hello there." }), /"scene" must be one of "meadow".*"slate"/);
  const line = { add: { id: "l", points: [[0, 0], [100, 100]] } }, box = { add: { id: "b", type: "rectangle", x: 0, y: 0, width: 9, height: 9 } };
  assert.match(await errors({ do: [box, { flow: "b" }] }), /"flow" streams along arrows and lines; "b" is a rectangle/);
  assert.match(await errors({ do: [line, { flow: { along: "l", count: 99 } }] }), /count must be a number from 0 to 40/);
  assert.match(await errors({ do: [line, { update: { id: "l", motion: "dance" } }] }), /motion must be one of "float"/);
  assert.match(await errors({ do: [{ burst: "nobody" }] }), /burst refers to "nobody"/);
});

test("the quick start's example plays without an error or a warning", async () => {
  const guide = await readFile(path.join(import.meta.dirname, "..", "docs", "guide.md"), "utf8");
  const examples = [...guide.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)].map((m) => JSON.parse(m[1]));
  assert.ok(examples.length >= 1);
  for (const example of examples) assert.deepEqual((await preparePreview(example)).report, { errors: [], warnings: [] }, example.title);
  for (const name of [...PICTURE_NAMES, ...PLACE_NAMES, ...MOODS]) assert.ok(guide.includes(name), `the guide names ${name}`);
});

test("scenes on the player's timeline", async (t) => {
  if (!findBrowser()) return t.skip("requires an installed Chrome, Chromium or Edge");
  const { outputFiles } = await build({
    absWorkingDir: path.join(import.meta.dirname, ".."), entryPoints: ["src/player/compile.ts"], outfile: "timeline.js",
    bundle: true, format: "iife", globalName: "player", write: false, minify: true,
    define: { "process.env.NODE_ENV": '"production"', "process.env.IS_PREACT": '"false"' }, loader: { ".woff2": "empty" },
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles.find((f) => f.path.endsWith(".js")).text });
  /** The frames of silent steps. The first step starts after half a second. */
  const run = (steps, times) => page.evaluate((steps, times) => {
    const timeline = player.timeline({ drawcast: 1, steps }, new Map(), () => undefined, steps.map(() => null));
    return times.map((time) => timeline.frameAt(time));
  }, steps, times);
  const box = (id, x, more = {}) => ({ type: "rectangle", id, x, y: 100, width: 100, height: 100, ...more });
  const at = (frame, id) => frame.elements.find((el) => el.id === id);
  const SKY = ["#a5d8ff", "#eaf6ff"], NIGHT = ["#0b1030", "#23326e"];

  await t.test("a new scene cuts: the board, the background and the view change together", async () => {
    const frames = await run([
      { scene: SKY, duration: 4, do: [{ enter: "none", add: box("a", 0) }, { camera: { x: 100, y: 100, width: 400 } }] },
      { scene: NIGHT, duration: 4, do: [{ enter: "none", add: box("b", 0) }] },
    ], [4.4, 4.5]);
    assert.deepEqual(frames.map((f) => [!!at(f, "a"), !!at(f, "b"), f.fill[0]]), [[true, false, SKY[0]], [false, true, NIGHT[0]]]);
    assert.ok(frames[0].view.w < 400 && frames[1].view.w === 1280);
  });

  await t.test("the view closes in slowly, and a camera never leaves the frame", async () => {
    const [start, later, corner] = await run([{ scene: SKY, duration: 20, do: [{ enter: "none", add: box("a", 1200) }, { at: 10, duration: 0.5, camera: { fit: ["a"], padding: 300 } }] }], [0.5, 8, 11.01]);
    assert.equal(start.view.w, 1280);
    assert.ok(later.view.w < 1260 && later.view.w > 1280 * 0.94);
    assert.ok(Math.abs(later.view.x + later.view.w / 2 - 640) < 1e-6);
    assert.ok(corner.view.x + corner.view.w <= 1280 + 1e-6 && corner.view.y >= -1e-6);
  });

  await t.test("a motion goes on by itself and carries the label, until it is stopped", async () => {
    const frames = await run([{ duration: 20, do: [
      { enter: "none", add: [box("a", 0, { motion: "float", label: "A" }), box("s", 300, { motion: "spin" })] },
      { at: 10, update: { id: "a", motion: "none" } },
    ] }], [1.3, 2.9, 15, 16]);
    const [up, down, still, stillLater] = frames.map((f) => at(f, "a").y);
    assert.ok(Math.abs(up - down) > 8, `${up} and ${down}`);
    assert.deepEqual([still, stillLater], [100, 100]);
    const label = frames[0].elements.find((el) => el.containerId === "a");
    assert.ok(Math.abs(label.y + label.height / 2 - (up + 50)) < 1e-6);
    assert.ok(at(frames[1], "s").angle > at(frames[0], "s").angle);
  });

  await t.test("a stream runs along its path from the start until it is stopped", async () => {
    const dots = (f) => f.elements.filter((el) => /^flow-\d+-\d+$/.test(el.id)).length;
    const frames = await run([{ duration: 20, do: [
      { enter: "none", add: { id: "pipe", type: "line", points: [[0, 0], [900, 0]] } },
      { flow: { along: "pipe", count: 6, color: "blue" } },
      { at: 12, flow: { along: "pipe", count: 0 } },
    ] }], [0.6, 8, 13]);
    assert.equal(dots(frames[0]), 1);
    assert.equal(dots(frames[1]), 6);
    assert.equal(dots(frames[2]), 0);
  });

  await t.test("sparks fly out and are gone within a second", async () => {
    const frames = await run([{ duration: 5, do: [{ enter: "none", add: box("a", 0) }, { burst: "a" }] }], [0.9, 1.6]);
    const sparks = frames.map((f) => f.elements.filter((el) => el.id.startsWith("burst-")).length);
    assert.ok(sparks[0] > 5);
    assert.equal(sparks[1], 0);
  });

  await t.test("a number counts to its new value, and other words just change", async () => {
    const words = (id, text) => ({ id, type: "text", x: 0, y: 0, text });
    const frames = await run([{ duration: 5, do: [
      { enter: "none", add: [words("sum", "$0 saved"), words("name", "Room 1"), words("pi", "3.0")] },
      { duration: 2, update: [{ id: "sum", text: "$24,000 saved" }, { id: "name", text: "Hall 2" }, { id: "pi", text: "3.5" }] },
    ] }], [1.5, 2.6]);
    assert.equal(at(frames[0], "sum").text, "$12,000 saved");
    assert.equal(at(frames[1], "sum").text, "$24,000 saved");
    assert.equal(at(frames[0], "name").text, "Hall 2");
    assert.match(at(frames[0], "pi").text, /^3\.[23]$/);
  });

  await t.test("a scene's words are drawn over things added after them", async () => {
    const [frame] = await run([{ scene: SKY, duration: 3, do: [{ enter: "none", add: [box("name", 0, { front: true, label: "Name" }), box("late", 20)] }] }], [1]);
    const ids = frame.elements.map((el) => el.containerId ? "label" : el.id);
    assert.deepEqual(ids, ["late", "name", "label"]);
    assert.deepEqual([...frame.elements].sort((a, b) => (a.index < b.index ? -1 : 1)).map((el) => el.id), frame.elements.map((el) => el.id));
  });
});
