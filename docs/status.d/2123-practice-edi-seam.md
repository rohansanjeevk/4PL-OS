---
section: must-know
---
- #2123 (Muse): the practice EDI readers and samples load on demand. Other builders: `await sources.practiceEdi.load()`
  and call `practiceEdiSample` / `practiceEdi990Sample` / `readPracticeEdi` on what it returns; do not import
  `./edi/practice` statically from anything the entry reaches, or the readers (about 105 KB) come back into the
  first screen — `tests/logic/firstscreentest.ts` fails if they do. The old synchronous
  `sources.practiceEdi.sample/read/sample990` seam is gone.
