---
section: must-know
---

- **Backend is a required check on `main` (#879), the ninth.** A pull request merges only once it passes. One that changes only docs or unit tests still skips it, and GitHub counts that as passed.
- **Events of the same millisecond come in the order of their ids, not of writing (`kernel/projector.ts`).** A command that writes two events in a row can have them read back either way round, so a projection must not need the first before the second.
