---
section: session-log
---
- **2027-01-02 · artifact session** – **Saving never waits for a file (#2263).** `put` imports `liveprice.ts` and `credit.ts` statically again. Rule for everyone: what every write is checked against is a static import; only a check for some kinds of event may load on demand, inside the `try` in `put`.
