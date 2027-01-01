// Stress test: a named shock run through the twin against the shipments in flight now.
//
// Each scenario in the library is a set of effects (twin.ts `Effect`) with its parameters and assumptions
// written out, so the screen can state exactly what was simulated. A run gives, against the baseline future
// of the same shipments on the same random draws: late deliveries, days late and the cost of them, extra
// freight paid, and extra CO2e; and, by client and by lane, a resilience score: of the shipments that would
// be on time as things stand, the share still on time under the shock.
//
// All of it is a simulation. Delay shapes, surcharges and the cost of a day late are assumptions; the twin
// learned how delays behave from the event log, not from the shock being simulated.
import type { ShipmentState } from './types';
import { dateFormat } from './intl';
import { CLIENT, LOC, PARTY } from './ref';
import { canalPassAt, runTwin, type CostModel, type Effect, type Scenario, type StepModel, type TwinResult } from './twin';
import type { Incident } from './radar';
import type { ResilienceNode, StressAssumptions } from './risk';
import type { Shock } from './world';
import { INTENSITY, chainKg, shipmentCo2 } from './carbon';
import { D, H } from './ids';

export interface StressInput {
  start: number;
  party?: string; // for a carrier stopping
}
export interface StressDef {
  id: string;
  name: string;
  /** what it is modelled on, in a few words */
  shape: string;
  /** the carrier mode to choose from, for scenarios where a carrier stops */
  needsParty?: 'road' | 'ocean';
  days: number;
  effects: (i: StressInput) => Effect[];
  /** parameters, written for the screen */
  params: (i: StressInput) => { label: string; value: string }[];
  assumes: string[];
  /** extra freight paid per affected leg (rerouting, rebooking at spot rates), INR; an assumption */
  extraFreightInr?: number;
  /** extra sea distance per affected leg, km; an assumption */
  extraKm?: number;
}

export const EUROPE = ['NL', 'DE', 'BE', 'FR', 'GB', 'IT', 'ES'];
export const EAST_OF_SUEZ = ['IN', 'AE', 'SG', 'CN'];
const place = (id: string) => LOC[id]?.name ?? id;
const dayRange = (i: StressInput, days: number) => `${dateFormat('en-GB', { day: '2-digit', month: 'short' }).format(i.start)} to ${dateFormat('en-GB', { day: '2-digit', month: 'short' }).format(i.start + days * D)} (${days} days)`;

