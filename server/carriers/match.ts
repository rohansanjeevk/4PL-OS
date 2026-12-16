// The one rule for writing a milestone with no person in the loop (carrier APIs #95, EDI files #105). A
// reported event becomes a MILESTONE only when it matches exactly one planned milestone: the sender runs the
// leg, the status maps to the milestone's code, and the event happened at the milestone's own place, given as
// the place's id or UN/LOCODE (not a name that happens to look alike). An actual already recorded is never
// overwritten and an "actual" in the future is not a fact. Anything else is left for a person (CLAUDE.md rule 7).
import { LOCATIONS } from '../../src/kernel/ref';
import type { LegState, MilestoneCode } from '../../src/kernel/types';

export interface Reported {
  code: MilestoneCode;
  classifier: 'ACT' | 'EST';
  at: number;
  place: string; // the place's id, UN/LOCODE or full name, as sent
}

export type Match = { kind: 'new'; locationId: string } | { kind: 'known' } | { kind: 'unmatched'; why: string };

/** A place given by its id, its code or its full name, exactly; undefined for anything else (no partial names,
 *  no aliases: those are for a person to confirm). */
export function exactPlace(raw: string | undefined): string | undefined {
  const r = raw?.trim().toUpperCase();
  if (!r) return undefined;
  return LOCATIONS.find((l) => l.id === r || l.code.toUpperCase() === r || l.name.toUpperCase() === r)?.id;
}

export function matchMilestone(leg: LegState, ev: Reported, now: number): Match {
  if (!Number.isFinite(ev.at)) return { kind: 'unmatched', why: 'no readable time' };
  const where = exactPlace(ev.place);
  if (!where) return { kind: 'unmatched', why: `unknown place "${ev.place}"` };
  const ms = leg.milestones.filter((m) => m.code === ev.code && m.locationId === where);
  if (ms.length !== 1) return { kind: 'unmatched', why: `no planned "${ev.code.toLowerCase()}" at ${where} on this leg` };
  const m = ms[0];
  if (ev.classifier === 'ACT' && ev.at > now + 2 * 3600_000) return { kind: 'unmatched', why: 'an actual time in the future' };
  if (m.act != null) return { kind: 'known' }; // an actual is never overwritten, and an estimate after it means nothing
  if (ev.classifier === 'EST' && m.est === ev.at) return { kind: 'known' };
  return { kind: 'new', locationId: where };
}
