# Working on drawcast.me

This repository is the Drawcast MCP server and the drawcast.me website. It is not published to npm.

## Build and test

Use Node.js 22.18 or newer to run the TypeScript source tests.

```sh
npm install
npm run build        # the chat player in dist/player
npm run build:site   # also copies the player to site/public/player and bundles the MCP server
npm test
```

`src/mcp` is the MCP server: `server.ts` registers the tools and the player resources, `prepare.ts`
checks a script and readies it for the player, and `site.ts` is the endpoint drawcast.me serves.
`src/player` runs in the browser: `live.ts` is the page inside the chat, and `main.ts` and `compile.ts`
turn a script into frames. `src/format/check.ts` is the checker and `src/math` typesets formulas.
The player tests run in an installed Chrome, Chromium or Edge, or the browser in `DRAWCAST_BROWSER`,
and skip without one.

`read_drawcast_guide` with no topics returns `docs/mcp.md` followed by `docs/guide.md` from
**Practice.** on. `docs/format.md` supplies `full` and the named topics. Give each topic a level-two
heading and use level-three headings for its subsections. The site build bundles these files into the
server, so a change to them ships with the next deployment.

## Deploy drawcast.me

The Vercel project `drawcast.me` is connected to this repository, with `site` as its root
directory and `main` as its production branch. It serves `site/public`, and its build
(`npm run build:site` from the repository root) adds two things from the source:

- `/player/`: the player page, copied from `dist/player`. Chat apps load it in the MCP App.
- `/mcp`: the MCP server for ChatGPT and Claude connectors. `site/api/mcp.js` is a Vercel Function
  that imports the server bundled from `src/mcp` into `site/api/_lib`, with the docs inside it.
  The version it reports to clients is the commit it was built from, such as `2026-12-10-c5545fc`.

The build reads files outside `site`, so the project needs "Include files outside the root directory
in the Build Step", which Vercel enables by default.

- Pushing a branch creates a preview. Vercel adds the link to the pull request. A preview's `/mcp`
  loads the player from that preview. It only works as a connector in ChatGPT or Claude when their
  servers and the chat page can reach the preview without signing in, so Vercel Authentication for
  previews (on by default) has to be off while trying it.
- Merging into `main` deploys to drawcast.me when something in `site`, `src`, `docs`, `scripts` or the
  package files has changed. The `ignoreCommand` in `site/vercel.json` skips later deployments on a
  branch when none of these has changed since that branch's last deployment.

`home.html` is the English page and `zh.html` is the Chinese page, served at `/zh`. Update both
together, along with `sitemap.xml` when a video or address changes. The design rules are in
`site/public/design.md`.

`game.html` is the ranking game, served at `/game`. Its other files are in `site/public/game`.
Video and script file names are random so they don't give the models away, and the model names
are only in `reveal.json`. To change the videos, update the list in `game.js`, `reveal.json`, and
the number and length on the start screen.

At `/`, browsers and search engines get the English page. Requests that prefer Markdown or plain
text, or don't ask for HTML, get `llms.txt`. `/` and `/llms.txt` read that file from GitHub's
`main` branch, so a preview shows the version on `main`, and edits appear after GitHub's cache
refreshes. `vercel dev` ignores this choice by request type, so check it on a preview.

To undo a release, revert its commit on `main`. Rolling back in the Vercel dashboard is faster,
but it stops new production deployments from going live until you undo the rollback.

## How a script plays in the chat

1. **Check.** `show_drawcast` validates the script, with layout estimated from the element sizes. A
   `math` element is typeset here, by MathJax in the server function, into an SVG of glyph outlines:
   that gives the checker its exact size and the LaTeX errors.
2. **Hand over.** The tool result carries the expanded script, the generated images and the typeset
   formulas in `_meta.drawcast`. The tool points at the player resource, a small page that loads
   `live.js` from drawcast.me/player/.
3. **Play.** The page in the chat draws each frame on a canvas with Excalidraw. Each sentence is timed
   by estimate and shown as a caption. With sound on, the browser's speech synthesis reads each
   sentence, and the picture waits at a sentence's end until the voice has finished it. A Chinese or
   English script is instead read by the player's own voices (`voice/`, `src/player/speech.ts`): a worker
   makes the sound of every sentence first, and the steps last as long as their sound, as with recorded
   narration. English words in a Chinese sentence are said by the English voice. The files are 1 MB for
   English and 10 MB for Chinese, fetched after the drawing assets. While the voice loads, the player
   shows the cover and makes the transcript and controls available on estimated timings. Playing or
   seeking then keeps the board silent until the viewer turns on sound. The player maps the current
   sentence to the recorded timing at that point, preserving pause and playback speed.
   Claude's frame allows it: its policy has `'unsafe-eval'`, which WebAssembly needs, and blob workers.
