import type { DisruptionKind, KernelEvent, LegPlan, MilestoneCode, Mode, PlannedMilestone, ShipmentPlan, ShipmentState } from './types';
import { CLIENTS, LOC, PARTIES, SAMPLE_SKUS } from './ref';
import type { PlanLine } from './stock';
import { D, H, evtId, hash, rng } from './ids';
import { LIVE_WORLD, World } from './world';
import { CUSTOMS_KEEP, DISCHARGE_KEEP, EXPRESS_CUT, type Mitigation } from './mitigate';

// ---------------------------------------------------------------------------
// Simulator. A shipment's whole future is a pure function of (plan, seed,
// injected disruptions). Any tab can compute which events are due and write
// them with deterministic ids, so nothing is ever duplicated.
// ---------------------------------------------------------------------------

interface LegTpl {
  mode: Mode;
  from: string;
  to: string;
  transitH: number; // core transit (departure -> arrival)
  customs?: boolean;
  dwellH?: number; // warehouse
}
interface Profile {
  id: string;
  label: string;
  weight: number;
  legs: LegTpl[];
  clients: string[];
}

const km = (a: string, b: string) => {
  const A = LOC[a],
    B = LOC[b];
  const r = Math.PI / 180;
  const x = Math.sin(((B.lat - A.lat) * r) / 2) ** 2 + Math.cos(A.lat * r) * Math.cos(B.lat * r) * Math.sin(((B.lon - A.lon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x)) * 1.3; // road factor
};
const roadH = (a: string, b: string) => Math.max(5, (km(a, b) / 420) * 24);

export const PROFILES: Profile[] = [
  { id: 'IMP_OCEAN_CN', label: 'Import ocean CN→IN', weight: 16, clients: ['KES', 'VEL'], legs: [
    { mode: 'ocean', from: 'CNSHA', to: 'INNSA', transitH: 15 * 24, customs: true },
    { mode: 'road', from: 'INNSA', to: 'BHW', transitH: roadH('INNSA', 'BHW') },
  ] },
  { id: 'EXP_OCEAN_EU', label: 'Export ocean IN→EU', weight: 14, clients: ['VEL', 'NWA', 'KES'], legs: [
    { mode: 'road', from: 'PNQ', to: 'INNSA', transitH: roadH('PNQ', 'INNSA') },
    { mode: 'ocean', from: 'INNSA', to: 'NLRTM', transitH: 24 * 24, customs: true },
    { mode: 'road', from: 'NLRTM', to: 'DUS', transitH: 7 },
  ] },
  { id: 'EXP_AIR_EU', label: 'Export air IN→EU', weight: 10, clients: ['AUR', 'NWA'], legs: [
    { mode: 'road', from: 'CHN', to: 'MAA', transitH: 5 },
    { mode: 'air', from: 'MAA', to: 'FRA', transitH: 30, customs: true },
    { mode: 'road', from: 'FRA', to: 'DUS', transitH: 6 },
  ] },
  { id: 'EXP_AIR_US', label: 'Export air IN→US', weight: 8, clients: ['AUR'], legs: [
    { mode: 'road', from: 'PNQ', to: 'BOM', transitH: 6 },
    { mode: 'air', from: 'BOM', to: 'JFK', transitH: 40, customs: true },
    { mode: 'road', from: 'JFK', to: 'NWK', transitH: 5 },
  ] },
  { id: 'IMP_OCEAN_AE', label: 'Import ocean AE→IN', weight: 8, clients: ['KES', 'VEL'], legs: [
    { mode: 'ocean', from: 'AEJEA', to: 'INMUN', transitH: 5 * 24, customs: true },
    { mode: 'road', from: 'INMUN', to: 'GGN', transitH: roadH('INMUN', 'GGN') },
  ] },
  { id: 'IMP_OCEAN_SG', label: 'Import ocean SG→IN', weight: 8, clients: ['KES', 'NWA'], legs: [
    { mode: 'ocean', from: 'SGSIN', to: 'INMAA', transitH: 6 * 24, customs: true },
    { mode: 'road', from: 'INMAA', to: 'BLR', transitH: roadH('INMAA', 'BLR') },
  ] },
  { id: 'DOM_FTL_N', label: 'Domestic FTL west→north', weight: 14, clients: ['KES', 'NWA', 'VEL'], legs: [
    { mode: 'road', from: 'BHW', to: 'GGN', transitH: roadH('BHW', 'GGN') },
  ] },
  { id: 'DOM_FTL_S', label: 'Domestic FTL south', weight: 10, clients: ['KES', 'VEL', 'AUR'], legs: [
    { mode: 'road', from: 'CHN', to: 'BLR', transitH: roadH('CHN', 'BLR') },
  ] },
  { id: 'DC_FLOW', label: 'DC stock → north DC', weight: 8, clients: ['NWA', 'KES'], legs: [
    { mode: 'warehouse', from: 'BHW', to: 'BHW', transitH: 0, dwellH: 4 * 24 },
    { mode: 'road', from: 'BHW', to: 'GGN', transitH: roadH('BHW', 'GGN') },
  ] },
];
const PROFILE: Record<string, Profile> = Object.fromEntries(PROFILES.map((p) => [p.id, p]));

function pick<T>(r: () => number, arr: T[]): T {
  return arr[Math.floor(r() * arr.length)];
}
const digits = (r: () => number, n: number) => Array.from({ length: n }, () => Math.floor(r() * 10)).join('');
const letters = (r: () => number, n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(r() * 26))).join('');

