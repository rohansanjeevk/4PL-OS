// Alerts (server/notify, issue #104) and the decision rules both approval paths share (kernel/ops.ts):
// quiet hours, the email text, ids and budget checked in code, and a rejection that a later approval clears.
import { ok, done } from './_ok';
import { sendAfter, planMessage, withLink, newToken, tokenHash, notifyPlan, notifyRadar, flushWaiting, simulatedSender, LINK_TTL_MS, type Member, type NotificationRow, type NotifyStore, type Sender } from '../../server/notify/notify';
import { act, type ActStore, type LinkRow } from '../../server/notify/act';
import { postRadar, type ChannelStore } from '../../server/notify/channels';
import { decisionEvents, projectPlans, rejectionEvent, type Plan } from '../../src/kernel/ops';
import type { KernelEvent } from '../../src/kernel/types';
import { reviewPlan } from '../../src/kernel/review';

const at = (h: number, m = 0) => Date.UTC(2026, 11, 17, h, m); // UTC; Asia/Kolkata is +5:30
// quiet 22:00 to 07:00 in India
const prefs = { plans: true, channel: 'email' as const, quiet_from: 22, quiet_to: 7, tz: 'Asia/Kolkata' };
ok('outside quiet hours, now', sendAfter(prefs, at(6)) === at(6)); // 11:30 in India
ok('inside quiet hours, when they end', sendAfter(prefs, at(18)) === at(1, 30) + 864e5); // 23:30 in India -> 07:00 = 01:30 UTC
ok('no quiet hours, now', sendAfter(null, at(18)) === at(18) && sendAfter({ ...prefs, quiet_from: 5, quiet_to: 5 }, at(18)) === at(18));
ok('quiet hours that do not wrap midnight', sendAfter({ ...prefs, quiet_from: 12, quiet_to: 14 }, at(7)) === at(8, 30)); // 12:30 -> 14:00 India

const plan = {
  id: 'plan-1', ref: 'OP-1', incidentId: 'inc', incidentTitle: 'Port strike at Nhava Sheva', createdAt: at(5), by: 'system', mode: 'rules', transcript: [], options: 2,
  actions: [
    { id: 'a1', ref: 'M1', sid: 's1', kind: 'HOT_BOX', legSeq: 1, costInr: 20000, where: 'INNSA', pBase: 0.8, pPlan: 0.3, avoidedInr: 50000 },
    { id: 'a2', ref: 'M2', sid: 's2', kind: 'HOT_BOX', legSeq: 1, costInr: 30000, where: 'INNSA', pBase: 0.7, pPlan: 0.4, avoidedInr: 40000 },
  ],
  notices: [], carrierAsk: '', summary: 'Expedite two premium boxes.', watch: [], forecast: { ships: 5, lateBase: 3.2, latePlan: 1.4 }, perShip: [], exceptions: [], budgetInr: 60000,
} as unknown as Plan;

