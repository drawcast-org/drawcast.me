# Page trial 1 · a low-level pull request walkthrough

The first interactive page was tested against the hardest case for a whiteboard video: explaining a
one-flag fix to a reviewer who needs the exact flags, tick arithmetic, cited lines and the evidence.
The subject is [PR #46](https://github.com/gaojude/drawcast/pull/46), which fixed
[issue #45](https://github.com/gaojude/drawcast/issues/45): FFmpeg 8 muxed every frame 100 s apart.

[Open the page](mux-clock.html) (download it and open it in a browser) · [Script](mux-clock.drawcast.json)

The narration was recorded with local Kokoro (`af_heart`, ONNX, 1.0 speed). The page was written with
`drawcast render mux-clock.drawcast.json --narration result.json -o mux-clock.html`.

| | Page | MP4 of the same script |
| --- | --: | --: |
| Written in | 2.8 s | 24.7 s |
| File | 2.9 MB | 7.2 MB |
| Narration | 113.1 s, AAC 64 kb/s mono (1.2 MB as base64) | 113.1 s, AAC 160 kb/s |
| Player and fonts | 1.5 MB, of which fonts are the slices the text uses | n/a |

## What the reader can do that the video cannot

The trial drove the page in Chromium from `file://`, at 1440 × 900, 390 × 844 and in dark mode.

- Read the exact `ffprobe` output, the cited lines 94 to 97 of `src/render/encode.ts` at `fe56dab`,
  the diff, and the verification table, each beside the step that explains it. Every citation links
  to the line on GitHub.
- Click "input stream's clock" in step 6. The narration plays from 0.35 s before that phrase, and the
  demuxer box on the board is outlined while the pointer is on the phrase.
- Point at the demuxer box. A card shows its exact argument list, links to
  `src/render/encode.ts:102 @ 509a726`, and names the step that introduces it and the steps that
  change it. The three phrases that refer to it are marked in the text.
- Open `mux-clock.html#step-8`: the page opens on the verification scene, after the camera move.
- Zoom the board 8× on `time_base 1/90000`; it is redrawn, not scaled.
- Scroll with the narration stopped: each step draws its changes in about two seconds, without the
  pauses between phrases.

Playback held 60 frames a second in headless Chromium while the narration played.

## What broke, and what changed

| Found | Change |
| --- | --- |
| The board scrolled away on wide screens: a later `position: relative` beat `position: sticky`. | The sticky rule is scoped so it wins, and the title moved into the text column so the board is at the top of the first screen. |
| Long code lines widened every step to 1334 px, under the board, and the phone page scrolled 944 px sideways. | Steps are allowed to shrink (`min-width: 0`), so code scrolls inside its block. |
| Code blocks were double spaced. | Lines are blocks, without newlines between them. |
| Excalidraw logged 153 font errors. The player's local "Segoe UI Emoji" face fails where that font is missing, and then every font load for text with ✓ or ✗ failed. This happened unseen in MP4 renders too. | A face that fails to load is removed. |
| Space did nothing while a narration link had focus. | Space plays and pauses everywhere except on buttons. |
| The 31rem text column cut most code lines. | The column grows to 44rem or 40% of the window. |
| A claim in the first draft was wrong: at 29.97 fps the durations do not alternate between 3003 and 3004. | Computed instead: 3003 ticks, with one 3004 every 333 frames. |

## Where the format still strains

- **Phones.** At 390 px the board is 0.28 of its size, so 20-unit labels are about 6 px. Pinch and
  double-tap zoom work, but a reader has to know to use them. A dense board needs camera moves
  written into the script, or the reader zooms.
- **The voice cannot carry low-level detail.** "0xac", "-r 30" and "1/90000" are unpleasant to hear,
  so the narration rounds them into words and the detail holds the exact text. An author has to
  split the content deliberately; the `page` guide topic says how.
- **Details are per step, not per moment.** A table can say which step it belongs to, but not which
  sentence. Phrases link to moments; detail paragraphs do not.
- **Size.** The live player and its fonts are 1.5 MB before any narration, so a 20-second page is
  still about 2 MB. Each further narrated minute adds about 0.6 MB.
- **What was not run.** FFmpeg 8 was not available here, so its rows in the page come from the PR. The
  6.1.1 and 7.0.2 rows were measured: the issue's reproduction, and the PR's new test with
  `DRAWCAST_FFMPEG` set to each build.
