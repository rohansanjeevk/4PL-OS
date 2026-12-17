// Feature snapshots for self-written modules (src/kernel/features.ts): history stats built only from what
// was delivered before the moment in question, the per-day cache over a trailing window, what the network
// observed by the time it was known, and the plain-data snapshot of one shipment that the sandbox sees.
import { ok, done } from './_ok';
import { historyStats, HistCache, NetIndex, features, FEATURE_DOC } from '../../src/kernel/features';
import { H, D } from '../../src/kernel/ids';

const T = Date.UTC(2026, 11, 1); // 1 Dec 2026 00:00 UTC, a Tuesday
type MS = { code: string; locationId: string; plannedAt: number; act?: number; est?: number };
type Leg = { seq: number; from: string; to: string; mode: string; partyId: string; details?: Record<string, unknown>; milestones: MS[] };
const ship = (o: { id: string; profile?: string; clientId?: string; plannedEta: number; predictedEta?: number; actualDelivery?: number; legs: Leg[]; currentLeg?: number; lastEventAt?: number; disruptions?: string[] }): any => ({
  id: o.id,
  plan: { ref: `REF-${o.id}`, clientId: o.clientId ?? 'KES', sim: o.profile ? { profile: o.profile } : undefined },
  plannedEta: o.plannedEta,
  predictedEta: o.predictedEta ?? o.plannedEta,
  actualDelivery: o.actualDelivery,
  legs: o.legs.map((l) => ({ details: {}, status: 'planned', ...l })),
  modes: [...new Set(o.legs.map((l) => l.mode))],
  currentLeg: o.currentLeg ?? 1,
  lastEventAt: o.lastEventAt ?? T,
  disruptions: (o.disruptions ?? []).map((kind) => ({ type: 'DISRUPTION', kind })),
});

