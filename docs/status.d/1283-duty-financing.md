---
section: must-know
---
- #1283 (Muse): new event type `DUTYFIN_REQUESTED` (billing family, contributor, deterministic id `dutyfin-<assessmentId>`, simulated only; the projection ignores live-workspace events). It records a person's request for a simulated lender's practice duty-financing offer in the sandbox; nothing is sent, borrowed or paid. No seam, `KernelApi`, server route or migration change. A real regulated-lender route stays for the code session.
