# Pull requests

Include a new changeset in every PR, including documentation, maintenance, and release PRs.
Run `npm run changeset` for a published change, choose the appropriate semantic version bump
for `drawcast`, and describe the change for users. For work with no release impact, run
`npm run changeset -- --empty`. Commit the generated file under `.changeset/`.

Follow the release instructions in `CONTRIBUTING.md` when consuming pending changesets.

# Narration for promo videos

`promo/make-it-draw.en.mp4` uses ElevenLabs voice Liam (`TX3LPaxmHKxFdv7VOQHJ`) with model
`eleven_multilingual_v2`, stability 0.45, similarity 0.8, style 0.35, speed 1.05, MP3 44.1 kHz
converted to mono WAV. Run `python3 promo/elevenlabs-tts.py request.json result.json` after
`drawcast narration export`. It records one take per step and passes character timestamps as
`startMs`, `endMs` and `tokenStartsMs`. The key comes from `ELEVENLABS_API_KEY`.
