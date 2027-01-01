---
section: must-know
---
- **Tests must not carry fixed dates that become past** (#879): fill date fields from `Date.now()`. `CLOCK_AT=2027-01-04 pnpm test`
  runs the unit tests on another day. The simulated ERP now sends dates year first (`2027-01-03 01:30`); a practice
  connection saved earlier may show a one-off change of date format in feed health.
