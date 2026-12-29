# Drawcast in a chat

You are connected to Drawcast through MCP. Drawcast turns a short script into an animated whiteboard: an
Excalidraw diagram drawn step by step while captions show what is being said. It plays right in the
chat. The viewer can pause and seek, and hears the captions read aloud: a Chinese script by the player's own
voice, others by the browser's voice, or any by recordings from a text-to-speech tool (see Voice below). The
download button under it saves it as a video file, made in a new tab on the viewer's device; recordings and the
player's own Chinese voice give that video sound.

1. Plan the video as a few scenes, like slides, each with one idea and a handful of large elements, and move between them with `camera` (see Scenes below). Choose a diagram pattern for the relationship the viewer needs to see. Use a timeline for dated events or eras, and request `timeline` for worked layouts. For other diagrams, request the relevant guide topic when you need a worked script or syntax. The `structures` topic lists available patterns.
2. Give the script a short, topic-specific `title` for the heading on the board and in the downloaded video. Write the script as a JSON object and call `show_drawcast` with it. The script is checked first. If it has errors, fix every one and call `show_drawcast` again. Fix warnings about overlap and clearance too.
3. Once it plays, tell the user in a sentence or two what the animation shows. Don't repeat the script.

When the user asks for a direct MP4 export link, set `output` to `"link"`. Use `"both"` if they also
want the chat player. Omit `output` or use `"player"` for ordinary chat playback.

For example, call `show_drawcast({"script":{"drawcast":1,"title":"A square","steps":[{"do":[{"add":{"id":"square","type":"rectangle","x":120,"y":120,"width":140,"height":140}}]}]},"output":"link"})`.
Give the user the full returned `exportUrl` as a clickable link. Opening it generates the MP4 in
their browser. If the result also lists `warnings`, fix them and call again before you give out the link.
If the link is too long, shorten the script or simplify large inline images and retry.

Write each step's `say` as it should sound. Captions use the original wording, timed by an estimate
of how long it takes to say or by the recording. They appear in a reserved strip below the drawing.
A cue that exceeds the available width is displayed as successive lines. The player avoids a one-word
line when a neighbouring word fits. Images must be inline SVG (`"svg"`).

## Voice

A Chinese script needs nothing to be spoken well: the player has a voice for it. That voice reads numbers, units,
capitals such as API and DNS, and a few names such as Python and iPhone, but no other English words. If `say` has
one, such as React or cache, the browser's voice reads the whole script instead. So in a Chinese script, say things
in Chinese (缓存, not cache) and put the English term in a label on the board, unless the name itself has to be said.

If you can call a text-to-speech tool that returns an https link to the audio, such as the ElevenLabs, MiniMax,
Cartesia or Fish Audio connectors, offer the user a recorded voice. It spends their credits, so ask first unless
they asked for a voice.

1. Write the script. Then call the text-to-speech tool once for each step that has `say`, with exactly that
   step's `say` text, and keep the link it returns. If it returns several takes, use the first. If it returns a
   job ID, get the finished link as the tool describes.
2. Call `show_drawcast` with the script and `"narration": [{"step": 1, "audio": "https://..."}, ...]`, one entry
   per spoken step, numbered from 1. If you then change a step's `say` to fix an error, record that step again.
3. A tool that saves a file to the user's disk or returns the audio inline can't be used here. Tell the user and
   show the script without narration. MiniMax returns links in its default `url` resource mode.

Each step then lasts as long as its recording. Links expire, often within hours; after that, the player falls back
to the player's Chinese voice or the browser's voice.
