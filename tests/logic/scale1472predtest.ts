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
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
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
ok('OS replay errors unchanged', hash(JSON.stringify(osErrors(delivered, replay))) === '76957aad');
const calErrs = calibrationErrors(delivered, replay);
ok('calibration errors unchanged', calErrs.length === 7992 && hash(JSON.stringify(calErrs)) === 'b0ae3dfd');
const ad = adaptive(calErrs);
ok('adaptive walk unchanged', hash(JSON.stringify({ o: ad.overall, b: ad.byMode, l: [...ad.level], bands: [...ad.cal.bands] })) === 'fe3c201f');
ok('held-out coverage unchanged', hash(JSON.stringify(checkCoverage(calErrs))) === 'f5627133');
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
done();
