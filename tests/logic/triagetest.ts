// Exception triage (#414): the rule-based first look (cause with its facts, the step from precedents, how sure),
// the drafted notice, Claude kept to the facts, people's decisions, and the worker writing notes on live exceptions
// without approving anything or contacting a client. No network.
import { ok, done } from './_ok';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { checkedSummary, projectTriage, triageByRules, triageFacts, untriaged, type TriageNote } from '../../src/kernel/triage';
import { runAll, type WorkerStore } from '../../server/worker/run';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5,
  H = 36e5;
const now = Date.UTC(2026, 11, 20, 6);
W.overlays = [{ id: 't1', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
resetPanel();
const panel = await buildPanel(now);
const events: KernelEvent[] = [];
for (let i = 0; i < 80; i++) {
  const { id, plan, createdAt } = makePlan(i, 777, now);
  for (const e of [creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])]) if (e.recordedAt <= now) events.push({ ...e, ws: 'live' } as KernelEvent);
}
events.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(events, now) as Map<string, ShipmentState>;
const radar = computeRadar(new ObsIndex([...panel.ships, ...ships.values()]), [...ships.values()], now);
const exc = deriveExceptions(ships, events, now);
const open = exc.filter((x) => x.state === 'open' || x.state === 'acknowledged');
ok('there are open exceptions to triage', open.length > 0, `${open.length}`);

// ---- by rules
const ctx = { incidents: radar.incidents, cases: [], notices: [], ships: ships.values(), now };
const notes = open.map((x) => ({ x, n: triageByRules(x, ships.get(x.shipmentId)!, { ...ctx, ships: ships.values() }) }));
ok('every note gives a cause with its facts', notes.every(({ n }) => n.causes.length > 0 && n.causes.every((c) => c.text.length > 5)));
ok('with no Claude the note says it is by rules', notes.every(({ n }) => n.by === 'rules'));
ok('with no similar cases there is no step, and it says so', notes.every(({ n }) => n.step === null && /Too few similar cases/.test(n.summary)));
const hitByRadar = notes.find(({ x }) => radar.incidents.some((i) => i.affected.some((a) => a.sid === x.shipmentId)));
if (hitByRadar) ok('a shipment in a radar incident gets the disruption as its cause', /disruption in the network|running behind its peers/.test(hitByRadar.n.causes[0].text) && hitByRadar.n.sure !== 'low');
const late = notes.find(({ x }) => (ships.get(x.shipmentId)!.driftH ?? 0) > 200);
const lateNote = late ?? notes.find(({ n }) => n.notice);
ok('a notice is drafted where one is due, and only drafted', !!lateNote?.n.notice && lateNote.n.notice.body.length > 50, lateNote ? `${ships.get(lateNote.x.shipmentId)!.driftH} h` : 'none late');
if (lateNote?.n.notice) {
  const s = ships.get(lateNote.x.shipmentId)!;
  const after = triageByRules(lateNote.x, s, { ...ctx, ships: ships.values(), notices: [{ shipmentId: s.id, clientId: s.plan.clientId, kind: 'delay', at: now, actor: 'u', driftH: s.driftH }] });
  ok('no notice once one was sent at this level', !after.notice);
}

// precedents: closed cases of the same rule give the step
const x0 = open[0];
const s0 = ships.get(x0.shipmentId)!;
const cases = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, sid: `other${i}`, ref: `R${i}`, rule: x0.rule, place: 'X', carrier: 'Y', mode: 'road' as const, openedAt: now - 20 * D, closedAt: now - 19 * D, action: 'Carrier confirmed a new ETA', hours: 5, delivered: true, saved: i < 4, by: 'u' }));
const withCases = triageByRules(x0, s0, { ...ctx, ships: ships.values(), cases });
ok('the step comes from the closest precedents, with how they turned out', withCases.step?.action === 'Carrier confirmed a new ETA' && /4 of 5 delivered on time/.test(withCases.step.basis), withCases.step?.basis);

