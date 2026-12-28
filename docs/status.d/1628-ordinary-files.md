---
section: must-know
---
- **The prospect audit's reads and report have new fields (#1628).** `ProspectRead` has `readAs`, `refused` and `askListsAll`; `ProspectPack` takes `listsAll` (`'yes' | 'no' | 'unsure'`); `ProspectReport.held` is set when the result cannot be right, and then `findings` is empty and every amount to claim is 0. `reportSheets` and `headline` take the words for an amount (`ReportWords`). `prospectTable` turns a register into one row a charge (`kernel/prospectwide.ts`), so its headings are not always the file's own. `gstWay` in `audit.ts` is the one place that says whether an invoice's GST is usual. Tests: `ordinaryfilestest.ts`, with the files and their answers in `_ordinaryfiles.ts`.
