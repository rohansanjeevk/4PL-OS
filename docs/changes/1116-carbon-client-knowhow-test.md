## Test uncovered stable exports of carbonfactors, clientcontract and knowhow (#1116)

Added `tests/logic/carbonclientknowhowtest.ts` (46 assertions) covering the stable exports the existing tests did not reach: factor validity, identity, labels and matching in `carbonfactors.ts`; term/clock keys, `clockParts`, `renewalOf`, `termLabel` and the reader prompt in `clientcontract.ts`; and constants, `topicLabel`, `isPerson`, `personName`, `share`, `hoursOf`, `people`, `practiceMark`, `publishedFor` and `stepText` in `knowhow.ts`. Test and note files only; no behaviour change.
