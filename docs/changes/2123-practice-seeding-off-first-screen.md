## The practice seeding stays off the first screen (#2123)

`kernel/kernel.tsx` imported `sampleSeed` from `kernel/samplecards.ts`, `practicePrices` from `kernel/mlratepractice.ts` and `practiceHandling` from `kernel/knowhowpractice.ts`, although all three only seed practice data in the sandbox, so they downloaded with the first screen. The seeding actions and effect now load them on demand, rechecking the workspace after the load; nothing else changes.
