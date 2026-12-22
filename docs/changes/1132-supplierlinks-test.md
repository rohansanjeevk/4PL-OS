## Backend supplierlinks test no longer fails when a timestamp contains 999 (#1132)

`tests/backend/supplierlinks.test.ts` now parses the supplier link reply and asserts the price, client and other-order fields are absent (exact reply/view keys, no `price`/`unitPrice`/`clientId`/`id` key anywhere, and neither price nor the other order among the values), instead of searching the reply text for `999`/`4321`, which a millisecond timestamp can contain by chance. Test and note files only; no behaviour change. Closes the duplicate #1137 as well.
