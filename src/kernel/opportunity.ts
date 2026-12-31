// Opportunity finder: savings worth a look, ranked by value in INR and in CO2e. Nothing here is acted on;
// each item states the saving, the service risk and the assumption it rests on, with the shipments behind it.
//
// Carrier on a lane: each delivered leg is priced at what another carrier's rate card on the same lane
// would have charged, against what its own contract says. The alternative's service is its own on-time
// record on that lane, with its range; with too little record, the risk is called unknown.
// Mode: air shipments that arrived with more spare time before the order's required date than the extra
// transit ocean takes on the same client lane, priced at that lane's ocean cost per kg.
// Port: ocean shipments for the same origin and final destination discharged at different ports, compared
// on cost per kg and door-to-door time.
// Consolidation: the open orders the consolidation finder would group, with its own saving.
// Every saving is an estimate over the shipments in the period shown; it is never added to a measured cost.
import { aboutRate } from './intl';
import type { Mode, ShipmentState } from './types';
import { legContract, conv, type CardState, type LegContract } from './audit';
import type { LoadState, OrderState } from './orders';
import { LOC, PARTY, canonicalRef } from './ref';
import { MODE_SLA, legSla } from './sla';
import { chainKg, quoteCo2, shipmentCo2 } from './carbon';
import { wilson } from './metrics';
import { primaryMode } from './analytics';

const H = 3600_000;
export const MIN_N = 5;

export type Kind = 'carrier' | 'mode' | 'port' | 'consolidate';
export interface Opportunity {
  key: string;
  kind: Kind;
  title: string;
  savingInr: number;
  co2SavedKg: number;
  n: number; // shipments or legs behind it
  risk: string;
  riskLevel: 'lower' | 'possibly lower' | 'similar' | 'possibly higher' | 'higher' | 'unknown';
  assumption: string;
  evidence: string[]; // shipment ids
}
export type OpportunityQueue = 'not-worse' | 'possibly-worse' | 'unknown' | 'all';

/** The service-risk queues on the Opportunities list, by the riskLevel each row states: service not
 *  worse is lower, possibly lower or similar; possibly worse is possibly higher or higher. */
export function filterOpportunities<T extends Pick<Opportunity, 'riskLevel'>>(list: readonly T[], queue: OpportunityQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'unknown') return list.filter((o) => o.riskLevel === 'unknown');
  if (queue === 'possibly-worse') return list.filter((o) => o.riskLevel === 'possibly higher' || o.riskLevel === 'higher');
  return list.filter((o) => o.riskLevel === 'lower' || o.riskLevel === 'possibly lower' || o.riskLevel === 'similar');
}

const inr = (e: LegContract) => e.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const laneName = (a: string, b: string) => `${LOC[a]?.name ?? a} → ${LOC[b]?.name ?? b}`;
const med = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : NaN;
};
const days = (h: number) => `${(h / 24).toFixed(1)} days`;

/** On-time record of one carrier's legs on one lane: the last step within the mode's grace of its plan. */
function legRecord(ships: ShipmentState[], party: string, from: string, to: string) {
  let k = 0,
    n = 0;
  for (const s of ships)
    for (const l of s.legs) {
      if (l.partyId !== party || l.from !== from || l.to !== to) continue;
      const end = l.milestones[l.milestones.length - 1];
      if (end.act == null) continue;
      n++;
      if ((end.act - end.plannedAt) / H <= legSla(l).etaDriftH) k++;
    }
  const [lo, hi] = wilson(k, n);
  return { k, n, rate: n ? k / n : NaN, lo, hi };
}

export interface Input {
  delivered: ShipmentState[]; // in scope and period
  history: ShipmentState[]; // all shipments, for track records
  cards: Map<string, CardState>;
  loads: Map<string, LoadState>;
  contractFor: (sid: string, seq: number) => LegContract;
  requiredBy: Map<string, number>; // shipment id -> the earliest required date of its orders
  consolidations?: { key: string; savingInr: number; co2SavedKg: number; members: { order: OrderState }[]; laneLabel: string; risk: string }[];
}

