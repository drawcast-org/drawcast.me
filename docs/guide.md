# Make a Drawcast video

Use the same CLI invocation that printed this guide for the commands below.

1. Ask the user which text-to-speech tool to use for narrated videos. Run `drawcast guide narration` for the file contract.
2. Write `lesson.drawcast.json` following the practice below. Use `drawcast snapshot lesson.drawcast.json --sheet` to review the layout.
3. Export `drawcast narration export lesson.drawcast.json -o request.json`. Read the sentence IDs and text, record them with the chosen tool in any audio format ffmpeg reads, such as WAV or MP3, and write `result.json`. Review the timed result with `drawcast snapshot lesson.drawcast.json --narration result.json --sheet`, or one moment with `--at 12.5`.
4. Run `drawcast render lesson.drawcast.json --narration result.json -o lesson.mp4` and return the MP4 to the user. Render checks the encoded file itself. For a silent script, omit `--narration`.

**Practice.** Before writing, decide who watches and what is new to them, what they should do afterwards (understand, decide or approve), and how long they have. English narration runs about 150 words a minute. Then:

- Open on the answer. The first sentence states the point, and `cover` shows the picture that answers it.
- Choose one picture for the question: a flow for how, a timeline for when, a chart or pie for how much, a plot for how one thing drives another, and the same picture before and after for what changed. Build it up rather than replacing it.
- Draw each thing as it is said. Tie each sentence to a visible change, with its `at` cue on the word that names it.
- Signal one thing at a time: `point` for this one, `pulse` for this changed, `send` for this travels.
- Cut what this viewer does not need. Canvas text is for names and values, and the captions carry the sentences.
- End on the whole picture and restate the point.

`drawcast guide practice` applies these rules to concepts, code changes, architectures, algorithms, derivations and data.

Video defaults to 1080p at 30 fps. Use `--width` and `--fps` on render.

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

Place elements on the 1280 by 720 canvas above y=620 for captions. A shape's x,y is its top left. Give it a unique id. Use `"on":["slot"]` to center it on an existing shape. Put static scenery in one `add` list with `"enter":"none"`.

The MP4 opens with the finished picture from step 1, marked **first frame** on the sheet. Set `cover` to another step number to open on that picture, or `false` to start directly with the animation.

Copy `at` phrases from `say` in spoken order. Without `at`, the action follows the previous one. Group different changes under one cue using an `update` list. Set `duration` to zero for an instant state change:

```json
{"at":"undo","duration":0,"update":[{"id":"doc","text":"CAT"},{"id":"status","label":"Redo available"}]}
```

Use `pulse` for emphasis, `point` for a pointer and `remove` to clear space. A step's `pause` adds seconds of silence at the end.

To show a user your progress while you work, instead of making a video afterwards, run `drawcast guide live`.

Start with the topic for your visual. For a pie chart, `drawcast guide pie` gives a complete narrated script. Combine topics when needed, e.g. `drawcast guide plots math`.

| Topic | Use it for |
| --- | --- |
| `practice` | Plan the explanation for the viewer and the job: a code change, a concept, an algorithm, data |
| `pie` | Reveal labeled pie slices by percentage |
| `script` | Canvas background and size, captions and cover |
| `plots` | Function curves, moving parameters, markers that follow a path |
| `math` | Typeset LaTeX, animate a derivation |
| `elements` | Shapes, lines, arrows, images, text, colours and fonts |
| `actions` | Motion along a path, simultaneous actions, camera, signals |
| `layout` | Spacing, overlap, label and caption clearance |
| `narration` | Record the sentences and write a result JSON |
| `live` | Report on your own work as you do it, on a whiteboard someone watches live |
| `full` | Complete script reference and longer worked example. Includes every topic. |
