# Drawcast quick start

`read_drawcast_guide` with no topics returns `mcp.md` followed by this page from **Practice.** on.

**Practice.** Before writing, decide who watches and what is new to them, what they should do afterwards (understand, decide or approve), and how long they have. English narration runs about 150 words a minute. Then:

- Open on the answer. The first sentence states the point.
- Choose the picture for the question. Use a timeline for dated events, a flow for a process that passes something along, aligned panels to compare cases, a chart for quantities, a plot for how values relate, a cross-section for spatial layers, and the same picture for changes over time.
- For chronological history, keep one time line visible and connect each event card to its date with a vertical leader. Show overlapping eras in parallel lanes on the same scale. The `timeline` topic gives both worked layouts.
- Draw each thing as it is said. Tie each sentence to a visible change, with its `at` cue on the word that names it.
- Signal one thing at a time: `point` for this one, `pulse` for this changed, `send` for this travels.
- Cut what this viewer does not need. Canvas text is for names and values, and the captions carry the sentences.

**Show it, don't label it.** Someone watching with the sound off should still get the idea from the pictures. Before writing steps, plan each scene in one line: the question it answers, the things on screen, and what happens to them. For instance: "Why is it slow? A laptop and a database far apart; a page travels the long road back." A box with a word in it is the last resort, for parts that have no shape of their own.

- Draw the things themselves. A person, a laptop, a document, a key, a lock, a server, a database, a cell, a coin: draw each as a small inline SVG `image`, about 120 to 200 px, with its name in a `text` under it. Keep the SVG simple: a `viewBox` and a few `rect`, `circle`, `ellipse` or `path` shapes, filled and outlined in the palette colours (blue `#a5d8ff`/`#1971c2`, green `#b2f2bb`/`#2f9e44`, yellow `#fff3bf`/`#f08c00`, red `#ffc9c9`/`#e03131`, violet `#d0bfff`/`#6741d9`, gray `#e9ecef`/`#495057`). The example below draws a laptop, a database, a page and a shelf this way.
- Give an abstract idea an everyday picture that behaves the same way, and draw that: a cache is a shelf by your desk, an API is a waiter taking orders, a vaccine is a wanted poster, public-key encryption is an open padlock anyone can snap shut. Then name the real thing.
- The scene that shows how it works needs the picture most. The common failure is a drawn object on the first scene, then a flowchart of named boxes for the mechanism. Instead draw the real thing, cut open if need be, with its parts where they really are (the coils inside the fridge and at its back, the microphone on the ear cup), and move what flows through it along its real path, changing colour as its state changes (cold blue liquid, hot red gas). For something with no physical form, such as code or money, draw the everyday picture of it: commits as beads on a string, money as stacks of coins.
- Make every scene move. Something should travel, grow, shrink, change colour, break or be crossed out, not only appear: move the thing itself (`update` with `along` a line, or `dx`/`dy`), `send` a dot along an arrow, `update` its `color`, `width` or `opacity`. A thing that flows round a loop or down a pipe is its own small element (a dot, a drop, a page) that travels it.
- Show the key moment where it happens, in the picture, not in a box of words beside it: a change of state as the thing changing colour or shape, two things meeting where they meet, two versions in conflict side by side at the point they collide, the result arriving where it is used.
- Every step changes something the viewer can see, and it is what that sentence is about. A step that only talks, adds one small word or changes a title looks frozen: merge it into the next step, or `point` at, `pulse` or recolour the part it talks about.
- Put a name beside or under its object with a gap of about 20, never across its outline or an arrow.
- Show amounts as sizes and counts: a long road against a short one, a tall bar against a short one, three dots against thirty. Put the number beside it.
- Canvas words are names and numbers. If a text on the canvas reads like a sentence, cut it: the caption already says it.

Pictures to start from. Copy one into an `image` element's `svg`, recolour it, or draw others in the same style: a few simple shapes in a `viewBox`, strokes 4 units wide, palette fills.

