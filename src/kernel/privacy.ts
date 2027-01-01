// Personal data kept only as long as needed (#392). Driver phone numbers, the receiver's name taken with a delivery
// signature, the phone's location, delivery photos and signatures, and cargo sensor readings are each kept for a
// period an admin sets (RETENTION_SET), from when they were recorded. The scheduled worker then purges them: a field
// in an event is replaced by its commitment (kernel/chain.ts), so the tamper-evident history still verifies; for a
// photo or signature the file is deleted from storage first, and the field that pointed to it is replaced the same
// way. Each run that removes anything records what kinds and how many (PERSONAL_DATA_PURGED), never the data.
//
// The periods below are this product's starting values, chosen to keep delivery evidence through a typical claim
// window. They are not legal advice and not a statement of what any law requires: the admin sets the team's own.
import { PERSONAL_FIELDS, commitment, isPurged } from './chain';
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';

const D = 864e5;

export const KINDS = ['driverPhone', 'signature', 'location', 'photo', 'sensorReadings'] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, string> = {
  driverPhone: "Driver's phone number",
  signature: "Receiver's signature and name",
  location: "Phone's location at delivery",
  photo: 'Delivery photo',
  sensorReadings: 'Cargo sensor readings',
};
/** days kept from when it was recorded, unless the admin sets otherwise */
export const DEFAULT_DAYS: Record<Kind, number> = { driverPhone: 90, signature: 365, location: 90, photo: 365, sensorReadings: 365 };
export const MIN_DAYS = 1;
export const MAX_DAYS = 3650;
/** most events purged in one run, so a run stays well inside its time */
export const MAX_EVENTS_PER_RUN = 2000;

export type PrivacyEvent =
  | { type: 'RETENTION_SET'; days: Partial<Record<Kind, number>> }
  | { type: 'PERSONAL_DATA_PURGED'; counts: Partial<Record<Kind, number>>; events: number; files: number; olderThan: Record<Kind, number> };

export interface Retention {
  days: Record<Kind, number>;
  setBy?: string;
  setAt?: number;
}
const clampDays = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(n))) : undefined);
/** The team's retention periods: the latest RETENTION_SET over the defaults. */
export function projectRetention(events: Iterable<{ type: string; recordedAt: number; actor: string }>): Retention {
  const r: Retention = { days: { ...DEFAULT_DAYS } };
  for (const e of events) {
    if (e.type !== 'RETENTION_SET') continue;
    const d = (e as unknown as { days?: Record<string, unknown> }).days ?? {};
    const days = { ...DEFAULT_DAYS };
    for (const k of KINDS) days[k] = clampDays(d[k]) ?? DEFAULT_DAYS[k];
    Object.assign(r, { days, setBy: e.actor, setAt: e.recordedAt });
  }
  return r;
}
/** Which personal-data kinds the retention list shows (#2000, part of #564). */
export type RetentionQueue = 'changed' | 'default' | 'year' | 'under-year' | 'all';
/** The kinds in one queue, from the same days and default facts each row states:
 *  changed and at-the-default partition the list, as do a year or more and under a year.
 *  A kind kept exactly 365 days is in the year queue, never under a year. The order given is kept. */
export function filterRetentionKinds<T extends { kind: Kind; days: number }>(rows: readonly T[], queue: RetentionQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((x) => (queue === 'changed' ? x.days !== DEFAULT_DAYS[x.kind] : queue === 'default' ? x.days === DEFAULT_DAYS[x.kind] : queue === 'year' ? x.days >= 365 : x.days < 365));
}
const due = (e: KernelEvent, kind: Kind, r: Retention, now: number) => now - e.recordedAt > r.days[kind] * D;

/** The fields of one event to purge now: present, not yet purged, and older than their period. */
export function fieldsDue(e: KernelEvent, r: Retention, now: number): { field: string; kind: Kind }[] {
  const o = e as unknown as Record<string, unknown>;
  return (PERSONAL_FIELDS[e.type] ?? []).filter(({ field, kind }) => o[field] !== undefined && o[field] !== null && !isPurged(o[field]) && due(e, kind as Kind, r, now)) as { field: string; kind: Kind }[];
}
/** The event with the given fields replaced by their commitments: its chain links are unchanged. */
export async function redact(e: KernelEvent, fields: string[]): Promise<KernelEvent> {
  const o = { ...(e as unknown as Record<string, unknown>) };
  for (const f of fields) if (o[f] !== undefined) o[f] = { $purged: await commitment(e, o[f]) };
  return o as unknown as KernelEvent;
}

/** A personal field as it can be shown: undefined once purged. */
export const kept = <T,>(v: T | { $purged: string } | undefined): T | undefined => (isPurged(v) ? undefined : (v as T | undefined));
export const REMOVED = 'removed after its retention period';
/** A name or number to show, or the words saying it was removed. */
export const shownText = (v: unknown): string => (typeof v === 'string' ? v : isPurged(v) ? `(${REMOVED})` : '');

/** Security-pack family of each PrivacyEvent event (#487): a new type does not type-check until it is mapped here. Feature
 *  pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const PRIVACY_EVENT_FAMILY: Record<PrivacyEvent['type'], FamilyId> = {
  RETENTION_SET: 'people',
  PERSONAL_DATA_PURGED: 'people',
};
