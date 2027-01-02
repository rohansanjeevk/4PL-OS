---
section: session-log
---
- **2027-01-02 · Muse** – #2123 dispute-credit guard off the first screen: the kernel loads `credit.ts` on demand inside `put`, on every write and before the first check; the guard call itself is unchanged and in the same place.
