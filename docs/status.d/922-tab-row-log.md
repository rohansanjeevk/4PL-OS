---
section: session-log
---
- **2026-12-22 · code** – #922 (part of #826): `TabRow` (`ui/paths.tsx`) is the tab row for an app with eight views or fewer; `TabNav` is for more. Roles and names of the tabs are unchanged. Code that opens a tab for the reader uses `press` (`ui/guideTarget.ts`), not `.click()`, so it also works on the phone drop-down.
