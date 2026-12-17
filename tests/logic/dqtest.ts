// Data quality (#203): each check counted against its chances and pinned on the right carrier, source and
// client; the score and its parts with ranges; weekly trend; the trust note; and the simulator's unreported
// steps showing up as missing.
import { ok, done } from './_ok';
import { dataQuality, trust, LATE_H, POOR } from '../../src/kernel/dataquality';
import { makePlan, script, creationEvent } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';

const H = 36e5;
const D = 864e5;
const now = Date.UTC(2026, 11, 17);
let n = 0;
const ev = (sid: string, legSeq: number, code: string, at: number, opts: any = {}) => ({ id: `e${n++}`, type: 'MILESTONE', classifier: opts.est ? 'EST' : 'ACT', code, legSeq, at, locationId: 'X', aggregateId: sid, shipmentId: sid, occurredAt: at, recordedAt: at + (opts.lagH ?? 0.5) * H, source: opts.source ?? 'edi', actor: 'x' });
/** A shipment with one leg of four steps, planned a day apart from `start`; `acts` are the steps reported with their times. */
const ship = (id: string, carrier: string, client: string, start: number, acts: [number, number, any?][], delivered = true): any => {
  const codes = ['PICKED_UP', 'DEPARTED', 'ARRIVED', 'DELIVERED'];
  const milestones = codes.map((code, i) => ({ code, plannedAt: start + i * D, locationId: 'X' } as any));
  const events: any[] = [];
  for (const [i, at, o] of acts) {
    events.push(ev(id, 1, codes[i], at, o));
    if (!o?.est) milestones[i].act = at;
  }
  return { id, plan: { clientId: client, ref: id }, legs: [{ seq: 1, mode: 'road', partyId: carrier, from: 'A', to: 'B', milestones, status: delivered ? 'done' : 'active' }], events, actualDelivery: delivered ? milestones[3].act : undefined };
};
const t0 = now - 10 * D;
const clean = (id: string, carrier = 'GOOD', client = 'KES') => ship(id, carrier, client, t0, [[0, t0], [1, t0 + D], [2, t0 + 2 * D], [3, t0 + 3 * D]]);
const ships = [
  ...Array.from({ length: 10 }, (_, i) => clean(`g${i}`)),
  // BAD: a step never reported, a late message, times out of order, a conflicting second actual
  ship('b1', 'BAD', 'AUR', t0, [[0, t0], [2, t0 + 2 * D], [3, t0 + 3 * D]]),
  ship('b2', 'BAD', 'AUR', t0, [[0, t0, { lagH: LATE_H + 5, source: 'email' }], [1, t0 + D], [2, t0 + 2 * D], [3, t0 + 3 * D]]),
  ship('b3', 'BAD', 'AUR', t0, [[0, t0], [1, t0 + D], [2, t0 + D - 3 * H], [3, t0 + 3 * D]]),
  ship('b4', 'BAD', 'AUR', t0, [[0, t0], [1, t0 + D], [1, t0 + D + 5 * H], [2, t0 + 2 * D], [3, t0 + 3 * D]]),
  // silent: open, second step 3 days past plan with no word; and one with a fresh estimate, which is not silent
  ship('s1', 'QUIET', 'VEL', now - 4 * D, [[0, now - 4 * D]], false),
  ship('s2', 'QUIET', 'VEL', now - 4 * D, [[0, now - 4 * D], [1, now + D, { est: true, lagH: -(4 * 24 + 1) }]], false),
];
// the estimate on s2 was recorded an hour ago
ships[15].events[1].recordedAt = now - H;
const dq = dataQuality(ships, now);
const c = (k: string) => dq.carrier.find((x) => x.key === k)!;
ok('a carrier with every step reported on time scores 100', c('GOOD').score === 100 && c('GOOD').shipments === 10);
ok('a step never reported is counted against the chances it had', c('BAD').parts.missing.problems === 1 && c('BAD').parts.missing.chances === 3 + 3 + 3 + 3);
ok('a message recorded over 6 hours late is counted, and pinned on its source', c('BAD').parts.late.problems === 1 && dq.source.find((x) => x.key === 'email')!.parts.late.problems === 1 && dq.source.find((x) => x.key === 'edi')!.parts.late.problems === 0);
ok('times out of order are counted', c('BAD').parts.order.problems === 1);
ok('two different actual times for one step are a conflict', c('BAD').parts.conflict.problems === 1);
ok('an open step 2 days past plan with no word is silent; a fresh estimate is not', c('QUIET').parts.silent.problems === 1 && c('QUIET').parts.silent.chances === 2);
ok('the score is 100 × (1 − problems ÷ chances) and the worst comes first', dq.carrier[0].key !== 'GOOD' && c('BAD').score! < POOR + 15 && c('BAD').score! < 100);
const p = c('BAD').parts.late;
ok('each part is a share with its range', p.rate! > 0 && p.lo <= p.rate! && p.hi >= p.rate!);
ok('clients carry their shipments’ problems', dq.client.find((x) => x.key === 'AUR')!.score! < dq.client.find((x) => x.key === 'KES')!.score!);
ok('the weekly trend covers four weeks', c('GOOD').weeks.length === 4 && c('GOOD').weeks.filter((w) => w != null).every((w) => w === 100));
ok('steps older than 28 days are left out', dataQuality([clean('old')].map((s) => ({ ...s, legs: s.legs.map((l: any) => ({ ...l, milestones: l.milestones.map((m: any) => ({ ...m, plannedAt: m.plannedAt - 40 * D, act: m.act - 40 * D })) })), events: s.events.map((e: any) => ({ ...e, at: e.at - 40 * D, recordedAt: e.recordedAt - 40 * D })) })), now).carrier.length === 0);

// trust note
const scores = [{ key: 'BAD', score: 60 } as any, { key: 'GOOD', score: 99 } as any];
ok('a set of shipments mostly on a poor carrier warns', trust([ships[10], ships[11], ships[12], ships[0]], scores).warn && trust([ships[10], ships[11], ships[12], ships[0]], scores).poor.join() === 'BAD');
ok('a set mostly on a good carrier does not', !trust([ships[0], ships[1], ships[2], ships[10]], scores).warn && trust([], scores).poorShare === 0);

// the simulator's unreported steps show up as missing
const all: any[] = [];
for (let i = 0; i < 300; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, now - 20 * D, 0);
  all.push(creationEvent(id, plan, createdAt), ...script(id, plan, []).filter((e: any) => e.recordedAt <= now));
}
const sim = [...project(all, now).values()];
const sq = dataQuality(sim, now);
ok('the simulator’s unreported steps are found as missing steps', sq.carrier.some((x) => x.parts.missing.problems > 0), String(sq.carrier.reduce((a, x) => a + x.parts.missing.problems, 0)));
done();
