# The player's own voices

They run in the viewer's browser: `src/player/speech.ts` decides who speaks, and `src/player/speech-worker.ts` runs them.

- **`mili/`, Chinese:** [mili-tts](https://github.com/kevinzhow/mili-tts) by Kevin Zhou, Apache License 2.0, with its voice `suqing`.
  `mili.wasm` and `mili.js` are its program, `suqing.gguf` the voice, `yomi.gguf` the model that picks the readings of
  characters with several, and `words.json` the English words it has a reading for. Made by `node scripts/build-voice.mjs`.
- **`darian/`, English:** [Darian](https://github.com/AustinAWay/Darian-Voice) by Austin Way, MIT, with its voice `clear`. `darian.wasm`,
  `engine.mjs` and `language.mjs` are its program, `clear.bin` the voice, `english.lex` the pronunciations (CMUdict, see
  `CMUDICT-LICENSE`), and `clear.json` how to read the two. Made by `uv run scripts/build-voice-english.py`.

Apart from the two `.d.mts` files, nothing here is written by hand. Both scripts name the commit they take, and are needed
only for a newer version. `scripts/build.mjs` copies the files to the player.
