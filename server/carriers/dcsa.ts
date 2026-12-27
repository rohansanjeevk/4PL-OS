// DCSA Track & Trace 2.2 events -> the kernel's MILESTONE events (issue #95). Pure: no network, no clock.
//
// Which DCSA event is which milestone comes from STD_CODE in kernel/ref.ts (one definition, rule 9):
//   ocean: RECEIVED = EQ GTIN, LOADED = EQ LOAD, DEPARTED = TR DEPA, ARRIVED = TR ARRI, DISCHARGED = EQ DISC,
//          AVAILABLE = EQ GTOT
// An event becomes a milestone only when it matches one planned milestone exactly: the carrier runs the leg,
// the code maps, and the event's UN/LOCODE is the milestone's place. Anything else (a transshipment port, an
// empty container move, a planned time, a place we do not know) is counted as unmatched and left out: a
// live shipment never gets a guessed fact (CLAUDE.md rule 7). An actual already recorded is never overwritten.
//
// Planned times (PLN) are left out, except for a carrier whose entry in CARRIERS sets `plannedAsExpected`
// (#1252): CMA CGM sends a vessel's arrival only as ACT and PLN, never EST. For those, the latest PLN arrival
// at a place (by eventCreatedDateTime) is recorded as the expected arrival, with a note saying it is the
// carrier's schedule and when it was given. An ACT or EST for the same arrival in the same answer beats it, an
// actual already recorded is never overwritten, and our own planned time is not touched (an EST milestone
// sets the expected time only).
import { STD_CODE } from '../../src/kernel/ref';
import { evtId } from '../../src/kernel/ids';
import { exactPlace, matchMilestone } from './match';
import type { KernelEvent, MilestoneCode, ShipmentState } from '../../src/kernel/types';

/** The fields of a DCSA 2.2 event this connector reads (camelCase, as carriers send them). */
export interface DcsaEvent {
  eventType?: string; // EQUIPMENT | TRANSPORT | SHIPMENT
  eventClassifierCode?: string; // ACT | EST | PLN
  eventDateTime?: string;
  eventCreatedDateTime?: string;
  equipmentEventTypeCode?: string; // LOAD DISC GTIN GTOT STUF STRP PICK DROP
  transportEventTypeCode?: string; // ARRI DEPA
  equipmentReference?: string;
  emptyIndicatorCode?: string; // EMPTY | LADEN
  eventLocation?: { UNLocationCode?: string };
  transportCall?: { UNLocationCode?: string; modeOfTransport?: string; location?: { UNLocationCode?: string } };
  carrierSpecificData?: { internalEventCode?: string }; // CMA CGM: PVA / PVD for a vessel's arrival / departure
}

// STD_CODE reversed: "DCSA EQ LOAD" -> LOADED
const BY_DCSA = new Map<string, MilestoneCode>();
for (const [code, std] of Object.entries(STD_CODE.ocean ?? {})) {
  const m = /^DCSA (EQ|TR) ([A-Z]{4})$/.exec(std ?? '');
  if (m) BY_DCSA.set(`${m[1] === 'EQ' ? 'EQUIPMENT' : 'TRANSPORT'}:${m[2]}`, code as MilestoneCode);
}

export function milestoneOf(e: DcsaEvent): MilestoneCode | null {
  if (e.eventType === 'EQUIPMENT' && e.equipmentEventTypeCode) return BY_DCSA.get(`EQUIPMENT:${e.equipmentEventTypeCode}`) ?? null;
  if (e.eventType === 'TRANSPORT' && e.transportEventTypeCode) return BY_DCSA.get(`TRANSPORT:${e.transportEventTypeCode}`) ?? null;
  return null;
}

const placeOf = (e: DcsaEvent) => e.eventLocation?.UNLocationCode ?? e.transportCall?.UNLocationCode ?? e.transportCall?.location?.UNLocationCode;

export interface Matched {
  events: KernelEvent[];
  unmatched: number;
  skipped: number; // already known: the same actual, or an actual recorded by someone else
}

export interface ConnectorOptions {
  /** read the latest PLN vessel arrival as the carrier's expected arrival (Carrier.plannedAsExpected) */
  plannedAsExpected?: boolean;
}

const fmtUtc = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

/** The PLN arrivals to read as expected: per place, the latest given (by eventCreatedDateTime, then the order
 *  in the answer), and only where the answer has no ACT or EST for that arrival. */
