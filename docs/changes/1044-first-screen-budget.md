## The first screen is 59 KB lighter, and has a size budget (#1044)

What the artifact downloads before its first screen had grown from 1,764 KB to 1,854 KB between the two publishes of
22 December. Most of it (about 53 KB) was the whole supply planner (`supplyplan.ts`, `demand.ts`, `demandfc.ts`,
`transfercost.ts`, `lanecost.ts`), pulled in because the Supabase provider imported one small link helper from it.
That helper now lives in `src/kernel/supplylink.ts`. The sample driver photos load when they are used, and the
practice WhatsApp sample is imported from `whatsapp.ts` instead of being re-exported through `intake.ts`. The first
screen is now 1,795 KB. `pnpm check:bundle` fails a build over 1,820 KB (`FIRST_SCREEN_BUDGET` in
`scripts/bundle-limit.mjs`), so the next growth of that size fails its own pull request.
