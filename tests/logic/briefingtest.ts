// The daily briefing (#185): counted from the log and the projected state only, by role, with every item naming
// the screen it opens; the system's own steps counted apart from the simulator's and people's; the rule-written
// prose carrying the figures and saying when data is simulated; and a rewrite with an invented number refused.
import { ok, done } from './_ok';
import { BRIEF_ROLE_LABEL, briefingByRules, briefingFacts, briefingFrom, buildBriefing, defaultBriefRole, newNumbers, type BriefInput, type BriefRole } from '../../src/kernel/briefing';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { onTime } from '../../src/kernel/analytics';
import { shipSla } from '../../src/kernel/sla';
import type { ExceptionState, KernelEvent } from '../../src/kernel/types';

const H = 36e5,
  now = Date.UTC(2026, 11, 17, 4);

// ---- the window
ok('window: last reading 5 hours ago is the start', briefingFrom(now, now - 5 * H).from === now - 5 * H && briefingFrom(now, now - 5 * H).sinceLastRead);
ok('window: a reading under 2 hours ago falls back to 16 hours', briefingFrom(now, now - H).from === now - 16 * H && !briefingFrom(now, now - H).sinceLastRead);
ok('window: a reading over 3 days ago falls back to 16 hours', briefingFrom(now, now - 80 * H).from === now - 16 * H);
ok('window: no reading falls back to 16 hours', briefingFrom(now, null).from === now - 16 * H);
ok('default role: admins get the admin briefing, others operations', defaultBriefRole('admin') === 'admin' && defaultBriefRole('contributor') === 'ops' && defaultBriefRole('viewer') === 'ops');

// ---- a simulated network
const events: KernelEvent[] = [];
for (let i = 0; i < 80; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, now, 20);
  const evs: KernelEvent[] = [creationEvent(id, plan, createdAt)];
  let st = project(evs, now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    evs.push(...due);
    st = project(evs, now).get(id)!;
  }
  events.push(...evs);
}
const ships = project(events, now);
const list = [...ships.values()];
const from = now - 16 * H;
const shipA = list[0].id,
  shipB = list[1].id;

// system steps, a simulator step and a person's step in the window, and a system step before it
const sysEv = (id: string, type: string, at: number, extra: Record<string, unknown> = {}) => ({ id, aggregateId: id, shipmentId: shipA, type, occurredAt: at, recordedAt: at, source: 'system', actor: 'system', ...extra }) as unknown as KernelEvent;
const extra: KernelEvent[] = [
  sysEv('r1', 'RADAR_RAISED', now - 2 * H, { exceptionId: 'x' }),
  sysEv('r2', 'RADAR_RAISED', now - 3 * H, { exceptionId: 'y' }),
  sysEv('r0', 'RADAR_RAISED', now - 30 * H, { exceptionId: 'z' }),
  sysEv('b1', 'LOAD_BOOKED', now - 4 * H, { loadId: 'L1', bookedShipmentId: shipB }),
  sysEv('o1', 'OPS_REVIEWED', now - 5 * H, { planId: 'p0' }),
  { ...sysEv('d1', 'OPS_PLAN_DECIDED', now - 6 * H, { planId: 'p1', approved: ['m1'], auto: true }), actor: 'someone' } as KernelEvent,
  { ...sysEv('s1', 'RADAR_RAISED', now - H, { exceptionId: 'w' }), actor: 'sim' } as KernelEvent,
];
const exc = (id: string, over: Partial<ExceptionState>): ExceptionState => ({ id, shipmentId: shipA, rule: 'R', title: 'Test', detail: '', severity: 'medium', legSeq: 1, openedAt: now - 3 * H, ackDueAt: now + H, resolveDueAt: now + 5 * H, state: 'open', comments: [], ...over });
const exceptions: ExceptionState[] = [
  exc('e1', { severity: 'critical', openedAt: now - 2 * H, ackDueAt: now - H }), // opened, past clock, unowned
  exc('e2', { openedAt: now - 20 * H, state: 'acknowledged', assignee: 'me', resolveDueAt: now + 10 * H }), // due within 24 h, mine
  exc('e3', { openedAt: now - 10 * H, state: 'resolved', resolvedAt: now - H, resolvedBy: 'me' }), // resolved in window
  exc('e4', { openedAt: now - 4 * H, assignee: 'someone-else', ackDueAt: now - H }), // someone else's: not in my decisions
  exc('e5', { openedAt: now - 4 * H, state: 'cleared' }), // cleared: not counted as opened
];
const input = (role: BriefRole): BriefInput => ({
  role,
  from,
  now,
  me: 'me',
  events: [...events, ...extra],
  shipments: ships.values(),
  exceptions,
  plans: [{ createdAt: now - 5 * H }, { createdAt: now - 100 * H }, { createdAt: now - H, decided: { at: now } }],
  staging: [{ status: 'pending' }, { status: 'posted' }],
  tendersSent: 2,
  handoversUnread: 1,
  notices: [],
  carrierInvoices: [{ status: 'Review' }, { status: 'Approved' }, { status: 'Disputed' }],
  clientInvoices: [{ status: 'draft', credits: [] }, { status: 'approved', credits: [{ status: 'draft' }, { status: 'void' }] }],
  claims: [{ status: 'Open' }, { status: 'Settled' }, { status: 'Filed' }],
  rfqsOpen: 1,
});

