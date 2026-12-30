import assert from "node:assert/strict";
import { test } from "node:test";
import { captionCues, captionPages } from "../src/player/captions.ts";
import { SENTENCE_GAP, stepAudio } from "../src/player/timing.ts";

/** A step of one sentence whose caption shows for `seconds`. */
const step = (sentence, seconds) => stepAudio([{ sentence, seconds: seconds - SENTENCE_GAP }]);
const measure = (text) => Array.from(text).length;

test("caption pages fit the available width and advance at the provided token boundaries", () => {
  const text = "Wait a moment here, then say extraordinary.";
  const [cue] = captionCues([{
    duration: 5,
    captions: [{ text, t0: 0, t1: 5 }],
    tokens: [{ token: "wait", t: 0 }, { token: "a", t: 0.3 }, { token: "moment", t: 0.5 },
      { token: "here", t: 1.5 }, { token: "then", t: 2.7 }, { token: "say", t: 3 }, { token: "extraordinary", t: 3.3 }],
  }], [2]);
  assert.deepEqual(captionPages(cue, 50, measure), [{ text, t0: 2, t1: 7 }]);
  const pages = captionPages(cue, 25, measure);
  assert.deepEqual(pages.map((page) => page.text), ["Wait a moment here,", "then say extraordinary."]);
  assert.deepEqual(pages.map(({ t0, t1 }) => [t0, t1]), [[2, 4.7], [4.7, 7]]);
});

test("Chinese captions and long words retain graphemes and keep the original cue end", () => {
  for (const text of ["没有空格的时候，也能按照字幕宽度分段。", "🐈‍⬛pneumonoultramicroscopicsilicovolcanoconiosis"]) {
    const [cue] = captionCues([step(text, 5)], [3]);
    const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const width = (value) => [...graphemes.segment(value)].length;
    const pages = captionPages(cue, 8, width);
    assert.ok(pages.length > 1 && pages.every(({ text }) => width(text) <= 8));
    assert.equal(pages.map((p) => p.text).join(""), text);
    assert.equal(pages[0].t0, 3);
    assert.equal(pages.at(-1).t1, 8);
    assert.ok(pages.every(({ t0, t1 }) => t1 > t0));
  }
});

test("generated pages avoid lone words while preserving a one-word cue", () => {
  const [cue] = captionCues([step("One two three four five", 5)], [2]);
  assert.deepEqual(captionPages(cue, 18, measure).map(page => page.text), ["One two three", "four five"]);
  const [emphasis] = captionCues([step("Stop!", 2)], [0]);
  assert.deepEqual(captionPages(emphasis, 18, measure), [{ text: "Stop!", t0: 0, t1: 2 }]);
});
