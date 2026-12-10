# Drawcast quick start

`read_drawcast_guide` with no topics returns `mcp.md` followed by this page from **Practice.** on.

**Practice.** Before writing, decide who watches and what is new to them, what they should do afterwards (understand, decide or approve), and how long they have. English narration runs about 150 words a minute. Then:

- Open on the answer. The first sentence states the point.
- Choose the picture for the question. Use a timeline for dated events, a flow for a process that passes something along, aligned panels to compare cases, a chart for quantities, a plot for how values relate, a cross-section for spatial layers, and the same picture for changes over time.
- For chronological history, keep one time line visible and connect each event card to its date with a vertical leader. Show overlapping eras in parallel lanes on the same scale. The `timeline` topic gives both worked layouts.
- Draw each thing as it is said. Tie each sentence to a visible change, with its `at` cue on the word that names it.
- Signal one thing at a time: `point` for this one, `pulse` for this changed, `send` for this travels.
- Cut what this viewer does not need. Canvas text is for names and values, and the captions carry the sentences.

**Scenes, like slides.** The chat shows the whiteboard small, often 700 px wide, so one crowded picture is unreadable. Plan the video as a sequence of scenes before writing steps:

- One idea per scene, usually 3 to 6 scenes. Each scene answers one question and is built up over one to three steps.
- A scene holds at most about 6 shapes and 12 words of canvas text. When the next idea would add more, start a new scene instead of squeezing it in.
- Don't copy the last scene with new labels. While the story is about the same parts, keep them on screen and change them: `update` a label or colour, dim (`opacity`) or `remove` what is done, add the one new thing. Start a new scene for a new kind of picture: a chart after a diagram, a close-up of one part, the takeaway.
- Start a new scene beside the last one and move the view there: put its elements at `x` + 1400 (or `y` + 800) and add `{"camera": {"x": 1400, "y": 0, "width": 1280}}` on the word that starts it. Nothing needs to be removed, and the viewer sees a clean board. To come back to an earlier picture, move the camera back.
- Make it large and calm: `fontSize` 28 to 36 for labels, 40 to 48 for a scene's title, 64 or more for a key number. Arrow labels need `fontSize` 24 or more too, and a shape must be wide enough for its label on one line. Use few, large shapes (about 240 by 120 or larger, at least 60 apart) and spread the group over the whole area above the captions, from about y 80 to y 600, not just its top half. Give each kind of thing one `color` and keep it.
- Draw the idea, not only its name. Show what happens to things: a message turning into noise, a bar shrinking, a key handed over. Where a familiar object makes it concrete (a lock, a key, a document, a person), draw it as a small inline SVG `image` (see `elements`) rather than a box with its name.
- End on a takeaway scene: the answer in a few large words, or the whole picture with the key element highlighted.

The `practice` topic applies these rules to concepts, code changes, architectures, algorithms, derivations and data.

Three kinds of scene: a diagram that changes as the story goes, a chart, the takeaway.

