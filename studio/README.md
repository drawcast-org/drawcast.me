# drawcast studio

Turns a question into a narrated Drawcast video with a few targeted Claude API calls, and prints the tokens and dollars each call cost. Plain Node (22.21 or later), no build step, two dependencies.

| Step | How | Model (default) |
| --- | --- | --- |
| Write the script | One call. The Drawcast guide is a cached system prompt. | `claude-opus-5-5`, effort `medium` |
| Check the layout | `drawcast check` | none |
| Fix problems | Up to 2 calls that return small find/replace edits, not the whole script | `claude-sonnet-5-5`, effort `low` |
| Snapshot, narration, render | `drawcast` and ElevenLabs | none |
| Grade (eval only) | One call with the narration and step images | `claude-sonnet-5-5`, effort `low` |

## Setup

```sh
cd studio
npm install
export ANTHROPIC_API_KEY=...        # Claude API key from platform.claude.com
export ELEVENLABS_API_KEY=...       # only for --voice eleven outside the cloud environment
```

In a Claude Code cloud environment, add the key as the environment variable `DRAWCAST_STUDIO_API_KEY` in the environment's settings, then start a new session. Sessions there never see `ANTHROPIC_API_KEY`, and network secrets can't hold a Claude API key. The ElevenLabs key is already injected by the environment's proxy.

## Make a video

```sh
node make.mjs "Why is the sky blue?"                       # English, ElevenLabs voice
node make.mjs "为什么天空是蓝色的？" --lang zh
node make.mjs "Why is the sky blue?" --voice silent        # free draft: estimated timing, no audio
node make.mjs --script runs/x/video.drawcast.json --fixes 0  # re-render a script without Claude
```

Each run writes a folder under `runs/` with the script, step sheets, `video.mp4` and `ledger.json`, and prints a cost table:

```
step    model              input  cache write  cache read  output  sec    cost
author  claude-opus-5-5      ...
fix 1   claude-sonnet-5-5    ...
total   2 calls              ...                                         $0.xxx
ElevenLabs: 2,431 characters, 1,216 credits (0 takes reused from cache)
```

Flags: `--fixes N`, `--look` (show the fixer the step images too), `--author-model`, `--author-effort`, `--fix-model`, `--fix-effort`. ElevenLabs takes are cached in `runs/.tts-cache`, so re-rendering unchanged narration costs nothing.

## Eval

```sh
node eval.mjs                  # evals/kyber-quantum.json, silent render
node eval.mjs --runs 3 --fix-effort medium
```

The case is the Kyber-1024 quantum question. A run passes when:

- `drawcast check` has no errors and at most 2 warnings;
- the judge finds at least 75% of the case's key points and none of its wrong claims;
- the visuals score at least 3 out of 5.

Every run appends a line to `evals/history.jsonl` and prints the history:

```
when              commit    prompts   author                    fix                         video $   out tok  cover  wrong  vis  warn  result
```

The video cost excludes the judge. To bring the cost down, change one thing: a prompt in `prompts/`, a model or effort in `STEPS` in `lib.mjs`, or a flag. Then run the eval, and keep the change only if the cost drops and the run still passes. Run a candidate more than once before trusting it, because single runs vary.