| Picture | `svg` |
| --- | --- |
| person | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 90'><circle cx='30' cy='18' r='14' fill='#ffd8a8' stroke='#e8590c' stroke-width='4'/><path d='M6 86V64a24 24 0 0 1 48 0v22z' fill='#a5d8ff' stroke='#1971c2' stroke-width='4' stroke-linejoin='round'/></svg>` |
| envelope | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 66'><rect x='3' y='3' width='94' height='60' rx='4' fill='#fff' stroke='#1971c2' stroke-width='4'/><path d='M6 7l44 32 44-32' fill='none' stroke='#1971c2' stroke-width='4' stroke-linejoin='round'/></svg>` |
| key | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 50'><path d='M38 25h56M78 25v14M90 25v10' stroke='#f08c00' stroke-width='6' stroke-linecap='round'/><circle cx='22' cy='25' r='16' fill='#fff3bf' stroke='#f08c00' stroke-width='4'/><circle cx='22' cy='25' r='5' fill='#fff'/></svg>` |
| padlock (open it: end the first path at `v-4`) | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 70 90'><path d='M18 42V26a17 17 0 0 1 34 0v16' fill='none' stroke='#495057' stroke-width='6'/><rect x='6' y='40' width='58' height='46' rx='6' fill='#fff3bf' stroke='#f08c00' stroke-width='4'/><circle cx='35' cy='60' r='6' fill='#f08c00'/></svg>` |
| server | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 100'><g fill='#e9ecef' stroke='#495057' stroke-width='4'><rect x='4' y='4' width='72' height='28' rx='4'/><rect x='4' y='36' width='72' height='28' rx='4'/><rect x='4' y='68' width='72' height='28' rx='4'/></g><g fill='#2f9e44'><circle cx='62' cy='18' r='4'/><circle cx='62' cy='50' r='4'/><circle cx='62' cy='82' r='4'/></g></svg>` |
| phone | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 56 100'><rect x='3' y='3' width='50' height='94' rx='8' fill='#e9ecef' stroke='#495057' stroke-width='4'/><rect x='9' y='14' width='38' height='66' rx='2' fill='#a5d8ff'/><circle cx='28' cy='88' r='3' fill='#495057'/></svg>` |
| gear | `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><path d='M50 6v16M50 78v16M6 50h16M78 50h16M19 19l11 11M70 70l11 11M81 19L70 30M19 81l11-11' stroke='#495057' stroke-width='12' stroke-linecap='round'/><circle cx='50' cy='50' r='28' fill='#e9ecef' stroke='#495057' stroke-width='4'/><circle cx='50' cy='50' r='10' fill='#fff' stroke='#495057' stroke-width='4'/></svg>` |

Two pictures of the same thing make a change: draw the closed padlock over the open one and fade it in, or `update` the picture's `width` to make it grow.

**Scenes, like slides.** The chat shows the whiteboard small, often 700 px wide, so one crowded picture is unreadable. Plan the video as a sequence of scenes before writing steps:

- One idea per scene, usually 3 to 6 scenes. Each scene answers one question and is built up over one to three steps.
- A scene holds at most about 6 things (a picture and its name count as one) and 12 words of canvas text. When the next idea would add more, start a new scene instead of squeezing it in.
- Don't copy the last scene with new labels. While the story is about the same parts, keep them on screen and change them: `update` a label or colour, dim (`opacity`) or `remove` what is done, add the one new thing. Start a new scene for a new kind of picture: a chart after a diagram, a close-up of one part, the takeaway.
- Start a new scene beside the last one and move the view there: put its elements at `x` + 1400 (or `y` + 800) and add `{"camera": {"x": 1400, "y": 0, "width": 1280}}` on the word that starts it. Nothing needs to be removed, and the viewer sees a clean board. To come back to an earlier picture, move the camera back.
- Make it large and calm: `fontSize` 28 to 36 for labels, 40 to 48 for a scene's title, 64 or more for a key number. Arrow labels need `fontSize` 24 or more too, and a shape must be wide enough for its label on one line; a circle or small shape that holds a word is at least 100 px across. Give each kind of thing one `color` and keep it.
- Fill the frame. Most first drafts crowd the top left and leave the rest empty. Lay each scene out on the 1280 by 720 canvas: a title centred at x 640, y 60; the picture filling x 100 to 1180 and y 130 to 590, the band above the captions. Make the main object 300 to 450 px tall. Three things in a row centre at x 240, 640 and 1040; two rows centre at y 260 and 480. Keep shapes at least 60 apart. For a scene placed at `x` + 1400, add 1400 to every x.
- End on the picture, not on a blank card of words. Move the camera back to the main drawing, or stay on it, highlight the part that matters, and write the takeaway beside it in a few large words.

The `practice` topic applies these rules to concepts, code changes, architectures, algorithms, derivations and data.

Drawn things that change as the story goes (a page travels the long road, then a shelf of copies sits close by), a chart beside them, and an ending back on the drawing with the takeaway.