```json
{
  "drawcast": 1,
  "title": "Why a cache makes pages fast",
  "steps": [
    {"say": "Without a cache, every page load asks the database.", "do": [
      {"at": "without", "add": {"id": "title", "type": "text", "x": 640, "y": 90, "text": "Every page asks the database", "textAlign": "center", "fontSize": 44}},
      {"at": "page load", "add": {"id": "app", "type": "rectangle", "x": 140, "y": 250, "width": 280, "height": 150, "label": "App", "color": "blue", "fontSize": 36}},
      {"at": "database", "add": {"id": "db", "type": "rectangle", "x": 860, "y": 250, "width": 280, "height": 150, "label": "Database", "color": "gray", "fontSize": 36}},
      {"add": {"id": "slow", "type": "arrow", "from": "app", "to": "db", "label": "200 ms", "fontSize": 28}}
    ]},
    {"say": "That round trip takes two hundred milliseconds, every time.", "do": [
      {"at": "round trip", "send": "slow"},
      {"at": "every time", "send": "slow"}
    ]},
    {"say": "A cache keeps recent answers in memory, right beside the app.", "do": [
      {"at": "cache", "duration": 0.4, "update": [{"id": "title", "text": "Ask the cache first"}, {"id": "slow", "opacity": 25}]},
      {"at": "memory", "add": {"id": "cache", "type": "rectangle", "x": 660, "y": 440, "width": 280, "height": 130, "label": "Cache", "color": "green", "fontSize": 36}},
      {"add": {"id": "fast", "type": "arrow", "from": "app", "to": "cache", "label": "5 ms", "fontSize": 28, "color": "green"}}
    ]},
    {"say": "Now most answers come back in five milliseconds.", "do": [
      {"at": "come back", "send": {"along": "fast", "color": "green"}},
      {"at": "five", "pulse": "cache"}
    ]},
    {"say": "Side by side, the difference is hard to miss.", "do": [
      {"at": "side by side", "camera": {"x": 1400, "y": 0, "width": 1280}},
      {"add": [
        {"id": "base", "type": "line", "points": [[1640, 500], [2440, 500]], "roughness": 0},
        {"id": "n1", "type": "text", "x": 1840, "y": 520, "text": "No cache", "textAlign": "center", "fontSize": 32},
        {"id": "n2", "type": "text", "x": 2240, "y": 520, "text": "Cache", "textAlign": "center", "fontSize": 32}
      ], "enter": "none"},
      {"at": "difference", "add": {"id": "bar1", "type": "rectangle", "x": 1760, "y": 100, "width": 160, "height": 400, "color": "gray", "rounded": false}},
      {"add": {"id": "v1", "type": "text", "x": 1980, "y": 270, "text": "200 ms", "fontSize": 36}},
      {"add": {"id": "bar2", "type": "rectangle", "x": 2160, "y": 490, "width": 160, "height": 10, "color": "green", "rounded": false}},
      {"add": {"id": "v2", "type": "text", "x": 2240, "y": 430, "text": "5 ms", "textAlign": "center", "fontSize": 36, "color": "green"}}
    ]},
    {"say": "So the same page loads about forty times faster.", "do": [
      {"at": "same page", "camera": {"x": 2800, "y": 0, "width": 1280}},
      {"at": "forty", "add": {"id": "big", "type": "text", "x": 3440, "y": 200, "text": "40× faster", "textAlign": "center", "fontSize": 96, "color": "green"}},
      {"add": {"id": "sub", "type": "text", "x": 3440, "y": 370, "text": "keep hot answers close", "textAlign": "center", "fontSize": 40}}
    ], "pause": 1}
  ]
}
```

Place elements on the 1280 by 720 canvas. Keep them above y=620 for command-line renders with captions. A shape's x,y is its top left. Give it a unique id. Use `"on":["slot"]` to center it on an existing shape. Put static scenery in one `add` list with `"enter":"none"`.

Copy `at` phrases from `say` in spoken order. Without `at`, the action follows the previous one. Group different changes under one cue using an `update` list. Set `duration` to zero for an instant state change:

```json
{"at":"undo","duration":0,"update":[{"id":"doc","text":"CAT"},{"id":"status","label":"Redo available"}]}
```

Use `pulse` for emphasis, `point` for a pointer and `remove` to clear space. A step's `pause` adds seconds of silence at the end.

Request a topic when you need a worked script or more syntax. Use `structures` to browse the diagram patterns. Combine topics when needed, e.g. `["plots", "math"]`.

| Topic | Use it for |
| --- | --- |
| `practice` | Plan the explanation for the viewer and the job: a code change, a concept, an algorithm, data |
| `structures` | Browse diagram patterns by the questions they answer |
| `timeline` | Draw dated milestones with vertical leaders or overlapping spans on one scale |
| `pie` | Reveal labeled pie slices by percentage |
| `script` | Canvas background and size, and captions |
| `plots` | Function curves, moving parameters, markers that follow a path |
| `math` | Typeset LaTeX, animate a derivation |
| `elements` | Shapes, lines, arrows, images, text, colours and fonts |
| `actions` | Motion along a path, simultaneous actions, camera, signals |
| `layout` | Spacing, overlap, label and caption clearance |
| `full` | Complete script reference and longer worked example. Includes every topic. |
