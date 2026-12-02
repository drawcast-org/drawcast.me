# drawcast

## 2.1.0

### Minor Changes

- 79f1c9f: The whiteboard in a chat can read its narration aloud. A sound button on the player turns on the browser's own speech synthesis, which says each sentence as it starts, in a voice for the script's language. The picture waits at the end of a sentence until the voice has finished it.
- 70bd876: drawcast.me serves an MCP server at `https://drawcast.me/mcp`. Added as a connector in ChatGPT or Claude, its `show_drawcast` tool checks a script and plays it in the chat as an animated whiteboard, drawn in the viewer's browser by a new player entry (`dist/player/live.js`). Each step's `say` shows as captions, timed by estimate.

### Patch Changes

- e8bb004: Publish the connector privacy policy, keep formula processing within each MCP request, and use on-device voices for chat narration. Add display titles to MCP tool annotations.
- 48c0110: The whiteboard plays in Claude again when it connects with the 2026-07-28 MCP revision. The drawcast.me MCP server now runs on the official MCP SDK, which gives every list and page the freshness hints (`ttlMs` and `cacheScope`) that Claude requires.

## 2.0.0

### Major Changes

- 4b960ce: Drawcast now does only its own job, so the tools it kept on the side are gone:

  - `drawcast inspect` and the step index appended to every MP4 are removed. Instead, `render` reads its MP4 back and stops with an error if the frames, timing, size or audio differ from what was drawn; a browser-encoded file that fails is encoded again with ffmpeg. Review a video's content with `drawcast snapshot <script> --narration result.json --sheet`, or `--at <seconds>`.
  - `drawcast setup`, the headless Chrome download and `DRAWCAST_HOME` are removed. Rendering uses an installed Chrome, Chromium or Edge, or the browser in `DRAWCAST_BROWSER`. Without one, the error explains how to download one with `npx @puppeteer/browsers`.
  - ffmpeg comes only from the bundled `ffmpeg-static` package or `DRAWCAST_FFMPEG`. An ffmpeg on `PATH` is no longer used.

### Minor Changes

- 4b960ce: Narration recordings can be in any audio format ffmpeg decodes, such as MP3, Ogg or M4A, not only WAV.
- bdf643b: `drawcast guide` now opens with a short practice for explaining well: decide who watches, what they should do afterwards and how long they have; open on the answer; choose one picture for the question; draw each thing as it is said; signal one thing at a time; and end on the whole picture. The new `drawcast guide practice` topic applies it to Drawcast's features and to each kind of video, from a one-minute concept or an algorithm to a pull request walkthrough for reviewers, with a worked code-change script. It replaces the "Making it vivid" section of the full reference.

### Patch Changes

- 9eeb76a: Use the same published CLI version for the whole video on drawcast.me requests.
- fe56dab: Fix MP4s with a wildly wrong video duration (about 100 s per frame at 30 fps) when the browser's H.264 frames are muxed by FFmpeg 8, such as a system ffmpeg used in place of the bundled one.
- 4b960ce: The guide no longer recommends a text-to-speech engine or asks agents to keep notes about it. It asks the user which tool to use and describes the file contract.
- 76ceffc: Leave updates to npm and skills.sh. The skill and the drawcast.me instructions no longer ask agents to update a global install or installed copies of the skill, and the skill starts the CLI guide directly instead of reading the website first.
- 889a26c: Recognize drawcast.me in agent prompts and link directly to the live instructions.

## 1.0.0

### Major Changes

- f5e82f3: Move voice generation out of Drawcast. Use `drawcast narration export` and your preferred TTS tool to produce WAVs and a result JSON, then pass `--narration` to render or snapshot. Remove built-in voices, MiniMax key management, speech models, and the voice, speed, and TTS command options.

## 0.7.0

### Minor Changes

- e79773b: Remove Edge TTS and narrate locally by default. Remove the edge: voice from older scripts to use the built-in English or Mandarin voice.
