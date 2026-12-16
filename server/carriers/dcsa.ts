// DCSA Track & Trace 2.2 events -> the kernel's MILESTONE events (issue #95). Pure: no network, no clock.
//
// Which DCSA event is which milestone comes from STD_CODE in kernel/ref.ts (one definition, rule 9):
//   ocean: RECEIVED = EQ GTIN, LOADED = EQ LOAD, DEPARTED = TR DEPA, ARRIVED = TR ARRI, DISCHARGED = EQ DISC,
//          AVAILABLE = EQ GTOT
// An event becomes a milestone only when it matches one planned milestone exactly: the carrier runs the leg,
// the code maps, and the event's UN/LOCODE is the milestone's place. Anything else (a transshipment port, an
// empty container move, a planned time, a place we do not know) is counted as unmatched and left out: a
// live shipment never gets a guessed fact (CLAUDE.md rule 7). An actual already recorded is never overwritten.
import { STD_CODE } from '../../src/kernel/ref';
import { evtId } from '../../src/kernel/ids';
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

/** Turn one shipment's carrier events into milestones for one of its legs. */
export function toMilestones(s: ShipmentState, legSeq: number, scac: string, carrierName: string, raw: DcsaEvent[], now: number): Matched {
  const leg = s.legs.find((l) => l.seq === legSeq);
  const out: Matched = { events: [], unmatched: 0, skipped: 0 };
  if (!leg) return { ...out, unmatched: raw.length };
  for (const e of raw) {
    const code = milestoneOf(e);
    const at = Date.parse(e.eventDateTime ?? '');
    const where = placeOf(e);
    const classifier = e.eventClassifierCode === 'ACT' ? 'ACT' : e.eventClassifierCode === 'EST' ? 'EST' : null;
    // an empty box moving is not this shipment's cargo
    if (!code || !classifier || !where || !Number.isFinite(at) || e.emptyIndicatorCode === 'EMPTY') {
      out.unmatched++;
      continue;
    }
    const ms = leg.milestones.filter((m) => m.code === code && m.locationId === where);
    if (ms.length !== 1) {
      out.unmatched++;
      continue;
    }
    const m = ms[0];
    if (classifier === 'ACT' && at > now + 2 * 3600_000) {
      out.unmatched++; // an "actual" in the future is not a fact
      continue;
    }
    if (classifier === 'ACT' && m.act != null) {
      out.skipped++;
      continue;
    }
    if (classifier === 'EST' && (m.act != null || m.est === at)) {
      out.skipped++;
      continue;
    }
    out.events.push({
      id: evtId('carrier', scac, s.id, legSeq, code, classifier, at),
      aggregateId: s.id,
      shipmentId: s.id,
      type: 'MILESTONE',
      classifier,
      code,
      legSeq,
      at,
      locationId: where,
      note: `From ${carrierName} tracking (DCSA ${e.eventType === 'TRANSPORT' ? e.transportEventTypeCode : e.equipmentEventTypeCode}${classifier === 'EST' ? ', estimate' : ''})`,
      occurredAt: at,
      recordedAt: now,
      source: 'system',
      actor: `carrier:${scac}`,
      ws: 'live',
    } as KernelEvent);
  }
  return out;
}

/** What to ask a carrier about one leg: the container if we know it, else the bill of lading. */
export function trackingRef(s: ShipmentState, legSeq: number): { kind: 'equipment' | 'document'; ref: string } | null {
  const leg = s.legs.find((l) => l.seq === legSeq);
  const box = String(leg?.details?.container ?? s.plan.refs?.Container ?? '').trim().toUpperCase();
  if (/^[A-Z]{4}\d{7}$/.test(box)) return { kind: 'equipment', ref: box };
  const mbl = String(s.plan.refs?.MBL ?? '').trim();
  return mbl ? { kind: 'document', ref: mbl } : null;
}
