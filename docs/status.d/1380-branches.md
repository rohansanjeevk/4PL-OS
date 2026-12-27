---
section: must-know
---
- #1380 (third builder, branches): new `Backend` member `branch?: BranchInfo` and new `KernelApi` member `branch`
  (null outside one). `src/kernel/branches.ts` keeps the list (local storage) and the branch open in a tab (session
  storage); entering or leaving reloads the page. The kernel wraps its backend with `wrapBackend` at connect, and inside
  a branch runs as the workspace it was made from (the switch does nothing): a branch of live gets no practice data and
  no simulator. Its clock may be moved on all the same (it is not the live workspace), and every write goes to the
  branch's own layer, never to the workspace. `kernel/ai.ts` gives no model (`getSample` null), no MCP and `connectorsHere()` false
  inside a branch. The branch's own clock lead is `aheadOf(id)`; `runForward(days)` refuses outside a branch.
