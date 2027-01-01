## `/?try` first screen: practice EDI loads on demand (#2123)

The first-screen download list is index.html plus its script and stylesheet. Inside the script, the
largest part the first screen never shows was the practice EDI readers and samples
(`src/kernel/edi/practice.ts`, about 105 KB in the bundle report), pulled in statically by
`src/kernel/sources.ts` even though they run only from the Intake practice previews and the sandbox
invoice sample. `sources.practiceEdi` is now a `load()` seam like `practiceRobots` and `lenders`:
callers await it, and the readers arrive in their own file on first use.
`tests/logic/firstscreentest.ts` pins that no static import reaches them from the entry.

Measured with a local artifact build before and after: the first screen goes from 1,642,105 bytes
(1,604 KB: index.html 10,696 + script 1,517,836 + stylesheet 113,573) to 1,581,533 bytes
(1,544 KB: 10,729 + 1,457,231 + 113,573), about 59 KB less before the first paint, inside the
1,800 KB budget either way. `pnpm check:bundle` and the browser tests are unchanged. The rest of
#2123 — a throttled phone-profile timing of the whole first screen — stays open.
