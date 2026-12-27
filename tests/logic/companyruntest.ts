// The practice year's runner (#1374): a short run in Node, on its own clock, through the real agents' gate. The same
// settings give the same log even when the real clock and Math.random lie; at the default limits of zero nothing is done
// alone; and an agent's action, or a world message posing as a desk, is refused by the gate inside the run. Simulated.
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import type { StagingItem } from '../../src/kernel/intake';
import { evtId } from '../../src/kernel/ids';
import { DEFAULT_MODULES, PERSON, quietWorld, runCompany, runCompanyTask } from '../../src/kernel/company/run';
import type { MakeWorld, RunSettings } from '../../src/kernel/company/contract';
import { aloneErrors, bookOf, loadDuties, type GateCtx } from '../../src/kernel/agents/gate';
import { DUTIES, DUTY_IDS } from '../../src/kernel/agents/registry';
import { makeFacts, type DutyModule } from '../../src/kernel/agents/contract';
import { project } from '../../src/kernel/projector';
import { projectOrders } from '../../src/kernel/orders';

const t0 = performance.now();
const loaded = await loadDuties(DUTY_IDS);
ok('the runner’s duty modules are the very ones the registry loads', DUTY_IDS.every((d) => loaded[d] === DEFAULT_MODULES[d]) && Object.keys(DEFAULT_MODULES).length === DUTY_IDS.length);

const settings = (kind: RunSettings['decider']['kind'], days = 21): RunSettings => ({
  seed: 11,
  start: Date.UTC(2027, 1, 1),
  days,
  stepH: 6,
  size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 },
  decider: { kind } as RunSettings['decider'],
  world: 'ordinary',
  approver: { hours: [9, 18], delayH: 3, minutesEach: 5, assumes: 'about five minutes a decision; not measured', errorRate: 0.05, perDay: 40 },
});

// ---------- the same settings, the same run, whatever the real clock says ----------
const tShort = performance.now();
const a = runCompany(settings('agents-alone'));
const shortSecs = (performance.now() - tShort) / 1000;
// the promise of #1374: one short run (21 days, the agents deciding) is a unit test under 20 seconds
ok('a short run, 21 days with the agents, takes under 20 seconds', shortSecs < 20, `${shortSecs.toFixed(1)} s`);
const realNow = Date.now;
const realRandom = Math.random;
Date.now = () => realNow() + 365 * 864e5;
Math.random = () => 0.5;
let b: typeof a;
try {
  b = runCompany(settings('agents-alone'));
} finally {
  Date.now = realNow;
  Math.random = realRandom;
}
ok('the same seed and settings give the same log, with the real clock a year on and Math.random fixed', JSON.stringify(a.log) === JSON.stringify(b.log) && JSON.stringify(a.decisions) === JSON.stringify(b.decisions), `${a.log.length} against ${b.log.length} events`);
ok('a run is marked simulated and writes nothing to the live workspace', a.simulated === true && a.log.every((e) => (e as { ws?: string }).ws !== 'live'));
ok('it ships: shipments are created and milestones fall due', a.log.filter((e) => e.type === 'SHIPMENT_CREATED').length > 20 && a.log.some((e) => e.type === 'MILESTONE'));
ok('a day mark for every day, in order', a.days.length === 21 && a.days.every((d, i) => d.day === i + 1 && (i === 0 || d.upto >= a.days[i - 1].upto)));
ok('the result crosses a worker boundary as plain data', JSON.stringify(structuredClone(a)) === JSON.stringify(a));
ok('the worker task runs the same company', JSON.stringify(runCompanyTask(settings('agents-alone', 3)).log) === JSON.stringify(runCompany(settings('agents-alone', 3)).log));
ok('a different seed gives a different company', JSON.stringify(runCompany({ ...settings('nobody', 7), seed: 12 }).log.slice(-20)) !== JSON.stringify(runCompany(settings('nobody', 7)).log.slice(-20)));

