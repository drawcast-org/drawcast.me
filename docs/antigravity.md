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

### Example: running `Breeze-TTS-2.cpp` locally

1. Build or install `breeze-server` from [HoppouAI/Breeze-TTS-2.cpp](https://github.com/HoppouAI/Breeze-TTS-2.cpp) and download the model weights yourself per that repository's instructions.
2. Start the local server (use `--idle-unload` if you want it to free VRAM automatically when idle):

   ```bash
   breeze-server --host 127.0.0.1 --port 8080 --idle-unload 300
   ```

3. Configure `DRAWCAST_TTS_URL=http://127.0.0.1:8080/v1/audio/speech` in `mcp_config.json` and refresh the Drawcast MCP server in Antigravity.

The plugin synthesizes each spoken step through App-only MCP tools (`drawcast_voice_status`, `drawcast_voice_step`, hidden from the model with `visibility: ["app"]`), automatically splits long steps on sentence/clause boundaries (`<= 380` characters), stitches the 16-bit PCM WAV chunks into a single timeline-aligned audio track, and keeps playback speed pitch-preserving across `0.75×`–`2×`.

> **Model weight license notice:** Drawcast itself is MIT-licensed and [`HoppouAI/Breeze-TTS-2.cpp`](https://github.com/HoppouAI/Breeze-TTS-2.cpp) source code is Apache-2.0, **but the Breeze-TTS-2 GGUF model weights are distributed under the BreezeBlue Research and Non-Commercial License**. Drawcast never bundles or auto-downloads model weights — configuring `DRAWCAST_TTS_URL` and obtaining weights for `breeze-server` (or another TTS backend whose license fits your use case) is entirely opt-in and under your control.

## Verification

Run the zero-dependency plugin test suite (unit tests, stdio JSON-RPC checks, mock OpenAI TTS tests, live `drawcast.me` validation, and headless Chrome E2E):

```bash
node --test integrations/antigravity/tests/verify.mjs
```

Set `DRAWCAST_SKIP_LIVE=1` to run completely offline without contacting `https://drawcast.me/mcp`.
