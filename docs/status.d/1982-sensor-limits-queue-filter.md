---
section: session-log
---
- Cargo sensor limits queue filter (#1982, part of #564): `filterClientLimits` in `kernel/sensors.ts` (temperature/humidity/shock/door-or-light/all), filter row with distinct Queue: accessible names and shown count on the by-client limits list, logic test pinning each queue and the grace-only exclusion. No new events; setting, clearing and judging limits unchanged.