export function findOpportunities(inp: Input): Opportunity[] {
  const out: Opportunity[] = [];

  // --- carrier on a lane
  const byLane = new Map<string, { s: ShipmentState; seq: number; from: string; to: string; mode: Mode; party: string }[]>();
  for (const s of inp.delivered)
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const party = canonicalRef('party', l.partyId); // a merged duplicate is the carrier that stayed, not one to switch from
      const key = `${l.mode}|${l.from}|${l.to}|${party}`;
      byLane.set(key, [...(byLane.get(key) ?? []), { s, seq: l.seq, from: l.from, to: l.to, mode: l.mode, party }]);
    }
  for (const [key, legs] of byLane) {
    const [mode, from, to, party] = key.split('|');
    const alts = [...inp.cards.values()].filter((c) => c.mode === mode && c.from === from && c.to === to && c.partyId !== party);
    for (const alt of alts) {
      let saving = 0,
        co2 = 0,
        priced = 0;
      const ids: string[] = [];
      for (const x of legs) {
        const mine = inp.contractFor(x.s.id, x.seq);
        if (mine.source === 'none') continue;
        const clone = { ...x.s, legs: x.s.legs.map((l) => (l.seq === x.seq ? { ...l, partyId: alt.partyId } : l)) } as ShipmentState;
        const theirs = legContract(clone, x.seq, inp.cards, inp.loads);
        if (theirs.source === 'none') continue;
        saving += inr(mine) - inr(theirs);
        co2 += quoteCo2(party, mode as Mode, from, to, x.s.plan.weightKg).kg - quoteCo2(alt.partyId, mode as Mode, from, to, x.s.plan.weightKg).kg;
        priced++;
        ids.push(x.s.id);
      }
      if (priced < MIN_N || saving <= 0) continue;
      const a = legRecord(inp.history, party, from, to);
      const b = legRecord(inp.history, alt.partyId, from, to);
      // a clear difference when the ranges do not overlap; a possible one when the rates differ by 15 points or more
      const riskLevel: Opportunity['riskLevel'] = b.n < MIN_N ? 'unknown' : b.hi < a.lo ? 'higher' : b.lo > a.hi ? 'lower' : b.rate <= a.rate - 0.15 ? 'possibly higher' : b.rate >= a.rate + 0.15 ? 'possibly lower' : 'similar';
      out.push({
        key: `carrier|${key}|${alt.partyId}`,
        kind: 'carrier',
        title: `Move ${laneName(from, to)} ${mode} from ${PARTY[party]?.name ?? party} to ${PARTY[alt.partyId]?.name ?? alt.partyId}`,
        savingInr: saving,
        co2SavedKg: co2,
        n: priced,
        risk:
          riskLevel === 'unknown'
            ? `${PARTY[alt.partyId]?.name} has ${b.n} delivered legs on this lane: service unknown. ${PARTY[party]?.name} is on time ${pct(a.rate)} (${a.n} legs).`
            : `On time on this lane: ${PARTY[alt.partyId]?.name} ${pct(b.rate)} (${pct(b.lo)}–${pct(b.hi)}, ${b.n} legs) against ${PARTY[party]?.name} ${pct(a.rate)} (${pct(a.lo)}–${pct(a.hi)}, ${a.n} legs).`,
        riskLevel,
        assumption: `The same ${priced} legs priced at ${PARTY[alt.partyId]?.name}'s rate card v${alt.version} instead of the contract they moved on; accessorial charges worked out the same way for both. Capacity at that rate is assumed.`,
        evidence: ids,
      });
    }
  }

  // --- mode: air with time to spare
  const byClientLane = new Map<string, ShipmentState[]>();
  for (const s of inp.delivered) {
    const k = `${s.plan.clientId}|${s.plan.origin}|${s.plan.destination}`;
    byClientLane.set(k, [...(byClientLane.get(k) ?? []), s]);
  }
  for (const [k, ships] of byClientLane) {
    const air = ships.filter((s) => primaryMode(s) === 'air');
    const ocean = inp.history.filter((s) => s.actualDelivery != null && primaryMode(s) === 'ocean' && `${s.plan.clientId}|${s.plan.origin}|${s.plan.destination}` === k);
    if (!air.length || ocean.length < MIN_N) continue;
    const transit = (s: ShipmentState) => (s.actualDelivery! - s.createdAt) / H;
    const oceanCostKg = med(ocean.map((s) => s.legs.reduce((a, l) => a + inr(inp.contractFor(s.id, l.seq)), 0) / s.plan.weightKg).filter((x) => x > 0));
    const extraH = med(ocean.map(transit)) - med(air.map(transit));
    if (!Number.isFinite(oceanCostKg) || !(extraH > 0)) continue;
    const fits = air.filter((s) => {
      const req = inp.requiredBy.get(s.id);
      return req != null && req - s.actualDelivery! >= extraH * H;
    });
    if (fits.length < 2) continue;
    let saving = 0,
      co2 = 0;
    const oceanCo2Kg = med(ocean.map((s) => chainKg(shipmentCo2(s)) / s.plan.weightKg));
    for (const s of fits) {
      const cost = s.legs.reduce((a, l) => a + inr(inp.contractFor(s.id, l.seq)), 0);
      saving += cost - oceanCostKg * s.plan.weightKg;
      co2 += chainKg(shipmentCo2(s)) - oceanCo2Kg * s.plan.weightKg;
    }
    if (saving <= 0) continue;
    const ot = ocean.filter((s) => (s.actualDelivery! - s.plannedEta) / H <= MODE_SLA.ocean.etaDriftH).length;
    const [lo, hi] = wilson(ot, ocean.length);
    const [client, o, d] = k.split('|');
    out.push({
      key: `mode|${k}`,
      kind: 'mode',
      title: `Ship by sea instead of air for ${client} on ${laneName(o, d)}`,
      savingInr: saving,
      co2SavedKg: co2,
      n: fits.length,
      risk: `Ocean takes about ${days(extraH)} longer door to door on this lane and is on time ${pct(ot / ocean.length)} (${pct(lo)}–${pct(hi)}, ${ocean.length} shipments). Only air shipments that arrived with at least that much time before the order's required date are counted.`,
      riskLevel: ot / ocean.length >= 0.8 ? 'similar' : 'higher',
      assumption: `Ocean priced at this lane's median contract cost per kg (${aboutRate(oceanCostKg, 'INR')}/kg) and emissions per kg; the order's required date would still have been met.`,
      evidence: fits.map((s) => s.id),
    });
  }

  // --- port: same origin and final destination, different discharge ports
  const byOD = new Map<string, Map<string, ShipmentState[]>>();
  for (const s of inp.history) {
    if (s.actualDelivery == null || primaryMode(s) !== 'ocean') continue;
    const sea = s.legs.find((l) => l.mode === 'ocean');
    if (!sea) continue;
    const k = `${s.plan.origin}|${s.plan.destination}`;
    const m = byOD.get(k) ?? new Map<string, ShipmentState[]>();
    m.set(sea.to, [...(m.get(sea.to) ?? []), s]);
    byOD.set(k, m);
  }
  const inPeriod = new Set(inp.delivered.map((s) => s.id));
  for (const [k, ports] of byOD) {
    const ok = [...ports.entries()].filter(([, xs]) => xs.length >= MIN_N);
    if (ok.length < 2) continue;
    const stat = ok.map(([port, xs]) => ({ port, xs, costKg: med(xs.map((s) => s.legs.reduce((a, l) => a + inr(inp.contractFor(s.id, l.seq)), 0) / s.plan.weightKg).filter((x) => x > 0)), doorH: med(xs.map((s) => (s.actualDelivery! - s.createdAt) / H)) }));
    const best = [...stat].filter((x) => Number.isFinite(x.costKg)).sort((a, b) => a.costKg - b.costKg)[0];
    if (!best) continue;
    for (const cur of stat) {
      if (cur === best || !Number.isFinite(cur.costKg)) continue;
      const moved = cur.xs.filter((s) => inPeriod.has(s.id));
      const kg = moved.reduce((a, s) => a + s.plan.weightKg, 0);
      const saving = (cur.costKg - best.costKg) * kg;
      if (moved.length < 2 || saving <= 0) continue;
      const slower = best.doorH - cur.doorH;
      const [o, d] = k.split('|');
      out.push({
        key: `port|${k}|${cur.port}`,
        kind: 'port',
        title: `Route ${laneName(o, d)} through ${LOC[best.port]?.name} instead of ${LOC[cur.port]?.name}`,
        savingInr: saving,
        co2SavedKg: 0,
        n: moved.length,
        risk: `Door to door through ${LOC[best.port]?.name} takes a median ${days(best.doorH)} against ${days(cur.doorH)} (${best.xs.length} and ${cur.xs.length} shipments).`,
        riskLevel: slower > 24 ? 'higher' : slower < -24 ? 'lower' : 'similar',
        assumption: `Each port's median contract cost per kg on this origin and destination, applied to the ${moved.length} shipments discharged at ${LOC[cur.port]?.name} in the period. Emissions not compared.`,
        evidence: moved.map((s) => s.id),
      });
    }
  }

  // --- consolidation (from the consolidation finder)
  for (const c of inp.consolidations ?? [])
    if (c.savingInr > 0)
      out.push({ key: `consol|${c.key}`, kind: 'consolidate', title: `Ship ${c.members.length} open orders together on ${c.laneLabel}`, savingInr: c.savingInr, co2SavedKg: c.co2SavedKg, n: c.members.length, risk: c.risk, riskLevel: 'similar', assumption: 'From the consolidation finder: one load against separate loads at the best-ranked quotes; a unit taken off the road saves its whole trip.', evidence: [] });

  return out.sort((a, b) => b.savingInr - a.savingInr);
}
