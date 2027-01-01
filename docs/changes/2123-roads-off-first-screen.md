## The road routing stays off the first screen (#2123)

`CLASS_NAMES` moved unchanged to the light seam `kernel/roadclasses.ts`: `kernel/roadtime.ts`, which the kernel loads for every trip estimate, imported only those four class names from `kernel/roads.ts` and so downloaded the whole routing and decoding module with the first screen. `roads.ts` re-exports the names, so the map and trip screens and their tests are unchanged.
