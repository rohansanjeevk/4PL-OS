---
section: must-know
---
- Do not import `kernel/negotiation.ts` statically from anything the entry reaches (#2123): read `isNegotiationEvent` from `kernel/negotiationseam.ts`, and load the counter-offers on demand (`await import('./negotiation')`) inside the action or gate that needs them, or read them from a screen that already loads on demand. The gate must still run before any negotiation event is written, with nothing awaited between the guards and `held`.
