---
section: session-log
---
- **2026-12-23 · artifact session** – #1170 Sim & data uses container queries (`[container-type:inline-size]` on the
  page, `[@container(min-width:…)]:` on its columns and on `JumpList`) in place of `lg:`/`xl:`. A `JumpList` on another
  page needs a container above it, or it stays a drop-down. Browser check: `tests/browser/panewidth.spec.ts`.