function legMilestones(t: LegTpl, start: number, isLast: boolean): { ms: PlannedMilestone[]; end: number } {
  const ms: PlannedMilestone[] = [];
  const add = (code: MilestoneCode, at: number, loc: string) => ms.push({ code, plannedAt: Math.round(at), locationId: loc });
  if (t.mode === 'ocean') {
    const dep = start + 48 * H;
    add('RECEIVED', start, t.from);
    add('LOADED', dep - 8 * H, t.from);
    add('DEPARTED', dep, t.from);
    const arr = dep + t.transitH * H;
    add('ARRIVED', arr, t.to);
    add('DISCHARGED', arr + 14 * H, t.to);
    let end = arr + 14 * H;
    if (t.customs) {
      add('CUSTOMS_CLEARED', end + 36 * H, t.to);
      end += 36 * H;
    }
    add('AVAILABLE', end + 8 * H, t.to);
    return { ms, end: end + 8 * H };
  }
  if (t.mode === 'air') {
    const dep = start + 10 * H;
    add('RECEIVED', start, t.from);
    add('DEPARTED', dep, t.from);
    const arr = dep + t.transitH * H;
    add('ARRIVED', arr, t.to);
    let end = arr;
    if (t.customs) {
      add('CUSTOMS_CLEARED', arr + 14 * H, t.to);
      end = arr + 14 * H;
    }
    add('AVAILABLE', end + 4 * H, t.to);
    return { ms, end: end + 4 * H };
  }
  if (t.mode === 'warehouse') {
    add('WH_IN', start, t.from);
    add('WH_OUT', start + (t.dwellH ?? 72) * H, t.from);
    return { ms, end: start + (t.dwellH ?? 72) * H };
  }
  add('PICKED_UP', start, t.from);
  add(isLast ? 'DELIVERED' : 'ARRIVED', start + t.transitH * H, t.to);
  return { ms, end: start + t.transitH * H };
}

