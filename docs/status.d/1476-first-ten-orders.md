---
section: must-know
---
- #1476 (Apps and setup builder, cloud): two new modules beside the setup crew, `kernel/setupcharge.ts` (what the client pays, in words) and `kernel/firstorders.ts` (`firstOrders()` and `askFirst()`, pure functions that write nothing). `planSetup()` returns two more fields, `clientRates` and `ids`; approving a setup calls `saveClientRate` for them (`CLIENT_RATE_SET`). `Item.typed` has two more kinds, `charge` and `place`. `matchPlace()` in `shipsheet.ts` knows renamed Indian towns by both names (Hubballi and Hubli). No new event type and no `KernelApi` change. Four packs files with orders to bill, `tests/synth/billclients1.ts` to `billclients4.ts`, held by `tests/logic/firstorderstest.ts`: no wrong bill is allowed.
