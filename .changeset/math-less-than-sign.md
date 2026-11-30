---
"drawcast": patch
---

Fix `math` formulas that contain a `<` sign, such as `a < b`. They rendered as a grey broken-image placeholder in snapshots and videos even though `drawcast check` reported no problems.
