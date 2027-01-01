---
section: session-log
---
- Prediction quality speed (#1472): day labels in `kernel/predscore.ts` are cached per UTC day and scorecard week buckets push instead of spread-copying; `scoreClaims` about 2,005 ms to about 523 ms offline at 10,000 simulated shipments, claims identical (seeded hash in `scale1472predtest`).