// A delivered ocean shipment on lane 'L1' with carrier 'C1', `lateH` hours late at delivery.
const deliveredOcean = (id: string, deliveredAt: number, lateH: number, carrier = 'C1', lane = 'L1') => {
  const planned = deliveredAt - lateH * H;
  return ship({
    id,
    profile: lane,
    plannedEta: planned,
    actualDelivery: deliveredAt,
    legs: [{ seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean', partyId: carrier, milestones: [{ code: 'DEPARTED', locationId: 'CNSHA', plannedAt: planned - 10 * D, act: planned - 10 * D }, { code: 'DISCHARGED', locationId: 'INNSA', plannedAt: planned, act: deliveredAt }] }],
  });
};

// historyStats
const hist = [deliveredOcean('a', T - 5 * D, 0), deliveredOcean('b', T - 4 * D, 10), deliveredOcean('c', T - 3 * D, 30), deliveredOcean('d', T - 2 * D, 50), deliveredOcean('future', T + D, 500)];
const hs = historyStats(hist, T);
const l1 = hs.laneStats.get('L1')!;
ok('historyStats: only deliveries before the moment count, so nothing from the future leaks in', l1.n === 4, JSON.stringify(l1));
ok('historyStats: lane median is the middle of the delays at delivery', l1.medianH === 20, String(l1.medianH));
ok('historyStats: lane 75th percentile', l1.p75H === 30, String(l1.p75H));
ok('historyStats: late share counts deliveries more than 24 hours late', l1.lateShare === 0.5, String(l1.lateShare));
const c1 = hs.carrierStats.get('C1')!;
ok('historyStats: a carrier is on time within the mode threshold (24 h for ocean)', c1.n === 4 && c1.onTimePct === 0.5, JSON.stringify(c1));
ok('historyStats: average delay counts lateness only', c1.avgDelayH === 22.5, String(c1.avgDelayH));
const early = historyStats([deliveredOcean('e', T - D, -12)], T).carrierStats.get('C1')!;
ok('historyStats: an early leg adds no delay', early.avgDelayH === 0 && early.onTimePct === 1);
const manual = historyStats([{ ...deliveredOcean('m', T - D, 0), plan: { ref: 'M', clientId: 'KES' } }], T);
ok('historyStats: a shipment with no simulated profile is on the Manual lane', manual.laneStats.get('Manual')?.n === 1);

// HistCache
const hc = new HistCache([...hist, deliveredOcean('old', T - 200 * D, 5)], 120);
const day1 = hc.at(T + 3 * H);
ok('HistCache: the same day returns the same stats object', hc.at(T + 20 * H) === day1);
ok('HistCache: stats are as of the start of the day, from the trailing window only', day1.laneStats.get('L1')?.n === 4, JSON.stringify(day1.laneStats.get('L1')));
const later = hc.at(T + 2 * D);
ok('HistCache: a later day sees deliveries made since', later.laneStats.get('L1')?.n === 5);

// NetIndex
const a1 = ship({ id: 'n1', plannedEta: T, legs: [{ seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean', partyId: 'C1', milestones: [{ code: 'DEPARTED', locationId: 'CNSHA', plannedAt: T, act: T + 4 * H }, { code: 'DISCHARGED', locationId: 'INNSA', plannedAt: T + 10 * D, act: T + 10 * D + 10 * H }] }] });
const a2 = ship({ id: 'n2', plannedEta: T, legs: [{ seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean', partyId: 'C2', milestones: [{ code: 'DEPARTED', locationId: 'CNSHA', plannedAt: T + D, act: T + D + 8 * H }, { code: 'DISCHARGED', locationId: 'INNSA', plannedAt: T + 11 * D }] }] });
const net = new NetIndex([a1, a2]);
ok('NetIndex: delay at a place and step is averaged across shipments', net.query('CNSHA|DEPARTED', T, T + 5 * D).mean === 6 && net.query('CNSHA|DEPARTED', T, T + 5 * D).n === 2);
ok('NetIndex: an observation is known only six hours after it happened', net.query('CNSHA|DEPARTED', T, T + 9 * H).n === 0 && net.query('CNSHA|DEPARTED', T, T + 10 * H).n === 1);
ok('NetIndex: a step records the delay it added, not the running total', net.query('INNSA|DISCHARGED', T, T + 20 * D).mean === 6, JSON.stringify(net.query('INNSA|DISCHARGED', T, T + 20 * D)));
ok('NetIndex: carriers are indexed too', net.query('c|C2', T, T + 5 * D).mean === 8 && net.query('c|C1', T, T + 20 * D).n === 2);
ok('NetIndex: an empty window or unknown key gives no mean', net.query('CNSHA|DEPARTED', T + 30 * D, T + 40 * D).mean === null && net.query('nowhere', 0, Infinity).n === 0);

// features
const now = T + 5 * D + 6 * H;
const legs: Leg[] = [
  {
    seq: 1,
    from: 'CNSHA',
    to: 'INNSA',
    mode: 'ocean',
    partyId: 'C1',
    milestones: [
      { code: 'DEPARTED', locationId: 'CNSHA', plannedAt: T, act: T + 12 * H },
      { code: 'DISCHARGED', locationId: 'INNSA', plannedAt: T + 4 * D, act: T + 4 * D + 18 * H },
      { code: 'CUSTOMS_CLEARED', locationId: 'INNSA', plannedAt: T + 5 * D },
    ],
  },
  {
    seq: 2,
    from: 'INNSA',
    to: 'BHW',
    mode: 'road',
    partyId: 'R1',
    details: { ewayExpiresAt: now + 30 * H },
    milestones: [
      { code: 'PICKED_UP', locationId: 'INNSA', plannedAt: T + 5 * D + 12 * H, est: T + 6 * D },
      { code: 'DELIVERED', locationId: 'BHW', plannedAt: T + 6 * D },
    ],
  },
];
const live = ship({ id: 'L', profile: 'L1', clientId: 'AUR', plannedEta: T + 6 * D, predictedEta: T + 6 * D + 20 * H, legs, lastEventAt: T + 4 * D + 18 * H, disruptions: ['port_congestion'] });
const f = features(live, now, { hc, net });
ok('features: identity, lane, main mode and carriers', f.ref === 'REF-L' && f.lane === 'L1' && f.mode === 'ocean' && f.carriers.join() === 'C1,R1' && f.modes.join() === 'ocean,road');
ok('features: client tier comes from the client', f.clientTier === 'premium');
ok('features: planned durations in hours', f.plannedTotalH === 144 && f.plannedRemainingH === 18, `${f.plannedTotalH} ${f.plannedRemainingH}`);
ok('features: share of milestones reported', f.fractionDone === 0.4);
ok('features: delays at the last report, the carried prediction and the carrier estimate', f.lastActDelayH === 18 && f.carriedDelayH === 20 && f.estDelayH === 12, `${f.lastActDelayH} ${f.carriedDelayH} ${f.estDelayH}`);
ok('features: hours since the last event', f.lastEventAgeH === 12);
ok('features: overdue planned steps with nothing reported', f.overdue.length === 1 && f.overdue[0].code === 'CUSTOMS_CLEARED' && f.overdue[0].lateH === 6, JSON.stringify(f.overdue));
ok('features: hours in customs since discharge', f.customsDwellH === 12, String(f.customsDwellH));
ok('features: hours left on the e-way bill', f.ewayHoursLeft === 30);
ok('features: the late threshold follows the main mode', f.lateThresholdH === 24 && f.currentLegMode === 'ocean');
ok('features: lane and carrier history come from the cache, as of that day', f.laneStats.n === 5 && f.carrierStats.n === 5, `${f.laneStats.n} ${f.carrierStats.n}`);
ok('features: calendar fields are UTC', f.hourOfDay === 6 && f.dayOfWeek === 0 && f.month === 12 && f.dayOfYear === 339, `${f.hourOfDay} ${f.dayOfWeek} ${f.month} ${f.dayOfYear}`);
ok('features: the remaining route, with hours until each step', f.route.length === 3 && f.route[0].code === 'CUSTOMS_CLEARED' && f.route[0].inH === -6 && f.route[2].inH === 18);
ok('features: disruptions by kind', f.disruptions.join() === 'port_congestion');
ok('features: the snapshot is plain data that survives a copy into the sandbox', JSON.stringify(JSON.parse(JSON.stringify(f))) === JSON.stringify(f) && Object.values(f).every((v) => typeof v !== 'function'));
ok('features: every field is described for the model', Object.keys(f).every((k) => FEATURE_DOC.includes(k)), Object.keys(f).filter((k) => !FEATURE_DOC.includes(k)).join());

const bare = ship({ id: 'B', clientId: 'NOPE', plannedEta: T + 2 * D, legs: [{ seq: 1, from: 'INNSA', to: 'BHW', mode: 'road', partyId: 'R9', milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', plannedAt: T + D }, { code: 'DELIVERED', locationId: 'BHW', plannedAt: T + 2 * D }] }] });
const fb = features(bare, T, { hc, net });
ok('features: with no history, neutral defaults', fb.laneStats.n === 0 && fb.carrierStats.n === 0 && fb.carrierStats.onTimePct === 0.82 && fb.clientTier === 'standard' && fb.lane === 'Manual');
ok('features: nothing reported means nulls, not zeros', fb.lastActDelayH === null && fb.estDelayH === null && fb.customsDwellH === null && fb.ewayHoursLeft === null && fb.fractionDone === 0);
ok('features: a road shipment uses the road threshold', fb.lateThresholdH === 4 && fb.mode === 'road');

done();