export function makePlan(index: number, batchSeed: number, now: number, historyDays = 0, startAt?: number): { id: string; plan: ShipmentPlan; createdAt: number } {
  const seed = (batchSeed * 7919 + index * 104729) >>> 0;
  const r = rng(seed);
  // weighted profile
  const total = PROFILES.reduce((a, p) => a + p.weight, 0);
  let x = r() * total;
  const prof = PROFILES.find((p) => (x -= p.weight) < 0) ?? PROFILES[0];
  const clientId = pick(r, prof.clients);

  // durations to place start so most shipments are mid-flight now
  const dry: number[] = [];
  let tt = 0;
  prof.legs.forEach((l, i) => {
    const { end } = legMilestones(l, tt, i === prof.legs.length - 1);
    dry.push(end - tt);
    tt = end + 12 * H;
  });
  const dur = tt;
  const start = startAt != null
    ? Math.round(startAt / (15 * 60_000)) * 15 * 60_000 // caller fixes the start (the network panel)
    : historyDays
    ? Math.round((now - dur - 4 * D - r() * historyDays * D) / (15 * 60_000)) * 15 * 60_000 // finished in the past
    : Math.round((now - dur * (0.05 + r() * 1.05) + r() * 2 * D) / (15 * 60_000)) * 15 * 60_000;

  const refs: Record<string, string> = { PO: `PO-${clientId}-${digits(r, 6)}` };
  const legs: LegPlan[] = [];
  let t = start;
  prof.legs.forEach((tpl, i) => {
    const isLast = i === prof.legs.length - 1;
    const party = pick(r, PARTIES.filter((p) => p.kind === tpl.mode && (tpl.mode !== 'road' || (LOC[tpl.from].country === 'IN' ? ['DLV', 'TCI', 'VRL'].includes(p.id) : LOC[tpl.from].country === 'US' ? p.id === 'USR' : p.id === 'EUR'))));
    const { ms, end } = legMilestones(tpl, t, isLast);
    const details: LegPlan['details'] = {};
    if (tpl.mode === 'ocean') {
      details.vessel = pick(r, ['Maersk Kensington', 'Hapag Express', 'CMA CGM Tage', 'ONE Harmony', 'Seaspan Lotus']);
      details.voyage = `${digits(r, 3)}${letters(r, 1)}`;
      details.container = `${party.code.slice(0, 3)}U${digits(r, 7)}`;
      details.equipment = pick(r, ['40HC', '20GP', '40GP']);
      refs.MBL = `${party.code}${digits(r, 9)}`;
      refs.HBL = `HBL${digits(r, 8)}`;
      refs.Container = String(details.container);
    } else if (tpl.mode === 'air') {
      details.flight = `${party.id}${digits(r, 3)}`;
      refs.MAWB = `${party.code}-${digits(r, 8)}`;
      refs.HAWB = `H${digits(r, 7)}`;
    } else if (tpl.mode === 'road') {
      details.vehicle = LOC[tpl.from].country === 'IN' ? `MH${digits(r, 2)}${letters(r, 2)}${digits(r, 4)}` : `${letters(r, 2)}-${digits(r, 4)}`;
      details.lr = `LR${digits(r, 7)}`;
      if (LOC[tpl.from].country === 'IN' && LOC[tpl.to].country === 'IN') {
        details.ewayBill = digits(r, 12);
        // validity ~1 day per 200 km, from generation at pickup
        const days = Math.max(1, Math.ceil(km(tpl.from, tpl.to) / 200));
        details.ewayExpiresAt = ms[0].plannedAt + days * D;
        refs['E-way bill'] = String(details.ewayBill);
      }
      if (!refs.LR) refs.LR = String(details.lr);
    } else {
      details.site = LOC[tpl.from].code;
      details.pallets = 4 + Math.floor(r() * 30);
    }
    legs.push({ seq: i + 1, mode: tpl.mode, partyId: party.id, from: tpl.from, to: tpl.to, milestones: ms, details });
    t = end + (6 + r() * 18) * H;
  });
  const createdAt = Math.min(startAt != null ? start : now, start - (2 + r() * 4) * D);
  const id = `S${hash(`${batchSeed}:${index}`).slice(0, 9).toUpperCase()}`;
  const plan: ShipmentPlan = {
    ref: '',
    clientId,
    origin: legs[0].from,
    destination: legs[legs.length - 1].to,
    incoterm: pick(r, prof.id.startsWith('IMP') ? ['FOB', 'EXW', 'FCA'] : prof.id.startsWith('EXP') ? ['CIF', 'DAP', 'CPT'] : ['DAP']),
    refs,
    legs,
    weightKg: Math.round(prof.legs.some((l) => l.mode === 'air') ? 200 + r() * 1800 : 2000 + r() * 22000),
    pieces: 1 + Math.floor(r() * 40),
    sim: { seed, profile: prof.id },
  };
  plan.lines = sampleLines(seed, clientId, legs, plan.refs.PO);
  return { id, plan, createdAt };
}

