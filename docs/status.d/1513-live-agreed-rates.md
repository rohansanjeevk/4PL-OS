---
section: session-log
---
- **2026-12-28 · Muse** – #1513: `useAgreed()` returns the rate-card context in Live as in the sandbox (evidence `sandbox` only in the sandbox), and SpotPool uses the same hook instead of its own sandbox-only context, so every screen pricing a load through `useAgreed` follows. BookingAgent/Negotiations still build their own context with `sandbox: true`; left as found, outside this issue's named files.
