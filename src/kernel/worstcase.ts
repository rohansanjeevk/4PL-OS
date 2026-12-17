// Worst-case search (#248): the disruption that would hurt the shipments in flight most, found by search
// rather than chosen by a person.
//
//   candidates  built only from what the book in flight uses: congestion at each port or airport its legs
//               touch, a customs outage at each place it clears, an air capacity crunch at each airport, and each
//               carrier stopping. Each is sized like the stress library's own shocks (STRENGTH below)
//   search      a beam search: every candidate alone is run through the twin, the best BEAM are kept, each is
//               combined with each of the SEEDS strongest single candidates, and so on up to SIZE together. Every run uses
//               the same seeded draws (runs futures), so results compare like for like and repeat exactly
//   objective   extra late deliveries expected against things as they stand (the stress test's own measure)
//   output      the worst few found, each a stress-test scenario with its effects written out, so it can be run
//               again at full size in the stress test and its result checked
import type { ShipmentState } from './types';
import type { Incident } from './radar';
import type { CostModel, Effect, StepModel } from './twin';
import { runStress, type StressDef, type StressResult } from './stress';
import { LOC, PARTY } from './ref';
import { D } from './ids';

export const SIZE = 3;
export const BEAM = 3;
export const RUNS = 60;
export const SEEDS = 10; // combinations are built only from the strongest SEEDS disruptions alone
export const DAYS = 5;
const STRENGTH = { port: 72, customs: 60, carrier: 48 };
export interface Atom {
  id: string;
  label: string;
  effect: (start: number) => Effect;
}
const place = (id: string) => LOC[id]?.name ?? id;
/** The candidate disruptions, from the places and carriers the shipments in flight actually use. */
export function atoms(own: ShipmentState[]): Atom[] {
  const ports = new Set<string>(),
    airports = new Set<string>(),
    customs = new Set<string>(),
    carriers = new Set<string>();
  for (const s of own) {
    if (s.actualDelivery) continue;
    for (const l of s.legs) {
      if (l.status === 'done') continue;
      if (l.partyId) carriers.add(l.partyId);
      for (const loc of [l.from, l.to]) {
        const k = LOC[loc]?.kind;
        if (k === 'port') ports.add(loc);
        if (k === 'airport') airports.add(loc);
      }
      if (l.milestones.some((m) => m.code === 'CUSTOMS_CLEARED')) customs.add(l.to);
    }
  }
  const out: Atom[] = [];
  for (const p of ports) out.push({ id: `port:${p}`, label: `Congestion at ${place(p)}`, effect: (t) => ({ kind: 'port', loc: p, start: t, end: t + DAYS * D, hours: STRENGTH.port }) });
  for (const p of customs) out.push({ id: `customs:${p}`, label: `Customs outage at ${place(p)}`, effect: (t) => ({ kind: 'customs', loc: p, start: t, end: t + DAYS * D, hours: STRENGTH.customs }) });
  for (const p of airports) out.push({ id: `aircap:${p}`, label: `Air capacity crunch at ${place(p)}`, effect: (t) => ({ kind: 'aircap', loc: p, start: t, end: t + DAYS * D }) });
  for (const c of carriers) out.push({ id: `carrier:${c}`, label: `${PARTY[c]?.name ?? c} stops`, effect: (t) => ({ kind: 'carrier', party: c, start: t, end: t + DAYS * D, hours: STRENGTH.carrier }) });
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
/** A set of candidates as a stress-test scenario, with its effects written out. */
export function defOf(set: Atom[]): StressDef {
  return {
    id: `worst:${set.map((a) => a.id).join('+')}`,
    name: set.map((a) => a.label).join(' + '),
    shape: `Found by the worst-case search: ${set.length} disruption${set.length > 1 ? 's' : ''} together, ${DAYS} days`,
    days: DAYS,
    effects: (i) => set.map((a) => a.effect(i.start)),
    params: () => set.map((a) => ({ label: a.label, value: a.id.startsWith('port') ? `arrivals and discharge about ${STRENGTH.port} h later` : a.id.startsWith('customs') ? `clearance about ${STRENGTH.customs} h later` : a.id.startsWith('aircap') ? 'departures offloaded, a day or two' : `its remaining legs wait about ${STRENGTH.carrier} h to be rebooked` })),
    assumes: ['Found by search over the places and carriers the shipments in flight use; sized like the library’s own shocks.', `Every disruption starts now and lasts ${DAYS} days.`],
  };
}
export interface Found {
  def: StressDef;
  atoms: string[];
  extraLate: number;
  extraLateRange: [number, number];
  exposureInr: number;
  hit: number;
}
export interface Search {
  found: Found[]; // worst first
  evaluated: number; // twin runs made
  candidates: number;
}
/** The search as steps, one twin run each, so a page can stay responsive and show progress. */
export function* searchSteps(model: StepModel, own: ShipmentState[], now: number, incidents: Incident[] = [], cost?: CostModel, opt: { size?: number; beam?: number; runs?: number } = {}): Generator<number, Search> {
  const size = opt.size ?? SIZE,
    beam = opt.beam ?? BEAM,
    runs = opt.runs ?? RUNS;
  const all = atoms(own);
  const byId = new Map(all.map((a) => [a.id, a]));
  const seen = new Map<string, Found>();
  let evaluated = 0;
  const evalSet = (ids: string[]): Found => {
    const k = [...ids].sort().join('+');
    const hit = seen.get(k);
    if (hit) return hit;
    const def = defOf([...ids].sort().map((id) => byId.get(id)!));
    const r: StressResult = runStress(model, own, now, def, { start: now }, incidents, runs, cost);
    evaluated++;
    const f = { def, atoms: [...ids].sort(), extraLate: r.extraLate, extraLateRange: r.extraLateRange, exposureInr: r.exposureInr, hit: r.hit };
    seen.set(k, f);
    return f;
  };
  const singles: Found[] = [];
  for (const a of all) {
    singles.push(evalSet([a.id]));
    yield evaluated;
  }
  singles.sort((a, b) => b.extraLate - a.extraLate);
  const seeds = singles.slice(0, SEEDS).map((f) => f.atoms[0]);
  let frontier = singles.slice(0, beam);
  for (let level = 2; level <= size; level++) {
    const next: Found[] = [];
    for (const f of frontier)
      for (const id of seeds)
        if (!f.atoms.includes(id)) {
          const k = [...f.atoms, id].sort().join('+');
          const had = seen.has(k);
          next.push(evalSet([...f.atoms, id]));
          if (!had) yield evaluated;
        }
    if (!next.length) break;
    frontier = [...new Map(next.map((x) => [x.atoms.join('+'), x])).values()].sort((a, b) => b.extraLate - a.extraLate).slice(0, beam);
  }
  const found = [...seen.values()].sort((a, b) => b.extraLate - a.extraLate).slice(0, 5);
  return { found, evaluated, candidates: all.length };
}
/** The whole search at once. */
export function search(...args: Parameters<typeof searchSteps>): Search {
  const g = searchSteps(...args);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}