// --------- the script: what really happens, and when people hear about it ---------
export interface Scripted {
  ev: KernelEvent;
}

const lag = (r: () => number, mode: Mode) =>
  (mode === 'ocean' ? 1 + r() * 5 : mode === 'air' ? 0.4 + r() * 1.6 : mode === 'warehouse' ? 0.5 + r() * 2 : 0.1 + r() * 0.8) * H;

export function script(id: string, plan: ShipmentPlan, injected: Extract<KernelEvent, { type: 'DISRUPTION' }>[], W: World = LIVE_WORLD, mitigations: Mitigation[] = []): KernelEvent[] {
  const seed = plan.sim?.seed ?? 1;
  const r = rng(seed ^ 0x5bd1e995);
  const out: KernelEvent[] = [];
  const base = { aggregateId: id, shipmentId: id, source: 'sim' as const, actor: 'sim' };
  const doc = W.docRisk(plan.clientId);

  let carry = 0;
  let prevEnd = -Infinity; // when the leg before really finished
  for (const l of plan.legs) {
    const inj = injected.filter((d) => d.legSeq === l.seq);
    const mits = mitigations.filter((g) => g.legSeq === l.seq);
    const applied = new Set<string>();
    let injKnown = 0;
    let ovId = '';
    // a step the carrier never reports: an interior one only, so a two-step leg (picked up, delivered) never
    // loses its delivery. The same random draws are made either way, so nothing else about the shipment changes.
    const gapRoll = r();
    const gapPick = gapRoll < 0.07 ? r() : 0;
    const gapIdx = gapRoll < 0.07 && l.milestones.length > 2 ? 1 + Math.floor(gapPick * (l.milestones.length - 2)) : -1;
    // handover slack absorbs part of the delay carried in from the previous leg
    carry = carry > 0 ? carry * (0.55 + r() * 0.3) : carry;
    // but a leg cannot start before the one ahead of it has finished: allow a few hours to hand over
    if (prevEnd > -Infinity) carry = Math.max(carry, (prevEnd + 4 * H - l.milestones[0].plannedAt) / H);
    l.milestones.forEach((m, mi) => {
      const tm = m.plannedAt + carry * H; // when this step is really happening
      const cm = W.carrier(l.partyId, tm);
      const noise = l.mode === 'ocean' ? (r() - 0.5) * 6 : l.mode === 'air' ? (r() - 0.5) * 2 : l.mode === 'road' ? (r() - 0.5) * 1.5 : (r() - 0.5) * 5;
      // the world decides what happens at this step
      let extra = 0;
      let kind: DisruptionKind | undefined;
      const isLast = mi === l.milestones.length - 1;
      if (l.mode === 'ocean') {
        if (m.code === 'DEPARTED' && r() < W.rollProb(l.from, tm)) {
          extra = 168;
          kind = 'PORT_CONGESTION';
        } else if (m.code === 'ARRIVED') {
          extra = Math.max(-8, W.port(l.to, tm) * cm * (0.75 + 0.5 * r()) - 30);
          if (extra > 30) kind = 'PORT_CONGESTION';
        } else if (m.code === 'DISCHARGED') extra = Math.max(-4, 0.25 * W.port(l.to, tm) - 4);
        else if (m.code === 'CUSTOMS_CLEARED') {
          const c = W.customs(l.to, tm);
          extra = Math.max(-10, c * doc * (0.7 + 0.6 * r()) - 20);
          if (r() < 0.05 * doc * (1 + c / 40)) {
            extra += 48 + r() * 48;
            kind = 'CUSTOMS_HOLD';
          }
        }
      } else if (l.mode === 'air') {
        if (m.code === 'DEPARTED' && r() < W.offloadProb(l.from, tm)) {
          extra = r() < 0.2 ? 48 : 24;
          kind = 'MISSED_CONNECTION';
        } else if (m.code === 'CUSTOMS_CLEARED') {
          extra = Math.max(-4, W.customs(l.to, tm) * 0.4 * doc - 4);
          if (r() < 0.03 * doc) {
            extra += 24 + r() * 24;
            kind = 'CUSTOMS_HOLD';
          }
        }
      } else if (l.mode === 'road' && isLast) {
        extra = W.road(l.from, l.to, tm) * cm - 2.5;
        if (r() < 0.035 * cm) {
          extra += 8 + r() * 10;
          kind = 'BREAKDOWN';
        }
      }
      // an event someone triggered in the simulator: nobody could have known about it before it was triggered
      const ov =
        l.mode === 'ocean'
          ? m.code === 'ARRIVED' || m.code === 'DISCHARGED'
            ? W.overlayAt(['Port strike', 'Typhoon / storm'], l.to, tm)
            : m.code === 'CUSTOMS_CLEARED'
              ? W.overlayAt(['Customs system outage'], l.to, tm)
              : m.code === 'DEPARTED'
                ? W.overlayAt(['Port strike', 'Typhoon / storm'], l.from, tm)
                : null
          : l.mode === 'air'
            ? m.code === 'DEPARTED'
              ? W.overlayAt(['Airport capacity crunch'], l.from, tm)
              : m.code === 'CUSTOMS_CLEARED'
                ? W.overlayAt(['Customs system outage'], l.to, tm)
                : null
            : null;
      if (ov && extra > 6) {
        injKnown = Math.max(injKnown, ov.createdAt);
        ovId = ov.id;
        kind = kind ?? (ov.kind === 'Customs system outage' ? 'CUSTOMS_HOLD' : ov.kind === 'Airport capacity crunch' ? 'MISSED_CONNECTION' : 'PORT_CONGESTION');
      }
      // levers pulled for this shipment change what happens from the moment they were ordered
      let mit: Mitigation | undefined;
      const unmitigated = extra;
      for (const g of mits) {
        if (tm < g.at) continue;
        if (g.kind === 'PRIORITY_CUSTOMS' && m.code === 'CUSTOMS_CLEARED' && extra > 0) {
          extra *= CUSTOMS_KEEP;
          mit = g;
        } else if (g.kind === 'HOT_BOX' && m.code === 'DISCHARGED' && extra > 0) {
          extra *= DISCHARGE_KEEP;
          mit = g;
        } else if (g.kind === 'EXPRESS_ROAD' && l.mode === 'road' && isLast) {
          const transit = (m.plannedAt - l.milestones[0].plannedAt) / H;
          extra -= EXPRESS_CUT * transit * Math.max(0, Math.min(1, (tm - g.at) / (transit * H)));
          mit = g;
        }
      }
      const mitigatedTo = extra;
      for (const d of inj) {
        // an injected disruption delays the first milestone on that leg not yet happened when injected
        if (!applied.has(d.id) && tm >= d.occurredAt) {
          applied.add(d.id);
          extra += d.hours;
          kind = d.kind;
          injKnown = Math.max(injKnown, d.occurredAt);
        }
      }
      carry += Math.max(-6, noise) + extra;
      const at = Math.round(m.plannedAt + carry * H);
      prevEnd = at;
      // estimates: big delays become known ahead of time, but carriers differ in how much of it they admit
      // what would have been announced without any lever decides how many random draws are used,
      // so pulling a lever changes that step and nothing else about the shipment's luck
      const extra0 = extra + (unmitigated - mitigatedTo);
      const normalEst = extra0 > 6 || (l.mode === 'ocean' && m.code === 'ARRIVED');
      if (normalEst || mit) {
        const rr = normalEst ? r : rng((seed ^ 0x51ed27) + mi * 977 + l.seq * 131);
        const lead = l.mode === 'ocean' ? (extra0 > 6 ? 3 * D + rr() * 3 * D : 5 * D) : l.mode === 'air' ? 10 * H : 4 * H;
        // once a triggered event exists, carriers revise every arrival due in the next few days straight away
        const knownAt0 = ov && extra > 6 ? Math.max(ov.createdAt, tm - 5 * D) : Math.max(m.plannedAt - lead, at - lead, injKnown);
        const knownAt = mit ? Math.max(knownAt0, mit.at) : knownAt0; // a revised time follows the order, never precedes it
        const admitted = inj.length ? 1 : W.honesty(l.partyId);
        const estAt = Math.round(at - (1 - admitted) * Math.max(0, extra) * H + (rr() - 0.5) * (l.mode === 'ocean' ? 10 : 2) * H);
        out.push({
          ...base,
          id: mit ? evtId('sim', id, l.seq, m.code, 'EST', inj.length, ovId, mit.id) : ov && extra > 6 ? evtId('sim', id, l.seq, m.code, 'EST', inj.length, ovId) : evtId('sim', id, l.seq, m.code, 'EST', inj.length),
          type: 'MILESTONE',
          classifier: 'EST',
          code: m.code,
          legSeq: l.seq,
          at: estAt,
          locationId: m.locationId,
          occurredAt: knownAt,
          // news of a triggered event travels fast: the first revised schedules land within minutes
          recordedAt: mit && knownAt === mit.at ? knownAt + 4 * 60_000 + lag(rr, l.mode) * 0 /* same number of random draws on every path */ : ov && extra > 6 && knownAt === ov.createdAt ? knownAt + (ov.fast ? 0.2 + rr() * 1.3 : 1 + rr() * 14) * 60_000 : knownAt + lag(rr, l.mode),
          note: extra > 6 ? disruptionNote(kind, inj) : undefined,
        });
      }
      if (mi === gapIdx) return; // carrier never reports this one
      const isDel = m.code === 'DELIVERED';
      const pod = isDel ? r() < 0.82 : undefined;
      out.push({
        ...base,
        id: evtId('sim', id, l.seq, m.code, 'ACT'),
        type: 'MILESTONE',
        classifier: 'ACT',
        code: m.code,
        legSeq: l.seq,
        at,
        locationId: m.locationId,
        occurredAt: at,
        recordedAt: at + lag(r, l.mode),
        pod,
      });
      if (isDel && !pod) {
        const podAt = at + (8 + r() * 56) * H;
        out.push({ ...base, id: evtId('sim', id, 'POD'), type: 'POD_UPLOADED', legSeq: l.seq, occurredAt: podAt, recordedAt: podAt });
      }
      if (isDel && plan.lines?.length) out.push(sampleReceipt(id, plan.lines, seed, at, base));
    });
  }
  return out;
}

