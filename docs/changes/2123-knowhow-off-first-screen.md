## Know-how mining stays off the first screen (#2123)

Next part of the try page's first screen it never shows: the know-how case mining and playbook drafts
(`kernel/knowhow.ts`). The kernel imported `practiceHandling` from it to seed sandbox practice history,
and that pulled the whole mining and draft code into the first download although only the Know-how
screens show it.

- `practiceHandling`, `PRACTICE_STYLE` and `practiceMark` moved unchanged to
  `kernel/knowhowpractice.ts`; the kernel and the two test files import them from there.
- Pinned in `tests/logic/firstscreentest.ts`: no static import may reach `src/kernel/knowhow.ts` from
  the entry.
- First screen (index.html plus its script and stylesheet, local artifact build):
  1,587,640 bytes (1,550 KB) -> 1,573,120 bytes (1,536 KB), about 14 KB less before the first paint.
  The Parcel detailed report lists knowhow.ts at 35.32 kB before minifying; the measured saving is
  smaller because the practice-handling part stays and the rest minifies.
