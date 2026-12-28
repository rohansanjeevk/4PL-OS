---
section: must-know
---
- #1623 (artifact session): `connect()` in `kernel/store.ts` decides whose store opens. `can('data.write')` true: the team's;
  false: this browser's. It answers null to people outside the team, so the store itself is then asked by deleting
  `events/_may-this-person-write`, which never exists: going through is a yes, a passing failure is not settled, and any other refusal is a no (the real store
  answers `not-found`). On the artifact a colleague set to Viewer also gets a copy of their own and no longer
  sees the team's work. The store never refuses a read, it answers empty. `Backend` gains optional `onFull` and `late`. The
  words are in `kernel/keptwhere.ts`. New storage key `fourpl.sharedOpened`: this browser has opened the team's store.
