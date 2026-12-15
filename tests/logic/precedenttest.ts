// What worked last time: cases come from closed exceptions, suggestions rest on cited cases with the same
// rule, the closest match is used first, too few cases is said plainly, and the practice history for the
// sandbox is inferred only from what the event log shows.
import { ok, done } from './_ok';
import { MIN_CASES, casesFrom, context, practiceHistory, precedents } from '../../src/kernel/precedent';
import { deriveExceptions } from '../../src/kernel/rules';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { ExceptionState, KernelEvent } from '../../src/kernel/types';

const D = 864e5, now = Date.UTC(2026, 11, 15, 10);
const sim: KernelEvent[] = [];
for (let i = 0; i < 260; i++) {
  const { id, plan, createdAt } = makePlan(i, 8642, now, i < 180 ? 90 : 0);
  const c = creationEvent(id, plan, createdAt);
  sim.push(c);
  let st = project([c], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(sim.filter((e) => e.shipmentId === id), now).get(id)!;
  }
}
sim.sort((a, b) => a.recordedAt - b.recordedAt);
let ships = project(sim, now);
const t0 = Date.now();
const practice = practiceHistory(ships.values(), new Set(), now);
const ms = Date.now() - t0;
const all = [...sim, ...practice].sort((a, b) => a.recordedAt - b.recordedAt);
ships = project(all, now);
const exc = deriveExceptions(ships, all, now);
const cases = casesFrom(exc, ships);
console.log(`     ${practice.length / 2} practice resolutions from ${[...ships.values()].filter((s) => s.actualDelivery).length} delivered shipments in ${ms} ms; ${cases.length} cases`);
ok('practice history pairs an acknowledgement with each resolution', practice.length % 2 === 0 && practice.filter((e) => e.type === 'EXC_RESOLVE').length === practice.length / 2);
ok('practice history covers delivered simulated shipments only', practice.every((e) => { const s = ships.get(e.shipmentId)!; return !!s.actualDelivery && !!s.plan.sim; }));
ok('a resolution never comes before its exception opened', practice.filter((e) => e.type === 'EXC_RESOLVE').every((r) => { const a = practice.find((e) => e.type === 'EXC_ACK' && 'exceptionId' in e && 'exceptionId' in r && e.exceptionId === r.exceptionId)!; return r.recordedAt > a.recordedAt; }));
ok('writing it twice adds nothing', practiceHistory(ships.values(), new Set(exc.map((x) => x.id)), now).length === 0);
ok('every case is a resolved exception with a reason, on a known shipment', cases.length > 20 && cases.every((c) => c.action.length > 0 && c.hours >= 0 && ships.has(c.sid)));
ok('a case knows whether the delivery was saved', cases.every((c) => (c.delivered ? typeof c.saved === 'boolean' : c.saved === null)));

const open = exc.filter((x) => x.state === 'open' || x.state === 'acknowledged');
let tried = 0, enough = 0, cited = 0;
for (const x of open) {
  const s = ships.get(x.shipmentId)!;
  const p = precedents(x, s, cases);
  tried++;
  if (p.enough) enough++;
  if (p.similar.every((c) => c.rule === x.rule && c.sid !== s.id)) cited++;
  const sumN = p.suggestions.reduce((a, g) => a + g.n, 0);
  if (sumN !== p.similar.length || p.suggestions.some((g) => g.saved > g.delivered || g.cases.length !== g.n || (g.rate != null && (g.lo > g.rate + 1e-9 || g.hi < g.rate - 1e-9)))) ok(`suggestions for ${x.id} add up`, false);
}
console.log(`     ${tried} open exceptions: ${enough} with enough similar cases`);
ok('every suggestion rests on cases with the same rule from other shipments', cited === tried && tried > 0);
ok('some open exceptions have enough similar cases to suggest from', enough > 0);
const x0 = open.find((x) => precedents(x, ships.get(x.shipmentId)!, cases).matchedOn.length === 3);
if (x0) {
  const p = precedents(x0, ships.get(x0.shipmentId)!, cases);
  const me = context(x0, ships.get(x0.shipmentId)!);
  ok('the closest tier shares the place and the carrier', p.similar.every((c) => c.place === me.place && c.carrier === me.carrier));
}
// too few
const lonely: ExceptionState = { ...open[0], rule: 'NO_SUCH_RULE' };
const pl = precedents(lonely, ships.get(lonely.shipmentId)!, cases);
ok('with too few similar cases it says so and suggests nothing', !pl.enough && pl.similar.length < MIN_CASES && pl.suggestions.length === 0);
// cases from the future are not used for a past exception
const past: ExceptionState = { ...open[0], openedAt: now - 365 * D, resolvedAt: now - 364 * D, state: 'resolved' };
ok('cases that opened after an exception was closed are not used for it', precedents(past, ships.get(past.shipmentId)!, cases).similar.length === 0);
done();
