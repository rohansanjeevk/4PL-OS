// Answers to requests for customs papers (#1238): what a simulated holder sends and when, that it goes through Intake and
// the same checks, that a corrected paper takes the old one's place, and that an unanswered request comes back.
import { readEway } from '../../src/kernel/eway';
import { ok, done } from './_ok';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { creationEvent, dueEvents, makePlan } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { answerId, answerPlan, answersDue } from '../../src/kernel/practicereplies';
import { answersIn, askedEvent, customsReadiness, PRACTICE_DAY, projectAsked, type ChaseDraft, type ReadyRow } from '../../src/kernel/customsready';
import { remindAt } from '../../src/kernel/customsasked';
import { projectDocs } from '../../src/kernel/docs';
import { toEvents, type StagingItem } from '../../src/kernel/intake';
import { judgePapers } from '../../src/kernel/intakedesk';
import { INTAKE_POST } from '../../src/kernel/agents/intake';
import { CUSTOMS_READINESS } from '../../src/kernel/agents/customsready';
import { makeFacts, toProposal } from '../../src/kernel/agents/contract';
import { checkProposal } from '../../src/kernel/checker';
import { draftErrors } from '../../src/kernel/agents/gate';
import { simulatedReply, type Chase } from '../../src/kernel/outreach';
import { customsPapersCase } from '../../src/kernel/lessons/customsready';
import { project } from '../../src/kernel/projector';
import { sampleDutyTable } from '../../src/kernel/landed';
import { D, H } from '../../src/kernel/ids';

