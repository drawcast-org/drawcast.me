# Writing a drawcast script

A drawcast script is a JSON file that says what to draw on an Excalidraw canvas and what to say while
drawing it. Drawcast synchronizes the drawings with a recording supplied by your agent.

```json
{
  "drawcast": 1,
  "steps": [
    {
      "say": "Take a client and a server. Every page load begins with a request from one to the other.",
      "do": [
        { "at": "client", "add": { "id": "client", "type": "rectangle", "x": 140, "y": 280, "width": 220, "height": 110, "label": "Client" } },
        { "at": "server", "add": { "id": "server", "type": "rectangle", "x": 900, "y": 280, "width": 220, "height": 110, "label": "Server" } },
        { "at": "request", "add": { "id": "request", "type": "arrow", "from": "client", "to": "server", "label": "GET /" } }
      ]
    }
  ]
}
```

## Making a video

Follow `drawcast guide` for the authoring workflow. Use the same CLI invocation throughout.
`snapshot --sheet` reports errors and layout warnings and draws up to twelve steps per sheet.
`check` gives the same diagnostics without opening a browser. The shaded strip on the sheet
shows the caption area. Use `--step 4,7` to look more closely at selected steps.

A layout snapshot estimates timing until you pass `--narration result.json`. With the result,
`snapshot --sheet` shows each step on the recorded timeline, and `snapshot --at 12.5` shows one
moment with captions and the pointer. These are the frames the video encodes: after encoding,
`render` reads the MP4 back and stops with an error if its frames, timing, size or audio differ.

## Script

| Property | |
| --- | --- |
| `drawcast` | `1`. Required. |
| `steps` | The list of steps, played in order. Required. |
| `title` | A name for the video. Not drawn. |
| `canvas` | `{ "width": 1280, "height": 720, "background": "#ffffff" }`, which is the default. |
| `captions` | `false` leaves the narration out of the picture. Default `true`. |
| `cover` | The number of the step whose finished canvas is the cover. Default `1`. `false` for no cover. |

The canvas is 1280 x 720 units and the video is 1920 x 1080 pixels, so everything is drawn 1.5 times
its size. Excalidraw's own defaults (20 px text, 2 px lines) are the right size at this scale. `x` grows
to the right and `y` grows downward, from the top left corner. Captions cover the bottom 14% of the
picture (below y 620 on the default canvas), so keep drawings above that.

The first frame of the video is the cover: the canvas once the `cover` step is done, without captions.
It is what a player or a feed shows before the video plays, and `snapshot --step` of that step shows
it. From the second frame on the canvas starts empty and everything is drawn in, so `--at 0` is blank.

## Steps

A step is one thing said and what happens on the canvas meanwhile.

| Property | |
| --- | --- |
| `say` | The narration, in English, Chinese, or both mixed. One to three sentences. |
| `do` | The list of actions. |
| `pause` | Seconds of silence after the step. |
| `duration` | For a step with no `say`: how long it lasts. Without it, the step lasts as long as its actions. |

Steps play one after another. A spoken step lasts as long as its narration takes; if its actions take
longer, the next step waits for them.

## Actions

An action is one of `add`, `update`, `remove`, `camera`, `point`, `send` or `pulse`, plus when it
happens. `at`, `duration` and `enter` sit on the action, beside the verb:

```json
{ "at": "rolls", "duration": 1.5, "update": { "id": "ball", "along": "curve" } }
```

| Property | |
| --- | --- |
| `at` | A word or short phrase copied from the step's `say`: the action starts as that phrase is spoken. Or a number: seconds from the start of the step. Left out, the action starts when the previous action ends (the first one, when the step starts). |
| `duration` | Seconds the animation takes. Every action has a sensible default. On an `add` of a list, each element takes that long. |

Actions are listed in the order they happen, so `at` phrases must appear in the order they are spoken.
Actions with the same `at` start together, which is how several things move at once: repeat the
phrase on each. When a phrase occurs twice in `say`, an `at` takes the first occurrence from the
previous action's phrase on, so a repeated `at` stays on the same one. Matching ignores case
and punctuation.

An arrow can only attach to elements that are already there. So word the narration to name both ends
before the connection: "the client sends a request to the server" cannot draw the request at
"sends", because the server is not on the canvas yet.

### add

Puts one element on the canvas, or several in turn when given a list.

```json
{ "at": "cache", "add": { "id": "cache", "type": "ellipse", "x": 500, "y": 300, "width": 200, "height": 100, "label": "Cache" } }
```

