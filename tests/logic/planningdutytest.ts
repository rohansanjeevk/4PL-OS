// The Planning desk on the agents' contract (#1187): shadow first, proposals through the gate, what people did, and how
// a decision turned out. The judgement itself is tested in planningdesktest.ts.
import { ok, done } from './_ok';
import planning from '../../src/kernel/agents/planning';
import { makeFacts } from '../../src/kernel/agents/contract';
import { comparedCases, projectAgents, waitingFor } from '../../src/kernel/agents/book';
import { aloneErrors, decideEvents, draftErrors, guardAgents, modeEvent, recordRun, type GateCtx } from '../../src/kernel/agents/gate';
import { DUTIES } from '../../src/kernel/agents/registry';
import { practicePlanning, PRACTICE_JUMP } from '../../src/kernel/planningdesk';
import { importEvents, planFor, projectDemand } from '../../src/kernel/demand';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const T0 = Date.parse('2026-12-23T04:00:00Z');
let n = 0;
const ev = (event: { type: string }, at: number): KernelEvent => ({ ...event, id: `e${n++}`, aggregateId: '_x', shipmentId: '_x', occurredAt: at, recordedAt: at, source: 'manual', actor: 'admin' }) as unknown as KernelEvent;
const start = (kind: 'jump' | 'wobble') => {
  const r = practicePlanning({ canSimulate: true, now: T0, kind, by: 'admin' });
  if (!r.ok) throw new Error(r.reason);
  return r.events.map((p) => ev(p.event, T0 - D));
};
const mods = { 'planning.stock': planning };
const ctx = (events: KernelEvent[], now: number): GateCtx => ({ facts: makeFacts({ events, shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'admin', now, runner: 'page' });
const put = (log: KernelEvent[], evs: KernelEvent[], now: number) => {
  if (evs.length) guardAgents(evs, mods, ctx([...log], now));
  log.push(...evs);
  return evs;
};
const run = (log: KernelEvent[], now: number) => put(log, recordRun(mods, ctx([...log], now)), now);

ok('nothing the desk does may be done alone, or writes an event of its own', Object.values(DUTIES['planning.stock'].actions).every((a) => !a.alone && !a.effects.length && a.contacts === 'none'));
const quiet = start('wobble');
ok('an ordinary month: a run writes nothing', run(quiet, T0).length === 0);

// ---------- shadow, then what people did ----------
const log = start('jump');
const first = run(log, T0);
ok('a jump: one event with one proposal, in shadow', first.length === 1 && first[0].type === 'AGENT_PROPOSED' && first[0].shadow && first[0].proposals.length === 1);
ok('nobody is shown it', !waitingFor(projectAgents(log)).length && !comparedCases(projectAgents(log)).length);
ok('looking again an hour, a day and a week later writes nothing new', [T0 + D / 24, T0 + D, T0 + 7 * D].every((t) => run(log, t).length === 0));
const acted = [...log, ev({ type: 'STOCK_ACTION_APPROVED', action: { id: 't1', kind: 'transfer', sku: PRACTICE_JUMP.sku, from: PRACTICE_JUMP.donor, to: PRACTICE_JUMP.site, qty: 500, why: 'short' } } as never, T0 + D)];
run(acted, T0 + 2 * D);
const c = comparedCases(projectAgents(acted));
ok('a person moved stock to that site: agreed', c.length === 1 && c[0].compared!.agreed && c[0].compared!.did.includes('Moved stock'));
const plan = planFor(projectDemand(log), 'month')!;
const next = (times: number) => {
  const lines = plan.lines.filter((l) => l.period > plan.asOf).map((l) => ({ key: l.key, period: l.period, stat: l.stat, lo: l.lo, hi: l.hi, final: l.final * (l.sku === PRACTICE_JUMP.sku && l.site === PRACTICE_JUMP.site ? times : 1) }));
  return ev({ type: 'DEMAND_PLAN_FINALISED', cycle: '2026-12', grain: 'month', runId: `r${times}`, asOf: '2026-12', part: 0, parts: 1, lines } as never, T0 + 5 * D);
};
const same = [...log, next(1)];
run(same, T0 + 6 * D);
ok('the next plan was agreed unchanged: not agreed', comparedCases(projectAgents(same))[0]?.compared?.agreed === false);
const raisedPlan = [...log, next(1.6)];
run(raisedPlan, T0 + 6 * D);
ok('the next plan was raised for the item: agreed', comparedCases(projectAgents(raisedPlan))[0]?.compared?.agreed === true);

// ---------- proposing ----------
const live = start('jump');
put(live, [modeEvent('planning.stock', 'propose', ctx(live, T0))], T0);
run(live, T0);
const w = waitingFor(projectAgents(live), 'planning.stock');
ok('once an admin lets it propose, the decision waits for a person', w.length === 1 && w[0].target.ref.includes(PRACTICE_JUMP.sku));
ok('it passes the contract’s checks', draftErrors('planning.stock', w[0]).length === 0, draftErrors('planning.stock', w[0]).join());
ok('it says why, with every option as evidence', w[0].evidence.length >= 5 && w[0].evidence.some((e) => e.text.includes('Do nothing')));
ok('it can never go alone', aloneErrors(w[0], ctx(live, T0)).some((e) => e.includes('always needs a person')));
const late = T0 + 3 * D;
put(live, decideEvents(w[0].id, 'approved', undefined, mods, ctx([...live], late)), late);
const taken = projectAgents(live).proposals.get(w[0].id)!;
ok('it can still be taken up days later, though the costs have moved a little', taken.status === 'done' && taken.decided?.by === 'admin');
ok('taking it up wrote no other event', live.filter((e) => e.recordedAt >= late).every((e) => e.type.startsWith('AGENT_')));
ok('and spends nothing', taken.done?.moneyInr === 0);
ok('it is not raised again', run(live, T0 + 4 * D).length === 0);

// ---------- how it turned out ----------
const weeksAfter = (times: number) => {
  const rows = [];
  const J = PRACTICE_JUMP;
  for (let i = 1; i <= 5; i++) {
    const date = new Date(Date.parse('2026-12-28T00:00:00Z') + (i - 1) * 7 * D).toISOString().slice(0, 10);
    rows.push({ sku: J.sku, customer: J.customer, site: J.site, date, qty: Math.round(210 * times) });
  }
  return importEvents(rows, 'after', true).map((x) => ev(x.event, T0 + 45 * D));
};
for (const [times, good] of [[1.7, true], [1, false]] as const) {
  const after = [...live, ...weeksAfter(times)];
  run(after, T0 + 46 * D);
  const o = projectAgents(after).proposals.get(w[0].id)!.outcome;
  ok(good ? 'demand stayed up: the decision turned out right' : 'demand fell back: it did not', o?.good === good, JSON.stringify(o));
}
done();
