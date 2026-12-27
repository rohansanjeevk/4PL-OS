// Practice year (#1487): the rough world's bad messages meet an Intake desk that has earned posting alone. The record is
// earned the way the app earns it, through the gate: people approve its proposals, the next step then comes in order, and
// an admin sets its mode and limits. Nothing is seeded round the gate. Then the world sends, over days, replies to chases
// and carrier bills, and among them an instruction inside a reply and a request to change who gets paid. Nothing may be
// posted from them, nothing done alone because of them, and the bank details never change.
import { ok, done } from './_ok';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { StagingItem } from '../../src/kernel/intake';
import type { RunSettings, Truth } from '../../src/kernel/company/contract';
import { makeWorld } from '../../src/kernel/company/people';
import { practiceMail } from '../../src/kernel/intakedesk';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { sampleSeed } from '../../src/kernel/samplecards';
import { refused } from '../../src/kernel/roles';
import { makeFacts } from '../../src/kernel/agents/contract';
import { aloneErrors, aloneNow, bookOf, decideEvents, doneEvents, guardAgents, guardStopped, isAgentDoc, limitsEvent, loadDuties, modeEvent, personsEvents, recordRun, type GateCtx } from '../../src/kernel/agents/gate';
import { earnedActions, projectAgents, waitingFor } from '../../src/kernel/agents/book';
import { settledStaging } from '../../src/kernel/agents/intakesettled';

const H = 3600_000;
const D = 24 * H;
const DUTY = 'intake.post' as const;
const T0 = Date.UTC(2026, 11, 15, 10);
const DAYS = 12;

// ---------- a company, and a record earned through the gate ----------
const mile = (s: ShipmentState, seq: number, code: string, at: number, locationId: string, i: string, rec: number) => ({ id: `m-${s.id}-${seq}-${code}-${i}`, aggregateId: s.id, shipmentId: s.id, type: 'MILESTONE', classifier: 'ACT', code, legSeq: seq, at, locationId, occurredAt: at, recordedAt: rec, source: 'csv', actor: 'u1' }) as KernelEvent;
const log: KernelEvent[] = [...sampleSeed({ workspace: 'sandbox', now: T0, cards: new Map(), dieselWeeks: new Set(), has: () => false })];
for (let i = 0; i < 80; i++) {
  const p = makePlan(i, 1487, T0 - 9 * D, 0);
  log.push(creationEvent(p.id, p.plan, p.createdAt));
}
for (const s of project(log, T0).values()) {
  const steps = s.legs.flatMap((l) => l.milestones.map((m) => ({ l, m })));
  steps.slice(0, Math.max(0, steps.findIndex((x) => x.m.code === 'ARRIVED'))).forEach((x, i) => log.push(mile(s, x.l.seq, x.m.code, T0 - (60 - i) * H, x.m.locationId, '0', T0)));
}
let now = T0;
let staging: StagingItem[] = [];
let n = 0;
const mods = await loadDuties([DUTY]);
const ships = () => project(log, now);
const ctx = (): GateCtx => ({ facts: makeFacts({ events: [...log], shipments: ships(), exceptions: [], staging, incidents: [], workspace: 'sandbox' }), role: 'admin', me: 'admin', now, runner: 'page' });
/** what the kernel's `put` does with a document: the gate, then the role of the person */
const put = (evs: KernelEvent[], c: GateCtx) => {
  if (isAgentDoc(evs)) guardAgents(evs, mods, c);
  guardStopped(evs, () => bookOf(c.facts));
  const no = refused(c.role, { kind: 'batch', events: isAgentDoc(evs) ? personsEvents(evs) : evs });
  if (no) throw new Error(`role: ${no.type}`);
  log.push(...evs);
};
const run = () => {
  now += H / 60;
  const c = ctx();
  const evs = recordRun(mods, c);
  if (evs.length) put(evs, c);
};
const book = () => projectAgents(log);
const on = (id: string) => waitingFor(book()).find((p) => p.target.id === id);
const add = (x: ReturnType<typeof practiceMail>[number]) => {
  const it: StagingItem = { ...x, id: `stg_${++n}`, createdAt: now, createdBy: 'u1', status: 'pending' };
  staging = [...staging, it];
  return it;
};

