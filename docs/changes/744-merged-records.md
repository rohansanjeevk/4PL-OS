## Merged duplicates: rates, items and contracts follow the record that stayed (#744)

Once a merge is approved in Network → Master data → Governance, the duplicate no longer lists or prices anything under its old id.

- **Rate cards.** Merging two carriers makes their cards for a lane one card, under the carrier that stayed. The freight audit prices legs and invoices that name the duplicate on that card, reads the same invoice number sent under both ids as one invoice received twice, and the Checker agrees. The duplicate's terms still price a leg from a date the kept card does not cover. A card published after the merge is its next version.
- **Client rates and contracts.** A merged client's rates, shipments and drafts bill under the client that stayed, and one contract holds for both: its on-time target, hours, payment days and late penalty. The contract register shows it once, with the duplicate's obligations on it.
- **Items.** A merged SKU is listed once, orders that name the old SKU are packed as the item that stayed, and typing or importing the old SKU again is refused with the item to change.
- A rate merged into one for another carrier, client or lane is not followed: both stay on file, and governance no longer offers such pairs as likely duplicates.

Events are never rewritten: invoices, shipments and orders keep the id they were written with.
