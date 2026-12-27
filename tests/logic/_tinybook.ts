// Books small enough to try every plan, and the search that does, for the one plan's tests (#1386, #1387).
import { figuresOf, mayShare, ruleBreaks, type Book, type Choice, type PlanLoad, type PlanOrder } from '../../src/kernel/oneplan';
import { D, rng } from '../../src/kernel/ids';
import type { Mode } from '../../src/kernel/types';

export const NOW = Date.UTC(2026, 11, 21, 4);

/** a made-up book with a few orders and choices, every rule in play now and then */
export function tiny(seed: number): Book {
  const r = rng(seed);
  const n = 3 + Math.floor(r() * 2);
  const clients = ['A', 'B'];
  const orders: PlanOrder[] = Array.from({ length: n }, (_, i) => {
    const clientId = clients[Math.floor(r() * 2)];
    const hz = r();
    return { id: `o${i}`, ref: `O${i}`, clientId, origin: 'X', destination: r() < 0.7 ? 'Y' : 'Z', kg: 500 + Math.round(r() * 9000), cbm: 2 + Math.round(r() * 30), readyAt: NOW + Math.floor(r() * 3) * D, requiredAt: NOW + 5 * D, pool: r() < 0.6 ? '*' : clientId, temp: r() < 0.85 ? 'ambient' : 'chilled', hazard: hz < 0.15 ? '3' : hz < 0.25 ? '8' : null, sensitive: hz > 0.85, late: [] };
  });
  const leg = (to: string) => [{ mode: 'road' as Mode, from: 'X', to, transitH: 24 }];
  const routes: Book['routes'] = [
    { id: 'Y', label: 'Y', laneId: 'Y', mode: 'road', legs: leg('Y'), stops: [{ site: 'Y', offH: 24 }], trip: false, km: 0 },
    { id: 'Z', label: 'Z', laneId: 'Z', mode: 'road', legs: leg('Z'), stops: [{ site: 'Z', offH: 24 }], trip: false, km: 0 },
    { id: 'YZ', label: 'YZ', laneId: 'Z', mode: 'road', legs: leg('Z'), stops: [{ site: 'Y', offH: 24 }, { site: 'Z', offH: 30 }], trip: true, km: 400 },
    { id: 'air', label: 'air', laneId: 'Y', mode: 'air', legs: leg('Y'), stops: [{ site: 'Y', offH: 10 }], trip: false, km: 0 },
  ];
  const choices: Choice[] = [];
  const late: Book['late'] = {};
  routes.forEach((q, route) => {
    for (const p of ['p', 'q']) {
      if (r() < 0.35) continue;
      const start = NOW + Math.floor(r() * 3) * D;
      const air = q.mode === 'air';
      const f = 0.8 + r() * 0.5;
      const c: Choice = {
        id: `${q.id}:${p}`, route, start, parties: [p],
        units: (air ? [{ type: 'Loose', kg: Infinity, cbm: Infinity, inr: 3000 * f, riskInr: 0, co2Kg: 0 }] : [{ type: 'S', kg: 7000, cbm: 32, inr: 9000 * f, riskInr: 200, co2Kg: 100 }, { type: 'L', kg: 15000, cbm: 62, inr: 14000 * f, riskInr: 100, co2Kg: 210 }]).map((u, i) => (p === 'p' && q.id !== 'YZ' ? { ...u, loadInr: 700 * f, kgInr: 0.3 + 0.4 * i } : u)), // an agreed rate: once a load, and so much a kg by size (#1514)
        chgInr: air ? 4 * f : 0, chgRiskInr: air ? 0.2 : 0, co2PerKg: air ? 0.2 : 0, delay: [0],
        // a stay in a warehouse on the way, priced by the pallet (#1521)
        ...(q.id === 'Y' && p === 'q' ? { palletInr: 400 * f, palletRiskInr: 30 } : {}),
        commits: p === 'p' && r() < 0.5 ? ['c1'] : [], docks: r() < 0.5 ? ['Y|1'] : [],
      };
      choices.push(c);
      for (const o of orders) if (o.readyAt <= start && q.stops.some((s) => s.site === o.destination)) late[`${o.id}|${c.id}`] = { inr: Math.round(r() * r() * 20000), p: Math.round(r() * 10) / 10, days: r() };
    }
  });
  return {
    now: NOW, orders, routes, choices, late,
    commitments: [{ id: 'c1', partyId: 'p', laneKey: 'road|X|Y', week: 0, free: 1 + Math.floor(r() * 2), needs: 1, penaltyInr: Math.round(r() * 9000) }],
    docks: { 'Y|1': 1 + Math.floor(r() * 3) }, co2CapKg: r() < 0.4 ? 250 + r() * 400 : null, noLater: false,
    unplacedInr: Object.fromEntries(orders.map((o) => [o.id, 200_000])), futures: 1, notes: [], wishes: [], breaks: {},
  };
}
/** every way of putting each order on a choice, or on none, checked by the rules alone; `keep`: orders that must be on one */
export function brute(b: Book, keep: string[] = []): number {
  const hazards = new Set(b.orders.flatMap((o) => o.hazard ?? []));
  const kind = (o: PlanOrder) => [`${o.pool === '*' ? '*' : o.clientId}|${o.temp}|${o.hazard ?? '-'}`, ...(o.hazard || o.sensitive ? [] : [...hazards].filter((h) => b.orders.some((q) => q.hazard === h && q.temp === o.temp && (q.pool === '*' ? '*' : q.clientId) === (o.pool === '*' ? '*' : o.clientId))).map((h) => `${o.pool === '*' ? '*' : o.clientId}|${o.temp}|${h}`))];
  const slots: { c: number; kind: string; copy?: number }[] = [];
  const kinds = [...new Set(b.orders.flatMap(kind))];
  // two orders kept apart may leave alike, on a load each
  const twice = b.wishes.some((w) => w.kind === 'with' && !w.want);
  b.choices.forEach((_, c) => kinds.forEach((k) => (slots.push({ c, kind: k }), twice && slots.push({ c, kind: k, copy: 1 }))));
  let best = Infinity;
  const on = new Map<string, string[]>();
  const close = () => {
    // each load on every type of unit it can use
    const loads = [...on].filter(([, ids]) => ids.length).map(([k, ids]) => {
      const c = Number(k.split('#')[0]);
      const os = ids.map((id) => b.orders.find((o) => o.id === id)!);
      return b.choices[c].units.map((u): PlanLoad => ({ choice: c, orderIds: ids, unit: u.type, count: Math.max(1, Math.ceil(os.reduce((a, o) => a + o.kg, 0) / u.kg - 1e-9), Math.ceil(os.reduce((a, o) => a + o.cbm, 0) / u.cbm - 1e-9)) }));
    });
    const pick = (i: number, acc: PlanLoad[]) => {
      if (i === loads.length) {
        const s = figuresOf(b, acc).scoreInr;
        if (s < best && !ruleBreaks(b, acc).length) best = s;
        return;
      }
      for (const l of loads[i]) pick(i + 1, [...acc, l]);
    };
    pick(0, []);
  };
  const walk = (i: number) => {
    if (i === b.orders.length) return close();
    const o = b.orders[i];
    if (!keep.includes(o.id)) walk(i + 1);
    for (const s of slots) {
      const pair = `${o.id}|${b.choices[s.c].id}`;
      if (!b.late[pair] || b.breaks[pair]?.length || !kind(o).includes(s.kind)) continue;
      const k = `${s.c}#${s.kind}#${s.copy ?? 0}`;
      const ids = on.get(k) ?? [];
      if (ids.some((id) => !mayShare(o, b.orders.find((x) => x.id === id)!))) continue;
      on.set(k, [...ids, o.id]);
      walk(i + 1);
      on.set(k, ids);
    }
  };
  walk(0);
  return best;
}
