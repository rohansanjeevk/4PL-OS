---
section: session-log
---
- **2026-12-31 · Muse** – #1472 My work first-open speed: page-specific work at 10,000 shipments is ~0 ms offline (assigned queue empty in the seed); the dominant shared cost was `flatten()` re-sorting 105,332 events by comparator on every docs change (min 152 ms / median 201 ms interleaved A/B). It now radix-sorts on `recordedAt` bits with id-ordered ties (min 51 ms / median 89 ms), order proven identical by the old-code seeded hash in `scale1472myworktest` and element-for-element at 10,000 offline. Browser re-measurement of My work open/idle remains.
