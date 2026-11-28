---
name: drawcast-design
description: Visual and interaction guidelines for drawcast.me.
---

# Drawcast design

Visitors can copy the installation prompt or watch a narrated whiteboard example. Keep both within easy reach. The homepage opens with “Give your agent a whiteboard.” The supporting copy explains what happens when a visitor asks a question. The next section presents the time-dilation video with its title, provenance and running time.

## Identity

Drawcast uses the azure, lemon yellow, white and dark markings from Jidangao's original character sheet. The homepage translates that palette into a paper ribbon folded into a play triangle. The logo is a marker-drawn D with the same play triangle in its center. Pair the mark with lowercase `drawcast` in Onest 800. Use the mark alone for browser tabs.

| Colour | Value | Use |
| --- | --- | --- |
| Paper | `#ffffff` | Studio backdrop and whiteboard |
| Horn | `#273146` | Text and logo ink |
| Lemon | `#ffe75f` | Logo tile and install action |
| Azure | `#37aeff` | Face of the folded ribbon |

## Composition

Follow the shared alignment, type hierarchy and responsive rhythm of [Vercel's design guide](https://vercel.com/design.md). Align the masthead, introduction and video to the same outer margins. Onest is the self-hosted typeface throughout. Large type introduces the product, regular type explains it and the example title sits close to the player it describes.

Give the ribbon its own space beside the introduction on desktop and below it on phones. Use the system colour theme. In dark mode the studio backdrop becomes charcoal while the video retains its whiteboard.

## Interaction

- The ribbon settles once on entry. The install button draws a check after a successful copy and tells the visitor where to paste. Return it to the original label after four seconds.
- Respect reduced motion for both animations and video autoplay. Keep native video controls available.
- Show keyboard focus on links, the button and the player. Announce successful copying to screen readers. Show the prompt for manual copying when clipboard access fails or JavaScript is disabled.

## Publishing

Keep the title, description, canonical address, share image, video transcript and structured data consistent with the example. Requests for HTML at the root get the page. Markdown and plain-text requests get the skill instructions.
