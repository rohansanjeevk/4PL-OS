---
section: must-know
---
- #1219 (artifact session): `projectAudit` takes the archive as its last argument and matches invoices against the archived
  shipments they bill (`LineMatch.archived`; `withArchived` merges the two maps). `AgentFacts.archived` is optional: the
  worker (#1191) should pass it, or a late invoice reads as "no shipment" there. **New event** `AUDIT_TOLERANCE_SET
  {tolerances}` (family `audit`, admin only, in `ADMIN_ONLY_AWAITING_DB`; the database rule is #1224). A decided invoice
  keeps the tolerances it was decided on.
