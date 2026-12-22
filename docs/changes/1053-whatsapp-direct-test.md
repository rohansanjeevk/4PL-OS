## Test the WhatsApp practice parser directly (#1053)

A new logic test imports `src/kernel/whatsapp.ts` directly (the existing WhatsApp test reaches it only through the intake re-export) and covers its parser boundaries: unusable message IDs, empty and overlong text, ignored non-message changes, oversized envelopes, live-workspace refusal and malformed input preparing no drafts. Sandbox/simulated practice data only; no source or live integration changed.
