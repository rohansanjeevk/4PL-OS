// #1182: the Tower lead's look at each open exception: a false alarm only on a recorded fact that contradicts it, a
// routine step where one settles it, and a person with a brief for the rest.
import { ok, done } from './_ok';
import { judgementFirst } from '../../src/kernel/leadqueue';
import { callFor, clears, leadCalls, linkText, REPLY_H, type LeadContext } from '../../src/kernel/leadexceptions';
import { deriveExceptions } from '../../src/kernel/rules';
import { foldShipment } from '../../src/kernel/projector';
import { active } from '../../src/kernel/config';
import { chaseCandidates, type ChaseState } from '../../src/kernel/outreach';
import type { ExceptionState, KernelEvent, LegPlan, ShipmentState } from '../../src/kernel/types';
import type { StagingItem } from '../../src/kernel/intake';
import type { Incident } from '../../src/kernel/radar';
import type { FilingState } from '../../src/kernel/customsfiling';

const H = 3600_000;
const now = Date.UTC(2026, 11, 20, 8);
const base = (id: string, at: number) => ({ aggregateId: id, shipmentId: id, occurredAt: at, recordedAt: at, source: 'sim', actor: 'sim' });
const leg = (seq: number, mode: LegPlan['mode'], partyId: string, from: string, to: string, ms: [string, number][]): LegPlan => ({ seq, mode, partyId, from, to, details: {}, milestones: ms.map(([code, t], i) => ({ code, plannedAt: now + t * H, locationId: i && code !== 'DEPARTED' ? to : from })) }) as LegPlan;
/** A road shipment due `end` hours from now, whose reported steps are given as [leg, code, hours from now]. */
function ship(id: string, legs: LegPlan[], acts: [number, string, number, ('ACT' | 'EST')?, number?][]): ShipmentState {
  const evs = [
    { ...base(id, now - 200 * H), id: `${id}-c`, type: 'SHIPMENT_CREATED', plan: { ref: `REF-${id}`, clientId: 'KES', origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm: 'DAP', refs: {}, legs, weightKg: 1000, pieces: 10 } },
    ...acts.map(([seq, code, t, classifier = 'ACT', rec = t], i) => ({ ...base(id, now + rec * H), id: `${id}-${i}`, type: 'MILESTONE', classifier, code, legSeq: seq, at: now + t * H, locationId: legs.find((l) => l.seq === seq)!.to })),
  ] as KernelEvent[];
  return foldShipment(id, evs, now, active())!;
}
const excs = (...s: ShipmentState[]) => deriveExceptions(new Map(s.map((v) => [v.id, v])), [], now);
const ctx = (o: Partial<LeadContext> = {}): LeadContext => ({ now, gates: new Map(), filings: new Map(), staging: [], chases: new Map(), incidents: [], warnings: [], news: [], cases: [], notices: [], ...o });
const get = (list: ExceptionState[], rule: string) => list.find((x) => x.rule === rule)!;

// two road legs: the first should have reached INNSA 10 hours ago
const twoLegs = (a: number) => [leg(1, 'road', 'DLV', 'INMUN', 'INNSA', [['PICKED_UP', -30], ['DEPARTED', -29], ['ARRIVED', a]]), leg(2, 'road', 'DLV', 'INNSA', 'INMUN', [['DEPARTED', a + 12], ['DELIVERED', a + 40]])];
const quiet = ship('quiet', twoLegs(-10), [[1, 'PICKED_UP', -30], [1, 'DEPARTED', -29]]);
const qx = excs(quiet);

