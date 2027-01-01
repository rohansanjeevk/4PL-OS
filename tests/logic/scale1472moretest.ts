// #1472 second half: radar ObsIndex, analytics rows and emissions at scale
// must give exactly the figures the old code gave. Hashes below were captured
// from the old code on this seeded log (2,000 shipments, 180 days, seed 1472)
// before the fixes: ObsIndex scratch-buffer loops, analytics week buckets
// with an on-time set (was filtering every week and scanning the on-time
// list per shipment), and cached carrier index / leg kilometres in carbon.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { ObsIndex } from '../../src/kernel/radar';
import { compute } from '../../src/kernel/analytics';
import { emissions } from '../../src/kernel/carbon';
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
const shipments = project(events, now);
const ix = new ObsIndex(shipments.values());
ok('ObsIndex figures unchanged', ix.journeys === 2000 && ix.byKey.size === 28 && hash([...ix.byKey.entries()].map(([k, a]) => k + ':' + a.map((s) => `${s.due},${s.party},${s.readyAt},${s.gapAt},` + s.obs.map((o) => `${o.t}/${o.until}/${o.added}/${o.est}`).join(';')).join('|')).join('\n')) === 'c3a7abb8');
const f = { from: now - 180 * 864e5, to: now + 864e5 };
const an = compute(f, shipments, [], [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map());
ok('analytics figures unchanged', hash(JSON.stringify({ ...an, delivered: an.delivered.map((s) => s.id) })) === 'c919a6c3');
const em = emissions(shipments.values(), f);
ok('emissions figures unchanged', em.shipments === 1948 && hash(JSON.stringify(em)) === '42593aba');
done();
