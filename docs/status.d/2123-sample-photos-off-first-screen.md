---
section: session-log
---
- **2027-01-02 · Muse** – #2123 sample driver photos off the first screen: the kernel loads `kernel/samplephotos.ts` on demand inside `suggestDamage` and `attachSamplePhotos`, so `samplephotos.ts`, `podlink.ts` and `privacy.ts` no longer download with `/?try`. Held until #2224 merges; open it then with both shared files started from that main.