// ---- Claude kept to the facts
const n0: TriageNote = withCases;
const factsHave = triageFacts(n0).join(' ');
ok('a summary using only the facts is kept', checkedSummary({ summary: 'Similar cases were closed by confirming a new ETA with the carrier; do that first.' }, x0, n0) !== null);
ok('a summary with a number not in the facts is thrown away', checkedSummary({ summary: 'The vessel is 37 hours late at berth 9.' }, x0, n0) === null || /37/.test(factsHave));
ok('an empty or malformed reply is thrown away', checkedSummary({}, x0, n0) === null && checkedSummary('nope', x0, n0) === null);

// ---- decisions
const t = (type: string, x: object, at: number) => ({ type, recordedAt: at, actor: 'u', ...x });
const pj = projectTriage([t('TRIAGE_NOTE', { exceptionId: 'e1', note: n0 }, 1), t('TRIAGE_DECIDED', { exceptionId: 'e1', decision: 'changed', step: 'Rebook on the next truck' }, 2)]);
ok('a changed step is recorded with who and when', pj.get('e1')?.decision?.decision === 'changed' && pj.get('e1')?.decision?.step === 'Rebook on the next truck' && pj.get('e1')?.decision?.by === 'u');
ok('a decision on an exception with no note is ignored', !projectTriage([t('TRIAGE_DECIDED', { exceptionId: 'e9', decision: 'dismissed' }, 1)]).has('e9'));
ok('a noted exception is not triaged again', untriaged(open, new Map([[open[0].id, { note: n0, at: 1 }]])).every((x) => x.id !== open[0].id));

// ---- the worker
const mkStore = (evs: KernelEvent[]) => {
  const written: KernelEvent[] = [];
  const store: WorkerStore = {
    teams: async () => ['t1'],
    docs: async (_t, c) => (c === 'events' ? [...evs, ...written].map((e, i) => ({ id: `d${i}`, data: { kind: 'event', event: e } })) : []),
    insertEvents: async (_t, e) => void written.push(...e),
    recordRun: async () => {},
  };
  return { store, written };
};
const a = mkStore(events);
const [row] = await runAll(a.store, () => null, { now, maxPlans: 0, budgetMs: 60_000 });
const tri = a.written.filter((e) => e.type === 'TRIAGE_NOTE');
ok('one worker run writes a note on new live exceptions', row.status === 'ok' && tri.length > 0 && tri.length <= 12, `${tri.length} notes, ${row.detail ?? ''}`);
ok('the notes are live and by rules with no Claude', tri.every((e) => e.ws === 'live' && (e as any).note.by === 'rules'));
ok('the worker approves nothing and contacts no client', !a.written.some((e) => /APPROVED|DECIDED|SENT|NOTICE/.test(e.type)));
const [again] = await runAll(a.store, () => null, { now: now + 15 * 60e3, maxPlans: 0, budgetMs: 60_000 });
const tri2 = a.written.filter((e) => e.type === 'TRIAGE_NOTE');
ok('a second run does not note the same exception twice', again.status === 'ok' && new Set(tri2.map((e) => (e as any).exceptionId)).size === tri2.length);

// Claude: a reply inventing a figure is dropped, one keeping to the facts is used
const b = mkStore(events);
let asked = 0;
await runAll(b.store, () => async () => (asked++, { summary: 'Delay of 999 hours expected at the port.' }), { now, maxPlans: 0, budgetMs: 60_000 });
ok('Claude is asked for a few notes only', asked > 0 && asked <= 4, `${asked}`);
ok('an invented figure from Claude is not used', b.written.filter((e) => e.type === 'TRIAGE_NOTE').every((e) => (e as any).note.by === 'rules'));
const c = mkStore(events);
await runAll(c.store, () => async () => ({ summary: 'Most likely the carrier is slow here; confirm a new arrival time with them.' }), { now, maxPlans: 0, budgetMs: 60_000 });
ok('a summary that keeps to the facts is used and marked', c.written.filter((e) => e.type === 'TRIAGE_NOTE').some((e) => (e as any).note.by === 'claude'));
done();
