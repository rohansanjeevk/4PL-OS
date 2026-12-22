---
section: must-know
---
- #1034 (artifact session): new event `EUA_PRICE_SET` (`kernel/eucarbon.ts`, admin-only, in `ADMIN_ONLY_AWAITING_DB`;
  the database rule is a follow-up for the code session). New charge codes `ETS` and `FUELEU`, a new extra-charge unit
  `container` on rate cards, a recovery type `eu-carbon`, and `KernelApi.addPracticeCarbon`. EU rules are dated rows in
  `EU_CARBON_RULES`: a rule change is a new row with its source and the day it was read.
