## `/?try` first screen: should-cost inputs stay off it (#2123)

After the market rate sources, the next largest part of the first screen it never shows was the
should-cost inputs: `sources.ts` registered `manualCostInputs` as `sources.costInputs`, pulling
`shouldcost.ts` into the first download although only the screens that show the estimate or read
diesel prices and tolls (Should-cost, Carrier review, Landed compare, Emissions, Analytics report,
Client life QBR) read them. `sources.costInputs` is now a `load()` seam; those screens read it
through `ui/costinputs.ts` (`useCostInputs`, which waits for the feed) or await it in their async
report builders, so every figure is read exactly as before. `tests/logic/firstscreentest.ts` pins
that no static import reaches `shouldcost.ts` from the entry.

Measured with a local artifact build before and after (index.html + script + stylesheet, same
checkout; the base predates several merged #2123 slices, so absolutes have moved and this saving
stacks): 1,496,880 bytes (1,462 KB) to 1,486,058 bytes (1,451 KB), about 11 KB less before the
first paint. The denied-party list (about 4.5 KB) was measured smaller and stays for a later part.