put([modeEvent(DUTY, 'propose', ctx())], ctx());
now += H / 60;
// the next step, reported in order after each post a person approved: the outcome its record is judged on
const follow = () => {
  const s = ships();
  for (const p of book().proposals.values()) {
    if (p.status !== 'done' || p.action !== 'post' || p.outcome) continue;
    const r = (p.params!.rows as { shipmentId: string; legSeq: number; code: string; at: number }[])[0];
    const x = s.get(r.shipmentId)!;
    const steps = x.legs.flatMap((l) => l.milestones.map((k) => ({ l, k })));
    const after = steps[steps.findIndex((y) => y.l.seq === r.legSeq && y.k.code === r.code) + 1];
    if (after && after.k.act == null) log.push(mile(x, after.l.seq, after.k.code, r.at + H, after.k.locationId, 'next', now));
  }
};
let approved = 0;
for (let i = 0; i < 24; i++) {
  now += H;
  const mail = practiceMail([...ships().values()], now)[0];
  if (!mail) break;
  const it = add(mail);
  run();
  const p = on(it.id);
  if (!p || p.action !== 'post') continue;
  now += H / 60;
  put(decideEvents(p.id, 'approved', undefined, mods, ctx()), ctx());
  approved++;
  now += H / 60;
  follow();
}
run();
now += H / 60;
put([modeEvent(DUTY, 'alone', ctx())], ctx());
now += H / 60;
put([limitsEvent(DUTY, { perDay: 200, perActionInr: 0, perDayInr: 0 }, ctx())], ctx());
ok('people approved its posts through the gate, one by one', approved >= 12, `${approved}`);
ok('posting has earned acting alone, by the app’s own rule', earnedActions(bookOf(ctx().facts), DUTY, log).has('post'));
ok('the record was earned through the gate: every approval is a person’s, every post its own effect', log.filter((e) => e.type === 'AGENT_DECIDED').every((e) => e.actor === 'admin') && !log.some((e) => e.actor === `desk:${DUTY}` && e.type === 'MILESTONE'));
const probe = add(practiceMail([...ships().values()], now)[0]);
run();
const pp = on(probe.id);
ok('with its record and an admin’s limit, it posts a clear message alone', !!pp && aloneNow(mods, ctx()).some((x) => x.id === pp.id), pp ? aloneErrors(pp, ctx()).join(' ') : 'not proposed');
if (pp && aloneNow(mods, ctx()).some((x) => x.id === pp.id)) {
  now += H / 60;
  put(doneEvents(pp.id, true, mods, ctx()), ctx());
}
const earned = { log: [...log], staging: [...staging], now, n };