export const STRESS_LIBRARY: StressDef[] = [
  {
    id: 'canal',
    name: 'Red Sea closed: ships go round the Cape',
    shape: 'Shaped like the diversions of 2024',
    days: 28,
    effects: (i) => [{ kind: 'canal', a: EAST_OF_SUEZ, b: EUROPE, start: i.start, end: i.start + 28 * D, hours: 288 }],
    params: (i) => [
      { label: 'Window', value: `vessels reaching the Red Sea ${dayRange(i, 28)}` },
      { label: 'Affects', value: 'sea legs between India, the Gulf, Singapore or China and Europe' },
      { label: 'Extra transit', value: '12 days (11 to 13) per affected sea leg, for vessels that reach the canal in the window (about a third of the way into the passage)' },
      { label: 'Extra distance', value: '8,000 km per affected sea leg' },
      { label: 'Extra freight', value: '₹1.5 lakh per affected sea leg' },
    ],
    assumes: ['Every affected vessel is rerouted; none waits for the canal to reopen.', 'The surcharge and the extra distance are round figures for the route, not quotes.'],
    extraFreightInr: 150000,
    extraKm: 8000,
  },
  {
    id: 'strike-innsa',
    name: 'Nhava Sheva port strike',
    shape: 'A five-day stoppage at the main container port',
    days: 5,
    effects: (i) => [{ kind: 'port', loc: 'INNSA', start: i.start, end: i.start + 5 * D, hours: 110 }],
    params: (i) => [
      { label: 'Window', value: dayRange(i, 5) },
      { label: 'Where', value: place('INNSA') },
      { label: 'Effect', value: 'arrivals 82 to 138 h later at the peak, discharge 28 h, about one sailing in seven rolls a week' },
    ],
    assumes: ['The strike eases over its last quarter.', 'No freight is diverted to another port.'],
  },
  {
    id: 'strike-nlrtm',
    name: 'Rotterdam port strike',
    shape: 'A five-day stoppage at the European gateway',
    days: 5,
    effects: (i) => [{ kind: 'port', loc: 'NLRTM', start: i.start, end: i.start + 5 * D, hours: 110 }],
    params: (i) => [
      { label: 'Window', value: dayRange(i, 5) },
      { label: 'Where', value: place('NLRTM') },
      { label: 'Effect', value: 'arrivals 82 to 138 h later at the peak, discharge 28 h, about one sailing in seven rolls a week' },
    ],
    assumes: ['No freight is diverted to Antwerp or Hamburg.'],
  },
  {
    id: 'monsoon',
    name: 'Monsoon week in western India',
    shape: 'A week of heavy rain on the west coast',
    days: 7,
    effects: (i) => [
      { kind: 'road', country: 'IN', start: i.start, end: i.start + 7 * D, factor: 0.25 },
      { kind: 'port', loc: 'INNSA', start: i.start, end: i.start + 7 * D, hours: 40 },
      { kind: 'port', loc: 'INMUN', start: i.start, end: i.start + 7 * D, hours: 40 },
      { kind: 'customs', loc: 'INNSA', start: i.start, end: i.start + 7 * D, hours: 24 },
    ],
    params: (i) => [
      { label: 'Window', value: dayRange(i, 7) },
      { label: 'Roads', value: 'trucks in India take 15 to 35% longer than planned' },
      { label: 'Ports', value: `${place('INNSA')} and ${place('INMUN')}: arrivals 30 to 50 h later` },
      { label: 'Customs', value: `${place('INNSA')}: clearance 17 to 31 h later` },
    ],
    assumes: ['Every road leg in India is affected, wherever it runs.', 'No warehouse closes.'],
  },
  {
    id: 'customs-innsa',
    name: 'Customs system outage at Nhava Sheva',
    shape: 'Three days with the filing system down',
    days: 3,
    effects: (i) => [{ kind: 'customs', loc: 'INNSA', start: i.start, end: i.start + 3 * D, hours: 60 }],
    params: (i) => [
      { label: 'Window', value: dayRange(i, 3) },
      { label: 'Where', value: place('INNSA') },
      { label: 'Effect', value: 'clearance 42 to 78 h later' },
    ],
    assumes: ['Manual filing does not clear anything faster while the system is down.'],
  },
  {
    id: 'aircap',
    name: 'Air capacity crunch at Chennai and Mumbai',
    shape: 'Belly capacity cut for a week',
    days: 7,
    effects: (i) => [
      { kind: 'aircap', loc: 'MAA', start: i.start, end: i.start + 7 * D },
      { kind: 'aircap', loc: 'BOM', start: i.start, end: i.start + 7 * D },
    ],
    params: (i) => [
      { label: 'Window', value: dayRange(i, 7) },
      { label: 'Where', value: `${place('MAA')} and ${place('BOM')}` },
      { label: 'Effect', value: 'a little under half of departures offloaded: a day late, one in five of those two days' },
    ],
    assumes: ['Offloaded freight goes on the next flight with space.'],
  },
  {
    id: 'carrier-road',
    name: 'A road carrier stops',
    shape: 'A trucking company fails overnight',
    needsParty: 'road',
    days: 10,
    effects: (i) => (i.party ? [{ kind: 'carrier', party: i.party, start: i.start, end: i.start + 10 * D, hours: 48 }] : []),
    params: (i) => [
      { label: 'Window', value: dayRange(i, 10) },
      { label: 'Carrier', value: PARTY[i.party ?? '']?.name ?? 'choose one' },
      { label: 'Effect', value: 'each of its legs still to finish waits 34 to 62 h to be rebooked' },
      { label: 'Extra freight', value: '₹15,000 per rebooked leg at spot rates' },
    ],
    assumes: ['Another carrier can always be found within three days.', 'The spot premium is a round figure, not a quote.'],
    extraFreightInr: 15000,
  },
  {
    id: 'carrier-ocean',
    name: 'An ocean carrier stops',
    shape: 'A shipping line fails, as one did in 2016',
    needsParty: 'ocean',
    days: 30,
    effects: (i) => (i.party ? [{ kind: 'carrier', party: i.party, start: i.start, end: i.start + 30 * D, hours: 240 }] : []),
    params: (i) => [
      { label: 'Window', value: dayRange(i, 30) },
      { label: 'Carrier', value: PARTY[i.party ?? '']?.name ?? 'choose one' },
      { label: 'Effect', value: 'containers on its legs released 7 to 13 days later' },
      { label: 'Extra freight', value: '₹2 lakh per affected sea leg to release and rebook' },
    ],
    assumes: ['Terminals hold its containers until fees are paid.', 'The release cost is a round figure, not a quote.'],
    extraFreightInr: 200000,
  },
];

