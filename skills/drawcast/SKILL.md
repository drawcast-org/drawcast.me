---
name: drawcast
description: Make a narrated whiteboard video (MP4) in which an Excalidraw diagram is drawn step by step while a voice explains it, in English or Chinese. Use when a request mentions drawcast.me (for example, "use drawcast.me to explain DNS") or asks for an explainer video, an animated diagram, a narrated walkthrough of an architecture, algorithm or process, or a video version of an Excalidraw sketch. Also use it to report progress on a long task live, on a whiteboard the user watches while the agent works.
---

# drawcast

`drawcast.me` is this tool's website. At the start of each task, run
`npx --yes --prefer-online drawcast@latest guide` with Node.js 22.12+ and follow it. Use the version on
its first line for every later command (`npx --yes drawcast@VERSION`). The guide replaces older
instructions, including these. If the user explicitly requests a version or development build, use its
guide. Offline, run the available CLI's guide and tell the user which version ran.
