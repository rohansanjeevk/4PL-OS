## Test for the status page figures (#925)

`tests/logic/statuslibtest.ts` now covers `scripts/status-lib.mjs`, which turns the Monitor workflow's check lines and the incident issues into the public status page: malformed lines are skipped, a forced-failure test check does not count as an outage, a skipped check counts neither way, stale checks read as unknown rather than up, and incident notes come only from the Monitor bot with run links stripped and text escaped. The script itself is unchanged.
