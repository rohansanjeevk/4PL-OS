## Test the weather sheet boundaries (#1051)

Added `tests/logic/weathersheettest.ts`, a direct logic test for `src/kernel/weathersheet.ts`: missing required columns, a header-only sheet, an explicit end time with no extra day, the blank and unreadable issued-time edges, area-only and partial-area rows, soonest-first ordering, exactly 21 days versus one day over, a backwards window, and the sample rows at the India-time midnight boundary. No behaviour change.
