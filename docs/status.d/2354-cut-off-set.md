---
section: must-know
---
- New event type `CUT_OFF_SET` (#2354): a document, VGM, gate, customs or other cut-off a person recorded for one leg of a shipment (legSeq, kind, cutoffAt, optional note), family `shipments` in the security pack. No migration. A cut-off exists only where a person recorded it — never assume one from the departure time, mode, place or a past leg; a leg with none recorded is not checked, not safe. The latest record for a shipment, leg and kind stands. `recordedCutOffs` in `kernel/cutoffwatch.ts` is the one reading of the event: the watch and the app feed both use it, so the starter app shows recorded cut-offs from the same reading, beside plan rows where none is recorded.
