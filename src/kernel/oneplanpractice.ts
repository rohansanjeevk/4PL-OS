// Practice books for the one plan (#1386, sandbox only), and what a plan really costs when the simulator runs it.
//
// The sample orders run on the simulator's lanes, one lane between any two places, so there is no route or mode to
// choose. A practice book adds, all made up and named as practice:
//   lanes      another way for some of the sample pairs (air beside sea, a second port), and road lanes to the practice
//              stores of practicetrips.ts, so that a truck can make several stops
//   orders     the sample order generator's own (orders.ts sampleOrders), plus store orders from Pune
//   stock      when each item runs out at its site: from a few days before the order's required date to a week after
//   costs      what a day without stock costs at a site, a line; and space held with carriers, with minimums
//
// `runPlan` is the test of a plan: every load is run by the simulator (sim.ts `script`), whose rules the twin never
// sees, with carriers that turn tenders down at their own hidden rate. Today's plan and the one plan are run on the
// same luck. Nothing here writes to the log.
import type { KernelEvent, ShipmentPlan } from './types';
import type { Allocation } from './allocation';
import { laneKeyOf, WEEK, weekStart } from './allocation';
import { D, H, hash, rng } from './ids';
import { distanceKm, script } from './sim';
import type { Lane } from './lanes';
import type { LatenessSettings } from './lateness';
import { practiceTrips } from './practicetrips';
import { sampleOrders, type Order, type OrderState } from './orders';
import { CBM_KG, costOfArrival, legInr, legsAt, palletsOf, type Book, type PlanLoad } from './oneplan';
import type { Location } from './ref';

const roadH = (a: string, b: string) => Math.max(5, (distanceKm(a, b) / 420) * 24);
/** Another way between places the sample lanes already join. Made up. */
export function practiceLanes(): Lane[] {
  return [
    { id: 'PLAN-PNQ-DUS-AIR', label: 'Practice: Pune to Duisburg by air', legs: [{ mode: 'road', from: 'PNQ', to: 'BOM', transitH: 6 }, { mode: 'air', from: 'BOM', to: 'FRA', transitH: 30, customs: true }, { mode: 'road', from: 'FRA', to: 'DUS', transitH: 6 }] },
    { id: 'PLAN-PNQ-DUS-MUN', label: 'Practice: Pune to Duisburg by sea, Mundra and Hamburg', legs: [{ mode: 'road', from: 'PNQ', to: 'INMUN', transitH: roadH('PNQ', 'INMUN') }, { mode: 'ocean', from: 'INMUN', to: 'DEHAM', transitH: 22 * 24, customs: true }, { mode: 'road', from: 'DEHAM', to: 'DUS', transitH: 9 }] },
    { id: 'PLAN-CHN-DUS-SEA', label: 'Practice: Sriperumbudur to Duisburg by sea', legs: [{ mode: 'road', from: 'CHN', to: 'INMAA', transitH: 5 }, { mode: 'ocean', from: 'INMAA', to: 'NLRTM', transitH: 25 * 24, customs: true }, { mode: 'road', from: 'NLRTM', to: 'DUS', transitH: 7 }] },
    { id: 'PLAN-JEA-GGN-AIR', label: 'Practice: Jebel Ali to Gurugram by air', legs: [{ mode: 'road', from: 'AEJEA', to: 'DXB', transitH: 5 }, { mode: 'air', from: 'DXB', to: 'DEL', transitH: 8, customs: true }, { mode: 'road', from: 'DEL', to: 'GGN', transitH: 5 }] },
    { id: 'PLAN-JEA-GGN-NSA', label: 'Practice: Jebel Ali to Gurugram by sea, Nhava Sheva', legs: [{ mode: 'ocean', from: 'AEJEA', to: 'INNSA', transitH: 4 * 24, customs: true }, { mode: 'road', from: 'INNSA', to: 'GGN', transitH: roadH('INNSA', 'GGN') }] },
    { id: 'PLAN-SHA-BHW-MUN', label: 'Practice: Shanghai to Bhiwandi by sea, Mundra', legs: [{ mode: 'ocean', from: 'CNSHA', to: 'INMUN', transitH: 14 * 24, customs: true }, { mode: 'road', from: 'INMUN', to: 'BHW', transitH: roadH('INMUN', 'BHW') }] },
  ];
}