function plannedArrivals(raw: DcsaEvent[]): Set<DcsaEvent> {
  const latest = new Map<string, { e: DcsaEvent; created: number }>();
  const better = new Set<string>();
  for (const e of raw) {
    if (milestoneOf(e) !== 'ARRIVED') continue;
    const where = placeOf(e);
    if (!where) continue;
    const key = exactPlace(where) ?? where.trim().toUpperCase();
    if (e.eventClassifierCode === 'ACT' || e.eventClassifierCode === 'EST') better.add(key);
    if (e.eventClassifierCode !== 'PLN' || !Number.isFinite(Date.parse(e.eventDateTime ?? ''))) continue;
    const created = Date.parse(e.eventCreatedDateTime ?? '');
    const c = Number.isFinite(created) ? created : -Infinity;
    const had = latest.get(key);
    if (!had || c >= had.created) latest.set(key, { e, created: c });
  }
  return new Set([...latest].filter(([key]) => !better.has(key)).map(([, v]) => v.e));
}

/** Turn one shipment's carrier events into milestones for one of its legs. */
export function toMilestones(s: ShipmentState, legSeq: number, scac: string, carrierName: string, raw: DcsaEvent[], now: number, opts: ConnectorOptions = {}): Matched {
  const leg = s.legs.find((l) => l.seq === legSeq);
  const out: Matched = { events: [], unmatched: 0, skipped: 0 };
  if (!leg) return { ...out, unmatched: raw.length };
  const planned = opts.plannedAsExpected ? plannedArrivals(raw) : new Set<DcsaEvent>();
  for (const e of raw) {
    const code = milestoneOf(e);
    const at = Date.parse(e.eventDateTime ?? '');
    const where = placeOf(e);
    const fromPlan = e.eventClassifierCode === 'PLN' && planned.has(e);
    const classifier = e.eventClassifierCode === 'ACT' ? 'ACT' : e.eventClassifierCode === 'EST' || fromPlan ? 'EST' : null;
    // an empty box moving is not this shipment's cargo
    if (!code || !classifier || !where || !Number.isFinite(at) || e.emptyIndicatorCode === 'EMPTY') {
      out.unmatched++;
      continue;
    }
    const m = matchMilestone(leg, { code, classifier, at, place: where }, now);
    if (m.kind === 'known') {
      out.skipped++;
      continue;
    }
    if (m.kind === 'unmatched') {
      out.unmatched++;
      continue;
    }
    out.events.push({
      id: evtId('carrier', scac, s.id, legSeq, code, fromPlan ? 'PLN' : classifier, at),
      aggregateId: s.id,
      shipmentId: s.id,
      type: 'MILESTONE',
      classifier,
      code,
      legSeq,
      at,
      locationId: m.locationId,
      note: fromPlan ? plannedNote(carrierName, e) : `From ${carrierName} tracking (DCSA ${e.eventType === 'TRANSPORT' ? e.transportEventTypeCode : e.equipmentEventTypeCode}${classifier === 'EST' ? ', estimate' : ''})`,
      occurredAt: at,
      recordedAt: now,
      source: 'system',
      actor: `carrier:${scac}`,
      ws: 'live',
    } as KernelEvent);
  }
  return out;
}

function plannedNote(carrierName: string, e: DcsaEvent): string {
  const given = Date.parse(e.eventCreatedDateTime ?? '');
  const when = Number.isFinite(given) ? `given ${fmtUtc(given)}` : 'when it was given is not stated';
  return `From ${carrierName} tracking (DCSA ARRI, planned): the carrier's own schedule, ${when}; read as the expected arrival, not a fact`;
}

/** What to ask a carrier about one leg: the container if we know it, else the bill of lading. */
export function trackingRef(s: ShipmentState, legSeq: number): { kind: 'equipment' | 'document'; ref: string } | null {
  const leg = s.legs.find((l) => l.seq === legSeq);
  const box = String(leg?.details?.container ?? s.plan.refs?.Container ?? '').trim().toUpperCase();
  if (/^[A-Z]{4}\d{7}$/.test(box)) return { kind: 'equipment', ref: box };
  const mbl = String(s.plan.refs?.MBL ?? '').trim();
  return mbl ? { kind: 'document', ref: mbl } : null;
}
