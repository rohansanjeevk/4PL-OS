---
section: must-know
---
- #1625 (artifact session): `kernel/practice.ts` is imported first in `main.tsx`. At `/?try` on a build with a Supabase setting,
  with nobody signed in, it swaps the page's `localStorage` and `sessionStorage` for a prefixed view (`practice/`), so any new
  key is kept apart by itself; only the look is shared. `inPractice` is true there. The Supabase client is not loaded and page
  errors are not reported. Share tags come from `vite.config.ts`, because the artifact may not name an outside host; the
  picture `/check-share.png` comes with #1621. The key #1623 calls `fourpl.team` is now
  `fourpl.sharedOpened` (the old one is still read), as the sign-in uses that name for the chosen team. `tests/backend/try.spec.ts` needs a build with the setting, not a database.
