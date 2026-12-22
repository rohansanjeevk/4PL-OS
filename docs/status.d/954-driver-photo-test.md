---
section: must-know
---
- #954 (agent team): new `KernelApi` action `attachSamplePhotos(shipmentId)` (sandbox only, practice shipments only;
  throws otherwise) writes two `POD_CAPTURED` events from source `sim` with photo paths under `sample/`
  (`kernel/samplephotos.ts`). `Picture` draws a sample path itself, and `suggestDamage` sends a sample photo to Claude
  as a PNG instead of reading private storage. No new event type; live photos unchanged.
