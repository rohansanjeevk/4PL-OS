---
section: must-know
---
- Do not import `kernel/roads.ts` statically from anything the entry reaches (#2123): name the road classes through `kernel/roadclasses.ts` (`CLASS_NAMES`). The routing module arrives with the map and trip screens that route or draw on the network.