function disruptionNote(kind: DisruptionKind | undefined, inj: { kind: DisruptionKind; note: string }[]) {
  const k = inj[0]?.note ?? kind;
  const map: Record<string, string> = {
    PORT_CONGESTION: 'Carrier advises congestion or a rolled sailing; revised ETA',
    CUSTOMS_HOLD: 'Customs examination ordered; revised clearance',
    MISSED_CONNECTION: 'Offloaded at transit station; rebooked on next flight',
    BREAKDOWN: 'Vehicle breakdown reported; revised arrival',
    WEATHER: 'Weather delay; revised ETA',
  };
  return k ? map[k] ?? k : undefined;
}

// Breakdown windows: telemetry goes silent while the truck is broken down
export function silentWindow(plan: ShipmentPlan, legSeq: number): [number, number] | null {
  const r = rng((plan.sim?.seed ?? 1) ^ (legSeq * 2654435761));
  const l = plan.legs.find((x) => x.seq === legSeq);
  if (!l || l.mode !== 'road') return null;
  // reuse the same decision the script makes: recompute cheaply
  const evs = script('x', plan, []);
  const dep = evs.find((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.legSeq === legSeq && e.code === 'PICKED_UP');
  const arr = evs.find((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.legSeq === legSeq && e.code !== 'PICKED_UP');
  if (!dep || !arr || dep.type !== 'MILESTONE' || arr.type !== 'MILESTONE') return null;
  const planned = l.milestones[l.milestones.length - 1].plannedAt - l.milestones[0].plannedAt;
  const actual = arr.at - dep.at;
  if (actual - planned < 7 * H) return null;
  const s = dep.at + (actual - planned) * 0.2 + r() * planned * 0.3;
  return [s, s + (actual - planned) * 0.9];
}

export function dueEvents(s: ShipmentState, existing: Set<string>, now: number): KernelEvent[] {
  if (!s.plan.sim) return [];
  return script(s.id, s.plan, s.disruptions, LIVE_WORLD, s.mitigations ?? []).filter((e) => e.recordedAt <= now && !existing.has(e.id));
}

export function creationEvent(id: string, plan: ShipmentPlan, createdAt: number): KernelEvent {
  return { id: evtId('sim', id, 'CREATED'), aggregateId: id, shipmentId: id, type: 'SHIPMENT_CREATED', plan, occurredAt: createdAt, recordedAt: createdAt, source: 'sim', actor: 'sim' };
}

export function profileLabel(id?: string) {
  return id ? PROFILE[id]?.label ?? id : 'Manual';
}

export { CLIENTS };

// ---------- planning helpers used by orders & tendering ----------
export function eligibleParties(mode: Mode, from: string) {
  return PARTIES.filter((p) => p.kind === mode && (mode !== 'road' || (LOC[from].country === 'IN' ? ['DLV', 'TCI', 'VRL'].includes(p.id) : LOC[from].country === 'US' ? p.id === 'USR' : p.id === 'EUR')));
}
export function lanesFor(origin: string, destination: string) {
  return PROFILES.filter((p) => p.legs[0].from === origin && p.legs[p.legs.length - 1].to === destination);
}
export function laneById(id: string) {
  return PROFILE[id];
}
export function distanceKm(a: string, b: string) {
  return km(a, b);
}
export function laneLegTemplates(id: string) {
  return (PROFILE[id]?.legs ?? []).map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, transitH: l.transitH }));
}
/** Planned duration from first milestone to delivery, in ms */
export function laneDuration(id: string) {
  const prof = PROFILE[id];
  let t = 0;
  prof.legs.forEach((l, i) => {
    const { end } = legMilestones(l, t, i === prof.legs.length - 1);
    t = end + 12 * H;
  });
  return t - 12 * H;
}

