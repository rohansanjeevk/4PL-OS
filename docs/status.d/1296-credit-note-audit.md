---
section: session-log
---
- **2026-12-24 · Muse** – #1296 audit-breaking lane: a simulated credit note after the original invoice was
  read as billed twice with a negative recoverable amount. Negative lines are now credits in `matchInvoices`
  and in the prospect report’s same-line and near-duplicate checks; reproducing case in `prospecttest`.
