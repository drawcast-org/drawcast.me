# Drawcast Plugin for Antigravity

Zero-dependency Antigravity MCP App plugin for [drawcast.me](https://drawcast.me), supporting both inline chat playback and the Antigravity side pane (`aux_pane`).

## Install

Copy or symlink this directory into your Antigravity plugins folder as `drawcast`:

```bash
# macOS / Linux
ln -s "$(pwd)/integrations/antigravity" "$HOME/.gemini/config/plugins/drawcast"
```

```powershell
# Windows (PowerShell)
Copy-Item -Recurse -Force .\integrations\antigravity "$HOME\.gemini\config\plugins\drawcast"
```

Reload Antigravity plugins or refresh MCP servers, then open **Drawcast** from the side pane `+` button or ask the assistant:

> Use Drawcast to explain how DNS works.

## Features

- **Inline & side-pane playback**: All `show_drawcast` arguments are optional so opening from the side pane `+` button opens a clean idle welcome panel with a sample demo button.
- **Pitch-preserving speed control**: `0.75×`, `1×`, `1.25×`, `1.5×`, `2×` (`[` / `]` or speed pill) with `preservesPitch = true`.
- **Interactive transcript rail**: Click any step header, sentence, or `at`-keyword cue chip to jump directly, with search filtering (`/`), karaoke word highlight, and auto-follow unlock on manual scroll.
- **Optional OpenAI-compatible local TTS**: Set `DRAWCAST_TTS_URL` (e.g. `http://127.0.0.1:8080/v1/audio/speech` for `Breeze-TTS-2.cpp` `breeze-server` or Kokoro-FastAPI). When unset or offline, falls back cleanly to browser speech synthesis.
- **MP4 export**: Generates a self-contained `https://drawcast.me/export#<gzip+base64url>` link so the video renders locally in your browser.

See [docs/antigravity.md](../../docs/antigravity.md) for full setup instructions, optional local TTS configuration, and model weight license details.

## Verify

Requires Node.js >= 22.18 (no `npm install` needed inside this directory):

```bash
node --test integrations/antigravity/tests/verify.mjs
```
