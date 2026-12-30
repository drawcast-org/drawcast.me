---
name: drawcast-design
description: "The design rules for drawcast.me: a home page that shows Drawcast's own films like plates in a book, under a wordmark as wide as the window, plus a ranking game."
---

# Drawcast design

The home page is a precise, quiet page around loose, hand-drawn films. The films are the pictures, and the page is the book they are printed in: large light type, hairlines, captions numbered like figures. The only things on the page drawn by hand are three strokes. Its styles are in `/home.css`.

It has six parts, in this order:

1. **The top.** The logo links to the page in the current language. Then Game, GitHub and Privacy, and the language switch: English at `/`, Chinese at `/zh`. Under them, the word `drawcast` runs from one edge of the window to the other. Then the heading, three sentences, the two buttons, where Drawcast is listed and the address, with an arrow drawn from the wordmark down to the first film.
2. **Start**, on sand. Three numbered steps: open it in Claude's directory, add the connector (or the address, in ChatGPT), ask for a drawing.
3. **How**, at `#how`. One step of a real script, the three parts (the model writes, Drawcast checks, your browser draws), and the second film.
4. **Why**, on gold. One sentence, the reason, and the one number from the research.
5. **Thirteen ways.** The posters of the game's thirteen films, and the link to the game.
6. **The end**, on horn. The wordmark in gold, the main button and the address again, then the licence and the links, with `llms.txt` for AI agents.

Do not add a part for something the films already say. If something new seems necessary, improve the films first.

## The board

- The page is the same white as the films, so a film and the page are one whiteboard. A film has a 1px light hairline (`--edge`) so its edge shows on the board, and 12px rounded corners like the note at the bottom of the window. It has no shadow or tint. The small posters in Thirteen ways have a 1px horn outline, since they sit side by side.
- White, sand, gold and horn take turns down the page. Two coloured parts never touch.
- A film is as wide as the page. Its caption sits under a hairline: **Fig.** and a number, the film's name, and its length.
- The wordmark is Sansita 800, sized from the window's width so it always fits exactly. If its letter spacing changes, measure its width again and set `--wordmark` in `home.css`. Never stretch it.
- The three strokes are the arrow, the rings around the step numbers, and the underline in Why. Each draws itself once, when it is first seen. Do not add wobbly borders or other hand-drawn decoration: the films are the drawing.
- Text is real text in both languages. Statements are Onest 300 and large. Only the script is smaller than 15px.
- On a phone, every part becomes one column, the steps put their numbers beside the text, and the posters sit two across.

## Game

At `/game`, visitors rank videos that different AI models made about the same topic. It's in English. It has a small header with the logo and the same colours as the home page, in Onest 600, and no footer. It can scroll. Its styles are in `/game/game.css`.

- The start screen has a title, one line of text, the button and the length of the game.
- Visitors pick the better of two videos until every video is ranked. New videos play one after the other, and two never play at once. A gold outline shows which one is playing.
- The models stay hidden until the ranking is final, then they're revealed from last place to first. File names and the page must not give them away. Their names are only in `/game/reveal.json`, which loads at the reveal.
- Nothing is saved, so refreshing starts a new game.
- Gold is for the main buttons, progress, the video that's playing and the winner. Other buttons are white.

## Colour and type

| Colour | Value | Its job |
| --- | --- | --- |
| Board | `#fff` | The page |
| Horn | `oklch(20% 0.028 282)` | Text, outlines, and the chosen video and language |
| Pale lavender | `oklch(93% 0.012 292)` | The other video or language when the pointer is over it |
| Fur | `oklch(97% 0.009 292)` | Text on horn |
| Gold | `oklch(86% 0.165 88)` | The main buttons, the Why part, the wordmark at the end, the marked word in the script, focus on horn, and progress, playing and the winner in the game |
| Sand | `oklch(80% 0.06 75)` | The Start part of the home page |

The logo is the Ribbon, the same mark as the Drawcast app: one white stroke with a yellow pen tip on an azure tile, next to `drawcast` in Sansita 800. On the home page the mark stands alone at the top, since the wordmark is right below it. On the home page, statements are Onest 300, text is Onest 400, and captions, the address and the script use the device's monospace font. The game and the other pages use Onest 600. Chinese uses the device's own font. Buttons on the home page are pills with a 2px outline. On the other pages corners are 12px and outlines are 2px. The favicon is the same Ribbon tile. Never draw the character.

## Behaviour

- A film never starts by itself and never starts muted. It shows its drawing with one gold **Play, with sound** button in its middle. Once started, a press anywhere on the film plays or pauses it, and a ring flashes from the middle. A slim horn bar at the bottom holds play and pause, a seek track in gold, the time, sound, and full screen. The bar stays while the film is paused. While it plays, the bar shows only when the pointer moves or a control has focus, so it never covers the captions drawn into the film. On a touch screen, a tap on the film plays or pauses it too, and the bar stays for two seconds after each tap. A double-click goes full screen, but two quick taps only pause and play again. The film itself takes keyboard focus. Space, K or Enter plays and pauses. The left and right arrows go back and forward 5 seconds, J and L 10 seconds. Home or 0 goes to the start, End to the end, and 1 to 9 to that tenth of the film. The up and down arrows change the volume, M mutes, F goes full screen. Only one film plays at a time. Without JavaScript, the films have the browser's controls from the start.
- The main button says **Connect to Claude** and opens Drawcast's listing in Claude's connector directory, at the permanent address Anthropic gives a listing. Drawcast is a community connector: say that it is listed, never that Anthropic made, checked, recommends or partners with it, and do not use Claude's or Anthropic's logo.
- The second button says **Copy the connector URL**, for ChatGPT and other apps, and the address itself is a second button in Start and at the end. Each copies only `https://drawcast.me/mcp`. After copying, the control says **Copied** for four seconds without changing width, and a note at the bottom of the window says what to do next. If the browser blocks copying, the note shows the address and the address on the page is selected, so the visitor can copy it. It never claims to have copied when it has not.
- The posters in Thirteen ways preview their films without sound: while the pointer is over one, or switched on and off with a press or the keyboard. One plays at a time, and a film only loads when it is previewed. They never name or hint at a model.
- The languages are real links, so they work without JavaScript. Without JavaScript, the copy button is hidden and the address stays on the page.
- `#how` opens the page at the second film's part.
- Controls are at least 44px tall with a 3px focus ring, gold on horn. With reduced motion, nothing draws itself or slides, and the posters do not play when the pointer is over them. The result of copying is announced.

## Search and AI assistants

- Each language has its own title, description, share image, canonical address and `hreflang` links.
- Structured data describes Drawcast and that language's two videos, and includes a transcript of what each video says. `sitemap.xml` lists both videos for each language. It must never claim anything the product or video does not support.
- At `/`, requests for HTML get the page. Markdown, plain text and other requests get `llms.txt`.

## Videos

Videos keep Drawcast's whiteboard look: a white background, handwriting and Excalidraw's colours. Choose a subject that looks hard but makes sense once it moves. Check every fact and cite research only for what it found.
