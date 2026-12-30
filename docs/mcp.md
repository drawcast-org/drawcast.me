# Drawcast in a chat

Drawcast plays a short JSON script as an animated video in the chat: pictures that appear and move as your words are
captioned and read aloud. Write the whole script in one go and call `show_drawcast` once. When it plays, tell the user
in a sentence what it shows, without repeating the script. If a call returns errors, fix every one and call again.

Add `"output":"link"` when the user asks for an MP4 link, or `"output":"both"` for the link and the player, and give them
the full `exportUrl` as a clickable link. Request the `voice` topic if the user wants recorded narration.
