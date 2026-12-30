# Drawcast in a chat

Drawcast plays a short JSON script as an animated video in the chat: pictures that appear and move as your words are
captioned and read aloud. Write the whole script in one go and call `show_drawcast` once. If it returns errors, fix every
one and call again.

**The player that appears is the finished video.** It has sound, seeking, and a download button (⬇) that saves it as an
MP4. That is also the answer when the user wants a file, or something to send to others: point them to the button. The
script has been checked when it plays, so do not write it to a file, build a link, or render and inspect the video with
other tools. For a change, call `show_drawcast` again with the whole script; every way round that costs more. When it
plays, tell the user in a sentence what it shows, without repeating the script.

Add `"output":"link"` only when the user asks for a link, or says that no player appeared, and give them the full
`exportUrl`. Request the `voice` topic if the user wants recorded narration.
