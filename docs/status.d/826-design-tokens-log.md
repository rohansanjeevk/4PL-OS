---
section: session-log
---
- **2026-12-22 · code** – #826 (design system), part 1: use the names in `docs/DESIGN.md` (`text-body`, `rounded-control`, `shadow-rest`…) in new
  code. Older sizes and radii (`text-[12.5px]`, `rounded-[4px]`) resolve to the nearest step in `index.css`; swap them when you touch a screen,
  not in bulk. Next: the most used screens, then the tab bars in Analytics, Audit and Orders.
