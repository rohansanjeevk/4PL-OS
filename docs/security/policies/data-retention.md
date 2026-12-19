**DRAFT – not adopted.** Owner to review, adopt and date. Periods below are proposals; the customer, as Data
Fiduciary, sets its own periods in the data processing agreement, and a lawyer should confirm any legal minimums
(for example tax and transport records).

# Data retention and deletion policy

| | |
|---|---|
| Owner | The founder |
| Applies to | All data held in the hosted product and in vendor services |
| Review | Every 12 months |

## 1. Principles

- Keep personal data only as long as the purpose needs it, then delete it or make it anonymous.
- When a customer's contract ends, return its data on request and then delete it.
- Deletion must reach copies: the 30-day backup history, Storage, and the browser copies.

## 2. Current state

Today almost nothing is deleted on a schedule (see `docs/security/data-map.md`). Only the backup history is purged
after 30 days (`supabase/migrations/20261218020000_backups.sql`). The event log is append-only by design, so deleting
one person's data from it needs a deliberate method (section 4).

## 3. Proposed schedule

| Data | Proposed period | Then | Needs building |
|---|---|---|---|
| Event log and archive (shipments, orders, invoices) | Contract term plus 8 years for financial records, or the customer's choice; lawyer to confirm | Delete the team, or anonymise personal fields | Team deletion procedure |
| Driver phone numbers (tender answers) | 90 days after delivery | Remove from link rows; redact in events | Yes |
| POD photos and signatures (`pod` bucket) | Customer's choice; default 2 years after delivery | Delete the files; keep the hash in the event | Yes |
| POD receiver names and shared locations | Same as POD files | Redact | Yes |
| EDI files (`edi` bucket) | 1 year after processing | Delete; keep `edi_files` row with hash | Yes |
| `ai_calls` | 13 months | Delete | Scheduled job |
| `notifications` | 90 days | Delete | Scheduled job |
| `worker_runs` | 90 days | Delete | Scheduled job |
| Expired link rows (`action_links`, `pod_links`, `tender_links`, `tracking_links`) | 90 days after expiry | Delete | Scheduled job |
| Backup history | 30 days | Purged | In place |
| Accounts of removed members and client users | 30 days after removal | Delete from Supabase Auth | Procedure |
| Browser copy (IndexedDB) | Until sign-out | Deleted | In place |
| GitHub Actions logs and artifacts | Platform default (**to confirm**) | – | Never put customer data in them |

## 4. Deleting from an append-only log

Options to decide with the customer and a lawyer:

1. Delete the whole team at contract end (simplest; the team row cascades to its data).
2. For one person's request: write a redaction event and remove the personal field from stored documents under a
   recorded, service-role procedure. This breaks the hash chain for that shipment by design; record the redaction so a
   later verification explains the break.
3. Keep personal fields out of events where possible (store a reference, keep the value in a deletable table).

## 5. Requests from people

Requests to see, correct or erase personal data come through the customer (Data Fiduciary). We help within the time
the data processing agreement sets (draft: 10 working days).