const ops = buildBriefing(input('ops'));
const acc = buildBriefing(input('account'));
const adm = buildBriefing(input('admin'));
const n = (b: ReturnType<typeof buildBriefing>, key: string) => [...b.changed, ...b.decide, ...b.alone].find((x) => x.key === key)?.n ?? 0;

// what changed
const deliveredInWin = list.filter((s) => s.actualDelivery && s.actualDelivery > from && s.actualDelivery <= now);
ok('changed: deliveries in the window, from the shipments', n(ops, 'delivered') === deliveredInWin.length, `${n(ops, 'delivered')} vs ${deliveredInWin.length}`);
ok('changed: late deliveries by the on-time rule of the measures', n(ops, 'deliveredLate') === deliveredInWin.filter((s) => !onTime(s)).length);
ok('changed: the simulated network delivered something in the window', deliveredInWin.length > 0);
ok('changed: exceptions opened, cleared ones left out', n(ops, 'excOpened') === 3, String(n(ops, 'excOpened')));
ok('changed: high or critical among them', n(ops, 'excOpenedHot') === 1);
ok('changed: exceptions resolved in the window', n(ops, 'excResolved') === 1);
const deliveredItem = ops.changed.find((x) => x.key === 'delivered');
ok('changed: deliveries open the shipment list filtered to them', !!deliveredItem && deliveredItem.route === 'shipments' && deliveredItem.ids?.length === deliveredInWin.length);

// decisions by role
ok('ops: past the clock counts mine and unowned, not another person\'s', n(ops, 'pastClock') === 1);
ok('ops: due within 24 hours', n(ops, 'dueToday') === 1);
ok('ops: undecided plans under 3 days old', n(ops, 'plansWaiting') === 1);
ok('ops: intake, tenders and handovers', n(ops, 'intake') === 1 && n(ops, 'tenders') === 2 && n(ops, 'handovers') === 1);
ok('ops: no money items', !ops.decide.some((x) => ['clientInvoices', 'credits', 'carrierInvoices'].includes(x.key)));
ok('account: open claims with a next step', n(acc, 'claims') === 2);
ok('account: client invoices in draft', n(acc, 'clientInvoices') === 1);
const late = list.filter((s) => !s.actualDelivery && s.driftH > shipSla(s).etaDriftH);
ok('account: running late counted from the shipments not yet delivered', n(acc, 'lateNow') === late.length);
ok('admin: client invoices and credit notes in draft', n(adm, 'clientInvoices') === 1 && n(adm, 'credits') === 1);
ok('admin: carrier invoices in review or disputed', n(adm, 'carrierInvoices') === 2);
ok('admin: open lane tenders', n(adm, 'rfqs') === 1);
ok('roles differ', ops.decide.map((x) => x.key).join() !== adm.decide.map((x) => x.key).join() && acc.decide.map((x) => x.key).join() !== adm.decide.map((x) => x.key).join());

// what the OS did on its own
ok('alone: radar warnings by the system in the window, not the simulator\'s or older ones', n(ops, 'radar') === 2, String(n(ops, 'radar')));
ok('alone: loads booked on autopilot', n(ops, 'booked') === 1);
ok('alone: reviews recorded', n(ops, 'reviews') === 1);
ok('alone: plans applied automatically within limits', n(ops, 'autoPlans') === 1);

// every item: a figure above zero and a screen to open
const all = [ops, acc, adm].flatMap((b) => [...b.changed, ...b.decide, ...b.alone]);
const routes = new Set(['exceptions', 'shipments', 'mywork', 'ops', 'intake', 'orders', 'audit', 'clients', 'radar', 'analytics']);
ok('every item has a figure and a screen', all.every((x) => x.n > 0 && routes.has(x.route) && x.where.length > 0));
ok('one definition for the briefing figures', !!OTHER_DEFINITIONS.briefing?.definition);

// prose
const since = 'in the last 16 hours';
const text = briefingByRules(ops, since, true);
ok('rules: names the period', text.startsWith('In the last 16 hours'));
ok('rules: carries the figures', text.includes(`${n(ops, 'excOpened')} exceptions opened`) && text.includes('1 exception resolved'));
ok('rules: says the data is simulated in the sandbox', /simulated/.test(text) && !/simulated/.test(briefingByRules(ops, since, false)));
const quiet = buildBriefing({ ...input('ops'), events: [], exceptions: [], shipments: [], plans: [], staging: [], tendersSent: 0, handoversUnread: 0 });
ok('rules: a quiet period says so', briefingByRules(quiet, since, false) === 'Nothing changed in the last 16 hours. Nothing waits on a decision today.');
const facts = briefingFacts(adm, since, false);
ok('facts: name the role and each figure with its screen', facts.includes(BRIEF_ROLE_LABEL.admin) && facts.includes('screen: Audit, Billing'));
ok('rewrite: a new number is caught', newNumbers(facts, 'You have 37 invoices to approve.').includes('37'));
ok('rewrite: the facts\' own numbers pass', newNumbers(facts, `${n(adm, 'carrierInvoices')} carrier invoices wait.`).length === 0);

done();
