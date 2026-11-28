---
name: drawcast-design
description: "The design rules for drawcast.me: a logo, a heading, a GitHub link, a full-screen video, a language switch and one button."
---

# Drawcast design

drawcast.me shows six things and nothing else:

1. **The logo.** It is at the top left and links to the page in the current language.
2. **The heading and one line below it.** They say what the video is about, **What is Drawcast?**, and that it **was made with Drawcast**.
3. **A link to GitHub.** It is plain text at the top right.
4. **The video.** Drawcast's own marketing video, as large as the window allows.
5. **A language switch.** English at `/`, Chinese at `/zh`. Each language has its own video, text and address.
6. **One button.** It copies a prompt that tells a visitor's coding agent to install the Drawcast skill from GitHub.

Do not add more copy, a menu, more sections or more links. If something new seems necessary, improve the video instead.

## The board

- The page is the same white as the video, so together they look like one whiteboard. Do not add a frame, shadow, gradient or decoration.
- The page fills the window without scrolling. Only a window under 300px tall scrolls.
- The logo, heading and GitHub link share one row above the video. In a window under 700px wide, the heading gets its own row. The controls sit below the video. Nothing covers it. On a phone, the button spans the width and sits above the language switch.

## Colour and type

| Colour | Value | Its job |
| --- | --- | --- |
| Board | `#fff` | The page |
| Horn | `oklch(20% 0.028 282)` | Text, outlines and the chosen language |
| Pale lavender | `oklch(93% 0.012 292)` | The other language when the pointer is over it |
| Fur | `oklch(97% 0.009 292)` | Text on horn |
| Gold | `oklch(86% 0.165 88)` | The button, the stripes in the logo, and focus on horn |

The logo is three gold stripes with a thin horn outline, next to `drawcast` in Sansita 800. The heading uses the same font. The stripes come from the markings on the maker's character. Other text is Onest 600, with the device's own font for Chinese. Corners are 12px and outlines are 2px. The favicon is a gold V on azure, from the same markings. Never draw the character.

## Behaviour

- The video starts without sound and always has controls. With reduced motion, it waits for the visitor.
- The button says **Copy prompt to install the skill**. The prompt says only `Install skill from` and the skill's GitHub address. After copying, it says what to do next for four seconds. If the browser blocks copying, it shows the prompt so the visitor can copy it. It never claims to have copied when it has not.
- The languages are real links, so they work without JavaScript. Without JavaScript, the prompt appears in place of the button.
- Controls are at least 44px tall with a 3px focus ring. The result of copying is announced to screen readers.

## Search and AI assistants

- Each language has its own title, description, share image, canonical address and `hreflang` links.
- Structured data describes Drawcast and that language's video, and includes a transcript of what the video says. It must never claim anything the product or video does not support.
- At `/`, requests for HTML get the page. Markdown, plain text and other requests get `llms.txt`.

## Videos

Videos keep Drawcast's whiteboard look: a white background, handwriting and Excalidraw's colours. Choose a subject that looks hard but makes sense once it moves. Check every fact and cite research only for what it found.
