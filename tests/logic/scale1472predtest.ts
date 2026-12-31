// #1472: Prediction quality at 10,000 shipments was the slowest Analytics tab (7,853 ms long task).
// Profiling scoreClaims offline put most of it in formatting a day label per claim; labels are now
// cached per UTC day, and scorecard's week buckets push instead of spread-copying. The hash below was
// captured from the old code on this seeded log (2,000 shipments, 180 days, seed 1472), so the claims
// must come out exactly as before.
//
// Round two: remeasured in the browser at 4,145–5,083 ms after that fix. Profiling the whole tab
// offline at 10,000 (seed 1472) put ~2,188 ms of ~3,086 ms kernel time in the adaptive conformal
// walk, which filtered and sorted a 400-error pool for each of ~39,980 replayed errors; the walk
// now keeps each mode's window sorted as it slides. The log read (oneLog), scoreClaims and the
// scorecard no longer rescan or resort what is already in recorded order. Every hash below was
// captured from the code before round two, on this seeded log, so figures must not move.
//
// Round three: scoreClaims was 421 ms of that profile before round two and its fixes were not
// measured on their own. Profiling current main offline at 10,000 (seed 1472, 105,332 events,
// 9,995 delivered) put the tab's kernel work at roughly: scoreClaims ~295 ms, calibration
// replay ~107 ms, oneLog of an ordered log ~57 ms, adaptive ~34 ms, checkCoverage ~31 ms,
// carrier errors ~21 ms, grouping ~25 ms, OS errors in a 30-day window ~7 ms, scorecard ~3 ms.
// scoreClaims now gathers everything it asks of the log in one pass instead of a scan per
// kind, and the shipment fold every replay runs finds its handful of legs and milestones by
// walking them instead of building three maps per fold. The hashes below must still not move,
// and the planted fold at the end pins the cases the seeded log does not reach.
//
// Round four: profiling current main offline at 10,000 (seed 1472, 105,332 events) put
// scoreClaims at ~300 ms best of seven, of which the six projections it calls (kept, plans,
// agents, recoveries, judged, bookings) were ~77 ms scanning the whole log each, though
// none of them reads a shipment's own story — milestones, its creation, lines received, its
// POD, together nearly the whole log. That story is gathered by shipment in the one pass, and
// the projections are now handed the rest in recorded order. Thirty scorings of the seeded
// 10,000 log took 14.4 s before and 7.9 s after (seeding included), claims hash identical
// (8df62056 at 10,000; fecc5349 below at 2,000). The planted noise at the end pins that a
// shipment's story interleaved through the log changes no claim; predscoretest.ts pins that
// every row the projections feed still scores as before.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { foldShipment, project } from '../../src/kernel/projector';
import { DEFAULT_CONFIG } from '../../src/kernel/config';
import { oneLog, scoreClaims, scorecard } from '../../src/kernel/predscore';
import { carrierErrors, osErrors } from '../../src/kernel/quality';
import { adaptive, calibrationErrors, checkCoverage } from '../../src/kernel/conformal';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const claims = scoreClaims(events, 'sandbox', now);
ok('claims unchanged', claims.length === 3983 && hash(JSON.stringify(claims)) === 'fecc5349');
const rows = scorecard(claims, { from: 0, to: now + 1 });
ok('scorecard weeks hold every counted claim', rows.every((r) => r.weeks.reduce((a, w) => a + w.right + w.wrong + w.notKnown + w.refused, 0) === r.claims.filter((c) => c.fate.state !== 'apart').length));
ok('arrival rows scored', rows.some((r) => r.row.id === 'arrival72' && r.claims.length > 0));
ok('scorecard unchanged', hash(JSON.stringify(rows.map((r) => ({ ...r, claims: undefined })))) === 'f3a66f19');
// the rest of the tab on the same log: carrier and OS errors, the conformal replay and its
// adaptive walk, all as the code before round two left them
const ships = [...project(events, now).values()];
const delivered = ships.filter((s) => s.actualDelivery != null);
const replay = (evs: KernelEvent[], asOf: number) => [...project(evs, now, asOf).values()][0];
ok('carrier errors unchanged', hash(JSON.stringify(carrierErrors(ships))) === '1b107d30');
// #1447, by design: the OS replay now anchors 72/24 h before the planned delivery (the
// predkeep moments), not before the actual, so this hash moves on purpose — n 3,987 to
// 3,979, 72 h typical miss 4.53 to 4.90 h and within-12 h 86% to 81% on this log, the
// hindsight the old anchor gave a late delivery taken away. qualitytest plants the anchor.
ok('OS replay errors at the planned-date anchor (#1447)', hash(JSON.stringify(osErrors(delivered, replay))) === '8f2f2069');
const calErrs = calibrationErrors(delivered, replay);
// #1735, by design: calibration replay moments are fractions of the planned journey, not
// the actual, so these hashes move on purpose — same 7,992 errors, held-out coverage
// 74.5% to 74.3% and adaptive 79.8% to 79.9% on this log. conformaltest plants the anchor.
ok('calibration errors at the planned-journey anchor (#1735)', calErrs.length === 7992 && hash(JSON.stringify(calErrs)) === 'a13f7557');
const ad = adaptive(calErrs);
ok('adaptive walk at the planned-journey anchor (#1735)', hash(JSON.stringify({ o: ad.overall, b: ad.byMode, l: [...ad.level], bands: [...ad.cal.bands] })) === '86d8c6bf');
ok('held-out coverage at the planned-journey anchor (#1735)', hash(JSON.stringify(checkCoverage(calErrs))) === 'c871a9e6');
// the log read: a log already in recorded order comes back as itself, and one that is not —
// reversed, with an event written twice, with archived shipments to put back — comes back each
// event once, last writing winning, in recorded order, scoring the same either way
const log = oneLog(events, [], 'sandbox');
ok('oneLog orders and dedupes', JSON.stringify(oneLog([...events].reverse(), [], 'sandbox').map((e) => e.id)) === JSON.stringify(log.map((e) => e.id)));
ok('oneLog of an ordered log is that log', JSON.stringify(oneLog(log, [], 'sandbox').map((e) => e.id)) === JSON.stringify(log.map((e) => e.id)));
ok('claims from a reversed log are the same claims', hash(JSON.stringify(scoreClaims([...log].reverse(), 'sandbox', now))) === 'fecc5349');
ok('oneLog keeps the last writing of an event and puts archived events back', (() => {
  const ev = (id: string, recordedAt: number, note: string) => ({ id, recordedAt, type: 'MILESTONE', note }) as unknown as KernelEvent;
  const arch = [{ events: [ev('b', 2, 'archived'), ev('a', 1, 'archived copy')] }] as never[];
  const out = oneLog([ev('a', 1, 'first'), ev('c', 3, 'live'), ev('a', 1, 'last')], arch, 'sandbox') as unknown as { id: string; note: string }[];
  return out.map((e) => `${e.id}:${e.note}`).join() === 'a:archived copy,b:archived,c:live';
})());
// the fold, planted (#1472 round three): a repeated leg seq and a repeated milestone code keep
// the last one, as the maps the fold used to build did; an estimate recorded earlier does not
// replace the one in force; a milestone for a leg or step the plan does not have is ignored
// and does not move lastEventAt; a withdrawn shipment folds to nothing wherever the withdrawal
// stands in its events
ok('fold keeps the last repeated leg and step, and the newest estimate', (() => {
  const H = 3600_000;
  const leg = (mode: string, deliveredAt: number) => ({ seq: 1, mode, partyId: 'VRL', from: 'INNSA', to: 'PNQ', details: {}, milestones: [{ code: 'DELIVERED', plannedAt: deliveredAt - H, locationId: 'PNQ' }, { code: 'DELIVERED', plannedAt: deliveredAt, locationId: 'PNQ' }] });
  const plan = { ref: 'X', clientId: 'KES', origin: 'INNSA', destination: 'PNQ', incoterm: 'DAP', refs: {}, weightKg: 1, pieces: 1, legs: [leg('ocean', now), leg('road', now + 10 * H)] };
  const ev = (recordedAt: number, body: Record<string, unknown>) => ({ id: `x${recordedAt}`, aggregateId: 'x', shipmentId: 'x', occurredAt: recordedAt, recordedAt, source: 'manual', actor: 'asha', ...body }) as unknown as KernelEvent;
  const evs = [
    ev(now - 50 * H, { type: 'SHIPMENT_CREATED', plan }),
    ev(now - 40 * H, { type: 'MILESTONE', classifier: 'EST', code: 'DELIVERED', legSeq: 1, at: now + 12 * H, locationId: 'PNQ' }),
    ev(now - 45 * H, { type: 'MILESTONE', classifier: 'EST', code: 'DELIVERED', legSeq: 1, at: now + 99 * H, locationId: 'PNQ' }),
    ev(now - 30 * H, { type: 'MILESTONE', classifier: 'ACT', code: 'NOPE', legSeq: 1, at: now, locationId: 'PNQ' }),
    ev(now - 20 * H, { type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 9, at: now, locationId: 'PNQ' }),
  ];
  const s = foldShipment('x', evs, now, DEFAULT_CONFIG)!;
  const lastLeg = s.legs[1];
  return (
    s.modes.join() === 'ocean,road' &&
    lastLeg.milestones[0].est == null &&
    lastLeg.milestones[1].est === now + 12 * H &&
    s.legs[0].milestones.every((m) => m.est == null && m.act == null) &&
    s.plannedEta === now + 10 * H &&
    s.lastEventAt === now - 40 * H &&
    foldShipment('x', [...evs, ev(now - 10 * H, { type: 'SHIPMENT_WITHDRAWN' })], now, DEFAULT_CONFIG) === null &&
    foldShipment('x', [ev(now - 60 * H, { type: 'SHIPMENT_WITHDRAWN' }), ...evs], now, DEFAULT_CONFIG) === null
  );
})());
// round four: a shipment's own story — a milestone for a leg the plan does not have, lines
// received, a POD for no leg — interleaved through the log is read by no projection the
// scoring calls, so the claims are the seeded log's claims exactly
ok('claims unchanged with a shipment story interleaved', (() => {
  const sid = events[0].shipmentId;
  const noise = (id: string, recordedAt: number, body: Record<string, unknown>) => ({ id, aggregateId: sid, shipmentId: sid, occurredAt: recordedAt, recordedAt, source: 'manual', actor: 'asha', ...body }) as unknown as KernelEvent;
  const mixed = [...log];
  mixed.splice(100, 0, noise('noise-ms', log[100].recordedAt, { type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 99, at: now, locationId: 'PNQ' }));
  mixed.splice(200, 0, noise('noise-lines', log[200].recordedAt, { type: 'LINES_RECEIVED' }));
  mixed.splice(300, 0, noise('noise-pod', log[300].recordedAt, { type: 'POD_UPLOADED', legSeq: 99 }));
  return hash(JSON.stringify(scoreClaims(mixed, 'sandbox', now))) === 'fecc5349';
})());
done();