```json
{
  "drawcast": 1,
  "title": "Why a cache makes pages fast",
  "steps": [
    {"say": "Without a cache, every page load asks the database, across the network.", "do": [
      {"at": "without", "add": {"id": "title", "type": "text", "x": 640, "y": 70, "text": "Every page asks the database", "textAlign": "center", "fontSize": 44}},
      {"at": "page load", "add": [
        {"id": "app", "type": "image", "x": 80, "y": 190, "width": 260, "height": 199, "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 92'><rect x='12' y='4' width='96' height='64' rx='6' fill='#a5d8ff' stroke='#1971c2' stroke-width='4'/><path d='M2 76h116l-10 12H12z' fill='#e9ecef' stroke='#495057' stroke-width='4' stroke-linejoin='round'/></svg>"},
        {"id": "app-name", "type": "text", "x": 210, "y": 405, "text": "Your app", "textAlign": "center", "fontSize": 32}
      ]},
      {"at": "database", "add": [
        {"id": "db", "type": "image", "x": 1000, "y": 180, "width": 170, "height": 204, "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 120'><path d='M8 20v80c0 11 19 18 42 18s42-7 42-18V20' fill='#e9ecef' stroke='#495057' stroke-width='4'/><ellipse cx='50' cy='20' rx='42' ry='15' fill='#dee2e6' stroke='#495057' stroke-width='4'/><path d='M8 60c0 11 19 18 42 18s42-7 42-18' fill='none' stroke='#495057' stroke-width='4'/></svg>"},
        {"id": "db-name", "type": "text", "x": 1085, "y": 400, "text": "Database", "textAlign": "center", "fontSize": 32}
      ]},
      {"at": "network", "add": {"id": "road", "type": "line", "points": [[960, 290], [650, 210], [375, 290]], "rounded": true, "strokeStyle": "dashed", "color": "gray", "strokeWidth": 3}}
    ]},
    {"say": "The answer travels the whole way back: two hundred milliseconds, every time.", "do": [
      {"at": "answer", "enter": "fade", "add": {"id": "page", "type": "image", "x": 930, "y": 252, "width": 60, "height": 76, "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 60 76'><path d='M4 4h36l16 16v52H4z' fill='#fff3bf' stroke='#f08c00' stroke-width='4' stroke-linejoin='round'/><path d='M14 34h32M14 46h32M14 58h20' stroke='#f08c00' stroke-width='4' stroke-linecap='round'/></svg>"}},
      {"at": "travels", "duration": 2, "update": {"id": "page", "along": "road"}},
      {"at": "two hundred", "add": {"id": "slow-ms", "type": "text", "x": 650, "y": 270, "text": "200 ms", "textAlign": "center", "fontSize": 40, "color": "red"}}
    ]},
    {"say": "A cache keeps copies of recent answers beside the app, like a shelf by your desk.", "do": [
      {"at": "cache", "duration": 0.4, "update": [{"id": "title", "text": "Keep a copy close"}, {"id": ["road", "db", "db-name", "page", "slow-ms"], "opacity": 25}]},
      {"at": "shelf", "add": [
        {"id": "shelf", "type": "image", "x": 470, "y": 420, "width": 224, "height": 160, "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 140 100'><rect x='20' y='14' width='34' height='70' rx='3' fill='#fff3bf' stroke='#f08c00' stroke-width='4'/><rect x='58' y='8' width='34' height='76' rx='3' fill='#fff3bf' stroke='#f08c00' stroke-width='4'/><rect x='96' y='20' width='30' height='64' rx='3' fill='#fff3bf' stroke='#f08c00' stroke-width='4'/><path d='M4 88h132' stroke='#2f9e44' stroke-width='8' stroke-linecap='round'/></svg>"},
        {"id": "cache-name", "type": "text", "x": 720, "y": 480, "text": "Cache", "fontSize": 36, "color": "green"}
      ]},
      {"add": {"id": "fast", "type": "arrow", "from": "shelf", "to": "app", "label": "5 ms", "fontSize": 28, "color": "green"}}
    ]},
    {"say": "Now most answers are a short reach away: five milliseconds.", "do": [
      {"at": "answers", "send": {"along": "fast", "color": "green"}},
      {"at": "five", "pulse": "shelf"}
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
      {"at": "same page", "camera": {"x": 0, "y": 0, "width": 1280}},
      {"at": "forty", "add": {"id": "big", "type": "text", "x": 1010, "y": 535, "text": "40× faster", "textAlign": "center", "fontSize": 64, "color": "green"}},
      {"add": {"id": "glow", "type": "ellipse", "x": 440, "y": 395, "width": 274, "height": 210, "color": "green", "backgroundColor": "transparent", "strokeWidth": 4}}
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

What first drafts get wrong:

- An `arrow` takes `from` and `to` (element ids or `[x, y]` points) and optional `via` points; only a `line` takes `points`. An arrow tied to an id follows that element when it moves.
- `color` takes a palette name (`"blue"`); `strokeColor` and `backgroundColor` take hex (`"#1971c2"`) or `"transparent"`.
- A wave or a smooth curve is a `line` with `fn`, not hand-placed points: `{"id": "noise", "type": "line", "fn": "sin(x)", "x": 140, "y": 120, "width": 1000, "height": 160, "domain": [0, 18.85], "range": [-1.2, 1.2], "color": "red", "strokeWidth": 4}`; `"-sin(x)"` is its mirror (see `plots`).
- Each `at` phrase must come later in the step's `say` than the previous action's.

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