// ---- a stale status ----
const drift = get(qx, 'ETA_DRIFT');
const overdue = get(qx, 'MILESTONE_OVERDUE');
ok('the stale case raises a late delivery and an overdue step', !!drift && !!overdue, qx.map((x) => x.rule).join());
for (const x of [drift, overdue]) {
  const c = callFor(x, quiet, ctx());
  ok(`stale status (${x.rule}): the carrier is chased`, c.verdict === 'routine' && c.action.kind === 'chase' && c.action.chase.partyId === 'DLV', JSON.stringify(c));
  ok(`stale status (${x.rule}): no cause is claimed`, c.cause === null);
}
const chase = chaseCandidates([quiet], now, new Set())[0];
const chased = (o: Partial<ChaseState>) => ctx({ chases: new Map([[chase.id, { ...chase, status: 'drafted', draftedAt: now - H, ...o } as ChaseState]]) });
ok('a drafted chase is not proposed again', callFor(overdue, quiet, chased({})).verdict === 'waiting');
const sentAt = (h: number) => chased({ status: 'sent', sent: { via: 'simulated', alone: false, at: now - h * H } });
ok('a sent chase is given time to be answered', callFor(overdue, quiet, sentAt(REPLY_H - 1)).verdict === 'waiting');
const unanswered = callFor(overdue, quiet, sentAt(REPLY_H + 1));
ok('an unanswered chase goes to a person, who is told it was tried', unanswered.verdict === 'person' && unanswered.facts[0].source === 'carrier chase' && !!unanswered.decide);
ok('a chase a person dismissed is not proposed again', callFor(overdue, quiet, chased({ status: 'dismissed' })).verdict === 'person');

// ---- a false delay: the gate saw the truck on time ----
const gate = (at: number, site = 'INNSA', releasedAt?: number) => ctx({ gates: new Map([['quiet', { site, arrivedAt: now + at * H, ...(releasedAt == null ? {} : { releasedAt: now + releasedAt * H }) }]]) });
for (const x of [drift, overdue]) {
  const c = callFor(x, quiet, gate(-10));
  ok(`false delay (${x.rule}): the gate record contradicts it and is the first fact`, c.verdict === 'false alarm' && c.facts[0].source === 'dock gate', JSON.stringify(c));
  ok(`false delay (${x.rule}): it records the gate's own time, nothing made up`, c.action.kind === 'record-step' && c.action.step.at === now - 10 * H && c.action.step.code === 'ARRIVED');
}
const lateGate = callFor(drift, quiet, gate(-1));
ok('a gate record that shows a late arrival does not clear the late delivery', lateGate.verdict !== 'false alarm', JSON.stringify(lateGate));
ok('but it does clear “nothing reported”', callFor(overdue, quiet, gate(-1)).verdict === 'false alarm');
ok('a gate time before the truck left, in the future or at another site proves nothing', [gate(-29.5), gate(2), gate(-10, 'INMUN')].every((c) => callFor(overdue, quiet, c).verdict !== 'false alarm'));
ok('a figure from a learned model is never cleared on the plain estimate', clears(drift, { ...quiet, etaBy: 'learned:x' }, { legSeq: 1, code: 'ARRIVED', at: now - 10 * H, locationId: 'INNSA' }, 'ACT', now) === null);

// at the final site: at the gate is not delivered
const last = ship('quiet', [leg(1, 'road', 'DLV', 'INMUN', 'INNSA', [['PICKED_UP', -30], ['DEPARTED', -29], ['DELIVERED', -10]])], [[1, 'PICKED_UP', -30], [1, 'DEPARTED', -29]]);
const lx = excs(last);
ok('a truck at the final gate is not taken as delivered', callFor(get(lx, 'MILESTONE_OVERDUE'), last, gate(-10)).verdict === 'person');
const silent = callFor(get(lx, 'SILENT_LEG'), last, gate(-10));
ok('but it is not silent on the road either', silent.verdict === 'false alarm' && silent.action.kind === 'resolve');
const released = callFor(get(lx, 'MILESTONE_OVERDUE'), last, gate(-10, 'INNSA', -8));
ok('once the site has released it, the release time is the delivery, and the reason says so', released.action.kind === 'record-step' && released.action.step.code === 'DELIVERED' && released.action.step.at === now - 8 * H && /released the truck is used/.test(released.reason));

// ---- a real one ----
const real = ship('real', twoLegs(-10), [[1, 'PICKED_UP', -30], [1, 'DEPARTED', -29], [1, 'ARRIVED', -1], [2, 'DELIVERED', 55, 'EST', -1]]);
const rx = get(excs(real), 'ETA_DRIFT');
const r = callFor(rx, real, ctx());
ok('a real delay goes to a person', r.verdict === 'person' && r.action.kind === 'hand-over', JSON.stringify(r));
ok('with a brief: a cause from the record, facts and what to decide', !!r.cause && /after plan/.test(r.cause) && r.facts.length >= 2 && !!r.decide);

