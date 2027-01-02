---
section: session-log
---
- #2123: plans.ts off the first screen; the kernel plan gate loads it on demand in the live workspace, before the limit check, and its five callers await the gate.
