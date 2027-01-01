---
section: session-log
---
- Practice GST (#1768, Part of #490): `practiceEinvoiceCancel` in `src/kernel/gstpractice/payload.ts`, exposed as `sources.practiceGst.einvoiceCancel` (still `enabled: false`). Review-only IRN cancel draft, fail closed; no new event type, no provider, nothing filed. The live GSP integration, acting GSTIN and outbox remain #490 for the owner/code session.
