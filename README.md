# Drawcast

Ask your coding agent to explain something on a whiteboard. The agent writes a short script and records the narration with your choice of text-to-speech. Drawcast draws the diagram in sync with the recording and exports an MP4, or an interactive page where the reader can play, skim, click any phrase to replay its moment, and read the code and sources behind each step.

![A frame from a Drawcast video](promo/cover.en.png)

## Make your first video

Give a coding agent with shell access a prompt like this:

> Open https://drawcast.me/llms.txt and follow its instructions to make a one-minute whiteboard video explaining DNS.

Already use another TTS model or service? Name it in your prompt. Your agent handles its setup and can reuse the recordings when you change a drawing.

Agents should read the [live instructions](https://drawcast.me/llms.txt) at the start of each
drawcast.me request, including when a CLI or skill is already installed. With Node.js 22.12 or newer, run:

```sh
npx --yes --prefer-online drawcast@latest guide
```

Use the printed version for the rest of the task. The guide covers writing the script, preparing the narration, rendering, and inspecting the MP4. [Drawcast skill](skills/drawcast/SKILL.md)

## How it works

1. The agent writes a script with sentences to narrate and drawing cues tied to phrases. It can preview the layout before recording.
2. Drawcast exports a JSON request. The agent generates the WAVs and writes a result JSON matching each sentence ID to its audio. One WAV per sentence is enough. Longer takes can include timestamps.
3. Drawcast takes the script, result JSON and WAVs, calculates the timeline and writes the video.

```sh
drawcast narration export lesson.drawcast.json -o request.json
# The agent uses your TTS tool to produce result.json and its WAVs.
drawcast render lesson.drawcast.json --narration result.json -o lesson.mp4
```

For a global CLI, run `npm install -g drawcast`. To keep the skill in your agent between sessions, run `npx -y skills add gaojude/drawcast -g -y`. Use `drawcast setup` to find a browser and ffmpeg. It downloads headless Chrome when needed. If ffmpeg is missing, install it or set `DRAWCAST_FFMPEG` to its executable.

For a page, write `-o lesson.html`. It is one self-contained file with the player, the recording and the fonts, and each step can add Markdown `detail` with cited code. [A low-level example: a walkthrough of a pull request](evaluations/page-01/README.md)

Read `drawcast guide` for authoring and `drawcast guide narration` for the TTS handoff. [Example scripts](examples) · [Format reference](docs/format.md) · [Contributing](CONTRIBUTING.md)

Drawcast is MIT licensed. The player uses Excalidraw and MathJax. Encoding uses ffmpeg as a separate program through ffmpeg-static. [License](LICENSE)
