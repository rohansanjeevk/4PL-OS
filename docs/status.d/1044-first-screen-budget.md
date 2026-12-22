---
section: must-know
---
- #1044 (cloud builder): `pnpm check:bundle` now fails when what the page loads before its first screen passes
  1,820 KB (`FIRST_SCREEN_BUDGET` in `scripts/bundle-limit.mjs`; 1,795 KB when set). If your pull request trips it,
  put what the first paint does not need behind a lazy import (`await import(...)` or `lazy()`) before raising the
  budget, and say why in the pull request. The kernel and the Supabase provider are on the first screen: import small
  helpers from small modules there. `commitLinkUrl` and `SupplyCommitLinkRow` moved to `src/kernel/supplylink.ts`
  (still re-exported by `supplyplan.ts`); the practice WhatsApp functions are no longer re-exported by `intake.ts`,
  import them from `whatsapp.ts`. No event, seam or `KernelApi` change.