/** A shock from the radar, or from the simulated world's past, replayed as if it started now. */
export function replayDef(src: { title: string; kind: 'port' | 'customs' | 'aircap' | 'road' | 'roll'; locs: string[]; hours: number; days: number; when: string }): StressDef {
  const days = Math.max(2, Math.min(14, Math.round(src.days)));
  const hours = Math.max(12, Math.round(src.hours));
  return {
    id: `replay:${src.title}`,
    name: `Replay: ${src.title}`,
    shape: `As seen ${src.when}`,
    days,
    effects: (i) =>
      src.locs.map((loc): Effect => {
        const w = { start: i.start, end: i.start + days * D };
        if (src.kind === 'customs') return { kind: 'customs', loc, hours, ...w };
        if (src.kind === 'aircap') return { kind: 'aircap', loc, ...w };
        if (src.kind === 'road') return { kind: 'road', country: LOC[loc]?.country ?? 'IN', factor: Math.min(1, hours / 24), ...w };
        return { kind: 'port', loc, hours, ...w };
      }),
    params: (i) => [
      { label: 'Window', value: dayRange(i, days) },
      { label: 'Where', value: src.locs.map(place).join(', ') },
      { label: 'Size', value: src.kind === 'aircap' ? 'freight offloaded as observed' : `${hours} h added per shipment at the peak, as observed` },
    ],
    assumes: ['It runs at the size observed, from the start date chosen, against today’s shipments.'],
  };
}
export function replaysFromRadar(incidents: Incident[]): StressDef[] {
  return incidents
    .filter((x) => x.kind !== 'carrier' && x.locs.length)
    .map((x) => replayDef({ title: x.title, kind: x.kind as 'port', locs: x.locs, hours: x.excessH, days: (x.windowTo - x.startedAt) / D + 3, when: 'by the radar' }));
}
const SHOCK_KIND: Record<Shock['kind'], 'port' | 'customs' | 'aircap'> = { 'Port strike': 'port', 'Typhoon / storm': 'port', 'Customs system outage': 'customs', 'Airport capacity crunch': 'aircap' };
export function replaysFromWorld(shocks: Shock[]): StressDef[] {
  return shocks
    .sort((a, b) => b.start - a.start)
    .slice(0, 6)
    .map((s) => replayDef({ title: `${s.kind.replace('Typhoon / storm', 'Storm')} at ${place(s.loc)}`, kind: SHOCK_KIND[s.kind], locs: [s.loc], hours: s.magnitudeH, days: (s.end - s.start) / D, when: `in the simulated world from ${dateFormat('en-GB', { day: '2-digit', month: 'short' }).format(s.start)}` }));
}

