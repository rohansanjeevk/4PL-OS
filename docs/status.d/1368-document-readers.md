---
section: session-log
---
- Document readers (#1368): `kernel/readers.ts` seam, Private (rules/OCR) default and fallback, With Claude Haiku second reader only through `kernel/ai.ts` (`haikuDocument`, quick tier, page never names a model), consent before a file first leaves the browser, per-row reader labels, amounts not on the page refused. New event `DOC_READER_SET {reader}` (people family, admin only on the page, in `ADMIN_ONLY_AWAITING_DB`); code session: database rule for it, and `AI_MODEL_SIMPLE` in `server/` must name a Haiku model for the proxy’s quick tier to be Haiku. Tested with stand-in replies, no live calls (`tests/logic/readerstest.ts`).
