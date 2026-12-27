---
section: must-know
---
- #1349 (cloud builder): `kernel/prospectpdf.ts` turns placed PDF text into the prospect audit's own invoice table (`pdfRows`), so `readProspectInvoices` and the audit are unchanged. `docscan.ts` gains `readPdfPlaced` (every page, or refused; `PdfRefused.message` is ready to show) and `placedText`; `OcrWord` gains optional `box` and `image`. `reportSheets` takes an optional third argument naming where each row was read. No event, seam, `KernelApi` or migration change.
