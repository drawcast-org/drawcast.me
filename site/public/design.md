---
name: drawcast-design
description: "The design rules for drawcast.me: a logo, two links, a full-screen video, a language switch and one button, plus a list of examples."
---

# Drawcast design

The home page shows five things and nothing else:

1. **The logo.** It is at the top left and links to the page in the current language.
2. **Two links.** Examples and GitHub are plain text at the top right.
3. **The video.** Drawcast's own marketing video, as large as the window allows.
4. **A language switch.** English at `/`, Chinese at `/zh`. Each language has its own video, text and address.
5. **One button.** It copies a prompt that tells a visitor's coding agent to install the Drawcast skill from GitHub.

Do not add a visible headline, a menu, more sections or more links to the home page. If something new seems necessary, improve the video instead.

## The board

- The page is the same white as the video, so together they look like one whiteboard. Do not add a frame, shadow, gradient or decoration.
- The home page fills the window without scrolling. Only a window under 300px tall scrolls.
- The logo and links sit above the video. The controls sit below it. Nothing covers it. On a phone, the button spans the width and sits above the language switch.

## Examples

`/examples` and `/zh/examples` show a curated list of videos, newest first. They use the same header, footer, colours and type as the home page, and they are the only pages that always scroll. Each example has:

1. **The video.** It shows a cover and never starts by itself. Like the home page video, it preloads its metadata, so the player can show its length.
2. **A title.** It links to that example, so each one can be shared.
3. **One line of details.** The date, the length, and what made the video and its voice. Say when the voice is AI.
4. **Its sources.** They are in a closed list, if the video used any.

Do not add descriptions, cards, tags or filters. Space is all that separates one example from the next.

## Colour and type

| Colour | Value | Its job |
| --- | --- | --- |
| Board | `#fff` | The page |
| Horn | `oklch(20% 0.028 282)` | Text, outlines and the chosen language |
| Pale lavender | `oklch(93% 0.012 292)` | The other language when the pointer is over it |
| Fur | `oklch(97% 0.009 292)` | Text on horn |
| Gold | `oklch(86% 0.165 88)` | The button, the stripes in the logo, and focus on horn |

The logo is three gold stripes with a thin horn outline, next to `drawcast` in Sansita 800. The stripes come from the markings on the maker's character. Other text is Onest 600, with the device's own font for Chinese. Corners are 12px and outlines are 2px. The favicon is a gold V on azure, from the same markings. Never draw the character.

## Behaviour

- The home page video starts without sound. Every video always has controls. With reduced motion, the home page video also waits for the visitor.
- The button says **Copy prompt to install the skill**. The prompt says only `Install skill from` and the skill's GitHub address. After copying, it says what to do next for four seconds. If the browser blocks copying, it shows the prompt so the visitor can copy it. It never claims to have copied when it has not.
- The languages are real links, so they work without JavaScript. Without JavaScript, the prompt appears in place of the button.
- Controls are at least 44px tall with a 3px focus ring. The page has a heading for screen readers, and the result of copying is announced.

## Search and AI assistants

- Each language has its own title, description, share image, canonical address and `hreflang` links.
- The examples pages share one image and have no structured data. The sitemap lists their videos.
- On the home page, structured data describes Drawcast and that language's video, and includes a transcript of what the video says. It must never claim anything the product or video does not support.
- At `/`, requests for HTML get the page. Markdown, plain text and other requests get `llms.txt`.

## Videos

Videos keep Drawcast's whiteboard look: a white background, handwriting and Excalidraw's colours. Choose a subject that looks hard but makes sense once it moves. Check every fact and cite research only for what it found.
