---
section: must-know
---
- #2123 seam: `practiceHandling`, `PRACTICE_STYLE` and `practiceMark` now live in
  `kernel/knowhowpractice.ts`, not `kernel/knowhow.ts`. Import them from there; do not import
  `kernel/knowhow.ts` statically from anything the entry reaches, or the case-mining and
  playbook-draft code returns to the first screen (firstscreentest pins this).
