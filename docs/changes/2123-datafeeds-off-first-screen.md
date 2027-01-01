## Feed list stays off the first screen (#2123)

Next part of the try page's first screen it never shows: the feed list (`kernel/datafeeds.ts`).
`sources.ts` imported the off feed-server seam (`noFeedServer`) from it, and that pulled the whole
feed list into the first download although only the Connect screens show it.

- `FeedServer` and `noFeedServer` moved unchanged to `kernel/feedserver.ts`; `sources.ts` imports
  them from there, and `datafeeds.ts` re-exports them so its existing callers and tests are unchanged.
- Pinned in `tests/logic/firstscreentest.ts`: no static import may reach `src/kernel/datafeeds.ts`
  from the entry.
- First screen (index.html plus its script and stylesheet, local artifact build, same checkout
  before and after; the base predates the merged glossary/know-how parts and the open Evolution and
  figures parts, so the absolutes will move as those land and the saving stacks):
  1,496,880 bytes (1,462 KB) -> 1,486,789 bytes (1,452 KB), about 10 KB less before the first paint.
