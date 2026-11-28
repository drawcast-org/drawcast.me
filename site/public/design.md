---
name: drawcast-design
description: Visual and interaction guidelines for drawcast.me.
---

# Drawcast design

Visitors can copy the installation prompt, read the illustrated story, or jump directly to the full film. The homepage opens with “Give your agent a whiteboard.” Follow the reader who loses their place in a long AI reply. Let them vary its length to see the reading-time estimates, then play a short narrated drawing that resolves the ambiguous phrase. The final film is a separate example.

## Identity

Drawcast uses the azure, lemon yellow, white and dark markings from Jidangao's original character sheet. The marker-drawn D has a play triangle in its center. Pair it with lowercase `drawcast` and use the mark alone for browser tabs. All page text uses Excalifont, the handwriting in Drawcast videos, including sketch labels and source links.

| Colour | Value | Use |
| --- | --- | --- |
| Paper | `#ffffff` | Studio backdrop and whiteboard |
| Horn | `#273146` | Text and logo ink |
| Lemon | `#ffe75f` | Logo tile and install action |
| Azure | `#37aeff` | The reader in the illustration. Use a darker blue for paths and lettering on white. |

## Composition

Align the masthead, story and film to shared margins. White space separates each question from the next. Thin rules mark the beginning and end of the reading sequence. Set research links beside their claims. Composition references include [Hallmark Ink](https://usehallmark.com/themes/ink/) and [Vercel’s design guide](https://vercel.com/design.md).

The wide layout pairs each passage with a sketch in the same place on the board. Short or narrow screens show each drawing beside or below its passage in normal reading order. Use the system colour theme. In dark mode the page becomes charcoal while the video retains its whiteboard.

## Interaction

- Animate the mark that carries the explanation as its passage enters focus. With reduced motion or JavaScript disabled, show each complete sketch in reading order.
- The video waits for the visitor to press play. Keep native controls available.
- The install button draws a check after a successful copy and tells the visitor where to paste. Return it to its original label after four seconds.
- Show keyboard focus on links, the button and the player. Announce successful copying to screen readers. Show the prompt for manual copying when clipboard access fails or JavaScript is disabled.

## Publishing

Keep the title, description, canonical address, share image, video transcript and structured data consistent with the example. Requests for HTML at the root get the page. Markdown and plain-text requests get the skill instructions.