// ---- intake ----
const item = (o: object = {}, status = 'pending') => ({ id: 'stg1', source: 'email', label: 'Mail from the carrier', createdAt: now, createdBy: 'u', status, candidates: [{ row: 3, code: 'ARRIVED', classifier: 'ACT', at: now - 10 * H, location: 'INNSA', shipmentId: 'quiet', legSeq: 1, include: true, errors: [], warnings: [], ...o }] }) as StagingItem;
const posted = callFor(overdue, quiet, ctx({ staging: [item()] }));
ok('a time waiting in intake is posted before anyone is chased', posted.verdict === 'routine' && posted.action.kind === 'post-intake' && posted.action.row === 3);
ok('one with an error, a warning, another shipment, or already posted is not', [item({ errors: ['x'] }), item({ warnings: ['x'] }), item({ shipmentId: 'other' }), item({}, 'posted')].every((i) => callFor(overdue, quiet, ctx({ staging: [i] })).action.kind === 'chase'));

// ---- customs ----
const air = ship('air', [leg(1, 'air', 'LHC', 'INBOM', 'DEFRA', [['DEPARTED', -80], ['ARRIVED', -70], ['CUSTOMS_CLEARED', -50]]), leg(2, 'road', 'DLV', 'DEFRA', 'DEHAM', [['DEPARTED', 30], ['DELIVERED', 50]])], [[1, 'DEPARTED', -80], [1, 'ARRIVED', -70]]);
const cx = get(excs(air), 'CUSTOMS_DWELL');
const filing = (status: string) => ctx({ filings: new Map([['f', { id: 'f', declaration: { shipmentId: 'air', system: 'ICS2' }, preparedAt: 1, preparedBy: 'u', status, statuses: [{ status, at: now - 40 * H, message: '', simulated: true }] } as unknown as FilingState]]) });
const cl = callFor(cx, air, filing('cleared'));
ok('a broker clearance contradicts “still in customs”, and a simulated broker is named as one', cl.verdict === 'false alarm' && /simulated/.test(cl.facts[0].text), JSON.stringify(cl));
ok('a filing that is only queried does not', callFor(cx, air, filing('queried')).verdict === 'person');

// ---- incidents ----
const inc = { id: 'inc:port:INNSA', kind: 'port', title: 'Nhava Sheva is slow', place: 'Nhava Sheva', excessH: 20, n: 9, affected: [{ sid: 'real' }] } as unknown as Incident;
const small: ExceptionState = { ...rx, severity: 'medium' };
const linked = callFor(small, real, ctx({ incidents: [inc] }));
ok('a smaller delay inside an incident is linked to it', linked.verdict === 'routine' && linked.action.kind === 'link');
ok('once linked it waits with the incident', callFor({ ...small, comments: [{ at: now, by: 'u', text: linkText(inc.title) }] }, real, ctx({ incidents: [inc] })).verdict === 'waiting');
const big = callFor({ ...rx, severity: 'high' }, real, ctx({ incidents: [inc] }));
ok('a serious one goes to a person, and the brief names the incident', big.verdict === 'person' && big.facts.some((f) => f.source === 'radar'));
ok('a critical one is never left to a chase', callFor({ ...overdue, severity: 'critical' }, quiet, ctx()).verdict === 'person');

// ---- the queue ----
const all = [...qx, rx];
const calls = leadCalls([...all, { ...rx, id: 'closed', state: 'resolved' }], new Map([['quiet', quiet], ['real', real]]), ctx());
ok('one call for each open exception, none for a closed one', calls.size === all.length);
ok('one shipment gets one chase', [...calls.values()].filter((v) => v.action.kind === 'chase').length === 1);
const withGate = leadCalls(qx, new Map([['quiet', quiet]]), gate(-1));
ok('nobody is chased while a step on record is still to be added', withGate.get(overdue.id)!.verdict === 'false alarm' && [...withGate.values()].every((v) => v.action.kind !== 'chase'));
ok('what needs judgement comes first', judgementFirst(all, calls)[0].id === rx.id);
ok('the same input gives the same answer', JSON.stringify([...calls]) === JSON.stringify([...leadCalls(all, new Map([['quiet', quiet], ['real', real]]), ctx())]));
done();