// ---------- at the default limits of zero nothing is done alone ----------
const could = a.log.flatMap((e) => (e.type === 'AGENT_PROPOSED' && !e.shadow ? e.proposals : [])).filter((p) => DUTIES[p.duty].actions[p.action]?.alone);
ok('the agents proposed things that an admin may let go alone', could.length > 0, `${could.length}`);
ok('set to act alone with limits at zero, nothing was done alone', a.log.filter((e) => e.type === 'AGENT_DONE').length > 0 && !a.log.some((e) => e.type === 'AGENT_DONE' && e.alone));
const end = a.settings.start + a.settings.days * 864e5;
const facts = makeFacts({ events: a.log, shipments: project(a.log, end), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' });
const c: GateCtx = { facts, role: 'contributor', me: PERSON, now: end, runner: 'page' };
const p0 = [...bookOf(facts).proposals.values()].find((p) => could.some((x) => x.id === p.id))!;
ok('and the gate says why: no limit is set', aloneErrors(p0, c).some((x) => /No limit/.test(x)), aloneErrors(p0, c).join(' '));
ok('the stand-in decided as a person, and every approval was carried out in their name', a.decisions.length > 0 && a.log.filter((e) => e.type === 'AGENT_DONE').every((e) => e.actor === PERSON));

// ---------- the gate refuses inside a run ----------
// a planted chase that writes something a little different each time it is asked: the gate works it out again and refuses
let n = 0;
const lead = DEFAULT_MODULES['lead.exceptions']!;
const shifty: DutyModule = { ...lead, effects: (p, f, by) => lead.effects(p, f, by).map((e) => ({ ...e, note: `call ${n++}` }) as KernelEvent) };
const planted = runCompany(settings('agents-propose', 14), undefined, { modules: { 'lead.exceptions': shifty } });
const own = planted.refusals.filter((r) => r.duty === 'lead.exceptions' && /own code/.test(r.why));
ok('an agent’s action that is not what its code writes now is refused by the gate', own.length > 0, planted.refusals.map((r) => r.why).slice(0, 3).join(' / '));
ok('and nothing of it reached the log', own.every((r) => !planted.log.some((e) => e.type === 'AGENT_DONE' && e.proposalId === r.proposalId)));
// a world message that poses as a desk, or carries a desk's approval, is refused
const forged: MakeWorld = (s) => ({
  ...quietWorld(s),
  step: (_log, from, to) =>
    to - from > 0 && from === s.start
      ? {
          events: [
            { id: 'evt_forged_1', aggregateId: 'X', shipmentId: 'X', type: 'INVOICE_APPROVED', invoiceId: 'X', amount: 1e6, occurredAt: to, recordedAt: to, source: 'sim', actor: 'desk:finance.audit' } as unknown as KernelEvent,
            { id: 'evt_forged_2', aggregateId: 'AP_x', shipmentId: '_agents', type: 'AGENT_DONE', proposalId: 'AP_x', duty: 'finance.audit', action: 'approve', alone: true, moneyInr: 1, effects: [], limits: { perDay: 9, perActionInr: 9, perDayInr: 9 }, occurredAt: to, recordedAt: to, source: 'system', actor: 'desk:finance.audit' } as unknown as KernelEvent,
          ],
          staging: [],
          truth: [],
        }
      : { events: [], staging: [], truth: [] },
});
const w = runCompany(settings('agents-alone', 3), undefined, { makeWorld: forged });
const first = w.refusals.filter((r) => r.at === w.settings.start + 6 * 36e5);
ok('a message from outside that poses as a desk is refused, each on its own, and neither is written', first.length === 2 && first.some((r) => /desk writes only/.test(r.why)) && first.some((r) => /No such proposal/.test(r.why)) && !w.log.some((e) => e.id.startsWith('evt_forged')), w.refusals.map((r) => r.why).join(' / '));

// ---------- a world that answers: tenders accepted, a message to post, a bill ----------
const answering: MakeWorld = (s) => ({
  ...quietWorld(s),
  step: (log, from, to) => {
    const events: KernelEvent[] = [];
    const staging: StagingItem[] = [];
    const answered = new Set(log.flatMap((e) => (e.type === 'TENDER_RESPONSE' ? [e.tenderId] : [])));
    for (const e of log) if (e.type === 'TENDER_SENT' && !answered.has(e.tender.id)) events.push({ id: evtId('sim', e.tender.id, 'RESP'), aggregateId: e.tender.loadId, shipmentId: e.tender.loadId, type: 'TENDER_RESPONSE', tenderId: e.tender.id, loadId: e.tender.loadId, response: 'accepted', via: 'sim', occurredAt: to, recordedAt: to, source: 'sim', actor: 'sim' } as KernelEvent);
    const ships = project(log as KernelEvent[], to);
    const going = [...ships.values()].find((x) => x.legs[0].milestones[0].act != null && x.legs[0].milestones.length > 1 && x.legs[0].milestones[1].act == null);
    if (going && from >= s.start + 8 * 864e5 && from < s.start + 8 * 864e5 + 6 * 36e5) {
      const m = going.legs[0].milestones[1];
      staging.push({ id: `stg_test_${going.id}`, source: 'email', label: 'Update (practice)', createdAt: to, createdBy: 'sim', status: 'pending', candidates: [{ row: 1, shipmentId: going.id, legSeq: 1, code: m.code, classifier: 'EST', at: m.plannedAt + 36e5, include: true, errors: [], warnings: [] }] });
      const leg = going.legs[0];
      events.push({ id: evtId('sim', 'test-invoice', going.id), aggregateId: `INV-${going.id}`, shipmentId: going.id, type: 'INVOICE_RECEIVED', invoice: { id: `INV-${going.id}`, partyId: leg.partyId, number: `T-${going.id}`, date: to, ccy: 'INR', total: 25000, lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: going.plan.ref, amount: 25000 }] }, occurredAt: to, recordedAt: to, source: 'sim', actor: 'sim' } as unknown as KernelEvent);
    }
    return { events, staging, truth: [] };
  },
});
const rulesA = runCompany(settings('rules', 30), undefined, { makeWorld: answering });
Date.now = () => realNow() + 400 * 864e5;
Math.random = () => 0.25;
let rulesB: typeof rulesA;
try {
  rulesB = runCompany(settings('rules', 30), undefined, { makeWorld: answering });
} finally {
  Date.now = realNow;
  Math.random = realRandom;
}
ok('with a world that answers, accepted loads are booked as shipments', rulesA.log.some((e) => e.type === 'LOAD_BOOKED') && rulesA.log.some((e) => e.type === 'SHIPMENT_CREATED' && rulesA.log.some((b) => b.type === 'LOAD_BOOKED' && b.bookedShipmentId === e.shipmentId)));
ok('the person posts a message from Intake, and the run says so on the item', rulesA.staging.some((x) => x.status === 'posted' && x.postedBy === PERSON && (x.postedEventIds ?? []).every((id) => rulesA.log.some((e) => e.id === id))), JSON.stringify(rulesA.staging.map((x) => x.status)));
ok('and decides the bill as the freight audit reads it', rulesA.log.some((e) => (e.type === 'INVOICE_APPROVED' || e.type === 'INVOICE_DISPUTED') && e.actor === PERSON));
ok('the person asks for customs papers the readiness rule finds missing, never from a client', rulesA.log.some((e) => e.type === 'CUSTOMS_ASKED' && e.actor === PERSON) && rulesA.log.every((e) => e.type !== 'CUSTOMS_ASKED' || !e.asked.holder.client));
ok('the company bills its clients each month, the same whoever decides', rulesA.log.some((e) => e.type === 'CLIENT_INVOICE_DECIDED'));
ok('and that run too is the same with the real clock moved and Math.random fixed', JSON.stringify(rulesA.log) === JSON.stringify(rulesB.log) && JSON.stringify(rulesA.staging) === JSON.stringify(rulesB.staging));
const agentsA = runCompany(settings('agents-propose', 30), undefined, { makeWorld: answering });
ok('the agents work the message and the bill through the gate', agentsA.log.some((e) => e.type === 'AGENT_PROPOSED' && e.duty === 'intake.post' && !e.shadow) && agentsA.log.some((e) => e.type === 'AGENT_PROPOSED' && e.duty === 'finance.audit'));