`enter` chooses how it appears: `"draw"` (the default: shapes are dragged out, lines grow from their
start, text is typed, formulas are written out), `"fade"`, or `"none"` (it is simply there). Put it on
the action for everything it adds, or on one element.

### update

Changes an element that is on the canvas, animated over 0.4 s. `id` is one id or a list.

Give `update` a list of changes to different targets to start them all together. Put `at` and
`duration` on the action. A duration of zero switches text, labels and colors in the same frame.

```json
{ "at": "fails", "update": { "id": "server", "backgroundColor": "#ffc9c9", "strokeColor": "#e03131" } }
{ "update": { "id": ["a", "b"], "dx": 0, "dy": 120 } }
{ "at": "undo", "duration": 0, "update": [{ "id": "doc", "text": "CAT" }, { "id": "status", "label": "Redo available" }] }
```

It can set `x`, `y`, `width`, `height` (shapes, text and images), `dx`, `dy` (a move relative to where
the element is; works on everything), any style property including `color`, `text` (text elements),
`fontSize` (text and math: it grows or shrinks), `tex` (math elements) and `label` (a shape or arrow added with one: the old words fade into the new).
Labels move with their shape, and arrows attached to a shape follow it.

`along` moves an element over a path instead of in a straight line: its middle travels from where it
is to the end of an arrow or line (by id; a plot too), or through points `[[x, y], ...]`. `span:
[0.2, 0.6]` travels only that part of the path, as fractions of its length. Default 1.2 s.

```json
{ "at": "rolls", "update": { "id": "ball", "along": "loss", "span": [0, 0.5] } }
```

### remove

Fades elements out. A shape's label goes with it. Arrows attached to it stay where they are, so remove
those too.

```json
{ "at": "gone", "remove": ["server", "request"] }
```

### camera

Moves the view, for a closer look or to another scene. Elements may be placed anywhere, past the
1280 x 720 of the picture; there is no need to make `canvas` larger.

```json
{ "camera": { "fit": ["cache", "server"], "padding": 80 } }
{ "camera": { "x": 0, "y": 720, "width": 1280 } }
{ "camera": "reset" }
```

`fit` takes a list of ids or `"all"`, and keeps them above the captions. With `x`, `y`, `width`, the
height follows from the canvas proportions. `"reset"` returns to the whole canvas.

### point

A laser pointer circles an element (by id) or a point `[x, y]` for a moment and leaves no mark. Use it
to direct the eye to something already drawn.

```json
{ "at": "this one", "point": "cache" }
```

### send

A glowing dot runs along an arrow or line from start to end and leaves no mark: a request, a message,
a heartbeat, a signal. Given a list, a dot runs along each at once. The default colour is red; name
another with `{ "along": [...], "color": "blue" }`, and `"reverse": true` runs it from the end back
to the start, for a reply. It takes about a second, by the path's length.

```json
{ "at": "asks", "send": "query" }
{ "at": "heartbeat", "send": { "along": ["hb2", "hb3", "hb4"], "color": "green" } }
```

### pulse

Elements (one id or a list) swell for a moment and settle back; on an arrow or line the stroke
thickens. For "this one changed", "this one answers". 0.6 s.

```json
{ "at": "answers", "pulse": "server" }
```

## Elements

Every element needs an `id`, unique in the script, and a `type`. Property names are Excalidraw's.

