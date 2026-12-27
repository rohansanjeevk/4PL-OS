// Client lifecycle and governance (#720): stages design to run with gates (design baseline,
// go-live checklist), steering/operational/QBR/hypercare cadences, change requests with impact
// and one approval, improvement commitments, health with drivers, and QBR/handover packs
// assembled from the contract review, value lines, carrier lines and security pack.
// Sandbox done-when: the practice client moves design to run, a QBR pack is generated, and its
// change request is approved.
import { ok, done } from './_ok';
import {
  GO_LIVE_ITEMS, changeErrors, clientLifeViews, handoverPack, healthScore, practiceClientLife,
  projectClientLife, qbrPack, stageMoveErrors, type ClientLifeEvent,
} from '../../src/kernel/clientlife';
import { quarterOf, type ContractState } from '../../src/kernel/clientcontract';
import { quarterReview } from '../../src/kernel/clientreview';
import { valueDelivered } from '../../src/kernel/value';
import { clientLifeCard } from '../../src/kernel/processhub';
import { TRACKS } from '../../src/kernel/lessons/index';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22);
let seq = 0;
const ev = (body: ClientLifeEvent, at: number, actor = 'alice'): KernelEvent =>
  ({ id: `e${seq++}`, aggregateId: '_client-life', shipmentId: '_client-life', occurredAt: at, recordedAt: at, source: 'manual', actor, ...body } as KernelEvent);

// validation and gates
ok('a change request needs its impact before approval',
  changeErrors({ id: 'c1', clientId: 'VEL', title: 'Saturday deliveries' }).length > 0);
ok('a client cannot start mid-lifecycle',
  stageMoveErrors(undefined, 'implementation').length > 0);
ok('leaving design needs the baseline on record',
  stageMoveErrors({ stage: 'design', checklist: [] }, 'proposal').length > 0);
ok('hypercare needs the go-live checklist complete',
  stageMoveErrors({ stage: 'implementation', checklist: ['data-loaded'] }, 'hypercare').length > 0);
ok('run cannot skip to exit through renewal backwards',
  stageMoveErrors({ stage: 'run', checklist: GO_LIVE_ITEMS.map(([id]) => id) }, 'design').length > 0);

// the sandbox done-when: design to run, QBR pack generated, change approved
const practice = practiceClientLife(now).map((e, i) => ev(e, now - 60 * D + i * D));
let state = projectClientLife(practice);
let views = clientLifeViews({ clientIds: ['VEL', 'KES'], state, contracts: new Map(), now });
const vel = views.find((v) => v.clientId === 'VEL')!;
ok('the practice client moved design to run through every gate',
  vel.stage === 'run' && vel.history.map((h) => h.stage).join() === 'design,proposal,contract,implementation,hypercare,run');
ok('its design baseline and finished checklist are on record',
  vel.design?.costBaselineInr === 42000000 && vel.checklist.every((x) => x.done));
ok('hypercare, steering and QBR reviews are recorded with decisions',
  vel.reviews.length === 3 && vel.reviews.every((r) => r.decisions.length > 0));
ok('governance cadences run from the last review of each kind',
  vel.due.find((d) => d.kind === 'operational')!.overdueDays > 0 &&
  vel.due.find((d) => d.kind === 'qbr')!.overdueDays === 0);
ok('the improvement commitment is tracked and open',
  vel.commitments.length === 1 && vel.commitments[0].state === 'open');
ok('the change request waits with impact and price',
  vel.changes.length === 1 && vel.changes[0].status === 'proposed' && vel.changes[0].costInr === 180000);

// QBR pack assembled from the real contract review and value lines, nothing internal
const q = quarterOf(now);
const serviceMd = quarterReview({
  clientId: 'VEL', q, now, rows: [], before: [], target: { value: 0.95, source: 'default' },
  pen: [], credited: { draftInr: 0, approvedInr: 0 }, exceptions: [], refOf: (id) => id, simulated: true,
});
const value = valueDelivered({ from: q.from, to: q.to, client: 'VEL' },
  { invoices: [], plans: [], staging: [], exceptions: [], shipments: new Map() });
const pack = qbrPack({
  view: vel, quarterLabel: q.label, serviceMd,
  valueLines: value.lines.map((l) => ({ title: l.title, headline: l.headline, basis: l.basis })),
  carrierLines: ['Example carrier: 12 legs delivered this quarter, on time 92% (11 of 12) (carrier review pack).'],
  securityLines: ['Security pack available on request.'],
  simulated: true,
});
ok('the QBR pack carries service, value, carriers, governance, changes, commitments and security',
  ['Service against the target', 'Value delivered', 'Carriers serving you', 'Governance',
    'Change requests', 'Continuous-improvement commitments', 'Security and data', 'simulated']
    .every((s) => pack.includes(s)));
