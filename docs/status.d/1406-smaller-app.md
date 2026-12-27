---
section: must-know
---
- #1406 (artifact session): **the team's menu** (`kernel/menu.ts`, `ui/menu.tsx`, card `ui/TeamMenu.tsx` on Home). No new event
  type and no migration: `PATH_DEFAULT_SET` (admin only) gains `scope: 'team', key: 'menu', menu: {package, apps} | null`;
  latest wins, null shows everything. `PACKAGES` in `menu.ts` is the one list of ready-made menus, each made of `PATHS` less
  some apps, so a new app or tab goes in `paths.ts` as before. A live workspace whose log is empty or began on or after
  2026-12-27 (`MENU_SINCE`) starts with the menu for its kind; a browser test in a fresh live workspace therefore sees a
  short bar. A person's own additions are kept in their browser. The bar reads `useMenu(path).rail`; hiding is never a
  permission check, so do not use it as one. Home lists decisions waiting in hidden apps (`kernel/menuwaits.ts`) from `NEEDS`,
  the Processes hub's stages and a few queues of its own: **a new approval queue must be in one of the three**, or a menu can
  hide it.
