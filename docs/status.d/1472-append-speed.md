---
section: session-log
---
- Append scans (#1472): the two remainders #1715 named — `eventVersions` about 25 ms per append and `projectWith` regrouping about 45 ms at 10,000 (seed 1472, 105,332 events) — now fingerprint and group only the appended tail after an identity check on the kept log (under 1 ms); a touched type’s or shipment’s entry is copied first, and a shorter, replaced, middle-inserted or divergent log, or an older snapshot reused after its grouping was extended, is scanned/grouped in full. Busy-machine minima at 10,000: `eventVersions` append about 2 ms, `projectWith` append about 26 ms, against about 96 ms and 125 ms before; seeded versions/shipment hashes at 2,000 unchanged and every step checked against a full scan/replay (`scale1472appendtest`).