// ---------- a run ----------
export interface Group {
  key: string;
  label: string;
  n: number;
  lateBase: number; // expected late deliveries as things stand
  lateScen: number; // under the shock
  extraLate: number;
  extraDays: number; // extra days late, expected
  exposureInr: number; // the cost of those days, at the assumed rate
  resilience: number | null; // of those on time as things stand, the share still on time; null when none are
  hit: number; // shipments some future of which the shock touched
}
export interface StressResult {
  def: StressDef;
  input: StressInput;
  res: TwinResult;
  n: number;
  hit: number;
  extraLate: number;
  extraLateRange: [number, number]; // 10th to 90th percentile across futures
  extraDays: number;
  exposureInr: number;
  exposureRange: [number, number]; // 10th to 90th percentile of the extra cost of lateness across futures
  affectedLegs: number; // legs that pay the extra freight or go the longer way
  extraFreightInr: number;
  co2BaseKg: number; // the in-flight book as planned, whichever factor a leg has: a base for a percentage, never shown as tonnes
  co2ExtraKg: number;
  resilience: number | null;
  byClient: Group[];
  byLane: Group[];
  /** the lanes that hold up worst, with at least two shipments: the weakest points */
  weakest: Group[];
}
const laneKey = (s: ShipmentState) => `${s.plan.origin}>${s.plan.destination}`;
export const laneLabel = (k: string) => k.split('>').map(place).join(' → ');
const resil = (n: number, base: number, scen: number) => (n - base < 0.05 ? null : Math.max(0, Math.min(1, (n - scen) / (n - base))));

/** Legs that pay extra freight or travel further under these effects (decided on the known schedule, not per future). */
export function affectedLegs(s: ShipmentState, effects: Effect[], _now: number): { legSeq: number; km: number }[] {
  const out: { legSeq: number; km: number }[] = [];
  const drift = Math.max(0, s.driftH) * H;
  for (const l of s.legs) {
    const last = l.milestones[l.milestones.length - 1];
    if (last.act != null) continue;
    for (const e of effects) {
      if (e.kind === 'canal' && l.mode === 'ocean') {
        const fc = LOC[l.from]?.country ?? '',
          tc = LOC[l.to]?.country ?? '';
        const at = canalPassAt(l, s.driftH);
        const arrived = l.milestones.find((m) => m.code === 'ARRIVED')?.act != null;
        if (!arrived && ((e.a.includes(fc) && e.b.includes(tc)) || (e.b.includes(fc) && e.a.includes(tc))) && at >= e.start && at < e.end) out.push({ legSeq: l.seq, km: 1 });
      } else if (e.kind === 'carrier' && l.partyId === e.party) {
        const end = (last.est ?? last.plannedAt + drift) as number;
        if (end >= e.start && end < e.end) out.push({ legSeq: l.seq, km: 0 });
      }
    }
  }
  return out;
}