export interface PracticeBook {
  orders: OrderState[];
  runsOutAt: Record<string, number>;
  lateness: LatenessSettings;
  allocations: Allocation[];
}
/** The practice stores and the road lanes to them, for every client that ships from Pune. */
export function practiceStores(now: number): { locations: Location[]; lanes: Lane[] } {
  const p = practiceTrips(true, now, 'KES');
  if (!p) return { locations: [], lanes: [] };
  return { locations: p.locations, lanes: p.lanes.map((l) => ({ ...l, id: l.id.replace('PRAC-KES-', 'PLAN-PNQ-'), clients: undefined })) };
}
const asState = (o: Order): OrderState => ({ ...o, createdAt: 0, createdBy: 'practice', source: 'sim', status: 'Open' });

/** A practice book of `n` orders. `stockoutInr`: the cost of a day without stock, a line, at every site; 0 for none entered. */
export function practiceBook(n: number, now: number, seed: number, o: { stockoutInr?: number; storeShare?: number; space?: boolean } = {}): PracticeBook {
  const r = rng(seed * 7919 + 17);
  const stores = Math.round(n * (o.storeShare ?? 0.35));
  const orders = sampleOrders(n - stores, now, seed).map(asState);
  const places = practiceStores(now).locations;
  const clients = ['KES', 'NWA', 'VEL'];
  const from = rng(seed * 104729 + 5);
  const like = sampleOrders(stores * 3, now, seed + 500_000).filter((x) => x.origin !== 'CHN' && x.weightKg < 14_000).slice(0, stores);
  like.forEach((x, i) => {
    const dest = places[Math.floor(from() * places.length)].id;
    const clientId = clients[Math.floor(from() * clients.length)];
    // store orders are part loads, due a day or two after they are ready
    const f = (900 + from() * 4600) / x.weightKg;
    const lines = x.lines.map((l) => ({ ...l, weightKg: Math.round(l.weightKg * f), volumeCbm: +((l.weightKg * f) / 230).toFixed(1) }));
    const readyAt = x.readyAt;
    orders.push(asState({ ...x, id: `O${hash(`plan:${seed}:${i}`).slice(0, 9).toUpperCase()}`, ref: `PO-PLAN-${seed}-${i + 1}`, clientId, origin: 'PNQ', destination: dest, readyAt, requiredAt: readyAt + (1.2 + from() * 2.2) * D, incoterm: 'DAP', lines, weightKg: lines.reduce((a, l) => a + l.weightKg, 0), volumeCbm: +lines.reduce((a, l) => a + l.volumeCbm, 0).toFixed(1) }));
  });
  // spread over the first ten days of the horizon, keeping each order's own time between ready and required
  const spread = rng(seed * 6151 + 3);
  for (const x of orders) {
    const d = Math.floor(spread() * 7) * D;
    x.readyAt += d;
    x.requiredAt += d;
  }
  const runsOutAt: Record<string, number> = {};
  for (const x of orders) for (const l of x.lines) {
    const k = `${x.destination}|${l.sku}`;
    const at = x.requiredAt + (-2 + r() * 9) * D;
    runsOutAt[k] = Math.min(runsOutAt[k] ?? Infinity, at);
  }
  const lateness: LatenessSettings = { clients: new Map(), sites: new Map() };
  const set = { by: 'practice', at: now };
  if (o.stockoutInr) for (const s of new Set(orders.map((x) => x.destination))) lateness.sites.set(s, { stockoutPerLineDay: o.stockoutInr, ...set });
  // the flat figure per client tier, entered as a penalty, so a site's stock cost adds to it and does not replace it
  if (o.stockoutInr) for (const c of new Set(orders.map((x) => x.clientId))) lateness.clients.set(c, { perDay: c === 'AUR' ? 45_000 : 18_000, ...set });
  const allocations: Allocation[] = [];
  if (o.space !== false) {
    const w = weekStart(now);
    const held = (partyId: string, laneKey: string, perWeek: number, min: number, penaltyInr: number) => allocations.push({ id: `pl:${partyId}:${laneKey}`, partyId, laneKey, perWeek, from: w - 4 * WEEK, to: w + 12 * WEEK, minPerWeek: min, penaltyInr, note: 'Practice allocation (simulated)' });
    // a carrier of its own for each book, so that no one carrier's prices decide the answer
    const any = (xs: string[]) => xs[Math.floor(spread() * xs.length)];
    held(any(['MAEU', 'HLCU', 'CMDU', 'ONEY']), laneKeyOf('ocean', 'INNSA', 'NLRTM'), 2, 1, 20_000);
    held(any(['MAEU', 'HLCU', 'CMDU', 'ONEY']), laneKeyOf('ocean', 'CNSHA', 'INNSA'), 2, 1, 20_000);
    held(any(['DLV', 'TCI', 'VRL']), laneKeyOf('road', 'BHW', 'GGN'), 3, 1, 5000);
  }
  return { orders, runsOutAt, lateness, allocations };
}

