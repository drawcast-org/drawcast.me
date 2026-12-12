# Drawcast in Antigravity (and Optional Local TTS)

Drawcast ships an official, zero-dependency plugin bundle for **Google Antigravity** under [`integrations/antigravity/`](../integrations/antigravity/). It runs as a local stdio MCP server (`node >= 22.18`) that validates scripts against `https://drawcast.me/mcp`, plays animated whiteboards both inline in chat and in the Antigravity side pane (`aux_pane`), and optionally narrates captions through any standard OpenAI-compatible `/v1/audio/speech` TTS server running on your machine.

The cloud relay in `src/mcp/relay.ts` is completely untouched — its SSRF protections remain intact, and local TTS traffic stays strictly between the local Antigravity plugin process and your configured TTS server.

## Install the plugin

Copy or symlink `integrations/antigravity/` into `~/.gemini/config/plugins/drawcast`:

```bash
# macOS / Linux
mkdir -p "$HOME/.gemini/config/plugins"
ln -s "$(pwd)/integrations/antigravity" "$HOME/.gemini/config/plugins/drawcast"
```

```powershell
# Windows (PowerShell)
New-Item -ItemType Directory -Force "$HOME\.gemini\config\plugins" | Out-Null
Copy-Item -Recurse -Force .\integrations\antigravity "$HOME\.gemini\config\plugins\drawcast"
```

Then refresh MCP servers / plugins in Antigravity. You can open Drawcast in two ways:

1. **From chat**: Ask the assistant to explain a topic with Drawcast (for example, *"Use Drawcast to explain how DNS works"*). The assistant calls `read_drawcast_guide`, writes a v1 script, and calls `show_drawcast`.
2. **From the side pane (`+` button)**: Choose **Drawcast** to open the side pane immediately. Because all `show_drawcast` arguments are optional, opening with `{}` displays an idle welcome screen with a **Play Sample Demo** button instead of failing validation.

## Player controls & shortcuts

The Antigravity MCP App player (`ui://drawcast/player.html`) wraps the official `drawcast.me/player/live.js` rendering engine with navigation and speed controls tuned for narrow side panes as well as wide chat frames:

- **Pitch-preserving playback speed**: Switch between `0.75×`, `1×`, `1.25×`, `1.5×`, and `2×` (`preservesPitch = true` on `<audio>`). You can also pass an initial `speed` argument (`0.25`–`4`) to `show_drawcast`.
- **Interactive transcript & `at`-cue rail**: Browse steps, click any step header, individual sentence, or `at`-keyword action chip to jump straight to that moment on the whiteboard.
- **Auto-follow & manual reading**: The transcript follows the active sentence automatically and unlocks immediately when you scroll with a mouse wheel or touch gesture, offering a **Back to current** button to re-lock.
- **Search filter**: Filter captions and `at` cues live with instant highlight marks.
- **MP4 export**: Click **Open on drawcast.me / Export MP4** to open a self-contained `https://drawcast.me/export#<gzip+base64url>` link and render the video locally in your browser.

| Shortcut | Action |
| --- | --- |
| `Space` / `K` | Play or pause |
| `←` / `→` | Seek back / forward 5 seconds |
| `↑` / `↓` or `J` / `L` | Jump to previous / next step |
| `[` / `]` | Decrease / increase playback speed |
| `M` | Toggle narration audio |
| `T` | Show or hide the transcript rail |
| `/` | Focus transcript search (`Esc` clears) |
| `Shift`+`N` / `Shift`+`P` | Next / previous video in the playlist (not while typing in a field) |

## Interface language (中文 / English)

Every string in the player (welcome view, top bar, controls, transcript rail, playlist panel, errors and tooltips) comes from one dictionary with `en` and `zh-CN` entries in `integrations/antigravity/bin/player-i18n.mjs`. Product names (Drawcast, Antigravity, Breeze TTS, MP4) stay as they are.

- Switch with the **中 / EN** toggle on the welcome view or in the top bar. The page re-renders in place: the script is not reloaded and playback keeps going.
- The first language is chosen in this order: the saved choice, the locale the host passes in the MCP App host context, then the browser language (`zh*` is Chinese, anything else English). `<html lang>` follows it.
- The choice is saved by the plugin in the library's `index.json` through the App-only `drawcast_prefs_set` tool, because `localStorage` may not be available inside the sandboxed app frame. `localStorage` is still tried first as a fast path.
- **Play Sample Demo** plays a Chinese or English sample depending on the current language.

## Local library and playlists

Every `show_drawcast` call that validates and carries a script is saved to a local library, so the side pane is never a dead end: the welcome view lists recent videos, and the **Playlist** panel (top bar or welcome view) works like a YouTube playlist.

