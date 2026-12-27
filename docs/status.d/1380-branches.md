---
section: must-know
---
- #1380 (third builder, branches): new `Backend` member `branch?: BranchInfo` and new `KernelApi` member `branch`
  (null outside one). `src/kernel/branches.ts` keeps the list (local storage) and the branch open in a tab (session
  storage); entering or leaving reloads the page. The kernel wraps its backend with `wrapBackend` at connect, and inside
  a branch runs as a sandbox (`workspace` 'sandbox', the switch does nothing), so the simulator can move it on and its
  writes are never stamped live. `kernel/ai.ts` gives no model (`getSample` null), no MCP and `connectorsHere()` false
  inside a branch. The branch's own clock lead is `aheadOf(id)`; `runForward(days)` refuses outside a branch.
