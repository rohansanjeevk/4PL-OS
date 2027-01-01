// The learned arrival-time model (#315): a ridge regression trained on replayed predictions learns a correction the
// built-in prediction misses; it is checked once on an untouched final set of the newest deliveries; it may replace
// the built-in one only when change() calls the gain real; it predicts only for modes it has learned (coverage); and
// with nothing to learn it does not replace anything.
import { ok, done } from './_ok';
import { fit, predict, train, replay, projectLearned, mayReplace, vector, FEATURE_NAMES, MIN_MODE_N, type Item } from '../../src/kernel/learneta';
import { runCheck } from '../../src/kernel/learnetacheck';
import { ETA_MISS, change, predictionRows } from '../../src/kernel/metrics';
import { chooseFinal } from '../../src/kernel/evolve';
import { project } from '../../src/kernel/projector';
import { roleFor } from '../../src/kernel/roles';
import type { Features } from '../../src/kernel/features';
import type { KernelEvent, Mode, ShipmentState } from '../../src/kernel/types';

const H = 3600_000,
  D = 24 * H;
const t0 = Date.UTC(2026, 5, 1);
let seed = 7;
const r = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

const feat = (mode: Mode, carried: number, laneMedian: number, net: number): Features => ({
  ref: 'x',
  lane: 'L',
  mode,
  modes: [mode],
  carriers: ['MAEU'],
  clientTier: 'standard',
  plannedTotalH: 400,
  plannedRemainingH: 72,
  fractionDone: 0.6,
  carriedDelayH: carried,
  lastActDelayH: carried,
  estDelayH: null,
  lastEventAgeH: 10,
  overdue: [],
  disruptions: [],
  customsDwellH: null,
  ewayHoursLeft: null,
  currentLegMode: mode,
  lateThresholdH: 24,
  laneStats: { n: 40, medianH: laneMedian, p75H: laneMedian + 10, lateShare: 0.2 },
  carrierStats: { n: 40, onTimePct: 0.8, avgDelayH: 5 },
  hourOfDay: 0,
  dayOfWeek: 1,
  month: 6,
  dayOfYear: 150,
  route: [{ code: 'DISCHARGED', mode, loc: 'INNSA', inH: 20, net7dH: net, netN: 5 }],
  carrierRecent14d: { addedH: 0, n: 0 },
});
const ship = (i: number, mode: Mode, deliveredAt: number): ShipmentState =>
  ({ id: `s${i}`, plan: { ref: `S${i}`, clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', weightKg: 100, pieces: 1, refs: {}, legs: [] }, createdAt: deliveredAt - 20 * D, legs: [{ seq: 1, mode, partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, status: 'done', milestones: [] }], modes: [mode], plannedEta: deliveredAt, predictedEta: deliveredAt, actualDelivery: deliveredAt, status: 'Delivered', events: [], disruptions: [] }) as unknown as ShipmentState;

/** n shipments, each replayed at both leads; the built-in misses the network's added delay, which the features carry. */
function world(n: number, learnable: boolean, rare?: Mode) {
  const items: Item[] = [];
  const ships = new Map<string, ShipmentState>();
  for (let i = 0; i < n; i++) {
    const mode: Mode = rare && i % 25 === 0 ? rare : i % 2 ? 'ocean' : 'air';
    const at = t0 + i * 6 * H;
    ships.set(`s${i}`, ship(i, mode, at));
    for (const lead of [72, 24]) {
      const carried = 10 * normal();
      const net = 20 * r();
      const target = carried + (learnable ? 1.5 * net : 0) + (lead === 72 ? 8 : 3) * normal();
      items.push({ sid: `s${i}`, ref: `S${i}`, deliveredAt: at, leadH: lead, mode, f: feat(mode, carried, 5, net), builtinErrH: carried - target, targetH: target });
    }
  }
  return { items, ships };
}

ok('one number per named feature', vector(feat('ocean', 1, 2, 3)).length === FEATURE_NAMES.length);

// learning a correction the built-in prediction misses
const W = world(600, true);
const m = train(W.items)!;
ok('a model is trained', !!m && m.trainedN === W.items.length && m.modes.includes('ocean') && m.modes.includes('air'));
const p = predict(m, feat('ocean', 0, 5, 10))!;
ok('it learned the network’s added delay (about 1.5 h per hour seen)', p > 8 && p < 22, String(p));
ok('with no correction to learn it stays near the built-in prediction', Math.abs(predict(train(world(600, false).items)!, feat('ocean', 4, 5, 10))! - 4) < 3);
ok('heavy penalty shrinks the correction towards none', Math.abs(predict(fit(W.items, 1e9)!, feat('ocean', 0, 5, 10))! - fit(W.items, 1e9)!.b) < 0.5);

// the final set: the newest deliveries, cut out before training, looked at once
const c = runCheck(W.items, W.ships);
ok('a check runs', !!c.check, c.why);
const ck = c.check!;
const fs = chooseFinal([...new Map(W.items.map((i) => [i.sid, { deliveredAt: i.deliveredAt }])).values()], 'eta')!;
ok('the final set is the newest share of deliveries, chosen as Evolution chooses its own', ck.after === fs.after && ck.until === fs.until);
ok('the model was trained only on deliveries before the final set', ck.model.trainedN === W.items.filter((i) => i.deliveredAt < ck.after).length);
const l72 = ck.leads.find((l) => l.leadH === 72)!;
ok('scored at 3 days and 1 day ahead, with coverage', ck.leads.length === 2 && l72.scored > 0 && l72.covered === l72.scored);
ok('a real improvement by change() on the typical miss', l72.change.verdict === 'better' && l72.learned.value! < l72.builtin.value! && l72.learned.lo != null && (l72.change.p ?? 1) < 0.05, JSON.stringify(l72));
ok('so it may replace the built-in prediction', ck.better && mayReplace(ck.leads));
ok('a second check on the same deliveries is refused: the final set was looked at', runCheck(W.items, W.ships, ck.until).check === null);

// nothing to learn: no replacement
const N = world(600, false);
const cn = runCheck(N.items, N.ships).check!;
ok('with nothing to learn the gain is not called real, and nothing is replaced', cn.leads.find((l) => l.leadH === 72)!.change.verdict !== 'better' && !cn.better, JSON.stringify(cn.leads.map((l) => l.change)));

// coverage: a mode with too few examples is left to the built-in prediction
const R = world(600, true, 'road');
const cr = runCheck(R.items, R.ships).check!;
const rl = cr.leads.find((l) => l.leadH === 72)!;
ok(`a mode with fewer than ${MIN_MODE_N} delivered shipments to learn from is not predicted for`, !cr.model.modes.includes('road') && predict(cr.model, feat('road', 0, 5, 10)) === null);
ok('coverage counts what it predicted for', rl.covered < rl.scored && rl.covered === R.items.filter((i) => i.leadH === 72 && i.deliveredAt >= cr.after && i.mode !== 'road').length);

// the measure: one definition, compared through change()
const s0 = ship(0, 'ocean', t0);
const rows = (xs: number[]) => predictionRows(xs.map((x) => ({ s: s0, missH: x })));
ok('typical miss is the median absolute miss, with a range', ETA_MISS.calc(rows([1, 2, 3, 4, 50, 6, 7, 8, 9])).value === 6 && ETA_MISS.calc(rows([1, 2, 3, 4, 50, 6, 7, 8, 9])).lo != null);
ok('change() calls a clearly smaller miss better, and too few rows too few', change(ETA_MISS, rows(Array.from({ length: 40 }, (_, i) => i % 5)), rows(Array.from({ length: 40 }, (_, i) => 10 + (i % 5)))).verdict === 'better' && change(ETA_MISS, rows([1, 2]), rows([9, 9])).verdict === 'few');

// events: a check is recorded; adoption counts only after a check that allows it; admins adopt
let t = 1;
const E = (x: Record<string, unknown>) => ({ id: 'e' + t, aggregateId: 'learned-eta', shipmentId: '_learned_eta', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as unknown as KernelEvent;
const evs: KernelEvent[] = [E({ type: 'LEARNED_ETA_CHECKED', key: cn.key, after: cn.after, until: cn.until, model: cn.model, leads: cn.leads, better: true }), E({ type: 'LEARNED_ETA_ADOPTED', key: cn.key })];
ok('a check that does not allow it adopts nothing, whatever its event claims', !projectLearned(evs).active && projectLearned(evs).checks[0].better === false);
evs.push(E({ type: 'LEARNED_ETA_CHECKED', key: ck.key, after: ck.after, until: ck.until, model: ck.model, leads: ck.leads, better: ck.better }), E({ type: 'LEARNED_ETA_ADOPTED', key: ck.key }));
const st = projectLearned(evs);
ok('after a check that allows it, adoption puts it in use', st.active?.key === ck.key && st.lastUntil === Math.max(cn.until, ck.until));
evs.push(E({ type: 'LEARNED_ETA_RETIRED', key: ck.key, reason: 'x' }));
ok('going back to the built-in prediction', !projectLearned(evs).active);
ok('only an admin adopts a learned model', roleFor('LEARNED_ETA_ADOPTED') === 'admin');

// #484: one model per lead. A correction that exists only 3 days ahead (the network's added delay, not yet
// reported 1 day ahead, where the built-in prediction already carries the latest delay) must not be pulled
// into the 1-day prediction: pooled training overcorrected there and was worse on every synthetic business.
{
  const items: Item[] = [];
  for (let i = 0; i < 600; i++) {
    const mode: Mode = i % 2 ? 'ocean' : 'air';
    const at = t0 + i * 6 * H;
    for (const lead of [72, 24]) {
      const carried = 10 * normal();
      const net = 20 * r();
      const target = carried + (lead === 72 ? 1.5 * net : 0) + 2 * normal();
      items.push({ sid: `s${i}`, ref: `S${i}`, deliveredAt: at, leadH: lead, mode, f: feat(mode, carried, 5, net), builtinErrH: carried - target, targetH: target });
    }
  }
  const ml = train(items)!;
  ok('a model is trained per lead', !!ml.byLead?.[72] && !!ml.byLead?.[24] && ml.trainedN === items.length);
  const p72 = predict(ml, feat('ocean', 0, 5, 10), 72)!;
  const p24 = predict(ml, feat('ocean', 0, 5, 10), 24)!;
  ok('3 days ahead it learns the correction', p72 > 8 && p72 < 22, String(p72));
  ok('1 day ahead it does not import the 3-day correction', Math.abs(p24) < 4, String(p24));
  const maeAt = (lead: number) => {
    const xs = items.filter((i) => i.leadH === lead);
    return xs.reduce((a, i) => a + Math.abs(predict(ml, i.f, lead)! - i.targetH), 0) / xs.length;
  };
  const builtinAt = (lead: number) => {
    const xs = items.filter((i) => i.leadH === lead);
    return xs.reduce((a, i) => a + Math.abs(i.builtinErrH), 0) / xs.length;
  };
  ok('1 day ahead the learned miss is no worse than the built-in miss', maeAt(24) <= builtinAt(24) + 0.5, `${maeAt(24).toFixed(2)} vs ${builtinAt(24).toFixed(2)}`);
  ok('a live prediction picks the lead nearest the planned hours left', Math.abs(predict(ml, { ...feat('ocean', 0, 5, 10), plannedRemainingH: 20 })! - p24) < 1e-9 && Math.abs(predict(ml, { ...feat('ocean', 0, 5, 10), plannedRemainingH: 200 })! - p72) < 1e-9);
}

// replayed from a real projection, as the board replays the OS
const created = { id: 'c', aggregateId: 'z', shipmentId: 'z', type: 'SHIPMENT_CREATED', occurredAt: t0, recordedAt: t0, source: 'sim', actor: 'sim', plan: { ref: 'Z', clientId: 'KES', origin: 'CNSHA', destination: 'INNSA', incoterm: 'FOB', refs: {}, weightKg: 1, pieces: 1, legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, milestones: [{ code: 'DEPARTED', plannedAt: t0 + D, locationId: 'CNSHA' }, { code: 'DELIVERED', plannedAt: t0 + 10 * D, locationId: 'INNSA' }] }] } } as unknown as KernelEvent;
const dep = { id: 'd', aggregateId: 'z', shipmentId: 'z', type: 'MILESTONE', classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: t0 + D, locationId: 'CNSHA', occurredAt: t0 + D, recordedAt: t0 + D, source: 'sim', actor: 'sim' } as KernelEvent;
const del = { id: 'v', aggregateId: 'z', shipmentId: 'z', type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: t0 + 12 * D, locationId: 'INNSA', occurredAt: t0 + 12 * D, recordedAt: t0 + 12 * D, source: 'sim', actor: 'sim' } as KernelEvent;
const now = t0 + 20 * D;
const z = project([created, dep, del], now).get('z')!;
const it = replay([z], [z], (e, asOf) => [...project(e, now, asOf).values()][0]);
ok('replay gives one example per lead, with features as known then and the built-in error the board shows', it.length === 2 && it.every((x) => x.builtinErrH < 0 && Math.abs(x.targetH - 48) < 1e-9 && x.f.mode === 'ocean'), JSON.stringify(it.map((x) => [x.leadH, x.builtinErrH, x.targetH])));
// #1738: planned delivery t0+10d, actual t0+12d — the examples stand 72/24h before the
// planned delivery (planned hours left = the lead), not before the actual nobody knew
ok('replay moments anchor on the planned delivery, not the actual (#1738)', it.every((x) => Math.abs(x.f.plannedRemainingH - x.leadH) < 1e-9), JSON.stringify(it.map((x) => [x.leadH, x.f.plannedRemainingH])));
ok('no usable planned delivery, no replay examples', replay([{ ...z, plannedEta: NaN }], [z], (e, asOf) => [...project(e, now, asOf).values()][0]).length === 0);
done();
