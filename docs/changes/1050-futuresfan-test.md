## Test the futures fan boundaries (futuresfan) (#1050)

`src/kernel/futuresfan.ts` had no direct test. Added `tests/logic/futuresfantest.ts` (35 assertions, direct import) covering `standsAtH`, `fanOf`, `dayShares`, `leverSteps`, `fanChange`, `shownPaths`, `fanSpan` and `daysIn` at their boundaries. Test only; no behaviour change. Assertions staged and run against the current-main module before pushing; CI runs the full suite on the PR.