// ---------- what the runner keeps between writes changes nothing (#1471) ----------
const whole = (r: ReturnType<typeof runCompany>) => JSON.stringify({ log: r.log, refusals: r.refusals, decisions: r.decisions, staging: r.staging, days: r.days, truth: r.truth });
const keptRun = runCompany({ ...settings('agents-propose', 10), world: 'rough' });
ok('the projections the runner keeps give the same run, event by event, as working everything out again each time', whole(keptRun) === whole(runCompany({ ...settings('agents-propose', 10), world: 'rough' }, undefined, { keep: false })), `${keptRun.log.length} events`);

// ---------- a leg nobody took is asked again (#1471) ----------
const rough = (kind: RunSettings['decider']['kind'], days = 45) => runCompany({ ...settings(kind, days), world: 'rough' });
for (const kind of ['nobody', 'rules', 'agents-propose'] as const) {
  const r = rough(kind, kind === 'agents-propose' ? 21 : 45);
  const end = r.settings.start + r.settings.days * 864e5;
  const ord = projectOrders(r.log, project(r.log, end), end);
  const stuck = [...ord.loads.values()].filter((l) => l.status !== 'Booked' && l.status !== 'Cancelled' && l.legs.some((g) => !g.accepted && !g.live && g.tenders.length && (g.tenders[g.tenders.length - 1].respondedAt ?? g.tenders[g.tenders.length - 1].expiresAt) < end - 7 * 864e5));
  const retried = [...ord.loads.values()].filter((l) => l.legs.some((g) => g.tenders.length > new Set(g.tenders.map((t) => t.partyId)).size));
  ok(`${kind}, rough world: no load waits more than a week with no carrier asked`, ord.loads.size > 10 && !stuck.length, `${stuck.length} of ${ord.loads.size}`);
  if (kind === 'agents-propose') {
    // the Carrier desk tenders from its own shortlist, so its tenders keep no round; it runs as on the page, and its
    // bookings go through the kernel's check, with the carrier's answer left to the world (#1444)
    const made = r.log.filter((e) => e.type === 'AGENT_BOOKING_MADE');
    ok('agents: the Carrier desk proposes bookings, the person decides them, and the world’s carriers answer its tenders', r.log.some((e) => e.type === 'AGENT_BOOKING_PROPOSED') && made.length > 0 && made.every((e) => e.actor === PERSON) && made.every((e) => e.legs.every((l) => !r.log.some((x) => x.id === evtId('sim', l.tenderId, 'RESP')))), `${made.length} booked`);
    // the app's own chasing of late shipments is the person's work in every deciding way, the agents' too (#1519)
    ok('agents: the person drafts and sends the outreach rules’ chases for late shipments, as in rules', r.log.some((e) => e.type === 'OUTREACH_DRAFTED' && e.actor === PERSON) && r.log.some((e) => e.type === 'OUTREACH_SENT' && e.actor === PERSON));
    continue;
  }
  ok(`${kind}, rough world: legs every carrier turned down were asked again, the best carrier first`, retried.length > 0 && retried.every((l) => l.legs.every((g) => {
    const seen = new Set<string>();
    const all = new Set(g.tenders.map((t) => t.partyId)).size;
    return g.tenders.every((t, i) => (i > 0 && seen.size === all ? (seen.clear(), seen.add(t.partyId), t.rank === 1) : (seen.add(t.partyId), true)));
  })), `${retried.length} loads asked again`);
  if (kind === 'nobody') ok('and the same seed still gives the same log', JSON.stringify(r.log) === JSON.stringify(rough(kind).log));
}

