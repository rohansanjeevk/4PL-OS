---
section: must-know
---
- #1525 (Apps and setup builder, cloud): new `kernel/setupreader.ts`, off by `CLAUDE_READS_SETUP`; leave it off until the owner has agreed a budget and the test in `docs/SETUP_CREW.md` has been run. `Told` has two new optional members, `read` (the lines behind an answer of Claude's) and `columns` (what a sheet with new headings holds), `Item` has `read`, and `Crew` has `unknown`, the sheets no rule could name. `askSetupReader()` in `aitasks.ts` is the only call. No event is written.
