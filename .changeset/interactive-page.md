---
"drawcast": minor
---

Render a script as an interactive page with `drawcast render lesson.drawcast.json --narration result.json -o lesson.html`. The page is one self-contained HTML file: the whiteboard is drawn live beside the steps, the narration plays with the spoken sentence marked, scrolling draws each step in, and clicking a phrase replays its moment. Pointing at anything on the board shows where it is explained, its `note` and its `link`. Steps can add a `title` and Markdown `detail` with cited code (`` ```ts src/file.ts:10-20 ``` ``), and the script a `summary` and a `source` URL for citations. See `drawcast guide page`.

Fix failed font loads, and an error for every frame, when text with ✓, ✗ or other symbols is drawn on a system without Segoe UI Emoji.
