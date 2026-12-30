// #1472: Prediction quality at 10,000 shipments was the slowest Analytics tab (7,853 ms long task).
// Profiling scoreClaims offline put most of it in formatting a day label per claim; labels are now
// cached per UTC day, and scorecard's week buckets push instead of spread-copying. The hash below was
// captured from the old code on this seeded log (2,000 shipments, 180 days, seed 1472), so the claims
// must come out exactly as before.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { scoreClaims, scorecard } from '../../src/kernel/predscore';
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
done();
