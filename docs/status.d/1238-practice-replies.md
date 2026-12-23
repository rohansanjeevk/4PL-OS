---
section: must-know
---
- #1238 (artifact session): `DOC_ATTACHED` takes an optional `replaces` (the id of a paper of the same kind on that shipment). `projectDocs` then leaves the old paper out of `docs` and lists it in `replaced`; new `KernelApi` member `replacedDocs`. `StagingItem` has an optional `papers` (an answer to a customs request), and `toEvents` turns it into `DOC_ATTACHED`. `intake.post` may now also write `DOC_ATTACHED`. `customsReadiness` takes `asked` and `answers`, and returns `waiting` beside `drafts`; reminders apply in Live too. The sandbox's answers come from `kernel/practicereplies.ts`, staged by the kernel with fixed ids, only where the workspace is the sandbox. An e-way bill's new validity still cannot be recorded (#1220).