/** Build a bookable plan for a lane with chosen carriers per leg. */
export function bookLegs(profileId: string, start: number, partyIds: string[], seed: number, equipment?: string): { legs: LegPlan[]; refs: Record<string, string> } {
  const prof = PROFILE[profileId];
  const r = rng(seed);
  const refs: Record<string, string> = {};
  const legs: LegPlan[] = [];
  let t = start;
  prof.legs.forEach((tpl, i) => {
    const isLast = i === prof.legs.length - 1;
    const party = PARTIES.find((p) => p.id === partyIds[i]) ?? eligibleParties(tpl.mode, tpl.from)[0];
    const { ms, end } = legMilestones(tpl, t, isLast);
    const details: LegPlan['details'] = {};
    if (tpl.mode === 'ocean') {
      details.vessel = pick(r, ['Maersk Kensington', 'Hapag Express', 'CMA CGM Tage', 'ONE Harmony', 'Seaspan Lotus']);
      details.voyage = `${digits(r, 3)}${letters(r, 1)}`;
      details.container = `${party.code.slice(0, 3)}U${digits(r, 7)}`;
      details.equipment = equipment ?? '40HC';
      refs.MBL = `${party.code}${digits(r, 9)}`;
      refs.HBL = `HBL${digits(r, 8)}`;
      refs.Container = String(details.container);
    } else if (tpl.mode === 'air') {
      details.flight = `${party.id}${digits(r, 3)}`;
      refs.MAWB = `${party.code}-${digits(r, 8)}`;
      refs.HAWB = `H${digits(r, 7)}`;
    } else if (tpl.mode === 'road') {
      details.vehicle = LOC[tpl.from].country === 'IN' ? `MH${digits(r, 2)}${letters(r, 2)}${digits(r, 4)}` : `${letters(r, 2)}-${digits(r, 4)}`;
      details.lr = `LR${digits(r, 7)}`;
      if (equipment && !prof.legs.some((x) => x.mode === 'ocean')) details.equipment = equipment;
      if (LOC[tpl.from].country === 'IN' && LOC[tpl.to].country === 'IN') {
        details.ewayBill = digits(r, 12);
        const days = Math.max(1, Math.ceil(km(tpl.from, tpl.to) / 200));
        details.ewayExpiresAt = ms[0].plannedAt + days * D;
        refs['E-way bill'] = String(details.ewayBill);
      }
      if (!refs.LR) refs.LR = String(details.lr);
    } else {
      details.site = LOC[tpl.from].code;
    }
    legs.push({ seq: i + 1, mode: tpl.mode, partyId: party.id, from: tpl.from, to: tpl.to, milestones: ms, details });
    t = end + 12 * H;
  });
  return { legs, refs };
}