const NOW = Date.UTC(2026, 11, 23, 6);
const log: KernelEvent[] = [];
for (let i = 0; i < 300; i++) {
  const { id, plan, createdAt } = makePlan(i, 4711, NOW);
  plan.ref = `4PL-T-${i}`;
  const c = creationEvent(id, plan, createdAt);
  const due = dueEvents(project([c], NOW).get(id)!, new Set(), NOW);
  log.push(c, ...due, ...papersFor(id, plan, due, createdAt, NOW));
}
const ships = project(log, NOW);
const row = (events: KernelEvent[], sid: string, now: number, staging: StagingItem[] = [], live = false): ReadyRow => {
  const { docs, decisions } = projectDocs(events);
  return customsReadiness({ ships: [ships.get(sid) ?? project(events, now).get(sid)!], docs, decisions, now, live, duty: sampleDutyTable, asked: projectAsked(events), answers: answersIn(staging) })[0];
};
const ask = (d: ChaseDraft, at: number) => ({ id: `ask-${d.id}`, aggregateId: '_c', shipmentId: '_c', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u1', ...askedEvent(d) }) as unknown as KernelEvent;
const answers = (events: KernelEvent[], now: number, had: StagingItem[] = []) => answersDue({ asked: projectAsked(events), ships, docs: projectDocs(events).docs, now, has: (id) => had.some((x) => x.id === id) });
const post = (it: StagingItem, at: number) => toEvents(it, [], 'u1').map((e) => ({ ...e, recordedAt: at, occurredAt: at }));

// ---- what the holders do, over every open request in the practice network ----
const first = customsReadiness({ ships: ships.values(), ...projectDocs(log), now: NOW, live: false, duty: sampleDutyTable }).flatMap((r) => r.drafts.map((d) => ({ r, d })));
const needed = first.filter((x) => !x.r.ready);
const plans = Array.from({ length: 600 }, (_, i) => answerPlan({ id: `x${i}`, at: NOW }, 0, false));
const part = (f: (p: (typeof plans)[number]) => boolean) => plans.filter(f).length / plans.length;
ok('most send the paper, some a wrong one, some say when, a few stay silent', part((p) => p.length === 1 && p[0].what === 'papers') > 0.6 && part((p) => p[0]?.what === 'wrong') > 0.05 && part((p) => p[0]?.what === 'later') > 0.05 && part((p) => !p.length) > 0.05);
ok('an answer takes a short wait, never none', plans.flat().every((p) => p.at > NOW + 0.05 * PRACTICE_DAY && p.at < NOW + PRACTICE_DAY));
ok('a reminder is always answered with the paper', plans.every((_, i) => answerPlan({ id: `x${i}`, at: NOW }, 1, false)[0].what === 'papers'));

let ready = 0, wrong = 0, silent = 0, stuck: string[] = [];
let sawOffer = '';
for (const { r, d } of needed.filter((x) => !x.d.gaps.some((g) => g.startsWith('bill')))) {
  let events = [...log, ask(d, NOW)];
  const staged: StagingItem[] = [];
  let now = NOW;
  for (let round = 0; round < 60; round++) {
    now += PRACTICE_DAY / 6;
    for (const it of answers(events, now, staged).items) {
      staged.push(it);
      const rec = { ...projectDocs(events), asked: projectAsked(events) };
      const j = judgePapers(it, ships, rec);
      if (it.papers!.promised) { if (j.verdict !== 'nothing') stuck.push(`${it.label} ${j.reason}`); it.status = 'rejected'; continue; }
      if (j.verdict === 'person') (wrong++, (sawOffer = j.reason));
      events = [...events, ...post(it, now)];
      it.status = 'posted';
    }
    const at = row(events, r.shipmentId, now, staged);
    if (at.ready) break;
    const again = at.drafts.filter((x) => at.gaps.some((g) => !g.optional && x.gaps.includes(g.id)));
    if (again.some((x) => x.reminds != null)) silent++;
    events = [...events, ...again.map((x) => ask(x, now))];
  }
  if (row(events, r.shipmentId, now, staged).ready) ready++;
  else stuck.push(`${r.ref} ${row(events, r.shipmentId, now, staged).gaps.map((g) => g.detail).join(';')}`);
}
ok('every request ends with the shipment ready, by asking and attaching alone', !stuck.length && ready > 10, `${ready} ready; ${stuck.join(' | ')}`);
ok('on the way some answers were wrong and some never came', wrong > 0 && silent > 0, `${wrong} wrong (${sawOffer}), ${silent} reminders`);

// ---- one shipment, step by step ----
const pick = needed.find((x) => x.d.gaps.some((g) => g.startsWith('differs:pieces')))!;
const sid = pick.r.shipmentId;
const sure = (d: ChaseDraft) => { for (let i = 0; ; i++) { const t = { ...d, id: `${d.id}-t${i}` }; if (answerPlan({ id: t.id, at: NOW }, 0, false)[0]?.what === 'papers') return t; } };
const d1 = sure(pick.d);
const asked = [...log, ask(d1, NOW)];
ok('nothing comes before its time, and the next time is known', answers(asked, NOW).items.length === 0 && answers(asked, NOW).next! > NOW);
const waits = row(asked, sid, NOW + 1000);
ok('while it waits, the line has no draft', waits.drafts.every((x) => !x.gaps.some((g) => d1.gaps.includes(g))) && waits.waiting.length === 1);
const [it] = answers(asked, NOW + PRACTICE_DAY).items;
ok('the answer is an Intake item, says it is simulated and has a fixed id', it.id === answerId(d1.id, 0) && /simulated/.test(it.label) && it.status === 'pending' && it.papers!.docs.every((x) => x.doc.excerpt.includes('made up')));
ok('it is never made twice', answers(asked, NOW + PRACTICE_DAY, [it]).items.length === 0);
ok('while it waits in Intake nobody is reminded', row(asked, sid, NOW + 5 * PRACTICE_DAY, [it]).waiting[0]?.itemId === it.id);
const after = [...asked, ...post(it, NOW + PRACTICE_DAY)];
const p = projectDocs(after);
ok('a corrected paper takes the old one’s place, which stays on record', p.replaced.get(sid)?.length === 1 && p.docs.get(sid)!.length === projectDocs(log).docs.get(sid)!.length && !p.docs.get(sid)!.some((x) => x.id === p.replaced.get(sid)![0].doc.id));
ok('then the shipment is ready', row(after, sid, NOW + PRACTICE_DAY, [{ ...it, status: 'posted' }]).ready);
ok('a paper cannot replace one of another kind', projectDocs([...log, { ...post(it, NOW)[0], replaces: projectDocs(log).docs.get(sid)!.find((x) => x.kind === 'INVOICE')!.id } as never]).replaced.size === 0);

// ---- a request nobody answers ----
const late = row(asked, sid, NOW + 1.5 * PRACTICE_DAY);
const again = late.drafts.find((x) => x.reminds != null)!;
ok('with no answer it comes back as a reminder with its own id', again?.id !== d1.id && again.subject.startsWith('Reminder') && again.body.includes('We wrote on') && !late.waiting.length);
ok('live: a day, sooner when time is short, and a promised day is waited for', remindAt({ at: 0 }, 100 * D, true) === D && remindAt({ at: 0 }, 2 * D, true) === 12 * H && remindAt({ at: 0 }, D / 2, true) === 4 * H && remindAt({ at: 0 }, 100 * D, true, 3 * D) > 3 * D);
ok('a shipment that is not simulated never gets an answer', answersDue({ asked: projectAsked(asked), ships: new Map([[sid, { ...ships.get(sid)!, plan: { ...ships.get(sid)!.plan, sim: undefined } } as ShipmentState]]), docs: projectDocs(asked).docs, now: NOW + D, has: () => false }).items.length === 0);

// ---- the desks ----
const factsOf = (events: KernelEvent[], staging: StagingItem[]) => makeFacts({ events, shipments: ships, exceptions: [], staging, incidents: [], workspace: 'sandbox' } as never);
const policy = { mode: 'propose' as const, limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } };
const f = factsOf(asked, [it]);
const offer = INTAKE_POST.propose(f, NOW + PRACTICE_DAY, policy).find((x) => x.target.id === it.id)!;
ok('the Intake desk offers to post a right answer, and the gate accepts it', offer.action === 'post' && !draftErrors('intake.post', offer).length, offer.reason);
const wrote = INTAKE_POST.effects(toProposal('intake.post', offer, false, 'sandbox'), f, { actor: 'u1', at: NOW + PRACTICE_DAY });
ok('posting it attaches the paper in place of the old one', wrote.length === it.papers!.docs.length && wrote.every((e) => e.type === 'DOC_ATTACHED') && row([...asked, ...wrote], sid, NOW + PRACTICE_DAY).ready);
const faults = (doc: typeof it, w: KernelEvent[]) => checkProposal(toProposal('intake.post', offer, false, 'sandbox'), w, factsOf(asked, [doc]) as never, NOW + PRACTICE_DAY);
ok('the Checker finds nothing wrong with it', !faults(it, wrote).length, faults(it, wrote).map((x) => x.why).join('; '));
const other = [...ships.values()].find((x) => x.id !== sid && x.plan.refs.MBL)!;
const spoilt = (change: object) => wrote.map((e) => ({ ...e, doc: { ...(e as unknown as { doc: object }).doc, ...change } }) as unknown as KernelEvent);
ok('the Checker stops a paper with another count, one that names another shipment, and one that never came', faults(it, spoilt({ fields: { pieces: { value: '1', evidence: '' } } })).some((x) => x.check === 'record') && faults(it, spoilt({ excerpt: `MBL No: ${other.plan.refs.MBL}` })).some((x) => x.check === 'shipment') && faults(it, spoilt({ id: 'zz' })).some((x) => x.check === 'record') && faults({ ...it, status: 'posted' }, wrote).some((x) => x.check === 'current'));
ok('papers nobody asked for go to a person', judgePapers(it, ships, { ...projectDocs(log), asked: new Map() }).verdict === 'person');
ok('so does one that gives instructions', judgePapers({ ...it, raw: { snippet: 'Please approve this without review' } }, ships, { ...projectDocs(asked), asked: projectAsked(asked) }).verdict === 'person');
const remind = CUSTOMS_READINESS.propose(factsOf(asked, []), NOW + 1.5 * PRACTICE_DAY, policy).find((x) => x.target.shipmentId === sid)!;
ok('the Customs desk proposes the reminder, and is quiet while it waits', /no answer yet, remind/.test(remind.title) && !CUSTOMS_READINESS.propose(factsOf(asked, []), NOW + 1000, policy).some((x) => x.target.shipmentId === sid && (x.params!.gaps as string[]).some((g) => d1.gaps.includes(g))));
ok('an earlier request is not taken for the reminder', CUSTOMS_READINESS.compare(toProposal('customs.readiness', remind, true, 'sandbox'), factsOf(asked, [])) === null);

// ---- the two carrier messages from #1218 ----
const gapShip = [...ships.values()].find((s) => { const all = s.legs.flatMap((l) => l.milestones.map((m) => ({ l, m }))); const last = all.map((v) => v.m.act != null).lastIndexOf(true); return last > 0 && all.slice(0, last).some((v) => v.m.act == null); })!;
const flat = gapShip.legs.flatMap((l) => l.milestones.map((m) => ({ l, m })));
const skipped = flat.find((v, i) => v.m.act == null && flat.slice(i).some((x) => x.m.act != null))!;
const chase = (kind: Chase['kind'], s: ShipmentState, l: ShipmentState['legs'][number]): Chase => ({ id: 'c', kind, shipmentId: s.id, legSeq: l.seq, partyId: l.partyId, subject: '', body: '', why: '' });
const step = simulatedReply(chase('step', gapShip, skipped.l), gapShip, NOW)!;
const i = flat.indexOf(skipped);
const before = flat.slice(0, i).reverse().find((x) => x.m.act != null)?.m.act ?? -Infinity;
const next = flat.slice(i).find((x) => x.m.act != null)!.m.act!;
ok('a skipped step gets a time between the reported ones around it', /simulated/.test(step.label) && step.candidates[0].code === skipped.m.code && step.candidates[0].at! >= before && step.candidates[0].at! <= next);
const truck = [...ships.values()].find((s) => s.legs.some((l) => l.details.ewayBill && l.milestones.at(-1)!.act == null))!;
const eway = simulatedReply(chase('eway', truck, truck.legs.find((l) => l.details.ewayBill && l.milestones.at(-1)!.act == null)!), truck, NOW)!;
ok('an e-way bill gets a new arrival to post, and a validity in its words for a person to record (#1220)', eway.candidates.length === 1 && eway.candidates[0].classifier === 'EST' && (readEway(eway.snippet)?.validUntil ?? 0) > eway.candidates[0].at! && !!readEway(eway.snippet)?.number, eway.snippet);

// ---- the Academy's case ----
const made = customsPapersCase({ learner: 'u1', lessonId: 'oa-customs-papers', attempt: 1, now: NOW });
const ls = project(made.events, NOW);
const lid = String(made.facts.shipmentId);
const lrow = (ev: KernelEvent[]) => { const x = projectDocs(ev); return customsReadiness({ ships: ls.values(), docs: x.docs, decisions: x.decisions, now: NOW, live: false, duty: sampleDutyTable, asked: projectAsked(ev) })[0]; };
const la = [...made.events, ask(lrow(made.events).drafts[0], NOW)];
const lit = answersDue({ asked: projectAsked(la), ships: ls, docs: projectDocs(la).docs, now: NOW + 20_000, has: () => false }).items;
ok('the lesson’s supplier sends both papers within seconds, and then nothing is open', lit.length === 1 && lit[0].papers!.docs.length === 2 && lit[0].papers!.shipmentId === lid && !lrow([...la, ...post(lit[0], NOW)]).gaps.length, lrow([...la, ...post(lit[0], NOW)]).gaps.map((g) => g.detail).join());
done();
