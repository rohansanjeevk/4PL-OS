## Customs tariff book stays off the first screen (#2123)

`sources.ts` imported the tariff book to answer `sources.tariff.table()`, pulling it into the `/?try` first
download although only customs screens show it. `sources.tariff` is now a `load()` seam and the synchronous
`dutyTable` reader lives in `kernel/tariff.ts`, imported by the screens that show duty. First screen
1,496,880 -> 1,483,588 bytes (1,462 -> 1,449 KB) on the measured base; the saving stacks with the other
#2123 slices.