- **Where it lives**: `DRAWCAST_LIBRARY_DIR`, or `~/.drawcast/antigravity/` by default. Each video is `videos/<id>.json` (title, times, step count, approximate narration length, speed, narration clips and the script) plus `videos/<id>.payload.json`, the validated payload drawcast.me returned (kept when under 8 MiB, in its own file so listing and exporting never read it). `index.json` holds the metadata, the playlists and the preferences.
- **Safe writes**: files are written to a temporary file and renamed into place; temporary files a crash left behind are removed on the next start. Every change to the index happens under `index.lock` (created exclusively, retried for up to 5 seconds, and broken when older than 15 seconds), so two plugin processes do not lose each other's changes.
- **Damaged index**: a missing index is rebuilt from `videos/`. One that is not valid JSON or has the wrong shape is moved aside as `index.corrupt-<time>.json` and rebuilt, keeping any playlists and preferences it still holds. A file that cannot be read right now (another program has it locked) is retried and then reported without writing anything, and an index written by a newer version of the plugin is refused and left untouched.
- **Ids**: a video's id is the first 16 hex digits of the sha256 of its canonical script JSON, so showing the same script again only updates it. Speed and narration clips are kept when a later call does not pass them. Saving never blocks playback; failures are logged to stderr.
- **Turning it off and limits**: set `DRAWCAST_LIBRARY=off` to stop saving; playback works as usual and the panel says the library is off. The library keeps at most `DRAWCAST_LIBRARY_MAX_VIDEOS` videos (default 500) and `DRAWCAST_LIBRARY_MAX_MB` megabytes (default 500). Above either cap the least recently shown videos are deleted first, but never a video that is in one of your playlists and never the video just shown.
- **Series**: `show_drawcast` takes an optional `playlist` name. The video is added to that playlist, which is created when needed (names are matched case-insensitively).
- **Panel**: choose **All videos** (newest first) or one of your playlists; click a row to play it. **Previous** / **Next**, **Autoplay** (on by default inside your own playlists: when one video ends the next starts) and **Loop**. Each row's **⋯** menu renames, adds to another playlist, moves up or down, removes from the playlist, or deletes from the library after an inline confirmation. The **⋯** next to the playlist name creates, renames, deletes, exports or imports; rename and delete always act on the playlist they were opened for. Below 760 px the transcript and the playlist share the side pane as two tabs; from 760 px the playlist gets its own column next to the player.
- **Replaying**: a saved video with a stored payload plays straight away. One without (imported from a pack) is validated against drawcast.me again through `drawcast_library_replay`, which sends its stored narration clips and keeps its stored speed. Narration clips larger than 2 MiB are not kept (the video is flagged `narrationDropped`); clips that are kept but do not fit in one app message are left out of `drawcast_library_get` (`narrationOmitted: true`) and still used by `drawcast_library_replay`.
- **Packs**: a pack is one JSON file, `{ "drawcastPack": 1, "name": ..., "exportedAt": ..., "videos": [{ "title", "script", ... }] }`, with at most 500 videos and 4 MB, the same limits for export and import. **Export pack** always writes it to `<library>/packs/` and shows that path; it also offers a browser download when the pack fits in one app message, but a sandboxed frame may block downloads, so rely on the saved file. **Import pack** takes a chosen file or pasted JSON. From the panel it must fit in one app message (about 0.86 MB of UTF-8 once encoded); larger packs get a message saying so. It skips videos already in the library and files the rest into the playlist named after the pack, reusing a playlist of that name. The result says how many were imported, already there, invalid or not saved, and whether the playlist was new, reused or full.
- **App-only tools**: `drawcast_library_list` (metadata only, paged), `drawcast_library_get`, `drawcast_library_replay`, `drawcast_library_rename`, `drawcast_library_delete`, `drawcast_playlist_create`, `drawcast_playlist_rename`, `drawcast_playlist_delete`, `drawcast_playlist_add`, `drawcast_playlist_remove`, `drawcast_playlist_reorder`, `drawcast_pack_export`, `drawcast_pack_import`, `drawcast_prefs_get`, `drawcast_prefs_set`. They are marked `visibility: ["app"]`; whether the model can see them depends on the host honouring that marking. Their annotations say which only read (`readOnlyHint`: list, get, prefs_get) and which delete or overwrite your data (`destructiveHint`: delete, remove, rename, reorder, import). Ids must match `^[a-f0-9]{8,64}$` and names are capped at 80 characters, so no input can reach a path outside the library.

## Optional local TTS (OpenAI-compatible `/v1/audio/speech`)

By default, no external TTS server is required — the player uses the browser's built-in speech synthesis (`window.speechSynthesis`).

