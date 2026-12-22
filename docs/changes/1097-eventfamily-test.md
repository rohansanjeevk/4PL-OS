## Test the event family leaf type (#1097)

`tests/logic/eventfamilytest.ts` source-scans `src/kernel/eventfamily.ts`: every named family is described in the security pack and holds a mapped event type, and the leaf stays import-free. Test and note files only; no behaviour change.
