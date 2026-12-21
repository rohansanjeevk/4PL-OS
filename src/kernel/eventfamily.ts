// Security-pack families (#487; per-module maps are proposal A in builders' room #656).
//
// Every event type belongs to one family in the security pack's data map (kernel/securitypack.ts). The mapping
// lives with the event union: each kernel module exports a `…_FAMILY` map typed `Record<ItsEvent['type'],
// FamilyId>` beside its union, and securitypack.ts composes them into `EVENT_FAMILY`. A new event type therefore
// edits only its own module — it does not type-check until it is mapped there — and feature pull requests never
// edit `docs/security/pack.md`, which is refreshed in docs/publish commits (`npx tsx scripts/gen-security-pack.ts`).
// This file is a leaf (the type only) so kernel modules can name the family without importing securitypack.ts.
export type FamilyId =
  | 'shipments'
  | 'pod'
  | 'exceptions'
  | 'orders'
  | 'warehouse'
  | 'audit'
  | 'billing'
  | 'claims'
  | 'quotes'
  | 'terms'
  | 'reference'
  | 'sensors'
  | 'automation'
  | 'radar'
  | 'people'
  | 'workspace'
  | 'integrity';
