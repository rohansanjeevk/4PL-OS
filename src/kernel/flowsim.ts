// The automated warehouse (#278): the one seam onto openflow3d, a discrete-event material-flow simulator with a
// live 3D view (Apache-2.0, https://github.com/davidscotttufts/openflow3d, pinned to 1.0.0-rc.8; its NOTICE is kept
// in THIRD_PARTY_NOTICES.md). Nothing else in the app imports openflow3d, so the engine can be swapped or forked
// here without touching a screen.
//
//   layout      a goods-to-person site: a shuttle storage aisle with two lifts, an outbound conveyor past pick
//               stations on their own spurs, and a return line taking every tote back into storage. The builder
//               is adapted from openflow3d's own goods-to-person example. It is sized from our site setup
//               (whtwin.ts): pick stations from the people picking on the busiest shift, storage bays from the
//               site's layout, the order rate from the day's lines spread over the shift hours, and the item
//               count from the site's stock records
//   runs        seeded: the same seed gives the same run, so a what-if is compared on the same draws. Figures are
//               the middle of RUNS seeds with their range (lowest to highest); every one is simulated
//   view        the same scenario drawn live in 3D in the browser; the 3D view is only a picture of the model
import { Simulation, buildScenario, LiveFleet, ShiftingBottleneck, utilisationReport, vda5050Report, type ScenarioSpec, type NodeSpec, type TrackSpec } from 'openflow3d';
import type { WhSetup } from './whtwin';
import type { Recording } from './robotreplay';