const msg = planMessage(plan);
ok('the email names the plan, the moves and the forecast', msg.subject === 'Ops plan waiting: Port strike at Nhava Sheva' && /OP-1/.test(msg.text) && /M1/.test(msg.text) && /3\.2 of 5/.test(msg.text) && /₹50,000 in total/.test(msg.text));
ok('the stored text has no link', !/http|#t=/.test(msg.text));
const t = newToken();
ok('the link is added only when sending', withLink(msg.text, `https://x.test/act.html#t=${t}`).includes(t));
ok('tokens are long and random; only the hash is kept', t.length === 43 && newToken() !== t && (await tokenHash(t)).length === 64 && (await tokenHash(t)) !== t);

const ships = new Map([
  ...(['1', '2'].map((n) => [`s${n}`, { id: `s${n}`, plan: { ref: `M${n}`, refs: {}, weightKg: 1000 }, legs: [{ seq: 1, mode: 'ocean', from: 'SHA', to: 'NSA', partyId: 'MAEU', details: {}, milestones: [{ code: 'DISCHARGED' }] }], mitigations: [] }]) as [string, object][]),
]) as never;
const d = decisionEvents(plan, ['a1', 'a2'], ships, [], 'user-1', false, at(6));
ok('approving orders the moves and records the person', d.moves === 2 && d.events.filter((e) => e.type === 'MITIGATION').every((e) => e.actor === 'user-1') && d.events.at(-1)!.type === 'OPS_PLAN_DECIDED');
let refused = '';
try {
  decisionEvents(plan, ['a1', 'zz'], ships, [], 'user-1', false, at(6));
} catch (e) {
  refused = String(e);
}
ok('an id that is not one of the plan\'s moves is refused', /Not moves of plan OP-1: zz/.test(refused));
refused = '';
try {
  decisionEvents({ ...plan, budgetInr: 40000 }, ['a1', 'a2'], ships, [], 'user-1', false, at(6));
} catch (e) {
  refused = String(e);
}
ok('moves over the plan budget are refused', /over the plan's budget/.test(refused));

const created = { id: 'p', aggregateId: 'plan-1', shipmentId: '_ops', type: 'OPS_PLAN', plan, occurredAt: at(5), recordedAt: at(5), source: 'system', actor: 'system' } as KernelEvent;
const rej = rejectionEvent(plan, 'user-1', at(6));
for (const automatic of [false, true]) {
  // at the price the move really has, since the Checker prices each again before one is ordered alone (#1189)
  const limited = { ...plan, budgetInr: 13000, actions: plan.actions.map((a) => ({ ...a, costInr: 7000 })) };
  const first = decisionEvents(limited, ['a1'], ships, [], 'user-1', automatic, at(6), {
    limits: { level: 2, perActionInr: 7000, perIncidentInr: 13000, perDayInr: 13000 }, earned: new Set(['HOT_BOX']), spentInr: 0, sharedLeftInr: Infinity,
  }).events;
  const state = projectPlans([{ ...created, plan: limited } as KernelEvent, ...first])[0];
  refused = '';
  try {
    decisionEvents(state, ['a2'], ships, [], 'user-2', false, at(7));
  } catch (e) {
    refused = String(e);
  }
  ok('later approval counts the earlier ' + (automatic ? 'automatic' : 'manual') + ' order', /over the plan's budget/.test(refused));
  const exact = decisionEvents({ ...state, budgetInr: 14000 }, ['a1', 'a2'], ships, [], 'user-2', false, at(7));
  ok('exact budget orders only the remaining move after auto=' + automatic, exact.moves === 1 && exact.events[0].shipmentId === 's2');
}
const p1 = projectPlans([created, rej])[0];
ok('a rejection shows as rejected, by the person', p1.decided?.rejected === true && p1.decided.by === 'user-1' && p1.decided.approved.length === 0);
const later = decisionEvents(plan, ['a1'], ships, [], 'user-2', false, at(7)).events;
const p2 = projectPlans([created, rej, ...later])[0];
ok('approving later in the app clears the rejection', !p2.decided?.rejected && p2.decided?.approved.join() === 'a1');

ok('a rejected plan counts as decided, with nothing approved', !!p1.decided && p1.decided.approved.length === 0);
ok('a rejected plan is not reviewed (it ordered nothing)', reviewPlan(p1, new Map(), () => 24, at(9)) === null);

// ---- who is told, and how it is logged (fake store; the database side is tests/backend/notify.test.ts) ----
const member = (user_id: string, role: Member['role'], prefs: Member['prefs'] = null): Member => ({ user_id, role, email: `${user_id}@x.test`, prefs });
function fakeStore(members: Member[]) {
  const rows: (NotificationRow & { id: string })[] = [];
  const links: { token_hash: string; user_id: string; plan_id: string; expires_at: string }[] = [];
  const store: NotifyStore = {
    members: async () => members,
    insertLink: async (r) => void links.push(r),
    insertNotification: async (r) => {
      if (rows.some((x) => x.team_id === r.team_id && x.user_id === r.user_id && x.kind === r.kind && x.ref === r.ref)) return null;
      const row = { ...r, id: `n${rows.length + 1}`, created_at: new Date(at(6)).toISOString() };
      rows.push(row);
      return row.id;
    },
    dueNotifications: async (now) => rows.filter((x) => (x.status === 'waiting' || x.status === 'held') && (x.send_after ?? '') <= now),
    updateNotification: async (id, patch) => void Object.assign(rows.find((x) => x.id === id)!, patch),
  };
  return { store, rows, links };
}
const sent: { to: string; subject: string; text: string }[] = [];
const capture: Sender = { name: 'capture', send: async (m) => void sent.push(m) };
const team = [
  member('admin', 'admin'),
  member('quiet', 'contributor', { ...prefs }), // quiet 22:00-07:00 India; at(18) is 23:30 there
  member('plans-off', 'contributor', { plans: false, radar: true, channel: 'email', quiet_from: null, quiet_to: null, tz: 'Asia/Kolkata' }),
  member('radar-off', 'contributor', { plans: true, radar: false, channel: 'email', quiet_from: null, quiet_to: null, tz: 'Asia/Kolkata' }),
  member('no-email', 'contributor', { plans: true, radar: true, channel: 'none', quiet_from: null, quiet_to: null, tz: 'Asia/Kolkata' }),
  member('viewer', 'viewer'),
];
{
  const { store, rows, links } = fakeStore(team);
  const n = await notifyPlan(store, 'team', plan, { now: at(18), appUrl: 'https://app.test/', sender: capture });
  ok('a plan alert goes to contributors and admins who want plans, by email', n === 3 && rows.map((r) => r.user_id).join() === 'admin,quiet,radar-off', rows.map((r) => r.user_id).join());
  ok('outside quiet hours it is sent at once, with that person’s own link', sent.length === 2 && sent.every((m) => /act\.html#t=[A-Za-z0-9_-]{43}/.test(m.text)) && new Set(sent.map((m) => m.text.match(/#t=(\S+)/)![1])).size === 2);
  ok('only the link hash is kept, expiring in 72 hours', links.length === 2 && links.every((l) => l.token_hash.length === 64 && Date.parse(l.expires_at) === at(18) + LINK_TTL_MS));
  ok('inside quiet hours it waits, logged with when it may go', rows[1].status === 'waiting' && rows[1].send_after === new Date(at(1, 30) + 864e5).toISOString());
  ok('the logged body never holds a link', rows.every((r) => !/#t=/.test(r.body)));
  ok('telling the team again about the same plan sends nothing twice', (await notifyPlan(store, 'team', plan, { now: at(18), appUrl: 'https://app.test', sender: capture })) === 0 && sent.length === 2);
  // quiet hours end; meanwhile that person turned plan alerts off, so the waiting alert is not sent
  team[1].prefs = { ...prefs, plans: false };
  ok('a waiting alert is not sent after alerts are turned off', (await flushWaiting(store, capture, { now: at(2) + 864e5, appUrl: 'https://app.test' })) === 0 && rows[1].status === 'failed' && /turned off/.test(rows[1].detail ?? ''));
  team[1].prefs = { ...prefs };
}
{
  // no sender: recorded as held, no link made; a sender arriving later sends the recent ones only
  const { store, rows, links } = fakeStore([member('admin', 'admin')]);
  await notifyPlan(store, 'team', plan, { now: at(6), appUrl: 'https://app.test', sender: null });
  ok('without a sender the alert is held and no link exists', rows[0].status === 'held' && links.length === 0 && sent.length === 2);
  ok('held alerts go out when a sender arrives', (await flushWaiting(store, capture, { now: at(7), appUrl: 'https://app.test' })) === 1 && rows[0].status === 'sent' && links.length === 1);
  const stale = fakeStore([member('admin', 'admin')]);
  await notifyPlan(stale.store, 'team', plan, { now: at(6), appUrl: 'https://app.test', sender: null });
  ok('a held alert too old to send is closed in the log, not emailed late', (await flushWaiting(stale.store, capture, { now: at(6) + LINK_TTL_MS + 1, appUrl: 'https://app.test' })) === 0 && stale.rows[0].status === 'failed' && /too old/.test(stale.rows[0].detail ?? ''));
}
{
  // the simulated sender records instead of emailing, and the log says so (rule 8)
  const lines: string[] = [];
  const { store, rows } = fakeStore([member('admin', 'admin')]);
  await notifyPlan(store, 'team', plan, { now: at(6), appUrl: 'https://app.test', sender: simulatedSender((l) => lines.push(l)) });
  ok('the simulated sender logs no link and the row says nothing was emailed', lines.length === 1 && !/#t=|act\.html/.test(lines[0]) && /Simulated sender/.test(rows[0].detail ?? ''));
}
{
  // radar warnings: one digest per person who wants them, no approve link, told once per warning set
  const warnings = [
    { exceptionId: 'exc:s1:RADAR:1', shipmentRef: 'SHP-1', title: 'Heading into trouble: port congestion', detail: 'Expect about +9 h at INNSA.' },
    { exceptionId: 'exc:s2:RADAR:0', shipmentRef: 'SHP-2', title: 'Carrier risk: rolls', detail: 'Expect about +5 h on the leg.' },
  ];
  const before = sent.length;
  const { store, rows, links } = fakeStore(team);
  const n = await notifyRadar(store, 'team', warnings, { now: at(6), appUrl: 'https://app.test', sender: capture });
  ok('a warning digest goes to everyone who wants warnings, plans setting aside', n === 3 && rows.map((r) => r.user_id).join() === 'admin,quiet,plans-off', rows.map((r) => r.user_id).join());
  ok('the digest names each shipment and carries no token', sent.length === before + 3 && sent.at(-1)!.text.includes('SHP-1') && sent.at(-1)!.text.includes('SHP-2') && !/#t=/.test(sent.at(-1)!.text) && links.length === 0);
  ok('the same warning set is not told twice', (await notifyRadar(store, 'team', [...warnings].reverse(), { now: at(7), appUrl: 'https://app.test', sender: capture })) === 0);
  ok('no warnings, no alert', (await notifyRadar(store, 'team', [], { now: at(7), appUrl: 'https://app.test', sender: capture })) === 0);
  // and to the team channel, once, with no money in it
  const posts: { kind: string; ref: string; body: string }[] = [];
  const channelStore: ChannelStore = {
    channels: async () => [{ kind: 'slack', url: 'https://hooks.slack.com/services/T/B/x' }],
    insertPost: async (r) => (posts.some((x) => x.kind === r.kind && x.ref === r.ref) ? null : (posts.push(r), `p${posts.length}`)),
    updatePost: async () => {},
  };
  const bodies: unknown[] = [];
  const poster = async (_url: string, body: unknown) => (bodies.push(body), 200);
  ok('the digest is posted to the team channel once', (await postRadar(channelStore, poster, 'team', warnings, 'https://app.test')) === 1 && (await postRadar(channelStore, poster, 'team', warnings, 'https://app.test')) === 0 && !/₹/.test(JSON.stringify(bodies)));
}

// ---- deciding from a link (server/notify/act.ts) with a fake store ----
function fakeAct(planIn: Plan, role: 'viewer' | 'contributor' | 'admin' | null = 'contributor') {
  const token = newToken();
  const link: LinkRow = { token_hash: '', team_id: 'team', user_id: 'user-1', plan_id: planIn.id, expires_at: new Date(at(6) + LINK_TTL_MS).toISOString(), used_at: null, decision: null };
  const written: KernelEvent[] = [];
  const store: ActStore = {
    link: async (hash) => (hash === link.token_hash ? link : null),
    claim: async (hash, decision, now) => {
      if (hash !== link.token_hash || link.used_at || Date.parse(link.expires_at) <= Date.parse(now)) return false;
      link.used_at = now;
      link.decision = decision;
      return true;
    },
    unclaim: async () => void ((link.used_at = null), (link.decision = null)),
    role: async () => role,
    docs: async (_team, collection) =>
      collection === 'events'
        ? [{ id: 'live_p', data: { kind: 'event', event: { ...created, plan: planIn, ws: 'live' } } }, ...written.map((e) => ({ id: e.id, data: { kind: 'event', event: e } }))]
        : [],
    insertEvents: async (_team, events) => void written.push(...events),
  };
  return { token, link, written, store, ready: tokenHash(token).then((h) => (link.token_hash = h)) };
}
{
  const f = fakeAct(plan);
  await f.ready;
  const view = await act(f.store, f.token, 'view', at(7));
  ok('opening a link shows the plan and changes nothing', view.ok && view.state === 'open' && f.written.length === 0 && !f.link.used_at);
  const done1 = await act(f.store, f.token, 'approve', at(7));
  ok('approving from the link records the person in the event log', done1.ok && done1.state === 'done' && f.written.at(-1)?.type === 'OPS_PLAN_DECIDED' && f.written.at(-1)?.actor === 'user-1' && (f.written.at(-1) as { ws?: string }).ws === 'live');
  const again = await act(f.store, f.token, 'reject', at(8));
  ok('the link works once: a second decision is refused', !again.ok && again.status === 409 && f.written.length === 1);
  ok('a made-up token is not a link', !(await act(f.store, newToken(), 'view', at(7))).ok);
}
{
  const f = fakeAct(plan);
  await f.ready;
  const late = await act(f.store, f.token, 'approve', at(6) + LINK_TTL_MS + 1);
  ok('an expired link is refused and writes nothing', !late.ok && late.status === 410 && f.written.length === 0);
  const viewer = fakeAct(plan, 'viewer');
  await viewer.ready;
  const no = await act(viewer.store, viewer.token, 'approve', at(7));
  ok('a person who can no longer decide plans is refused', !no.ok && no.status === 403 && viewer.written.length === 0);
  const rej = fakeAct(plan);
  await rej.ready;
  const r = await act(rej.store, rej.token, 'reject', at(7));
  ok('rejecting from the link records the person and orders nothing', r.ok && rej.written.length === 1 && rej.written[0].actor === 'user-1' && (rej.written[0] as { rejected?: boolean }).rejected === true);
  // the budget check runs on this path too: a plan whose moves exceed its budget cannot be approved by link
  const over = fakeAct({ ...plan, budgetInr: 1000 });
  await over.ready;
  let refused = '';
  try {
    await act(over.store, over.token, 'approve', at(7));
  } catch (e) {
    refused = String(e);
  }
  ok('approving over the plan budget is refused and the link is not spent', /over the plan's budget/.test(refused) && !over.link.used_at && over.written.length === 0);
}

done();
