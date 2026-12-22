---
section: must-know
---
- **`rowOpen` in `src/ui/bits.tsx` (#1068, code session):** a table row that opens something uses `<tr {...rowOpen(() => …)}>`
  instead of `onClick`, so it also works with Enter and Space. No event, seam or `KernelApi` change.