// ---------- what happens when the simulator runs a plan ----------
export interface Outcome {
  freightInr: number;
  latenessInr: number;
  shortfallInr: number;
  totalInr: number;
  lateOrders: number;
  daysLate: number;
  co2Kg: number;
}
/** A simulated carrier's hidden rate of accepting, as orders.ts simResponse: 12% never answer, the rest by temperament. */
export const hiddenAccept = (partyId: string) => 0.88 * Math.min(1, 0.6 + (Number.parseInt(hash(partyId).slice(0, 4), 36) % 30) / 100);

/**
 * Run a plan's loads in the simulator, `runs` times, and average what they cost. `next`: the carriers to try on a leg after a
 * refusal, best first, the same for every plan. Luck belongs to the route, carrier, start and run, not to the plan.
 */
export function runPlan(b: Book, loads: PlanLoad[], runs: number, next: (route: number, leg: number) => string[]): Outcome[] {
  const by = new Map(b.orders.map((o) => [o.id, o]));
  const seedOf = (s: string) => Number.parseInt(hash(s).slice(0, 8), 36) >>> 0;
  const out: Outcome[] = [];
  for (let k = 0; k < runs; k++) {
    const f: Outcome = { freightInr: 0, latenessInr: 0, shortfallInr: 0, totalInr: 0, lateOrders: 0, daysLate: 0, co2Kg: 0 };
    const used = new Map<string, number>();
    for (const l of loads) {
      const c = b.choices[l.choice];
      const r = b.routes[c.route];
      const parties = [...c.parties];
      const refused = parties.map((p, i) => {
        if (c.commits.some((x) => x.includes(`|${p}|${laneKeyOf(r.legs[i].mode, r.legs[i].from, r.legs[i].to)}|`))) return false; // space held
        const says = (q: string) => rng(seedOf(`${k}|${q}|${r.legs[i].from}|${r.legs[i].to}|${c.start}`))() < hiddenAccept(q);
        if (says(p)) return false;
        const others = next(c.route, i).filter((q) => q !== p);
        parties[i] = others.find(says) ?? others[others.length - 1] ?? p;
        return parties[i] !== p;
      });
      const os = l.orderIds.map((id) => by.get(id)!);
      const kg = os.reduce((a, o) => a + o.kg, 0),
        cbm = os.reduce((a, o) => a + o.cbm, 0),
        chg = Math.max(kg, cbm * CBM_KG);
      const u = c.units.find((x) => x.type === l.unit)!;
      f.freightInr += l.count * u.inr + chg * c.chgInr + (c.palletInr ? palletsOf(cbm) * c.palletInr : 0);
      // a refusal costs the difference to the carrier that took it
      if (refused.some(Boolean)) f.freightInr += refused.reduce((a, no, i) => a + (no ? (legInr(r, i, parties[i], l.unit) - legInr(r, i, c.parties[i], l.unit)) * (r.legs[i].mode === 'warehouse' ? palletsOf(cbm) : r.legs[i].mode === 'air' ? chg : r.mode === 'air' ? 1 : l.count) : 0), 0);
      f.co2Kg += l.count * u.co2Kg + kg * c.co2PerKg;
      const legs = legsAt(r, c.start, parties);
      const id = `run:${r.id}:${c.start}:${parties.join('+')}:${k}`;
      const plan = { ref: id, clientId: os[0].clientId, origin: r.legs[0].from, destination: r.stops[r.stops.length - 1].site, incoterm: 'DAP', refs: {}, legs, weightKg: Math.round(kg), pieces: 1, sim: { seed: seedOf(id), profile: r.laneId } } as unknown as ShipmentPlan;
      const last = legs[legs.length - 1].milestones;
      const eta = last[last.length - 1].plannedAt;
      const done = script(id, plan, []).find((e): e is Extract<KernelEvent, { type: 'MILESTONE' }> => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.code === 'DELIVERED');
      const delay = done ? done.at - eta : 0;
      for (const o of os) {
        const x = costOfArrival(o, c.start + r.stops.find((s) => s.site === o.destination)!.offH * H + delay);
        f.latenessInr += x.inr;
        f.daysLate += x.days;
        if (x.days > 0) f.lateOrders++;
      }
      for (const x of c.commits) used.set(x, (used.get(x) ?? 0) + 1);
    }
    for (const c of b.commitments) f.shortfallInr += Math.max(0, c.needs - (used.get(c.id) ?? 0)) * c.penaltyInr;
    f.totalInr = f.freightInr + f.latenessInr + f.shortfallInr;
    out.push(f);
  }
  return out;
}
