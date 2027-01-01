---
section: must-know
---
- #2123 (Muse): `lessonErrors` moved from `kernel/academy.ts` to `kernel/academycheck.ts`, so the Academy
  glossary stays off the first screen. Other builders: import `lessonErrors` from `academycheck` in tests,
  and do not import `kernel/glossary.ts` (or `academycheck`) statically from anything the entry reaches —
  pinned in `firstscreentest`. The Academy and lesson screens still load the glossary with their screens.
