## Test uncovered taxmarkets and surcharges exports directly (#1114)

Added `tests/logic/taxsurchargeexportstest.ts`, one asserting logic test for the stable exports of `src/kernel/taxmarkets.ts` and `src/kernel/surcharges.ts` that the worked-example tests did not import directly: country/label helpers, rate and entity validation, withholding, invoice-tax heads, rows and effective rate, fuel and extra validation, the fuel line, catalogue extras, place diesel prices, the week label, and the modules' constants. No behaviour change.
