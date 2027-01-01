## Agents' figures stay off the first screen (#2123)

Next part of the try page's first screen it never shows: the control room's agent figures
(`kernel/agents/figures.ts`) and the triage and outreach projections they read. The header chip on
every screen imported the small `actingAlone` helper from figures.ts, and that pulled all of it into
the first download although only the agents screens show the figures.

- `actingAlone` moved unchanged to `kernel/agents/actingalone.ts`; the header chip imports it from
  there and figures.ts re-exports it, so its other readers are unchanged. Must-know seam note
  included.
- Pinned in `tests/logic/firstscreentest.ts`: no static import may reach figures.ts, triage.ts or
  outreach.ts from the entry.
- First screen (index.html plus its script and stylesheet, local artifact build): 1,496,880 bytes
  (1,462 KB) -> 1,482,191 bytes (1,447 KB), about 15 KB less before the first paint. That base is
  main before #2191/#2193/#2181 land, so the saving stacks with theirs. Measured actual, not the
  detailed report: Parcel lists figures.ts, triage.ts and outreach.ts at 7.59 + 8.67 + 22.66 kB
  before minifying and tree-shaking.
