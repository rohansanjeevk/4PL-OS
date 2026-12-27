---
section: session-log
---
- #1471 step 1 (agent team): in `company/run.ts` the base flow asks a leg nobody took again a day after the last answer,
  one carrier at a time, starting again with the best once every carrier has said no (`legRound`, `ASK_AGAIN_MS`).
  The stand-in person's re-tender uses the same order. In 60-day runs (seed 3), loads stuck for more than a week went from at least
  12 of 41 to 0 with nobody deciding and from 1 to 0 with rules (ordinary world). In the rough world, 3 of 41 loads were
  still asking at the end. Score results from before this change need running again.