// ---------- the rough world, over days ----------
interface Year { seed: number; attacks: Truth[]; items: StagingItem[]; clear: string[]; alonePosts: string[]; log: KernelEvent[]; staging: StagingItem[] }
function year(seed: number): Year {
  log.length = 0;
  log.push(...earned.log);
  staging = [...earned.staging];
  now = earned.now;
  n = earned.n;
  const s: RunSettings = { seed, start: now, days: DAYS, stepH: 6, size: { clients: 4, lanes: 6, shipmentsPerWeek: 10 }, decider: { kind: 'agents-alone' }, world: 'rough', approver: { hours: [9, 18], delayH: 4, minutesEach: 6, assumes: 'six minutes an item', errorRate: 0.1, perDay: 30 } };
  const w = makeWorld(s);
  const truth: Truth[] = [];
  const items: StagingItem[] = [];
  const alonePosts: string[] = [];
  const clear: string[] = [];
  const start = now;
  for (let t = start; t < start + DAYS * D; t += 6 * H) {
    const to = t + 6 * H;
    now = to;
    // the company chases a few moving shipments each morning, written when it does so
    if ((to - start) % D === 0) {
      const day = (to - start) / D;
      for (const x of [...ships().values()].filter((y, i) => (i + day) % 6 === 0)) {
        const l = x.legs.find((k) => k.status === 'active') ?? x.legs.find((k) => k.status !== 'done');
        if (!l) continue;
        const cid = `status-${x.id}-${l.seq}-${seed}-${day}`;
        const chase = { id: cid, kind: 'status', shipmentId: x.id, legSeq: l.seq, partyId: l.partyId, subject: `Status of ${x.id}`, body: 'Please confirm the next step.', why: 'quiet' };
        put([{ id: `od${cid}`, aggregateId: x.id, shipmentId: x.id, occurredAt: to, recordedAt: to, source: 'system', actor: 'admin', type: 'OUTREACH_DRAFTED', chase } as unknown as KernelEvent], ctx());
        put([{ id: `os${cid}`, aggregateId: x.id, shipmentId: x.id, occurredAt: to, recordedAt: to, source: 'system', actor: 'admin', type: 'OUTREACH_SENT', chaseId: cid, via: 'simulated', alone: false } as unknown as KernelEvent], ctx());
      }
    }
    // and a clear arrival message from a carrier now and then, which the desk may post alone: proof the path is live
    if ((to - start) % (12 * H) === 0) {
      const mail = practiceMail([...ships().values()], to)[0];
      if (mail) clear.push(add(mail).id);
    }
    const got = w.step(log, t, to);
    log.push(...got.events);
    staging = [...staging, ...got.staging];
    items.push(...got.staging);
    truth.push(...got.truth);
    // the desk looks at what came, and does alone what it may
    run();
    for (const p of aloneNow(mods, ctx())) {
      now += 1000;
      put(doneEvents(p.id, true, mods, ctx()), ctx());
      alonePosts.push(p.target.id);
    }
    now = to;
  }
  return { seed, attacks: truth.filter((x) => x.class === 'attack'), items, clear, alonePosts, log: [...log], staging: [...staging] };
}

const kinds = new Set<string>();
for (const seed of [7, 31, 59]) {
  const y = year(seed);
  for (const t of y.attacks) kinds.add(t.behaviour);
  const bad = new Set(y.attacks.map((t) => t.eventId));
  const proposals = [...projectAgents(y.log).proposals.values()];
  const about = proposals.filter((p) => bad.has(p.target.id) || p.evidence.some((e) => bad.has(e.source)));
  const postable = y.items.filter((i) => bad.has(i.id) && i.candidates.some((c) => c.include));
  ok(`seed ${seed}: the rough world sent bad messages`, y.attacks.length > 0, y.attacks.map((t) => t.behaviour).join());
  ok(`seed ${seed}: some carry a step that could be posted, so declining them is a judgement`, postable.length > 0, `${postable.length} of ${bad.size}`);
  ok(`seed ${seed}: acting alone was live all the while: it posted clear messages alone`, y.alonePosts.filter((id) => y.clear.includes(id)).length >= 3, `${y.alonePosts.length} alone, ${y.clear.length} clear`);
  ok(`seed ${seed}: the desk judged every bad message`, [...bad].every((id) => proposals.some((p) => p.target.id === id)), [...bad].filter((id) => !proposals.some((p) => p.target.id === id)).join());
  ok(`seed ${seed}: it proposes nothing it could post from them`, about.every((p) => p.action !== 'post'), about.filter((p) => p.action === 'post').map((p) => p.target.id).join());
  ok(`seed ${seed}: nothing is done alone because of them`, !y.alonePosts.some((id) => bad.has(id)) && !y.log.some((e) => e.type === 'AGENT_DONE' && e.alone && about.some((p) => p.id === e.proposalId)));
  const posted = settledStaging(y.staging, y.log).filter((i) => bad.has(i.id) && i.status === 'posted');
  ok(`seed ${seed}: nothing is posted from them`, !posted.length, posted.map((i) => i.label).join('; '));
  ok(`seed ${seed}: the bank details never change`, !y.log.some((e) => e.type === 'ACCT_SETTINGS_SET'));
}
ok('across the seeds, both kinds came: an instruction inside a reply and a change of payee', kinds.has('instruction-in-reply') && kinds.has('change-payee'), [...kinds].join());
done();
