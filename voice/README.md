# The player's Chinese voice

[mili-tts](https://github.com/kevinzhow/mili-tts) by Kevin Zhou, under the Apache License 2.0 (`LICENSE`, `NOTICE`), with
its voice `suqing`. It runs in the viewer's browser: `src/player/speech.ts` decides when it speaks, and
`src/player/speech-worker.ts` runs it.

| File | What it is |
|---|---|
| `mili.wasm`, `mili.js`, `mili.d.ts` | mili-tts compiled to WebAssembly with SIMD, and its bindings |
| `suqing.gguf` | the voice model, 5.1 MB |
| `yomi.gguf` | the model that picks the readings of characters with several, and the pauses |
| `words.json` | the English words it has a reading for; it spells all others letter by letter |

Nothing here is written by hand. `node scripts/build-voice.mjs` makes all of it from the commit and the checksums named
in that script, and is needed only to take a newer version. `scripts/build.mjs` copies the files to the player.