| Type | Needs | Also takes |
| --- | --- | --- |
| `rectangle`, `ellipse`, `diamond` | `x`, `y`, `width`, `height` | `label`, `rounded` (rectangle and diamond; default true) |
| `slice` | `share`, plus `center` and `radius` or `after` | `start` (percent, for explicit placement), `label`, `color`. See Pie. |
| `text` | `x`, `y`, `text` (`\n` breaks lines) | `fontSize`, `fontFamily`, `textAlign` |
| `math` | `x`, `y`, `tex` (a formula in LaTeX; see Math) | `fontSize`, `textAlign` |
| `arrow` | `from`, `to`: each an element id or a point `[x, y]` | `via`, `rounded`, `label`, `startArrowhead`, `endArrowhead` |
| `line` | `points`: `[[x, y], ...]`; or a plot (below) | `closed` (joins the ends, so `backgroundColor` fills it), `rounded` |
| `freedraw` | `points`: `[[x, y], ...]`, drawn as a smooth pen stroke through them | |
| `axes` | `x`, `y`, `width`, `height`, `domain`, `range` | `xTicks`, `yTicks`, `xLabel`, `yLabel`, `fontSize` (see Plots) |
| `image` | `x`, `y`, plus `src` (an image path) or `svg` (inline artwork) | `width`, `height` (default: the image's size and proportions) |

`x`, `y` is the top left corner. Points are in canvas coordinates. On a `text` or `math` element,
`"textAlign": "center"` makes `x` its middle and `"right"` its right edge, which places it without
knowing how wide it will be.

To reveal the result of an equation in a second color, place the two text elements on the same
`y`. Right-align the prefix at their join and start the result one space to its right.
For instance, `{"x":800,"y":320,"textAlign":"right","text":"9 − 6 ="}` pairs with
`{"x":810,"y":320,"text":"3"}`. Each part can have its own color and narration cue.

Use `["slot"]` as a point to refer to the center of a rectangle, ellipse or diamond already on the
canvas. For example, `"on":["slot"]` centers a new tile there. Move an existing tile between centers
with `{"update":{"id":"tile","along":[["tile"],["slot"]]}}`. Each point uses the position and size
set by preceding actions. An arrow with a string endpoint such as `"to":"slot"` follows its outline.

An arrow whose `from` or `to` is an id attaches to that element: it starts at the element's outline,
facing the other end, and follows when the element moves. `via` lists points the arrow passes through,
and `"rounded": true` turns the corners at those points into a curve. Arrowheads are `"arrow"`,
`"triangle"`, `"bar"`, `"dot"` or `null`; the default is an `"arrow"` at the end and nothing at the start.

A `label` is typed in the middle of a shape and wraps to its width (`\n` breaks it too), or sits on
the middle of an arrow.
`fontSize` (default 20; 16 on arrows) and `fontFamily` apply to labels too. Fonts are `"hand"` (the
default handwriting, which covers Chinese), `"normal"` and `"code"`.

For an illustrated object with several parts that travel together, put self-contained SVG markup
in one image. Its `viewBox` supplies the artwork's proportions, and the image element's dimensions
set its size on the board. Animate its id with `update.along`. Use `src` for a PNG, JPEG, GIF, WebP or SVG file
relative to the script. An inline book with its cover and spine can be written as:

```json
{"id":"book","type":"image","x":160,"y":260,"width":72,"height":96,"svg":"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 48'><rect x='1' y='1' width='34' height='46' rx='3' fill='#f0ab57'/><path d='M7 2v44' stroke='#69472d'/></svg>"}
```

### Style

Axes use clean vector strokes. Their style options are `color`, `strokeColor`, `strokeWidth`,
`opacity`, `angle` and `fontSize`. Omit `roughness` on axes.

| Property | Values | Default |
| --- | --- | --- |
| `color` | a colour name: sets `strokeColor`, and on a shape `backgroundColor` too, from the palette below | |
| `strokeColor` | hex colour | `"#1e1e1e"` |
| `backgroundColor` | hex colour or `"transparent"` | `"transparent"` |
| `fillStyle` | `"solid"`, `"hachure"`, `"cross-hatch"`, `"zigzag"` | `"solid"` |
| `strokeWidth` | 1 thin, 2 normal, 4 bold | 2 |
| `strokeStyle` | `"solid"`, `"dashed"`, `"dotted"` | `"solid"` |
| `roughness` | 0 clean, 1 hand-drawn, 2 sketchy | 1 |
| `opacity` | 0 to 100 | 100 |
| `angle` | radians, clockwise | 0 |

Excalidraw's palette, which looks right together, by name for `color`: `red`, `orange`, `yellow`,
`green`, `teal`, `blue`, `violet`, `pink`, `gray`, `black`. `"color": "blue"` is stroke `#1971c2` and
fill `#a5d8ff`; give `strokeColor` or `backgroundColor` as well to override either. A label is drawn in
its shape's stroke colour.

## Pie

Place the first slice with a `center` and `radius`. Give each following slice `after` with
the previous slice's id. It uses that circle and begins where its neighbor ends.
Each `share` is a percentage of the whole. To show the unallocated part during the reveal,
start with a neutral 100% slice and build the colored slices on top:

```json
{"drawcast":1,"steps":[{"say":"The circle shows the whole team. Sales make up three quarters. Support accounts for one quarter.","do":[
  {"at":"circle","enter":"none","add":{"id":"whole","type":"slice","center":[540,320],"radius":205,"share":100,"color":"gray"}},
  {"at":"Sales","add":{"id":"sales","type":"slice","after":"whole","share":75,"color":"blue","label":"Sales\n75%"}},
  {"at":"Support","add":{"id":"support","type":"slice","after":"sales","share":25,"color":"teal","label":"Support\n25%"}}
]}]}
```

With explicit placement, `start` counts clockwise in percent from twelve o'clock (default 0).
A share of 100 makes a whole disk. A thin slice can use a separate text label or legend.

## Plots

A `line` with `fn` draws a function of x across the box `x`, `y`, `width`, `height`. `domain` is the
x values the box spans, left to right; `range` the y values, bottom to top (default: as far as the
curve goes; whatever leaves it is not drawn). Write `fn` as on paper: `x^2 / 4`, `2 sin(x) + 1`,
`exp(-x^2)`, `sigmoid(3x)`, with `sin cos tan exp ln log sqrt abs sigmoid relu`, `pi` and `e`.

For labeled axes, add an `axes` element before the curve. Give both the same `x`, `y`, `width`,
`height`, `domain` and `range`. Ticks are numbers in data units. The horizontal axis runs along
the bottom and the vertical axis along the left. Leave space outside the plot for their labels.

```json
{ "add": { "id": "scale", "type": "axes", "x": 137, "y": 184, "width": 600, "height": 334, "domain": [-3, 3], "range": [0, 1], "xTicks": [-1, 0, 1], "yTicks": [0, 0.5, 1], "xLabel": "input x", "yLabel": "output" } }
```

Tick lists and titles are optional. Axes are clean by default. Their styles are `fontSize`
(default 18), `color` or `strokeColor`, `strokeWidth`, `opacity` and `angle`.

Use `["scale", x, y]` for a reading in the axes' domain and range. Connect measured samples
directly, or use a reading in arrow endpoints and `via`, `point`, an `along` route, or a
marker's `on`. Each action resolves its coordinates at the position and angle set by preceding
actions. Move existing marks together with their axes by updating their ids together.

```json
{ "add": { "id": "readings", "type": "line", "points": [["scale", -1, 0.25], ["scale", 0, 0.5], ["scale", 1, 0.75]], "color": "teal" } }
{ "add": { "id": "last", "type": "ellipse", "on": ["scale", 1, 0.75], "width": 12, "height": 12, "color": "teal" } }
```

A point of the curve is named by the plot and its x: `["loss", -2.4]`. It goes wherever a point
`[x, y]` does: an arrow's `from`, `to` and `via`, a line's `points`, `point`, and `along`. Two points of
one plot in a row are the stretch of curve between them, so `"along": [["loss", -2.4], ["loss", 0]]`
rolls something down the curve. `"on": ["loss", -2.4]` in place of `x` and `y` puts a shape's middle
on the curve.

For a straight chord between two points on the same plot, use an arrow with its head removed.
For example, the following draws a level line between equal heights on a symmetric track.

```json
{ "add": { "id": "level", "type": "arrow", "from": ["track", -2.4], "to": ["track", 2.4], "endArrowhead": null, "strokeStyle": "dashed" } }
```

For a curve that changes shape, use a number named `p` in the expression. Set its initial
`p` and a fixed `range` on the plot. Animate `p` on the existing id, or target a list of
plots to vary them together. Drawcast evaluates the function at each intermediate value.
For example, use `sin(x+p)` for one wave and `sin(x)+sin(x+p)` for its sum with a fixed wave.
Plot coordinates used by later actions resolve at the preceding update's target value.

```json
{ "add": { "id": "wave", "type": "line", "fn": "sin(x+p)", "p": 0, "domain": [0, 6.283185], "range": [-1, 1], "x": 280, "y": 180, "width": 720, "height": 160 } }
{ "at": "shift", "duration": 2, "update": { "id": "wave", "p": 3.141593 } }
```

```json
{ "add": { "id": "loss", "type": "line", "fn": "x^2 / 4", "domain": [-3, 3], "range": [0, 2.5], "x": 340, "y": 200, "width": 600, "height": 300, "color": "blue", "strokeWidth": 3 } }
{ "add": { "id": "ball", "type": "ellipse", "on": ["loss", -2.4], "width": 24, "height": 24, "color": "red" } }
{ "at": "rolls", "update": { "id": "ball", "along": [["loss", -2.4], ["loss", -1]] } }
{ "add": { "id": "slope", "type": "arrow", "from": ["loss", -2.9], "to": ["loss", -1.9], "color": "violet" } }
```

## Math

A `math` element is a formula written in LaTeX, typeset the way a textbook prints it:

```json
{ "at": "sum", "add": { "id": "sum", "type": "math", "x": 640, "y": 200, "textAlign": "center", "fontSize": 32, "tex": "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}" } }
```

- Write every backslash twice. JSON takes a single one as an escape, so `"\frac"` and `"\theta"`
  are not what they look like. `drawcast check` names a formula it cannot typeset and says why.
- `tex` is the formula alone, with no `$` around it, set as a displayed equation. LaTeX's maths and
  the AMS additions are understood: fractions, roots, sums and integrals with limits, Greek letters,
  `\mathbb`, `\mathbf`, `\text{words}`, matrices, `cases`, and `aligned` or `\\` for several lines.
  `\textcolor{#e03131}{...}` colours one part. There are no equation numbers.
- `fontSize` is the size (default 20, which matches text; 28 to 40 suits a formula that is the
  subject of a step) and `strokeColor` the colour.
- `update` moves and recolours a formula like anything else, and `"tex"` replaces it, fading one
  formula into the next: a derivation is one element updated line by line.

```json
{ "at": "so", "update": { "id": "sum", "tex": "1 + 2 + \\dots + 100 = 5050", "strokeColor": "#2f9e44" } }
```

Text and labels are not LaTeX: `"label": "$\\alpha$"` is drawn as typed, and `check` warns about it.
Type the symbol itself instead, which works in any text, label and font: `α β θ λ π σ Δ Σ Ω`,
`→ ← ↔ ⇒`, `≤ ≥ ≠ ≈ ± × ÷ √ ∞ ∈ ∑ ∫ ∂ ∇`, `x² xₙ ½`. Use a `math` element when the notation
needs layout: a fraction, limits on a sum, a root over an expression, a matrix.

## Layout

`drawcast check` warns about layout it can measure, and `drawcast snapshot` shows the rest.

- Leave about 40 units between separate elements; `check` only warns when they overlap, so look.
- An element may sit fully inside another (parts inside a container). Two elements that half overlap
  get a warning. For an intentional layer such as a shelf plank over its back panel, review the
  image and keep the overlap if it draws the intended object.
- A label needs room: about 12 units per Latin letter and 20 per Chinese character at the default
  size, plus 20 of padding. Ellipses and diamonds hold less than their width suggests.
- A shape that contains other elements should not have a label, because the label sits in its middle.
  Put a `text` element near its top instead.
- A formula takes more room than its LaTeX suggests. At the default size a symbol is about 12 units
  wide; a line is about 20 tall, and 40 to 55 with a fraction or a sum in it. `check` measures the
  real thing, so its warnings about a formula are exact.
- Text is for names, values and short phrases. The narration is in the captions already.

## Practice

A Drawcast video is one voice and one whiteboard that grows in time with it. These rules make it
explain well whatever the subject. They come from research on learning from narrated pictures, from
data on how long people keep watching, and from code review practice, restated in Drawcast's terms.

### Three questions first

Answer these before writing a step. The rest of the script follows from them.

| Question | It decides |
| --- | --- |
| Who watches, and what is new or complex for them? | What to define, what to name before it is used, and what to leave out. Context they already know can appear at once with `"enter": "none"`; draw only what is new as it is said. |
| What should they do afterwards: understand, decide or approve? | The order. To understand: the question, the picture built part by part, the takeaway. To decide or approve: the conclusion, then the evidence, the risk and what to check. |
| How long do they have? | The length. English narration runs about 150 words a minute, so a one-minute video holds one idea in 130 to 160 words. The step times on `snapshot --sheet` estimate the length, in any language, before anything is recorded. |

### One picture for the question

Choose the picture by the question the video answers. Build that one picture up rather than
replacing it, so the viewer keeps their place.

| Question | Picture | In Drawcast |
| --- | --- | --- |
| What is it? What are its parts? | The thing itself, labelled | Shapes, or an `image` with `svg`, with a `label` on each part |
| How does it work? | A flow | Boxes and arrows, with a `send` for each message in order |
| When, and in what order? | A timeline | A `line` with marks added from left to right |
| How much? What share? | A chart | `pie` slices, bars, or `axes` with values |
| How does one thing drive another? | A plot | A curve whose parameter moves, or a marker `along` it (see Plots) |
| What changed? | The same picture, before and after | Draw the before, then `update` what changed and dash or dim what went away |
| Why is it true? | A derivation | One `math` element updated line by line (see Math) |

A second question gets a second picture beside the first, reached with `camera`. Use `camera` `fit`
to look closely at a detail instead of shrinking everything. Keep a scene to a handful of elements,
with large type (`fontSize` 28 to 40) for a title or the key number.

### Say it as you draw it

- Every sentence changes something on the canvas, and its `at` cue sits on the word that names the
  change. A shape that appears before its name, or long after, splits the viewer's attention.
- Name both ends before the arrow between them (see Actions).
- Put words on what they name: a `label` on its shape or arrow, not a legend somewhere else.
- The captions show every word already. Canvas text is for names, values and a one-line takeaway,
  never a sentence of the narration.
- Speak to one person: "you" and "we", short sentences, and symbols written as they are said
  ("x squared").

### Direct the eye

- Give each signal one meaning: `point` for "this one", `pulse` for "this changed", `send` for "this
  travels", a colour change for a new state. Use one per idea; when everything pulses, nothing stands out.
- Colour means something. Give each kind of thing a `color` and keep it. When an element's state
  changes, change its colour rather than adding a note.
- Show the motion the words describe: `update` `along` a path for something that moves, and an
  `update` of `text` or `label` for a number or name that changes.
- When the narration moves on, `remove` or dim (`opacity`) what it has finished with, so the newest
  thing is the brightest.

### Open and close on the answer

- The first sentence states the point, or the question the video answers.
- Set `cover` to the step whose finished picture shows the answer. A feed shows it before anyone
  presses play, and it previews what the video will build.
- End on the whole picture. The last step restates the point, `pulse`s the parts it rests on and
  holds them with a `pause` of about a second.
- Answer one question per video. Viewers seldom watch past six minutes; make a second video rather
  than a longer one.

### Fit the job

| Job | Viewer and goal | What to do |
| --- | --- | --- |
| A concept in about a minute | A newcomer, to understand | One idea in about 150 words. Name each part as it is drawn, and skip the edge cases. |
| A code change or pull request | Reviewers who know the code, to approve | Open with what changed and why. Show the parts the change touches at once with `"enter": "none"`, draw the change in a contrasting colour, and dash or dim what it replaces. Label with real identifiers in `"fontFamily": "code"`. End on the risk and what to check. One change per video. |
| An architecture or a protocol | Engineers, to understand | Introduce components in the order a request meets them, and `send` each message along its arrow. Zoom into one component with `camera`, then return. |
| An algorithm | Learners, to follow and predict | Use a small, concrete input. Move the data itself with `update` `along` or `on`, and say the invariant while it is on screen. |
| A derivation or proof | Students, to see why it holds | State the result first. One transformation per sentence, by updating `tex`. Colour a term and the part of the picture it stands for alike. |
| Data or a chart | Someone deciding | Lead with the finding. Reveal values in the order of the argument, and draw the key number large. |

A pull request walkthrough in three steps. The parts it touches are already there, the change is
drawn in green, the old call is dimmed, and the cover is the picture after the change:

```json
{
  "drawcast": 1,
  "title": "Welcome emails leave the signup request",
  "cover": 3,
  "steps": [
    {
      "say": "This change takes welcome emails off the signup request, so signing up no longer waits for the mailer.",
      "do": [
        { "enter": "none", "add": [
          { "id": "signup", "type": "rectangle", "x": 100, "y": 150, "width": 220, "height": 90, "label": "signup()", "fontFamily": "code", "color": "gray" },
          { "id": "mailer", "type": "rectangle", "x": 960, "y": 150, "width": 220, "height": 90, "label": "Mailer", "fontFamily": "code", "color": "gray" },
          { "id": "call", "type": "arrow", "from": "signup", "to": "mailer", "label": "send_welcome()", "fontFamily": "code" }
        ] },
        { "at": "waits", "send": "call" }
      ]
    },
    {
      "say": "Now signup puts a job on the email queue and returns. A worker takes the job and calls the mailer.",
      "do": [
        { "at": "puts a job", "add": { "id": "queue", "type": "rectangle", "x": 420, "y": 360, "width": 220, "height": 90, "label": "email_jobs", "fontFamily": "code", "color": "green" } },
        { "add": { "id": "enqueue", "type": "arrow", "from": "signup", "to": "queue", "strokeColor": "#2f9e44" } },
        { "at": "returns", "update": { "id": "call", "strokeStyle": "dashed", "opacity": 30 } },
        { "at": "A worker", "add": { "id": "worker", "type": "rectangle", "x": 740, "y": 360, "width": 220, "height": 90, "label": "EmailWorker", "fontFamily": "code", "color": "green" } },
        { "add": [
          { "id": "take", "type": "arrow", "from": "queue", "to": "worker", "strokeColor": "#2f9e44" },
          { "id": "deliver", "type": "arrow", "from": "worker", "to": "mailer", "strokeColor": "#2f9e44" }
        ] },
        { "at": "calls the mailer", "send": { "along": ["enqueue", "take", "deliver"], "color": "green" } }
      ]
    },
    {
      "say": "To review: if the mailer is down, the worker retries three times, then raises an alert.",
      "do": [
        { "at": "retries", "pulse": "worker" },
        { "add": { "id": "risk", "type": "text", "x": 740, "y": 475, "text": "3 retries, then alert", "fontSize": 22, "strokeColor": "#e03131" } }
      ],
      "pause": 1
    }
  ]
}
```

### Review against the plan

Layout is where generated explainers most often fail, so run `check` and look at every tile.

- On `snapshot --sheet`, each tile adds one idea, nothing on the canvas goes unmentioned, and the
  tile marked **first frame** shows the answer.
- With recordings, `snapshot --at` a cue's time shows whether its element appears as the word is
  spoken.
- The last tile of the sheet shows the whole picture the video ends on.

## Narration

### Recording the sentences

Narration comes from the text-to-speech tool the user chooses. Ask which one to use.

Write narration as it should sound. For example, say “x squared” while drawing the formula.
For the simplest adapter, loop over `request.steps` in order. For each sentence,
synthesize its entire `text` into an audio file named after its `id`. If the model streams
multiple chunks for that text, join them in order. Append `{"id": sentence.id, "audio": filename}`
to your result list. Copy `version` and `fingerprint` from the request, write the list as
`sentences`, and keep the audio files beside the result. Drawcast measures these files directly.

### External recordings

Run `drawcast narration export talk.drawcast.json -o request.json`. The version 1 request contains
a `fingerprint` and an ordered `steps` array. Each step has a `sentences` array, empty for a silent
step. Each sentence has an `id`, the exact `text` to speak, and the ordered `tokens` Drawcast uses
for phrase cues. Your TTS tool can synthesize each sentence, a whole step, or a longer take.
Choose the voice and speaking rate when making the recordings.

Write a result JSON with the request's version and fingerprint and one entry per sentence ID.
Entries can arrive in any order. For example, a provider recording two sentences in one take
followed by a separate sentence could return this result (substitute the exported fingerprint):

```json
{
  "version": 1,
  "fingerprint": "<copy from request.json>",
  "sentences": [
    {"id": "s1.1", "audio": "step-1.wav", "startMs": 120, "endMs": 1080},
    {"id": "s1.2", "audio": "step-1.wav", "startMs": 1410, "endMs": 3020},
    {"id": "s2.1", "audio": "closing.wav"}
  ]
}
```

- `audio` names a recording in any format ffmpeg decodes, such as WAV, MP3, Ogg or M4A. Relative
  paths resolve beside the result JSON.
  For a sentence in its own file, omit both bounds and Drawcast uses its measured duration.
- For a range, supply both `startMs` (inclusive) and `endMs` (exclusive) in milliseconds from
  the start of the file. Drawcast keeps the audio between consecutive ranges in the same take
  and step. It drops audio outside the selected span. Separate clips in a step get a 280 ms gap.
  Drawcast schedules each step independently, including the script's animations and pauses.
- Optionally include `tokenStartsMs` on an entry, e.g. `[120, 410, 680]` for three exported tokens.
  These timestamps use the same file clock, fall inside the sentence, and follow token order.
  Without them, phrase cues use estimated token starts within the measured sentence.

Run `drawcast render talk.drawcast.json --narration result.json` for the MP4, or add the same
option to `snapshot` for a timed preview. Imported audio plays at its recorded speed. The
fingerprint lets you reuse recordings after visual edits and catches changes to the narration
text or its step grouping.

## Live

A live stream reports on your own work while you do it. You keep one whiteboard for the task and
add a step at each milestone. Someone watching the live page sees each step drawn and captioned
as it arrives, and anyone who opens the page later sees the board as it stands.

### Start a stream

A stream is a `.jsonl` file, such as `status.drawcast.jsonl`. Start it with a header, then start
the player in the background and give the user the address it prints:

```sh
drawcast live push status.drawcast.jsonl '{"drawcast": 1, "title": "Fixing the login timeout"}'
drawcast live play status.drawcast.jsonl
```

The header takes the script properties `title`, `canvas` and `captions`. It is optional and
can only be the first line. `live play` serves the page on `http://127.0.0.1:4747/` (another
port with `--port`) until it is stopped. It can start before the first step, and it follows
the file as it grows.

### Push a step at each milestone

Every other line of the stream is a step, written exactly like a step of a script:

```sh
drawcast live push status.drawcast.jsonl '{"say": "Found the cause: the session store reads seconds as milliseconds.", "do": [{"at": "session store", "add": {"id": "store", "type": "rectangle", "x": 520, "y": 300, "width": 280, "height": 90, "label": "Session store", "color": "blue"}}]}'
```

`live push` also reads a step from a file, or from standard input when none is given, which avoids
quoting in the shell. A list, or one step to a line, pushes several. Push checks each step against
everything already on the board, the way `check` does. When the step has an error, push prints it
and writes nothing, so the player never gets a step it cannot play. Use push rather than writing to
the file yourself. Element ids stay unique for the whole stream.

The player starts a step when it arrives and plays it for as long as its narration takes. If steps
arrive faster than they play, they queue. To start over, delete the file. A player that is
running then starts again from the next step pushed.

### A status board

Keep one board for the whole task, and change it instead of adding to it:

- Open with the plan: a column of the tasks as gray boxes on the left. `update` a task to `blue`
  when you start it, `green` when it is done and `red` when it is blocked.
- Use the right side for what you are working on now: the failing test, the module, the finding.
  `remove` it when you move on, so the board never fills up.
- Push when something changes that the viewer cares about: a task starts or ends, you find a
  cause, tests pass, or you need a decision. Do not push for every command you run.
- Say one or two sentences: what you did, what you found and what comes next. Tie each to a change
  on the board with `at`, and `point` at what needs the viewer's attention.
- End on the outcome: everything green, and what the viewer should do now.

`examples/status.drawcast.jsonl` is a bug fix reported this way.

### Voice

A step is captioned and silent unless it names a recording of its `say` in `audio`, a file beside
the stream in any format ffmpeg reads:

```json
{"say": "All tests pass, and the pull request is open.", "audio": "step-5.mp3", "do": []}
```

Record the step's whole `say` in one file with the user's text-to-speech tool, then push the step.
The player times the step to the recording and plays it once the viewer turns sound on.

### After the session

`check`, `snapshot` and `render` take a stream like a script, so the session becomes a video. In
the video the steps play one after another, without the waits between them. When every spoken step
has `audio`, `render` uses those recordings. Otherwise run `narration export` and record the
sentences as for any script.

## A longer example

```json
{
  "drawcast": 1,
  "title": "Why a cache helps",
  "steps": [
    {
      "say": "Every time the app needs a user, it goes to the database and asks. And the database is slow.",
      "do": [
        { "at": "app", "add": { "id": "app", "type": "rectangle", "x": 120, "y": 260, "width": 200, "height": 100, "label": "App", "color": "blue" } },
        { "at": "database", "add": { "id": "db", "type": "rectangle", "x": 940, "y": 260, "width": 220, "height": 100, "label": "Database", "color": "gray" } },
        { "at": "asks", "add": { "id": "query", "type": "arrow", "from": "app", "to": "db", "label": "80 ms" } },
        { "at": "slow", "send": "query" }
      ]
    },
    {
      "say": "So we put a cache in between. It remembers the answers it has already seen.",
      "do": [
        { "at": "cache", "remove": "query" },
        { "add": { "id": "cache", "type": "ellipse", "x": 530, "y": 250, "width": 200, "height": 120, "label": "Cache", "color": "yellow" } },
        { "at": "remembers", "add": [
          { "id": "ask", "type": "arrow", "from": "app", "to": "cache", "label": "1 ms" },
          { "id": "miss", "type": "arrow", "from": "cache", "to": "db", "strokeStyle": "dashed", "label": "only on a miss" }
        ] },
        { "send": { "along": "ask", "color": "green" } }
      ],
      "pause": 0.5
    },
    {
      "say": "Most requests never reach the database at all.",
      "do": [
        { "at": "never", "update": { "id": ["db", "miss"], "opacity": 35 } },
        { "at": "database", "camera": { "fit": ["app", "cache"], "padding": 120 } }
      ]
    }
  ]
}
```
