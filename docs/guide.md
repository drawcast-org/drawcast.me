# Drawcast quick start

`read_drawcast_guide` with no topics returns `mcp.md` followed by this page from **Practice.** on.

**Practice.** First decide the one picture that shows *why*: the thing cut open, the two cases side by side, the crowd
seen from above. Give it half the video. Build it part by part, then make it run, and change one thing so the viewer
sees the effect. The hook comes before it and the consequence after it. Then:

- **Show it happen, where it happens.** Water rises inside the hull; hot molecules knock on the wall; the share each
  person feels shrinks as people arrive. If a sentence says something fills, splits, spreads or fits, the picture does
  exactly that on that word. A caption whose picture does not show it is the commonest failure.
- **Draw the mechanism from parts.** Use shapes, filled outlines, `copies` and `svg`, joined up and in the right place.
  Ready-made pictures are for props and people. Never let one stand for an idea, and never end on a row of them.
- **Put somebody in it.** A person with a name, a want and a face that changes gives the viewer someone to follow.
- **A place, not a slide.** Start each scene in one of the places below, with its main subject already there in the
  first action (`"enter": "none"`), 400 to 700 across, and people 300 to 400 tall. Fill both halves of the frame. Stay in
  one place while the story does; use two to four in a video.
- **Change what you drew.** The thing itself tilts, splits, fills, empties, opens or falls as the words say it. Use one
  thing at two moments rather than two drawings of it. Stories and processes move from left to right.
- **Something always moves**: a `motion`, a `flow`, or the subject itself. No step only adds words.
- **Few words.** Give each scene a `title` of two to five words. Other words are names beside the parts they name, and
  numbers. They are kept readable for you, in front of the picture and clear of each other.
- **Say it simply.** 7 to 9 steps and 110 to 130 words (in Chinese, about 180 characters) for 45 seconds, spoken to one person, in sentences under 12 words
  so that each fits one caption. Name a thing as it appears. End on the subject, changed, with the one thing to remember.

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
    {"scene": "meadow", "title": "No air, no escape", "say": "The heat stays in. So blow on it, even at lunchtime!", "do": [
      {"enter": "none", "add": [
        {"id": "flask", "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 170'><path d='M12 48q0-18 18-20h20q18 2 18 20v108a10 10 0 0 1-10 10H22a10 10 0 0 1-10-10z' fill='#2f9e44' stroke='#1b5e2b' stroke-width='4'/><path d='M22 52q0-12 12-14h12q12 2 12 14v96a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6z' fill='#fff'/><path d='M27 66h26v80a4 4 0 0 1-4 4H31a4 4 0 0 1-4-4z' fill='#5c2e12' stroke='#e8590c' stroke-width='3'/></svg>", "x": 660, "y": 170, "width": 212},
        {"id": "leo", "person": "happy", "color": "blue", "x": 240, "y": 190, "height": 450, "motion": "sway"},
        {"id": "hot", "text": "76°", "x": 1040, "y": 260, "fontSize": 110, "color": "red"}
      ]},
      {"at": "stays", "pulse": "flask"},
      {"at": "blow", "update": {"id": "leo", "person": "surprised", "pose": "cheer"}},
      {"burst": "hot"}
    ], "pause": 1}
  ]
}
```

Ask for a topic only when the video needs it: `plots` (function curves, axes), `math` (LaTeX, derivations), `pie`,
`timeline`, `structures` (worked diagram patterns), `elements`, `actions`, `script`, `layout`, `practice`, `voice`.
