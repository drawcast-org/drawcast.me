# Drawcast quick start

`read_drawcast_guide` with no topics returns `mcp.md` followed by this page from **Practice.** on.

**Practice.** Before writing, decide who watches and what is new to them, what they should do afterwards (understand, decide or approve), and how long they have. English narration runs about 150 words a minute. Then:

- Open on the answer. The first sentence states the point.
- Choose the picture for the question. Use a timeline for dated events, a flow for a process that passes something along, aligned panels to compare cases, a chart for quantities, a plot for how values relate, a cross-section for spatial layers, and the same picture for changes over time.
- For chronological history, keep one time line visible and connect each event card to its date with a vertical leader. Show overlapping eras in parallel lanes on the same scale. The `timeline` topic gives both worked layouts.
- Draw each thing as it is said. Tie each sentence to a visible change, with its `at` cue on the word that names it.
- Signal one thing at a time: `point` for this one, `pulse` for this changed, `send` for this travels.
- Cut what this viewer does not need. Canvas text is for names and values, and the captions carry the sentences.
- End on the whole picture and restate the point.

The `practice` topic applies these rules to concepts, code changes, architectures, algorithms, derivations and data.

```json
{
  "drawcast": 1,
  "steps": [
    {"say": "A sender prepares a message for the receiver.", "do": [
      {"at": "sender", "add": {"id": "a", "type": "rectangle", "x": 170, "y": 255, "width": 220, "height": 100, "label": "Sender", "color": "blue"}},
      {"at": "receiver", "add": {"id": "b", "type": "rectangle", "x": 890, "y": 255, "width": 220, "height": 100, "label": "Receiver", "color": "teal"}}
    ]},
    {"say": "The link carries the message across.", "do": [
      {"at": "link", "add": {"id": "link", "type": "arrow", "from": "a", "to": "b"}},
      {"at": "across", "send": "link"}
    ]}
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
