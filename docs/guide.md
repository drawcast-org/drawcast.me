# Drawcast quick start

`read_drawcast_guide` with no topics returns `mcp.md` followed by this page from **Practice.** on.

**Practice.** First decide what to explain. Take the answer everyone gives in one line, and ask what it leaves out for the
person who asked: how does that part work, why this way and not the obvious one, how much, and where does it stop
working? Keep asking until nothing happens "somehow". Those answers are the video. "The vacuum keeps the heat in" is only
the first answer about a thermos; why nothing crosses a vacuum, what does cross it, and why the coffee cools anyway are
the rest. Check any fact or number you are not sure of.

Then decide the pictures that show *why*: the thing cut open, the two cases side by side, the crowd seen from above. Give
them most of the video. Build each part by part, then make it run, and change one thing so the viewer sees the effect.
The hook comes before them, in one step, and the consequence after them. Then:

- **Let the question set the length.** How or why something works, which is what most people ask, takes about two minutes:
  14 to 18 steps, 280 to 330 words (in Chinese, 430 to 500 characters). Asked for depth or detail, take three to five
  minutes. Only a single fact, or a user who wants it short, gets 45 seconds. Longer means more is answered, never the
  same thing said again: cut a sentence that repeats, or that would fit a video about something else.
- **Follow one real case all the way through**, with its numbers, and let each scene answer the question the last one
  leaves open. Include what surprises people, and what it costs or where it fails.
- **Show it happen, where it happens.** Water rises inside the hull; hot molecules knock on the wall; the share each
  person feels shrinks as people arrive. If a sentence says something fills, splits, spreads or fits, the picture does
  exactly that on that word. A caption whose picture does not show it is the commonest failure.
- **Draw the mechanism from parts.** Use shapes, filled outlines, `copies` and `svg`, joined up and in the right place.
  Ready-made pictures are for props and people. Never let one stand for an idea, and never end on a row of them.
- **Put somebody in it.** A person with a name, a want and a face that changes gives the viewer someone to follow.
- **A place, not a slide.** Start each scene in one of the places below, with its main subject already there in the
  first action (`"enter": "none"`), 400 to 700 across, and people 300 to 400 tall. Fill both halves of the frame. Stay in
  one place while the story does, and start a new scene for a new question.
- **Change what you drew.** The thing itself tilts, splits, fills, empties, opens or falls as the words say it. Use one
  thing at two moments rather than two drawings of it. Stories and processes move from left to right.
- **Something always moves**: a `motion`, a `flow`, or the subject itself. No step only adds words.
- **Few words.** Give each scene a `title` of two to five words. Other words are names beside the parts they name, and
  numbers. They are kept readable for you, in front of the picture and clear of each other.
- **Say it simply.** Simple words, not simple ideas: speak to one person, in sentences under 12 words so that each fits one
  caption. Name a thing as it appears, by its real name. End on the subject, changed, with the one thing to remember.

**Canvas.** 1280 by 720, all of it visible; the captions have their own strip below. `x`, `y` is the top left corner of
a shape or picture. For `text`, `x` is the middle and `y` the top. Things added later are in front. A `title` takes
the middle of the top 90.

**Steps.** `{"scene": "night", "title": "1. The crash", "say": "...", "do": [actions]}`. A `scene` clears the board, so each
one starts empty at the same coordinates. Leave `scene` out to go on with the same picture; a new `title` replaces the
one there.

Places, drawn for you behind everything, with the y where things stand: `meadow` (600), `sunset` hills (600), `night`
hills (600), `city` at dusk (630), `room` (600), `sea` (the water starts at 430), `underwater`, `underground` (soil below
270), `body` (inside a body), `space`, `grid` (dark, for technology) and `paper` (light, for maths). `meadow`, `sunset` and `sea` have their own sun and clouds,
`night` its moon and stars. To draw your own, use
a plain `sky`, `mint`, `blush`, `cream`, `white`, or dark `ocean`, `forest`, `ember`, `slate`, or `["#top", "#bottom"]`.

**Things to add.** Each needs an `id`.

