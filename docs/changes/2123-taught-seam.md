## `/?try` first screen: taught-routine lists stay off it (#2123)

The kernel imported `isTaughtDoc` and the agents registry imported `withTaught` from
`kernel/agents/taughtlist.ts`, pulling its fixed lists, validation and projection into the first
download although only the agents screens show them. Those two helpers, with `TAUGHT_ACTIONS`,
`TAUGHT_DESKS` and `isTaughtId`, move unchanged to the light seam `kernel/agents/taughtseam.ts`;
`taughtlist.ts` re-exports them, so existing callers and tests are unchanged. Pinned in
`firstscreentest.ts`, appended to main's current copy.

Measured with a local artifact build before and after in the same checkout (index.html + script +
stylesheet; the base predates several merged #2123 slices, so absolutes have moved and this saving
stacks): 1,496,880 bytes (1,462 KB) -> 1,483,588 bytes (1,449 KB), about 13 KB less before first
paint. No test loosened.