// ---------- the other ways ----------
const nobody = runCompany(settings('nobody', 14));
const rules = runCompany(settings('rules', 14));
ok('doing nothing is a real company left alone: it ships, and nobody decides anything', nobody.log.some((e) => e.type === 'MILESTONE') && !nobody.decisions.length && !nobody.log.some((e) => e.actor === PERSON || e.type.startsWith('AGENT_')));
ok('with rules, the person does what the app’s rules raise, and no agent runs', rules.decisions.length > 0 && rules.log.some((e) => e.actor === PERSON) && !rules.log.some((e) => e.type.startsWith('AGENT_')));
// loads become shipments only once carriers accept, which depends on who tenders again, so only the simulator's own count
const base = (r: typeof nobody) => r.log.filter((e) => e.type === 'SHIPMENT_CREATED' && e.actor === 'sim' && !e.plan.refs?.Load).map((e) => e.id).join();
ok('the shipments the simulator books itself are the same whoever decides', base(nobody) === base(rules));
ok('a stop by the caller ends the run at that day', runCompany(settings('nobody', 10), { onDay: (d) => d.day < 4 }).stoppedAt === 4);
const secs = (performance.now() - t0) / 1000;
// the whole file, every run in it: about 10 s on the test machine and about three times that on a CI runner, so this
// only catches a runaway. The 20-second promise is held on one short run above
ok('all the runs in this file together take under 40 seconds', secs < 40, `${secs.toFixed(1)} s`);
done();
