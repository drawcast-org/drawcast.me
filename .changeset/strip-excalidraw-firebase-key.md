---
"drawcast": patch
---

Leave excalidraw.com's Firebase config out of the player bundle. Excalidraw's npm build inlines it, with a Google API key that secret scanners flag, although the library never reads it. The build now strips it and fails if anything shaped like a Google API key reaches `dist/`.