export function runStress(model: StepModel, own: ShipmentState[], now: number, def: StressDef, input: StressInput, incidents: Incident[] = [], runs = 400, cost?: CostModel): StressResult {
  const effects = def.effects(input);
  const sc: Scenario = { kind: 'Port strike', loc: '', start: input.start, end: input.start + def.days * D, magnitudeH: 0, effects };
  const live = own.filter((s) => !s.actualDelivery);
  const res = runTwin(model, live, now, sc, incidents, runs, cost);
  const byId = new Map(live.map((s) => [s.id, s]));
  const group = (keyOf: (s: ShipmentState) => string, labelOf: (k: string) => string): Group[] => {
    const m = new Map<string, Group>();
    for (const t of res.ships) {
      const s = byId.get(t.sid);
      if (!s) continue;
      const k = keyOf(s);
      const g = m.get(k) ?? { key: k, label: labelOf(k), n: 0, lateBase: 0, lateScen: 0, extraLate: 0, extraDays: 0, exposureInr: 0, resilience: null, hit: 0 };
      g.n++;
      g.lateBase += t.base.pLate;
      g.lateScen += t.scen.pLate;
      g.extraDays += t.lateDays.scen - t.lateDays.base;
      g.exposureInr += t.exposure.scen - t.exposure.base;
      if (t.hit) g.hit++;
      m.set(k, g);
    }
    for (const g of m.values()) {
      g.extraLate = g.lateScen - g.lateBase;
      g.resilience = resil(g.n, g.lateBase, g.lateScen);
    }
    return [...m.values()].sort((a, b) => b.extraLate - a.extraLate || b.n - a.n);
  };
  const byClient = group((s) => s.plan.clientId, (k) => CLIENT[k]?.short ?? k);
  const byLane = group(laneKey, laneLabel);
  let legs = 0,
    co2Extra = 0,
    co2Base = 0;
  for (const s of live) {
    co2Base += chainKg(shipmentCo2(s));
    for (const a of affectedLegs(s, effects, now)) {
      legs++;
      if (a.km && def.extraKm) co2Extra += ((s.plan.weightKg / 1000) * def.extraKm * INTENSITY.ocean) / 1000;
    }
  }
  const diffs = res.lateScen.map((v, i) => v - res.lateBase[i]).sort((a, b) => a - b);
  const q = (p: number) => diffs[Math.min(diffs.length - 1, Math.floor(p * diffs.length))] ?? 0;
  const costDiffs = res.costScenRuns.map((v, i) => v - res.costBaseRuns[i]).sort((a, b) => a - b);
  const qc = (p: number) => costDiffs[Math.min(costDiffs.length - 1, Math.floor(p * costDiffs.length))] ?? 0;
  const n = res.ships.length;
  const weakest = byLane.filter((g) => g.n >= 2 && g.resilience != null && g.extraLate > 0.2).sort((a, b) => a.resilience! - b.resilience!).slice(0, 3);
  return {
    def,
    input,
    res,
    n,
    hit: res.ships.filter((t) => t.hit).length,
    extraLate: res.expScen - res.expBase,
    extraLateRange: [q(0.1), q(0.9)],
    extraDays: res.lateDaysScen - res.lateDaysBase,
    exposureInr: res.costScen - res.costBase,
    exposureRange: [qc(0.1), qc(0.9)],
    affectedLegs: legs,
    extraFreightInr: legs * (def.extraFreightInr ?? 0),
    co2BaseKg: co2Base,
    co2ExtraKg: co2Extra,
    resilience: resil(n, res.expBase, res.expScen),
    byClient,
    byLane,
    weakest,
  };
}

// ---------- TTR/TTS in the twin’s futures (#751) ----------
//
// The cover arithmetic in kernel/risk.ts compares one assumed recovery time with one cover estimate.
// This runs the same loss through the twin instead: the node is lost for the shock (a port effect at a
// site, a carrier effect for a carrier; lanes, suppliers and IT have no twin effect and return null),
// and each shipment through the node gets a simulated extra delay in each future, read from the paired
// baseline and scenario quantile grids runTwin already returns. The simulated time to recover for a
// delayed shipment-future is that extra delay plus the stated recovery ramp; its percentiles are taken
// over the shipment-futures the loss actually delays, because a shipment due after the node reopens
// says nothing about how long recovery takes. Those undelayed shipments do count in the share that
// runs out, which is taken over every shipment still to pass through the node — that timing is the
// point of simulating rather than assuming. Time to survive stays the cover estimate the caller passes
// in (counted stock cover or an entered assumption): the twin has no demand model, so it does not
// invent one. The shortfall and the share that run out are then the TTR/TTS comparison made inside
// each future. Everything here is simulated, never measured, and no cost or margin figure leaves this
// function.
export interface TwinTtrTts {
  nodeKey: string;
  simulated: true;
  /** futures run per shipment */
  futures: number;
  /** shipments still to pass through the node that the twin could simulate */
  shipments: number;
  /** of those, shipments some future of which the loss touched */
  hit: number;
  /** simulated time to recover, days: 10th percentile, median and 90th across the shipment-futures
   *  the loss delays; null where it delays none */
  ttrDays: { lo: number; median: number; hi: number } | null;
  /** time to survive, days: the cover estimate carried in, not simulated */
  ttsDays: number;
  /** simulated days run out before recovery, same percentiles; null with ttrDays */
  shortfallDays: { lo: number; median: number; hi: number } | null;
  /** share of all shipment-futures still to pass through the node where recovery outlasts cover */
  runsOutShare: number | null;
  /** what was simulated, in plain words, for the screen */
  basis: string;
}

