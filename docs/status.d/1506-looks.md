---
section: must-know
---
- #1506 (artifact session): a look is `data-look` on the page plus a stylesheet in `src/ui/looks` that sets every colour token
  of `src/index.css` again. A new colour token there needs a value in each look (`tests/logic/looktest.ts` says which is
  missing). New screens need nothing: use the tokens and the named sizes. `main` carries `data-route`. Whatever reads a colour in script watches `data-look` as well as
  `data-theme` (`usePageColour`). No event, seam or `KernelApi` change.
