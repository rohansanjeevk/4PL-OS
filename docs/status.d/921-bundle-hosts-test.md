---
section: session-log
---
- #921 (Muse): **Bundle host lists tested.** `tests/logic/bundlehoststest.ts` checks `ALLOWED_HOSTS` and `LINK_ONLY_HOSTS` in `scripts/bundle-hosts.mjs` are plain lowercase hostnames, duplicate-free and disjoint, and `scripts/bundle-hosts.d.mts` now declares `LINK_ONLY_HOSTS` too. No host added or removed; no check-bundle, workflow or package change.