// --------- order lines on simulated shipments ---------
// Drawn from their own random stream, so adding them changes nothing else about a simulated shipment.
const SLACK_H: Record<Mode, [number, number]> = { ocean: [36, 144], air: [8, 40], road: [4, 30], warehouse: [12, 60] };
/** Two or three items, each needed at the destination some time after the planned delivery. */
export function sampleLines(seed: number, clientId: string, legs: LegPlan[], po?: string): PlanLine[] {
  const r = rng((seed ^ 0x2c1b3c6d) >>> 0);
  const skus = SAMPLE_SKUS[clientId] ?? SAMPLE_SKUS.KES;
  const last = legs[legs.length - 1];
  const eta = last.milestones[last.milestones.length - 1].plannedAt;
  const mode = legs.some((l) => l.mode === 'ocean') ? 'ocean' : legs.some((l) => l.mode === 'air') ? 'air' : last.mode;
  const [lo, hi] = SLACK_H[mode];
  const n = 1 + Math.floor(r() * 3);
  const start = Math.floor(r() * skus.length);
  return Array.from({ length: Math.min(n, skus.length) }, (_, i) => {
    const [sku, description] = skus[(start + i) % skus.length];
    // a few lines are booked tight: needed within hours of the planned delivery
    const slack = r() < 0.15 ? 1 + r() * 4 : lo + r() * (hi - lo);
    return { sku, description, qty: 20 + Math.round(r() * 380), needBy: Math.round((eta + slack * H) / (30 * 60_000)) * 30 * 60_000, po };
  });
}
/** What the site counted on delivery: usually all of it, now and then a few units short. */
function sampleReceipt(id: string, lines: PlanLine[], seed: number, at: number, base: { aggregateId: string; shipmentId: string; source: 'sim'; actor: string }): KernelEvent {
  const r = rng((seed ^ 0x6b43a9b5) >>> 0);
  const t = at + (2 + r() * 20) * H;
  return {
    ...base,
    id: evtId('sim', id, 'RECEIVED'),
    type: 'LINES_RECEIVED',
    lines: lines.map((l) => ({ sku: l.sku, po: l.po, qty: r() < 0.07 ? Math.max(0, l.qty - Math.ceil(l.qty * (0.02 + r() * 0.15))) : l.qty })),
    occurredAt: t,
    recordedAt: t,
  };
}
