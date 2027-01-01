---
section: must-know
---
- Do not import `kernel/panel.ts` statically from anything the entry reaches (#2123): read the wider network through `sources.network.load()` in `kernel/sources.ts`, which loads the panel on demand. `sources.network.reset()` before that load is remembered and applied on load.
