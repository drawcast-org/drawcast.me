---
name: drawcast-design
description: "The design rules for drawcast.me: a logo, a GitHub link, a full-screen video with a switch between two videos, a language switch and one button, plus a ranking game."
---

# Drawcast design

The home page shows six things and nothing else:

1. **The logo.** It is at the top left and links to the page in the current language.
2. **A link to GitHub.** It is plain text at the top right.
3. **The video.** One of Drawcast's own two videos at a time, as large as the window allows.
4. **A video switch.** **Why Drawcast** (the time dilation video: why a drawing explains better) and **How does it work** (how a script becomes a whiteboard, and where each part runs). The first plays when the page opens; `#how` opens the second.
5. **A language switch.** English at `/`, Chinese at `/zh`. Each language has its own videos, text and address.
6. **One button.** It copies the MCP server's address, `https://drawcast.me/mcp`, for a visitor to add as a connector in ChatGPT or Claude.

Do not add a visible headline, a menu, more sections or more links to the home page. If something new seems necessary, improve the videos instead.

## The board

- The page is the same white as the video, so together they look like one whiteboard. Do not add a frame, shadow, gradient or decoration.
- The home page fills the window without scrolling. Only a window under 300px tall scrolls.
- The logo and GitHub link sit above the video. The controls sit below it: the video switch, the language switch and the button. Nothing covers it. On a phone, they span the width, with the video switch nearest the video, then the button, then the language switch.

## Game

At `/game`, visitors rank videos that different AI models made about the same topic. It's in English, and it uses the same header, colours and type as the home page, without the footer. It can scroll. Its styles are in `/game/game.css`.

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
| Gold | `oklch(86% 0.165 88)` | The main buttons, the stripes in the logo, focus on horn, and progress, playing and the winner in the game |

The logo is three gold stripes with a thin horn outline, next to `drawcast` in Sansita 800. The stripes come from the markings on the maker's character. Other text is Onest 600, with the device's own font for Chinese. Corners are 12px and outlines are 2px. The favicon is a gold V on azure, from the same markings. Never draw the character.

## Behaviour

- The video starts with sound and always has controls. Browsers often block sound on a first visit. If they do, or with reduced motion, the video waits for the visitor to press play. It never starts muted.
- The button says **Copy the connector URL**. It copies only `https://drawcast.me/mcp`. After copying, it says what to do next for four seconds. If the browser blocks copying, it shows the address so the visitor can copy it. It never claims to have copied when it has not.
- The languages are real links, so they work without JavaScript. Without JavaScript, the address appears in place of the button.
- The video switch links to the video files, so it works without JavaScript too. With JavaScript, it swaps the video in place and plays it with sound, since the visitor asked for it, and puts `#how` in the address for the second video.
- Controls are at least 44px tall with a 3px focus ring. The page has a heading for screen readers, and the result of copying is announced.

## Search and AI assistants

- Each language has its own title, description, share image, canonical address and `hreflang` links.
- Structured data describes Drawcast and that language's two videos, and includes a transcript of what each video says. `sitemap.xml` lists both videos for each language. It must never claim anything the product or video does not support.
- At `/`, requests for HTML get the page. Markdown, plain text and other requests get `llms.txt`.

## Videos

Videos keep Drawcast's whiteboard look: a white background, handwriting and Excalidraw's colours. Choose a subject that looks hard but makes sense once it moves. Check every fact and cite research only for what it found.
