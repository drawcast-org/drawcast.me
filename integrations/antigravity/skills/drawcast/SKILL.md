---
name: drawcast
description: Create and play animated hand-drawn Excalidraw whiteboards via drawcast.me (`read_drawcast_guide` + `show_drawcast`) with playback speed control, clickable transcript/`at`-keyword navigation, optional OpenAI-compatible local TTS, and MP4 export.
---

# Drawcast Animated Whiteboard

Use this skill whenever the user wants an animated whiteboard diagram, step-by-step visual explainer, or Drawcast video.

## Workflow

1. Call `read_drawcast_guide` first (no arguments for quick start, or pass `topics` such as `["structures"]`, `["timeline"]`, `["plots", "math"]`, or `["full"]` when you need specific diagram syntax).
2. Author a valid Drawcast v1 script JSON object:
   - `drawcast: 1`
   - `title`: short, topic-specific heading
   - `steps`: array of `{ "say": "...", "do": [...] }` on a `1280x720` canvas
   - Keep each step's `say` concise and use clear `at` keyword cues in `do` actions so the interactive transcript rail exposes precise clickable jumps.
   - Write `say`, `title` and labels in the user's language (for example Chinese for a user who writes in Chinese).
3. Call `show_drawcast` with `{ script, title?, narration?, speed?, playlist? }`:
   - `speed` (optional, `0.25`–`4`, default `1`) sets the initial pitch-preserving playback speed.
   - Every script that plays is saved to the user's local Drawcast library automatically. When the user asks for a series (a course, several related explainers), pass the same `playlist` name (for example `"Networking basics"`) on every call so the videos are grouped in order and play one after another.
   - If the validator returns `isError: true` with script errors or overlap warnings, fix every issue and call `show_drawcast` again.
   - Once it plays, summarize in 1–2 sentences what the animation shows (do not dump the raw script). The player renders inline or in the `Drawcast` side pane and includes an **Open on drawcast.me / Export MP4** button.
4. Calling `show_drawcast` with `{}` opens the side pane in a clean idle/welcome state where the user can run a live sample demo.