export const ENGINE = { name: 'openflow3d', version: '1.0.0-rc.8', licence: 'Apache-2.0', url: 'https://github.com/davidscotttufts/openflow3d' };
export const RUNS = 5;
export const HOUR_S = 3600;
export interface AutoOptions {
  stations: number;
  bays: number;
  levels: number;
  skus: number;
  ordersPerHour: number;
  pickTime: [number, number]; // seconds per pick
  perStation: number; // totes on their way to or at each station, at most
  seed: number;
}
/** The automated layout's settings from our site setup and the day's volume. */
export function optionsFrom(setup: WhSetup, day: { lines: number; orders?: number }, items: number): AutoOptions {
  const pickers = Math.max(...setup.shifts.map((s) => s.people.pick ?? 0));
  const hours = setup.shifts.reduce((a, s) => a + (s.to - s.from), 0) || 8;
  const orders = day.orders ?? Math.round(day.lines / 2.2);
  const bays = Math.min(60, Math.max(10, setup.layout.bays)),
    levels = 8;
  // no more items than the aisle holds totes for, with at least one tote each (a site's slow movers beyond that sit elsewhere)
  const holds = Math.floor(levels * bays * 0.85 * 0.9);
  return {
    stations: Math.min(10, Math.max(1, Math.round(pickers / 2) || 1)),
    bays,
    levels,
    skus: Math.min(holds, Math.max(50, items || 300)),
    ordersPerHour: Math.max(10, Math.round(orders / hours)),
    pickTime: [6, 10],
    perStation: 4,
    seed: 7,
  };
}
/** A goods-to-person site as an openflow3d scenario (adapted from openflow3d's examples/scenarios/goods-to-person.ts). */
export function goodsToPersonSpec(o: AutoOptions, name = 'Automated site'): ScenarioSpec {
  const n = o.stations;
  const H = 0.8,
    pitch = 3,
    top = 2.5,
    speed = 1.2;
  const last = top + (n - 1) * pitch;
  const T = (id: string, start: [number, number, number], heading: number, segments: TrackSpec['path']['segments'], exits: string[]): TrackSpec => ({ type: 'track', id, speed, path: { start, heading, segments }, exits });
  const nodes: NodeSpec[] = [];
  const stationIds = Array.from({ length: n }, (_, i) => `pick${i + 1}`);
  const retIds = ['ret0', ...Array.from({ length: n - 1 }, (_, k) => `ret${k + 1}`), 'home'];
  nodes.push({ type: 'aisle', id: 'aisle', position: [0, 0, 0], levels: o.levels, bays: o.bays, lifts: 2, lift: { speed: 5, accel: 4, handlingTime: 0.8 }, output: 'out', fill: { share: 0.85, skus: o.skus, load: { kind: 'tote', length: 0.6, width: 0.4, height: 0.32 } } });
  nodes.push(T('out', [-2.6, H, 0.4], 180, [{ straight: 1.4 }, { arc: [1, -90] }, { straight: top - 1.4 }], ['spur1', n > 1 ? 'main2' : 'tail']));
  for (let i = 1; i < n; i++) nodes.push(T(`main${i + 1}`, [-5, H, top + (i - 1) * pitch], 90, [{ straight: pitch }], [`spur${i + 1}`, i + 1 < n ? `main${i + 2}` : 'tail']));
  nodes.push(T('tail', [-5, H, last], 90, [{ straight: 1.5 }, { arc: [1.5, 180] }], ['ret0']));
  nodes.push(T('ret0', [-8, H, last + 1.5], 270, [{ straight: 1.5 }], [retIds[1]!]));
  for (let i = n - 1; i >= 1; i--) nodes.push(T(`ret${n - i}`, [-8, H, top + i * pitch], 270, [{ straight: pitch }], [retIds[n - i + 1]!]));
  nodes.push(T('home', [-8, H, top], 270, [{ straight: top - 0.6 }, { arc: [1, 90] }, { straight: 4.4 }], ['aisle']));
  for (let i = 0; i < n; i++) {
    const z = top + i * pitch;
    nodes.push(T(`spur${i + 1}`, [-5, H, z], 90, [{ arc: [1, 90] }], [stationIds[i]!]));
    nodes.push({ type: 'station', id: stationIds[i]!, position: [-6.5, H, z + 1], yaw: 90, processTime: { uniform: o.pickTime }, output: `exit${i + 1}` });
    nodes.push(T(`exit${i + 1}`, [-7, H, z + 1], 180, [{ arc: [1, 90] }], [retIds[n - i]!]));
  }
  return {
    version: 1,
    name,
    seed: o.seed,
    duration: HOUR_S,
    nodes,
    demand: [{ type: 'orders', rate: o.ordersPerHour, lines: { choice: [[1, 5], [2, 3], [3, 2]] }, skus: { count: o.skus, zipf: 0.8 }, release: { from: ['aisle'], to: stationIds, wip: o.perStation } }],
    kpis: [
      { name: 'Lines picked per hour', rate: 'release.lines' },
      { name: 'Orders completed', count: 'orders.completed' },
      { name: 'Order cycle time (s)', mean: 'orders.cycleTime' },
      ...stationIds.map((id) => ({ name: `${id} busy`, utilisation: id })),
      { name: 'Lift in busy', utilisation: 'aisle/lift/0' },
      { name: 'Lift out busy', utilisation: 'aisle/lift/1' },
    ],
  } as ScenarioSpec;
}
export interface Figure {
  name: string;
  mid: number;
  lo: number;
  hi: number;
}
export interface AutoResult {
  figures: Figure[];
  runs: number;
  seconds: number; // simulated per run
  ordersPerHour: number;
  /** The first seed; run r uses seed + r, so any figure can be reproduced. */
  seed: number;
  /** Busy share (0–1) of every station, lift and shuttle level, busiest first by the middle run (#279). */
  equipment: Figure[];
  /** Share of the hour each part was the bottleneck (shifting-bottleneck method), largest first; parts never the bottleneck left out. */
  bottleneck: (Figure & { shifting: number })[];
  /** The part most often the bottleneck in each run, and how many runs it was. */
  usualBottleneck: { id: string; runs: number } | null;
  /** What is still waiting at the end of the hour: open orders and order lines not yet released to a station. */
  queues: Figure[];
}
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const spread = (name: string, xs: number[]): Figure => ({ name, mid: median(xs), lo: Math.min(...xs), hi: Math.max(...xs) });
/** A part id in plain words: pick2 → Pick station 2, aisle/lift/0 → Lift in, aisle/shuttle/3 → Shuttle, level 4. */
export function partName(id: string): string {
  const m = /^pick(\d+)$/.exec(id);
  if (m) return `Pick station ${m[1]}`;
  if (id === 'aisle/lift/0') return 'Lift in';
  if (id === 'aisle/lift/1') return 'Lift out';
  const sh = /^aisle\/shuttle\/(\d+)$/.exec(id);
  if (sh) return `Shuttle, level ${Number(sh[1]) + 1}`;
  return id;
}
/** RUNS seeded runs of the scenario, headless; each figure as the middle run with the lowest and highest. */
export function runAutomated(spec: ScenarioSpec, runs = RUNS, seconds = HOUR_S): AutoResult {
  const by = new Map<string, number[]>();
  const busy = new Map<string, number[]>();
  const bn = new Map<string, { total: number[]; shifting: number[] }>();
  const top = new Map<string, number>();
  const openOrders: number[] = [];
  const waitingLines: number[] = [];
  const seed = spec.seed ?? 1;
  for (let r = 0; r < runs; r++) {
    const sim = new Simulation({ seed: seed + r });
    const built = buildScenario(sim, { ...spec, seed: seed + r });
    const watch = new ShiftingBottleneck(sim);
    sim.run(seconds);
    for (const k of built.kpis) {
      const v = k.value(sim);
      if (Number.isFinite(v)) by.set(k.name, [...(by.get(k.name) ?? []), v]);
    }
    for (const u of utilisationReport(sim)) busy.set(u.id, [...(busy.get(u.id) ?? []), u.busy]);
    const shares = watch.shares();
    for (const b of shares) {
      const e = bn.get(b.id) ?? { total: new Array(r).fill(0), shifting: new Array(r).fill(0) };
      e.total.push(b.total);
      e.shifting.push(b.shifting);
      bn.set(b.id, e);
    }
    for (const e of bn.values()) while (e.total.length < r + 1) (e.total.push(0), e.shifting.push(0));
    const lead = [...shares].sort((a, b) => b.total - a.total || a.id.localeCompare(b.id))[0];
    if (lead && lead.total > 0) top.set(lead.id, (top.get(lead.id) ?? 0) + 1);
    const c = sim.metrics.snapshot() as Record<string, number>;
    openOrders.push((c['orders.created'] ?? 0) - (c['orders.completed'] ?? 0));
    waitingLines.push((c['orders.lines'] ?? 0) - (c['release.lines'] ?? 0));
  }
  const equipment = [...busy.entries()].map(([id, xs]) => spread(id, xs)).sort((a, b) => b.mid - a.mid || a.name.localeCompare(b.name));
  const bottleneck = [...bn.entries()]
    .map(([id, e]) => ({ ...spread(id, e.total), shifting: median(e.shifting) }))
    .filter((b) => b.hi > 0)
    .sort((a, b) => b.mid - a.mid || b.hi - a.hi || a.name.localeCompare(b.name));
  const usual = [...top.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return {
    figures: [...by.entries()].map(([name, xs]) => spread(name, xs)),
    runs,
    seconds,
    ordersPerHour: Number((spec as any).demand?.[0]?.rate ?? 0),
    seed,
    equipment,
    bottleneck,
    usualBottleneck: usual ? { id: usual[0], runs: usual[1] } : null,
    queues: [spread('Orders still open at the end of the hour', openOrders), spread('Order lines waiting for a station', waitingLines)],
  };
}
/** A simulation built from the scenario, for the live 3D view to drive. */
export function liveSim(spec: ScenarioSpec): Simulation {
  const sim = new Simulation({ seed: spec.seed ?? 1 });
  buildScenario(sim, spec);
  return sim;
}

/** The same scenario with a recorded robot fleet replayed on top (#281): each VDA 5050 state message is reported to a
 *  live fleet at its recorded second, through openflow3d's own reader. Messages it cannot place (no usable position)
 *  are counted, not drawn. A replay of past messages, in the sandbox: nothing here is live. */
export function replaySim(spec: ScenarioSpec, rec: Recording): { sim: Simulation; fleet: LiveFleet; placed: number; skipped: number } {
  const sim = liveSim(spec);
  const fleet = new LiveFleet(sim, { id: 'recorded-robots', kind: 'amr', max: 64 });
  let placed = 0,
    skipped = 0;
  for (const m of rec.messages) {
    const r = vda5050Report(m.state);
    if (!r) {
      skipped++;
      continue;
    }
    placed++;
    sim.at(m.t, () => fleet.report({ ...r, info: { ...r.info, replay: rec.name } }));
  }
  return { sim, fleet, placed, skipped };
}

