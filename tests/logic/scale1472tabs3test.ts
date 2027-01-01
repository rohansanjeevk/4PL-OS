// #1472 round 2: Process map 1,675–1,709 ms and Emissions 1,079–1,224 ms in the browser at
// 10,000 shipments. Both tabs run the decarbonisation programme, which was the dominant
// kernel cost offline: each client's pathway asked for lane figures (optionStats) that the
// other clients had already worked out — 103 asks over 43 distinct lanes, pricing 93,679
// legs — modalShift priced every alternative over all shipments, and progress re-priced
// every leg's CO2e once per window. Lane figures are now shared across one programme
// (only the weight-dependent CO2e is worked out again), modalShift indexes shipments by
// lane, optionStats sorts once, and progress buckets its windows in one pass. Hashes were
// captured from the old code on this seeded log (2,000 shipments, 180 days, seed 1472) and
// checked identical at 10,000 offline.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { decarbonProgramme, exampleTarget, TEAM_SCOPE } from '../../src/kernel/decarbon';
import { pathway, DEFAULT_PATH_SETTINGS } from '../../src/kernel/carbonpath';
import { modalShift } from '../../src/kernel/carbonreport';
import { optionStats, type OptionStatsCache } from '../../src/kernel/netchange';
import { CLIENTS } from '../../src/kernel/ref';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12);
const D = 864e5;
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const list = [...project(events, now).values()];
const empty = new Map();
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const target = exampleTarget(list, TEAM_SCOPE, now);
ok('example target unchanged', hash(JSON.stringify(target)) === 'fad8223a');
ok('programme unchanged', hash(JSON.stringify(decarbonProgramme({ ships: list, scope: TEAM_SCOPE, clientIds: CLIENTS.map((c) => c.id), now, cards: empty, loads: empty, target, example: true, chosen: new Set(['modeShift', 'altFuels'] as const) }))) === '7a9ed9fd');
const custom = { baseYear: 2026, targetYear: 2036, cutPct: 42, baseMeasuredTonnes: 10, baseEstimatedTonnes: 5000 };
ok('programme with a recorded target unchanged', hash(JSON.stringify(decarbonProgramme({ ships: list, scope: TEAM_SCOPE, clientIds: CLIENTS.map((c) => c.id), now, cards: empty, loads: empty, target: custom, chosen: new Set(['carriers'] as const) }))) === '21d85ab9');
ok('one client’s programme unchanged', hash(JSON.stringify(decarbonProgramme({ ships: list, scope: 'KES', clientIds: CLIENTS.map((c) => c.id), now, cards: empty, loads: empty, target: custom }))) === '2fd3361');
const old = { baseYear: 2024, targetYear: 2025, cutPct: 10, baseMeasuredTonnes: 1, baseEstimatedTonnes: 100 };
ok('programme past its target year unchanged', hash(JSON.stringify(decarbonProgramme({ ships: list, scope: TEAM_SCOPE, clientIds: CLIENTS.map((c) => c.id), now, cards: empty, loads: empty, target: old }))) === 'ae0760c6');
ok('pathways unchanged', hash(JSON.stringify(CLIENTS.map((c) => pathway(list, c.id, now, null, DEFAULT_PATH_SETTINGS, empty, empty)))) === 'bbcfcec0');
ok('modal shifts unchanged', hash(JSON.stringify(CLIENTS.map((c) => modalShift(list, c.id, now - 90 * D, now, 0.5, now - 180 * D, empty, empty)))) === 'aa91e91a');
// the shared cache: same figures at another typical weight, with only the CO2e moving
const leg = list.flatMap((s) => s.legs).find((l) => l.mode !== 'warehouse')!;
const option = { mode: leg.mode, from: leg.from, to: leg.to };
const cache: OptionStatsCache = new Map();
const light = optionStats(list, option, now - 180 * D, empty, empty, 1000, cache);
const heavy = optionStats(list, option, now - 180 * D, empty, empty, 9000, cache);
ok('cached lane figures match a fresh working-out', JSON.stringify(heavy) === JSON.stringify(optionStats(list, option, now - 180 * D, empty, empty, 9000)));
ok('only the CO2e moves with the typical weight', light.legs === heavy.legs && light.costInr === heavy.costInr && (light.co2Kg ?? 0) < (heavy.co2Kg ?? 0), `${light.co2Kg} vs ${heavy.co2Kg}`);
done();
