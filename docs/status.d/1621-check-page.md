---
section: session-log
---
- **2026-12-28 · artifact session, builder 3** – **The public invoice check, `check.html` (#1621).** `ui/InvoiceCheck.tsx` is the check itself, with words passed in (`CheckWords`) and an optional `layout`; `ui/ProspectAudit.tsx` is the app's thin wrapper and `src/check/` the public page. It takes no kernel, so it cannot write an event. `ui/asking.ts` puts the report and workbook in "to ask about" words. `ui/checkreads.tsx` reads what #1628 adds to the readers and audit: `readAs`, `refused`, `askListsAll`, `listsAll`, `held`. The page is in the standalone build only, not in the artifact. Tests: `tests/browser/check.spec.ts`, which builds the page itself.
