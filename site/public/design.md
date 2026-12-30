---
name: drawcast-design
description: "The design rules for drawcast.me: a home page of one screen, with one drawing that explains something by moving, plus a ranking game."
---

# Drawcast design

The home page is one screen, on every device, and never scrolls. It is a whiteboard with one drawing on it, and has only:

1. The name, in Sansita, as large as fits.
2. The drawing.
3. One line, "Don't read it. Watch it drawn.", and one that says what Drawcast is.
4. The gold button that connects it to Claude, and a quiet one that copies the address for ChatGPT.
5. At the bottom, what the drawing explains, and the links: GitHub, Game, Privacy and the other language.

Do not add to it. If something new seems necessary, take something else away. Its styles are in `/home.css`.

## The drawing

- It is the only picture, and shows what Drawcast is for: an idea that is hard to read about and plain once it moves. Now it is why there are two high tides a day. The moon and both bulges of the sea go round together, and the turning Earth carries somebody through one bulge and then the other.
- It must be true. The sizes and speeds are not to scale, but the directions and the order of things are right.
- It is one inline SVG in Drawcast's own look: strokes from Rough.js, Excalidraw's colours, and words as outlines from Excalifont and Xiaolai. It draws itself once and then moves slowly. The words stay level.
- On a wide screen the name and the drawing overlap, and the name is in front. On a narrow one the drawing has the room between the name and the line.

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
| Horn | `oklch(20% 0.028 282)` | Text, outlines, and the chosen video |
| Pale lavender | `oklch(93% 0.012 292)` | The other video when the pointer is over it |
| Fur | `oklch(97% 0.009 292)` | Text on horn |
| Gold | `oklch(86% 0.165 88)` | The main button, and progress, playing and the winner in the game |

The logo is the Ribbon, the same mark as the Drawcast app: one white stroke with a yellow pen tip on an azure tile, next to `drawcast` in Sansita 800. The home page has only the name. There, text is Onest 400, and the line is Onest 300 and 500. The game and the other pages use Onest 600. Chinese uses the device's own font. The main button on the home page is a pill without an outline. On the other pages corners are 12px and outlines are 2px. The favicon is the same Ribbon tile. Never draw the character.

## Behaviour

- The main button says **Connect to Claude** and opens Drawcast's listing in Claude's connector directory, at the permanent address Anthropic gives a listing. Drawcast is a community connector: never say that Anthropic made, checked, recommends or partners with it, and do not use Claude's or Anthropic's logo.
- The second button copies only `https://drawcast.me/mcp`. It then says **Copied**, and a note says what to do next. If the browser blocks copying, the note shows the address instead. It never claims to have copied when it has not. Without JavaScript the button is hidden.
- The languages are real links, so they work without JavaScript.
- Controls are at least 44px tall with a 3px focus ring. With reduced motion the drawing stands still. The result of copying is announced.

## Search and AI assistants

- Each language has its own title, description, share image, canonical address and `hreflang` links.
- Structured data describes Drawcast. It must never claim anything the product does not support.
- At `/`, requests for HTML get the page. Markdown, plain text and other requests get `llms.txt`.

## Videos

Videos keep Drawcast's whiteboard look: a white background, handwriting and Excalidraw's colours. Choose a subject that looks hard but makes sense once it moves. Check every fact and cite research only for what it found.