If you prefer natural neural narration without sending captions to a cloud API, point the plugin at any server that implements OpenAI's `POST /v1/audio/speech` endpoint returning 16-bit PCM WAV (`response_format: "wav"`). Examples include:

- **[HoppouAI/Breeze-TTS-2.cpp](https://github.com/HoppouAI/Breeze-TTS-2.cpp)** (`breeze-server`, bilingual Chinese/English)
- **Kokoro-FastAPI** or other local OpenAI-compatible TTS servers
- Any hosted OpenAI-compatible `/v1/audio/speech` endpoint

### Environment variables

Add an `env` block to `mcp_config.json` in your installed `~/.gemini/config/plugins/drawcast/mcp_config.json`:

```json
{
  "mcpServers": {
    "drawcast": {
      "command": "node",
      "args": ["${PLUGIN_ROOT}/bin/server.mjs"],
      "env": {
        "DRAWCAST_TTS_URL": "http://127.0.0.1:8080/v1/audio/speech",
        "DRAWCAST_TTS_MODEL": "breeze-tts-2",
        "DRAWCAST_TTS_VOICE": "default"
      }
    }
  }
}
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `DRAWCAST_TTS_URL` | *(unset)* | Full URL of the OpenAI-compatible `/v1/audio/speech` endpoint. When unset or unreachable, the player honestly reports **Browser voice** and falls back cleanly. |
| `DRAWCAST_TTS_MODEL` | `breeze-tts-2` | `model` field sent in the JSON request body. |
| `DRAWCAST_TTS_VOICE` | `default` | `voice` field sent in the JSON request body. |
| `DRAWCAST_TTS_API_KEY` | *(unset)* | Optional Bearer token sent in `Authorization: Bearer <key>` (never logged or echoed in tool responses or UI). |
| `DRAWCAST_LIBRARY_DIR` | `~/.drawcast/antigravity/` | Where the local library of played videos, playlists and preferences is kept. |
| `DRAWCAST_LIBRARY` | *(on)* | `off` stops saving played videos; playback is unaffected and the library tools report that the library is off. |
| `DRAWCAST_LIBRARY_MAX_VIDEOS` | `500` | Most videos kept; above it the least recently shown videos that are in no playlist are deleted first. |
| `DRAWCAST_LIBRARY_MAX_MB` | `500` | Most disk space the library uses, with the same pruning rule. |

### Example: running `Breeze-TTS-2.cpp` locally

1. Build or install `breeze-server` from [HoppouAI/Breeze-TTS-2.cpp](https://github.com/HoppouAI/Breeze-TTS-2.cpp) and download the model weights yourself per that repository's instructions.
2. Start the local server (use `--idle-unload` if you want it to free VRAM automatically when idle):

   ```bash
   breeze-server --host 127.0.0.1 --port 8080 --idle-unload 300
   ```

3. Configure `DRAWCAST_TTS_URL=http://127.0.0.1:8080/v1/audio/speech` in `mcp_config.json` and refresh the Drawcast MCP server in Antigravity.

The plugin synthesizes each spoken step through App-only MCP tools (`drawcast_voice_status`, `drawcast_voice_step`, marked `visibility: ["app"]`, which keeps them from the model only in hosts that honour it), automatically splits long steps on sentence/clause boundaries (`<= 380` characters), stitches the 16-bit PCM WAV chunks into a single timeline-aligned audio track, and keeps playback speed pitch-preserving across `0.75×`–`2×`.

> **Model weight license notice:** Drawcast itself is MIT-licensed and [`HoppouAI/Breeze-TTS-2.cpp`](https://github.com/HoppouAI/Breeze-TTS-2.cpp) source code is Apache-2.0, **but the Breeze-TTS-2 GGUF model weights are distributed under the BreezeBlue Research and Non-Commercial License**. Drawcast never bundles or auto-downloads model weights — configuring `DRAWCAST_TTS_URL` and obtaining weights for `breeze-server` (or another TTS backend whose license fits your use case) is entirely opt-in and under your control.

## Verification

Run the zero-dependency plugin test suite (unit tests, stdio JSON-RPC checks, mock OpenAI TTS tests, live `drawcast.me` validation, and headless Chrome E2E):

```bash
node --test integrations/antigravity/tests/verify.mjs
```

Set `DRAWCAST_SKIP_LIVE=1` to skip the checks that contact `https://drawcast.me/mcp` (the browser checks still load the player script from `https://drawcast.me/player/`). The tests keep their libraries in temporary directories and never touch `~/.drawcast`.

`node integrations/antigravity/tests/screenshots.mjs` captures the language and playlist pictures in `docs/pr-assets/antigravity-i18n-playlist/` with headless Chrome and the same fake host.