| Thing | Example |
| --- | --- |
| Shape: `rectangle`, `ellipse`, `diamond` | `{"id": "sea", "type": "rectangle", "x": -20, "y": 430, "width": 1320, "height": 310, "color": "#1864ab"}` |
| Line, or a filled outline with `closed` | `{"id": "hill", "points": [[0, 720], [300, 400], [700, 720]], "closed": true, "rounded": true, "color": "green"}` |
| A ready-made picture | `{"id": "db", "pic": "database", "color": "teal", "x": 900, "y": 240, "width": 200, "label": "Orders"}` |
| A person | `{"id": "mia", "person": "worried", "color": "yellow", "x": 90, "y": 300, "height": 380, "label": "Mia"}` |
| Your own picture, for an object with several parts | `{"id": "ship", "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 60'>...</svg>", "x": 300, "y": 150, "width": 600}` |
| An emoji, for animals and food | `{"id": "hare", "emoji": "🐇", "x": 80, "y": 400, "width": 200}` |
| Arrow between things or points | `{"id": "road", "from": "app", "to": [900, 300], "label": "200 ms"}` |
| Words | `{"id": "t", "text": "11:40 pm", "x": 640, "y": 40, "fontSize": 56}` |

Pictures: cloud, sun, moon, star, tree, pine, leaf, flower, mountain, house, building, shop, factory, bank, car, plane,
ship, boat, rocket, laptop, phone, server, database, document, envelope, key, lock, open lock, gear, clock, coin, money,
bulb, heart, brain, eye, book, cup, box, magnifier, shield, flag, trophy, drop, flame, bolt, bell, globe, battery, magnet,
germ, cell, antibody, molecule. Plane, ship and car face right, and emoji animals
face left; `"flip": true` turns any picture round. A person is `happy`, `sad`, `worried`, `surprised`, `angry`,
`asleep`, `thinking` or `calm`, with a `"pose"` of `stand`, `wave`, `cheer` or `point`; the same id keeps its looks.

Any of them takes `color` (`red`, `orange`, `yellow`, `green`, `teal`, `blue`, `violet`, `pink`, `gray`, `black`, or hex),
`strokeColor`, `backgroundColor`, `strokeWidth`, `opacity` from 0 to 100, `angle` in radians, and:

- `"motion"`: keeps it moving: `float`, `sway`, `spin`, `shake` (heat, fear), `beat` (a heart, an alarm), `wander`
  (molecules, insects), `blink`.
- `"copies": 24, "within": [x, y, width, height]`: a scattered crowd, or `[8, 3]` for even rows. The id then means all.
- `"enter"`: `draw`, `pop`, `fade`, or `none` for scenery that is there from the start.

**Actions.** One verb each, in spoken order. `"at"` is a word copied from `say`: the action starts as it is said. Without
it, the action follows the last one. `"duration"` is in seconds.

- `{"at": "sinks", "duration": 3, "update": {"id": "ship", "dy": 300, "angle": 0.5}}` changes anything: `x`, `y`, `dx`,
  `dy`, `width`, `height`, `angle`, `opacity`, `color`, `text`, `label`, `pic`, `person`, `pose`, `motion`, or `"along": "road"` to travel
  a path. A list of changes happens at once. A number in a `text` counts up to its new value. To fill a tank, start it
  2 high at the bottom, then `update` its `y` and `height` together.
- `{"flow": {"along": "pipe", "color": "blue"}}` keeps a stream running along a line or arrow, or along
  `[[x, y], ...]`. Also `emoji`, `count`, `speed`, `size`. `"count": 0` stops it.
- `{"at": "hits", "burst": "ship"}` throws sparks: an impact, an arrival.
- `{"camera": {"fit": ["bow"]}}` moves in close; `{"camera": "reset"}` goes back.
- `pulse` and `point` draw the eye to an id, `send` runs one dot along a line, and `remove` takes ids away.

This one is a small question, so it takes about a minute. See how it goes on after the first answer.

