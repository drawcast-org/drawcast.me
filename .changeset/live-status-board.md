---
"drawcast": minor
---

Live streams: an agent can report on its work while it does it, on a whiteboard someone watches live. A stream is a script written one step to a line, as JSON Lines (`status.drawcast.jsonl`). `drawcast live push` adds a step after checking it against everything already on the board, and writes nothing when the step has an error. `drawcast live play` serves a page, by default on `http://127.0.0.1:4747/`, that draws each step as it arrives, with captions, and plays the step's recording when it names one in `audio`. A page opened partway through shows the board as it stands. `check`, `snapshot` and `render` take a stream like a script, and `render` uses its recordings, so a session becomes an MP4 afterwards. `drawcast guide live` explains the workflow and a status-board layout, and `examples/status.drawcast.jsonl` is a bug fix reported this way.