export function twinTtrTts(
  model: StepModel,
  own: ShipmentState[],
  now: number,
  node: ResilienceNode,
  a: StressAssumptions,
  ttsDays: number,
  incidents: Incident[] = [],
  runs = 200,
): TwinTtrTts | null {
  if (node.scope !== 'site' && node.scope !== 'carrier') return null;
  const shock = Math.max(0, a.shockDays);
  const recovery = Math.max(0, a.recoveryDays);
  const tts = Math.max(0, ttsDays);
  const effect: Effect =
    node.scope === 'site'
      ? { kind: 'port', loc: node.subject, start: now, end: now + shock * D, hours: shock * 24 }
      : { kind: 'carrier', party: node.subject, start: now, end: now + shock * D, hours: shock * 24 };
  const basis =
    node.scope === 'site'
      ? `Simulated: ${place(node.subject)} lost for ${shock} days in ${runs} twin futures, plus a ${recovery}-day recovery ramp. The range is over shipment-futures the loss delays; the share that runs out is over every shipment still to pass through. TTS is the cover estimate, not simulated.`
      : `Simulated: ${PARTY[node.subject]?.name ?? node.subject} stops for ${shock} days in ${runs} twin futures, plus a ${recovery}-day recovery ramp. The range is over shipment-futures the loss delays; the share that runs out is over every shipment still to pass through. TTS is the cover estimate, not simulated.`;
  // only shipments still to pass through the node: one whose step there already happened cannot be
  // delayed by losing it now, and counting it would dilute the pool with certain zeros
  const through = own.filter(
    (s) =>
      !s.actualDelivery &&
      s.legs.some((l) =>
        node.scope === 'site'
          ? l.milestones.some((m) => m.act == null && m.locationId === node.subject)
          : l.partyId === node.subject && l.milestones[l.milestones.length - 1].act == null,
      ),
  );
  const empty: TwinTtrTts = {
    nodeKey: node.key, simulated: true, futures: runs, shipments: 0, hit: 0,
    ttrDays: null, ttsDays: tts, shortfallDays: null, runsOutShare: null, basis,
  };
  if (!through.length) return empty;
  const sc: Scenario = { kind: 'Port strike', loc: '', start: now, end: now + shock * D, magnitudeH: 0, effects: [effect] };
  const res = runTwin(model, own, now, sc, incidents, runs);
  const byId = new Map(res.ships.map((t) => [t.sid, t]));
  const all: number[] = [];
  const delayed: number[] = [];
  let sampled = 0;
  let hit = 0;
  for (const s of through) {
    const t = byId.get(s.id);
    if (!t) continue;
    sampled++;
    if (t.hit) hit++;
    for (let i = 0; i < t.scen.grid.length; i++) {
      const extraDays = Math.max(0, t.scen.grid[i] - t.base.grid[i]) / 24;
      const ttr = extraDays > 0 ? extraDays + recovery : 0;
      all.push(ttr);
      if (extraDays > 0) delayed.push(ttr);
    }
  }
  if (!all.length) return empty;
  delayed.sort((x, y) => x - y);
  const q = (p: number) => delayed[Math.min(delayed.length - 1, Math.floor(p * delayed.length))];
  const short = (v: number) => Math.max(0, v - tts);
  return {
    nodeKey: node.key,
    simulated: true,
    futures: runs,
    shipments: sampled,
    hit,
    ttrDays: delayed.length ? { lo: q(0.1), median: q(0.5), hi: q(0.9) } : null,
    ttsDays: tts,
    shortfallDays: delayed.length ? { lo: short(q(0.1)), median: short(q(0.5)), hi: short(q(0.9)) } : null,
    runsOutShare: all.filter((v) => v > tts).length / all.length,
    basis,
  };
}

/** The carrier with the most legs still to run in this mode: the default for "a carrier stops". */
export function busiestCarrier(own: ShipmentState[], mode: 'road' | 'ocean'): string | undefined {
  const m = new Map<string, number>();
  for (const s of own) if (!s.actualDelivery) for (const l of s.legs) if (l.mode === mode && l.milestones[l.milestones.length - 1].act == null) m.set(l.partyId, (m.get(l.partyId) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
}