```json
{
  "drawcast": 1,
  "title": "How a thermos keeps coffee hot",
  "steps": [
    {"scene": "room", "title": "Same coffee, two cups", "say": "Leo pours two coffees at breakfast. By lunch, only one is still hot. Why?", "do": [
      {"enter": "none", "add": [
        {"id": "leo", "person": "happy", "color": "blue", "x": 60, "y": 210, "height": 430, "motion": "sway"},
        {"id": "table", "type": "rectangle", "x": 340, "y": 500, "width": 860, "height": 50, "color": "#8d5524"},
        {"id": "mug", "pic": "cup", "x": 370, "y": 280, "width": 266},
        {"id": "flask", "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 170'><rect x='22' y='4' width='36' height='26' rx='5' fill='#495057'/><path d='M12 48q0-18 18-20h20q18 2 18 20v108a10 10 0 0 1-10 10H22a10 10 0 0 1-10-10z' fill='#2f9e44' stroke='#1b5e2b' stroke-width='4'/></svg>", "x": 760, "y": 110, "width": 184},
        {"id": "a", "text": "85°", "x": 490, "y": 160, "fontSize": 84, "color": "red"},
        {"id": "b", "text": "85°", "x": 1050, "y": 360, "fontSize": 84, "color": "red"}
      ]},
      {"at": "lunch", "duration": 2, "update": [{"id": "a", "text": "22°", "color": "blue"}, {"id": "b", "text": "76°"}]},
      {"at": "Why", "update": {"id": "leo", "person": "thinking"}}
    ]},
    {"scene": "slate", "title": "Inside the mug", "say": "Cut the mug open. In hot coffee, every molecule shakes like mad.", "do": [
      {"enter": "none", "add": [
        {"id": "coffee", "type": "rectangle", "x": -20, "y": -20, "width": 600, "height": 760, "color": "#4a2511"},
        {"id": "wall", "type": "rectangle", "x": 580, "y": -20, "width": 120, "height": 760, "color": "#868e96"}
      ]},
      {"at": "molecule", "add": {"id": "hot", "type": "ellipse", "copies": 32, "within": [10, 100, 550, 610], "width": 40, "color": "#ff6b6b", "motion": "shake"}},
      {"add": [{"id": "n1", "text": "Coffee", "x": 290, "y": 640}, {"id": "n2", "text": "Mug", "x": 640, "y": 640}]}
    ]},
    {"say": "They knock on the wall, and the wall starts shaking too.", "do": [
      {"at": "knock", "burst": [580, 330]},
      {"at": "wall starts", "duration": 1.5, "update": {"id": "wall", "color": "#e8590c", "motion": "shake"}}
    ]},
    {"say": "The wall knocks on the air outside, and the heat wanders off.", "do": [
      {"at": "air", "add": {"id": "air", "type": "ellipse", "copies": 18, "within": [740, 40, 520, 640], "width": 28, "color": "blue", "motion": "wander"}},
      {"at": "heat", "flow": {"along": [[700, 200], [1300, 160]], "color": "red", "size": 20}},
      {"flow": {"along": [[700, 480], [1300, 520]], "color": "red", "size": 20}},
      {"duration": 1.5, "update": {"id": "air", "color": "red"}}
    ]},
    {"scene": "slate", "title": "Inside the thermos", "say": "A thermos has two walls. Between them there is nothing, not even air.", "do": [
      {"enter": "none", "add": [
        {"id": "coffee", "type": "rectangle", "x": -20, "y": -20, "width": 480, "height": 760, "color": "#4a2511"},
        {"id": "hot", "type": "ellipse", "copies": 26, "within": [10, 20, 430, 680], "width": 40, "color": "#ff6b6b", "motion": "shake"},
        {"id": "inner", "type": "rectangle", "x": 460, "y": -20, "width": 60, "height": 760, "color": "#868e96"},
        {"id": "outer", "type": "rectangle", "x": 860, "y": -20, "width": 60, "height": 760, "color": "#868e96"},
        {"id": "air", "type": "ellipse", "copies": 12, "within": [950, 40, 310, 640], "width": 28, "color": "blue", "motion": "wander"}
      ]},
      {"at": "two walls", "pulse": ["inner", "outer"]},
      {"at": "nothing", "add": {"id": "gap", "text": "nothing", "x": 690, "y": 320, "fontSize": 64}}
    ]},
    {"say": "The inner wall shakes, but there is nobody left to knock on.", "do": [
      {"at": "inner", "duration": 1, "update": {"id": "inner", "color": "#e8590c", "motion": "shake"}},
      {"at": "nobody", "burst": {"from": [520, 330], "color": "orange"}},
      {"duration": 0.8, "update": {"id": "gap", "text": "stop!", "color": "yellow"}}
    ]},
    {"say": "But heat has a second way out. Hot things glow, in a light we cannot see.", "do": [
      {"at": "glow", "flow": {"along": [[520, 180], [860, 180]], "color": "red", "size": 22}},
      {"flow": {"along": [[520, 540], [860, 540]], "color": "red", "size": 22}},
      {"at": "light", "update": {"id": "gap", "text": "infrared", "color": "red"}}
    ]},
    {"say": "So both walls are silvered. The glow hits a mirror, and goes back in.", "do": [
      {"at": "silvered", "duration": 1, "update": [{"id": "inner", "color": "#f1f3f5"}, {"id": "outer", "color": "#f1f3f5"}]},
      {"at": "mirror", "burst": [860, 180]},
      {"burst": [860, 540]},
      {"at": "back", "flow": {"along": [[860, 240], [520, 240]], "color": "orange", "size": 22}},
      {"flow": {"along": [[860, 600], [520, 600]], "color": "orange", "size": 22}}
    ]},
    {"scene": "slate", "title": "The weak spot", "say": "Then why did it drop from 85 to 76? Look at the top.", "do": [
      {"enter": "none", "add": [
        {"id": "body", "points": [[380, 720], [380, 330], [500, 250], [780, 250], [900, 330], [900, 720]], "closed": true, "color": "#f1f3f5"},
        {"id": "gap", "points": [[410, 720], [410, 345], [520, 275], [760, 275], [870, 345], [870, 720]], "closed": true, "color": "#343a40"},
        {"id": "inner", "points": [[460, 720], [460, 370], [535, 275], [745, 275], [820, 370], [820, 720]], "closed": true, "color": "#f1f3f5"},
        {"id": "coffee", "type": "rectangle", "x": 490, "y": 400, "width": 300, "height": 340, "color": "#4a2511"},
        {"id": "lid", "type": "rectangle", "x": 520, "y": 150, "width": 240, "height": 125, "color": "#495057"},
        {"id": "n", "text": "Lid", "x": 860, "y": 180, "fontSize": 40},
        {"id": "hot", "text": "85°", "x": 640, "y": 500, "fontSize": 84, "color": "red"}
      ]},
      {"at": "drop", "duration": 1.5, "update": {"id": "hot", "text": "76°"}},
      {"at": "top", "pulse": "lid"}
    ]},
    {"say": "Here the two walls meet, and there is no gap. Heat climbs the steel and leaves by the lid.", "do": [
      {"at": "meet", "point": [505, 265]},
      {"at": "climbs", "flow": {"along": [[475, 640], [475, 380], [525, 270], [525, 140], [440, 60]], "color": "red", "size": 18}},
      {"flow": {"along": [[805, 640], [805, 380], [755, 270], [755, 140], [840, 60]], "color": "red", "size": 18}},
      {"at": "lid", "duration": 1, "update": {"id": "lid", "color": "#e8590c"}}
    ]},
    {"scene": "meadow", "title": "The long way out", "say": "A thermos cannot stop heat. It leaves it one narrow door. So keep the lid on, Leo!", "do": [
      {"enter": "none", "add": [
        {"id": "flask", "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 170'><path d='M12 48q0-18 18-20h20q18 2 18 20v108a10 10 0 0 1-10 10H22a10 10 0 0 1-10-10z' fill='#2f9e44' stroke='#1b5e2b' stroke-width='4'/><path d='M22 52q0-12 12-14h12q12 2 12 14v96a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6z' fill='#fff'/><path d='M27 66h26v80a4 4 0 0 1-4 4H31a4 4 0 0 1-4-4z' fill='#5c2e12' stroke='#e8590c' stroke-width='3'/></svg>", "x": 660, "y": 170, "width": 212},
        {"id": "leo", "person": "happy", "color": "blue", "x": 240, "y": 190, "height": 450, "motion": "sway"},
        {"id": "hot", "text": "76°", "x": 1040, "y": 260, "fontSize": 110, "color": "red"}
      ]},
      {"at": "door", "flow": {"along": [[766, 215], [766, 60]], "color": "red", "count": 3}},
      {"at": "lid", "add": {"id": "cap", "type": "rectangle", "x": 718, "y": 172, "width": 96, "height": 70, "color": "#495057"}},
      {"at": "Leo", "update": {"id": "leo", "person": "surprised", "pose": "cheer"}}
    ], "pause": 1}
  ]
}
```

Ask for a topic only when the video needs it: `plots` (function curves, axes), `math` (LaTeX, derivations), `pie`,
`timeline`, `structures` (worked diagram patterns), `elements`, `actions`, `script`, `layout`, `practice`, `voice`.