ok('the QBR pack shows health with its drivers and no margin',
  pack.includes(`health ${vel.health.score} of 100`) && !/margin/i.test(pack));

// approval lands once; a second decision is refused
state = projectClientLife([
  ...practice,
  ev({ type: 'CLIENT_CHANGE_DECIDED', changeId: 'practice-change', decision: 'approved' }, now, 'bob'),
  ev({ type: 'CLIENT_CHANGE_DECIDED', changeId: 'practice-change', decision: 'rejected' }, now + D, 'carol'),
]);
views = clientLifeViews({ clientIds: ['VEL'], state, contracts: new Map(), now: now + D });
ok('the change request is approved once, by name',
  views[0].changes[0].status === 'approved' && views[0].changes[0].decidedBy === 'bob');

// a refused stage move never lands; renewal returns to run or exits with a handover pack
state = projectClientLife([
  ...practice,
  ev({ type: 'CLIENT_STAGE_SET', clientId: 'VEL', stage: 'design' }, now + D),
  ev({ type: 'CLIENT_STAGE_SET', clientId: 'VEL', stage: 'renewal' }, now + 2 * D),
  ev({ type: 'CLIENT_STAGE_SET', clientId: 'VEL', stage: 'exit', note: 'Not renewed' }, now + 3 * D),
]);
views = clientLifeViews({ clientIds: ['VEL'], state, contracts: new Map(), now: now + 3 * D });
ok('backwards moves are refused and exit is recorded', views[0].stage === 'exit');
const handover = handoverPack({ view: views[0], simulated: true });
ok('the handover pack carries baseline, history and what is open',
  handover.includes('exit handover pack') && handover.includes('Solution design baseline') &&
  handover.includes('Stage history') && handover.includes('Same-day dispatch'));

// a contract on file puts a client in run; renewal arithmetic is clientcontract's own
const contracts = new Map<string, ContractState>([
  ['KES', { clientId: 'KES', terms: { ref: 'LSA-9', renewalAt: now + 45 * D, noticeDays: 60, onTimeTarget: 0.95 }, evidence: {}, by: 'alice', at: now - 300 * D }],
]);
views = clientLifeViews({
  clientIds: ['KES', 'AUR'], state: projectClientLife([]), contracts, now,
  service: new Map([['KES', { onTime: 0.9, target: 0.95 }]]),
});
const kes = views.find((v) => v.clientId === 'KES')!;
ok('a contracted client is in run from its contract, renewal state shared',
  kes.stage === 'run' && kes.stageSource === 'contract' && kes.renewal?.state === 'notice passed');
ok('an unstarted client sits at design, labelled as such',
  views.find((v) => v.clientId === 'AUR')!.stageSource === 'not started');
ok('health names the service gap, overdue governance and renewal clock',
  kes.health.score < 100 && kes.health.drivers.some((d) => d.label.includes('On time 90.0%')) &&
  kes.health.drivers.some((d) => d.label.includes('notice deadline')));

// a standard target is never called the client's contract or agreed target (#1426)
const targetWords = (targetAgreed?: boolean) => healthScore({ stage: 'run', onTime: 0.72, onTimeTarget: 0.95, targetAgreed, overdueReviews: 0, overdueCi: 0, pendingChanges: 0 }).drivers[1].label;
ok('the driver says whether the target was agreed', /95% standard target, none agreed yet/.test(targetWords(false)) && /95% agreed target/.test(targetWords(true)), targetWords(false));

// health arithmetic: only known facts move the score
const h = healthScore({ stage: 'run', overdueReviews: 1, overdueCi: 2, pendingChanges: 1 });
ok('health drivers sum to the score', h.score === 100 - 8 - 10 - 4 && h.drivers.length === 5);
ok('unmeasured service moves nothing and says so',
  healthScore({ stage: 'run', overdueReviews: 0, overdueCi: 0, pendingChanges: 0 }).score === 100);

// processes hub card and Academy lessons (owner rule)
const card = clientLifeCard('1 client in run', false);
ok('the processes hub card points at the lifecycle tab and admin track',
  card.issue === 720 && card.route === 'analytics' && card.click?.[0] === 'Client lifecycle' && card.academyTrack === 'admin');
const admin = TRACKS.find((t) => t.id === 'admin')!;
ok('two Academy lessons teach the lifecycle and the QBR',
  admin.lessons.some((l) => l.id === 'ad-client-lifecycle') && admin.lessons.some((l) => l.id === 'ad-client-qbr-health'));

done();
