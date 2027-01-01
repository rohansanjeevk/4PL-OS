// Learning from experienced users (#547): cases mined from the event log with their actions and outcomes, the
// thresholds for experienced colleagues and drafts, the opt-out honoured, drafts never published without the
// reviewer's event, and practice handling in the sandbox giving drafts for several rules.
import { ok, done } from './_ok';
import { checkReword, creditLine, DRAFT_MIN_CASES, EXPERT_MIN_RESOLVED, knowHow, knowHowLessons, mineCases, optedOut, personStats, projectReviews, publishEvent, stepErrors } from '../../src/kernel/knowhow';
import { practiceHandling } from '../../src/kernel/knowhowpractice';
import { sharingAllowed } from '../../src/kernel/datasharing';
import { practiceHistory } from '../../src/kernel/precedent';
import { deriveExceptions } from '../../src/kernel/rules';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const now = Date.UTC(2026, 11, 15, 10);
let n = 0;
const ev = (type: string, actor: string, at: number, body: Record<string, unknown>, shipmentId = 'S1') =>
  ({ id: `e${n++}`, aggregateId: String(body.exceptionId ?? shipmentId), shipmentId, occurredAt: at, recordedAt: at, source: 'manual', actor, type, ...body }) as unknown as KernelEvent;

// ---------- one case, read in detail ----------
{
  const x = 'exc:S1:ETA_DRIFT:0';
  const t = now - 100 * H;
  const evs = [
    ev('EXC_ACK', 'u1', t, { exceptionId: x }),
    ev('PLAYBOOK_STEP', 'u1', t + 1 * H, { exceptionId: x, step: 0, done: true }),
    ev('MITIGATION', 'u1', t + 2 * H, { kind: 'EXPRESS_ROAD', legSeq: 1, costInr: 12000, planId: 'p' }),
    ev('AI_DRAFT', 'u1', t + 3 * H, { exceptionId: x, kind: 'escalation', subject: 's', to: [], promptVersion: 'v' }),
    ev('EXC_COMMENT', 'u1', t + 4 * H, { exceptionId: x, text: 'agreed' }),
    ev('EXC_RESOLVE', 'u1', t + 5 * H, { exceptionId: x, reason: 'CARRIER_CONFIRMED_NEW_ETA' }),
    ev('EXC_RESOLVE', 'u2', t + 20 * H, { exceptionId: x, reason: 'CARRIER_CONFIRMED_NEW_ETA' }),
  ];
  const [c] = mineCases({ events: evs, practice: false });
  ok('a resolved exception is a case with its rule and handler', !!c && c.topic === 'ETA_DRIFT' && c.handler === 'u1');
  ok('actions are kept in order with who took them', c.actions.map((a) => a.token).join(',') === 'ack,step:0,lever:EXPRESS_ROAD,escalate,note,resolve:CARRIER_CONFIRMED_NEW_ETA,resolve:CARRIER_CONFIRMED_NEW_ETA' && c.actions.every((a) => a.by === 'u1' || a.after));
  ok('a second resolution means reopened, and not a good outcome', c.reopened && !c.good);
  ok('escalation is seen', c.escalated);
  ok('recovery moves while open are the cost', c.costInr === 12000);
  ok('time to resolve runs to the last resolution', Math.abs((c.hours ?? 0) - 20) < 1e-9);
  ok('the step key leaves out acknowledging and resolving', c.key === 'step:0>lever:EXPRESS_ROAD>escalate>note');
  const unresolved = mineCases({ events: [ev('EXC_ACK', 'u1', t, { exceptionId: 'exc:S2:ETA_DRIFT:0' }, 'S2')], practice: false });
  ok('an exception nobody resolved is not a case', unresolved.length === 0);
  const claim = mineCases({
    events: [
      ev('CLAIM_OPENED', 'u3', t, { claim: { id: 'CL1', shipmentId: 'S1' } }),
      ev('CLAIM_NOTICE_SENT', 'u3', t + H, { claimId: 'CL1' }),
      ev('CLAIM_FILED', 'u3', t + 2 * H, { claimId: 'CL1', amount: 100 }),
      ev('CLAIM_SETTLED', 'u3', t + 30 * H, { claimId: 'CL1', recovered: 80, ccy: 'INR' }),
      ev('INVOICE_DISPUTED', 'u3', t, { invoiceId: 'I1', lines: [0], amount: 10, note: 'x' }),
      ev('DISPUTE_SETTLED', 'u3', t + 9 * H, { invoiceId: 'I1', credit: 0 }),
    ],
    practice: false,
  });
  const cl = claim.find((c) => c.kind === 'claim')!;
  const dp = claim.find((c) => c.kind === 'dispute')!;
  ok('claims are cases: steps, recovery and a good outcome', cl && cl.key === 'notice_carrier>file' && cl.recovered === 80 && cl.good);
  ok('a dispute settled with no credit is not a good outcome', dp && dp.resolved && !dp.good);
}

// ---------- thresholds ----------
function casesFor(who: string, rule: string, k: number, good: number, steps: number[], start: number) {
  const out: KernelEvent[] = [];
  for (let i = 0; i < k; i++) {
    const sid = `S${who}${rule}${start + i}`;
    const x = `exc:${sid}:${rule}:0`;
    const t = now - (200 - i) * H;
    out.push(ev('EXC_ACK', who, t, { exceptionId: x }, sid));
    steps.forEach((s, j) => out.push(ev('PLAYBOOK_STEP', who, t + (j + 1) * 0.5 * H, { exceptionId: x, step: s, done: true }, sid)));
    out.push(ev('EXC_RESOLVE', who, t + 4 * H, { exceptionId: x, reason: 'DATA_CORRECTED' }, sid));
    if (i >= good) out.push(ev('EXC_RESOLVE', who, t + 9 * H, { exceptionId: x, reason: 'DATA_CORRECTED' }, sid));
  }
  return out;
}
{
  const nine = mineCases({ events: casesFor('a', 'SILENT_LEG', EXPERT_MIN_RESOLVED - 1, 99, [0], 0), practice: false });
  ok('below the minimum of resolved cases nobody is experienced', !personStats('a', nine, new Set()).experienced);
  const ten = mineCases({ events: casesFor('a', 'SILENT_LEG', EXPERT_MIN_RESOLVED, 99, [0], 0), practice: false });
  const p10 = personStats('a', ten, new Set());
  ok('enough resolved cases, all good, is experienced', p10.experienced && p10.good.k === EXPERT_MIN_RESOLVED && p10.good.lo > 0.7);
  const mixed = mineCases({ events: casesFor('b', 'SILENT_LEG', 20, 12, [0], 0), practice: false });
  const pm = personStats('b', mixed, new Set());
  ok('many cases but too many reopened is not experienced, and the share carries its range', !pm.experienced && pm.good.k === 12 && pm.good.n === 20 && pm.good.lo < 0.6 && pm.good.hi > 0.6);

  // a draft needs DRAFT_MIN_CASES good expert cases with the same steps
  const base = [...casesFor('e', 'SILENT_LEG', 8, 99, [0, 2], 0), ...casesFor('e', 'MILESTONE_OVERDUE', 12, 99, [0], 100), ...casesFor('r', 'SILENT_LEG', 10, 4, [1], 200)];
  const few = knowHow({ events: [...base, ...casesFor('e', 'SILENT_LEG', DRAFT_MIN_CASES - 1, 99, [1, 2], 300)], practice: false });
  const sl = few.topics.find((t) => t.topic === 'SILENT_LEG')!;
  ok('the commonest expert sequence becomes the draft', sl.draft?.key === 'step:0>step:2' && sl.draft.cases.length === 8);
  ok('experienced and everyone else are compared with case counts', sl.experts.n === 12 && sl.rest.n === 10 && sl.experts.good.n === 12);
  const four = knowHow({ events: casesFor('e', 'SILENT_LEG', EXPERT_MIN_RESOLVED, 99, [], 0).concat(casesFor('e', 'SILENT_LEG', DRAFT_MIN_CASES - 1, 99, [1], 50)), practice: false });
  ok('under the minimum of shared good cases there is no draft, and it says why', !four.topics[0].draft && /Fewer than/.test(four.topics[0].none ?? ''));
  const draft = sl.draft!;
  ok('draft steps come from the built-in playbook and close with the commonest resolution', draft.steps.length === 3 && draft.steps[0].text.startsWith('Call the driver') && /Data corrected/.test(draft.steps[2].text) && draft.steps[0].medianH != null);

  // ---------- the opt-out ----------
  const optOut = ev('KNOWHOW_OPT_OUT', 'e', now - 2 * H, { optOut: true }, '_knowhow');
  const out1 = knowHow({ events: [...base, optOut], practice: false });
  ok('an opted-out person is not experienced and no draft rests on their cases', !out1.people.find((p) => p.id === 'e')!.experienced && out1.drafts.every((d) => !d.people.includes('e')) && out1.optedOut.has('e'));
  ok('their cases are left out of comparisons', out1.topics.every((t) => t.experts.n + t.rest.n === out1.cases.filter((c) => c.topic === t.topic && c.handler !== 'e').length));
  ok('they still see their own cases', personStats('e', out1.cases, out1.optedOut).resolved === 20);
  const back = knowHow({ events: [...base, optOut, ev('KNOWHOW_OPT_OUT', 'e', now - H, { optOut: false }, '_knowhow')], practice: false });
  ok('opting back in uses them again (the latest choice wins)', back.drafts.some((d) => d.people.includes('e')));
  ok('only the writer can opt themselves out', optedOut([ev('KNOWHOW_OPT_OUT', 'admin', now, { optOut: true, user: 'e' }, '_knowhow')]).has('admin') && !optedOut([ev('KNOWHOW_OPT_OUT', 'admin', now, { optOut: true }, '_knowhow')]).has('e'));

  // ---------- drafts are never published without the event ----------
  const none = projectReviews([...base]);
  ok('with drafts but no publishing event, nothing is published', few.drafts.length > 0 && none.published.size === 0 && knowHowLessons(none).length === 0);
  let refused = '';
  try {
    publishEvent(draft, draft.steps.map((s) => s.text), { credit: 'named', wording: 'rules', isAdmin: false, out: new Set(), reviewer: 'c' });
  } catch (e) {
    refused = String((e as Error).message);
  }
  ok('only an admin can publish', /admin/.test(refused));
  let empty = '';
  try {
    publishEvent(draft, ['  '], { credit: 'named', wording: 'rules', isAdmin: true, out: new Set(), reviewer: 'c' });
  } catch (e) {
    empty = String((e as Error).message);
  }
  ok('empty steps are refused', /at least one step/.test(empty));
  const pub = publishEvent(draft, ['Call the driver', 'Get a position'], { credit: 'named', wording: 'edited', isAdmin: true, out: new Set(['nobody']), reviewer: 'boss' });
  const pubEv = ev('PLAYBOOK_DRAFT_PUBLISHED', 'boss', now, pub as unknown as Record<string, unknown>, '_knowhow');
  const r1 = projectReviews([...base, pubEv]);
  const p1 = r1.published.get('SILENT_LEG');
  ok('the publishing event puts the steps in the team playbook with reviewer and credit', !!p1 && p1.steps.length === 2 && p1.reviewer === 'boss' && p1.credit.mode === 'named' && p1.credit.people.includes('e') && p1.scope === 'team');
  ok('and offers it as a lesson for the Academy', knowHowLessons(r1).length === 1 && knowHowLessons(r1)[0].steps[0] === 'Call the driver');
  ok('a named credit is hidden once that person opts out', creditLine(p1!, new Set(), (id) => id) === 'From e' && creditLine(p1!, new Set(['e'])) === 'From experienced colleagues');
  const bad = ev('PLAYBOOK_DRAFT_PUBLISHED', 'x', now + 1, { ...pub, steps: [] }, '_knowhow');
  ok('a publishing event with no steps is ignored', projectReviews([...base, bad]).published.size === 0 && stepErrors([]).length > 0);
  const wd = ev('PLAYBOOK_WITHDRAWN', 'boss', now + H, { draftId: draft.id, topic: 'SILENT_LEG' }, '_knowhow');
  ok('withdrawing takes it out of the playbook', projectReviews([...base, pubEv, wd]).published.size === 0);
  ok('playbooks stay within the team without a sharing agreement', !sharingAllowed([pubEv]));

  // ---------- Claude's wording ----------
  ok('a rewording with the same steps and no new figures is accepted', checkReword(draft, { steps: ['Call the driver now', 'Ask for a position', 'Close it as data corrected'] })?.length === 3);
  ok('a rewording that drops a step is refused', checkReword(draft, { steps: ['Call', 'Close it'] }) === null);
  ok('a rewording that brings in a new figure is refused', checkReword(draft, { steps: ['Call the driver within 7777 minutes', 'Ask', 'Close'] }) === null);
}

// ---------- practice handling in the sandbox ----------
{
  const sim: KernelEvent[] = [];
  for (let i = 0; i < 160; i++) {
    const { id, plan, createdAt } = makePlan(i, 8642, now, i < 100 ? 60 : 0);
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
  let ships = project(sim, now);
  const hist = practiceHistory(ships.values(), new Set(), now);
  const withHist = [...sim, ...hist];
  const ph = practiceHandling(withHist, now);
  const all = [...withHist, ...ph].sort((a, b) => a.recordedAt - b.recordedAt);
  ok('practice handling adds steps, notes and hand-offs by practice names', ph.length > 100 && ph.some((e) => e.type === 'PLAYBOOK_STEP' && e.actor.startsWith('practice:')) && ph.some((e) => e.type === 'EXC_ASSIGN') && ph.every((e) => e.source === 'sim'));
  ok('running it twice adds nothing', practiceHandling(all, now).length === 0);
  ok('nothing it writes is in the future', ph.every((e) => e.recordedAt <= now));
  ships = project(all, now);
  const exc = deriveExceptions(ships, all, now);
  const kh = knowHow({ events: all, exceptions: exc, practice: true });
  const rules = new Set(kh.drafts.filter((d) => d.kind === 'exception').map((d) => d.topic));
  console.log(`     ${kh.cases.length} cases, ${kh.people.filter((p) => p.experienced).length} experienced, drafts for ${[...rules].join(', ')}`);
  ok('on simulated history there are drafts for at least three exception rules', rules.size >= 3);
  ok('every draft says it rests on simulated practice history', kh.drafts.every((d) => d.simulated) && kh.cases.every((c) => c.practice));
  ok('experienced colleagues do better than the rest on good outcomes', kh.topics.filter((t) => t.experts.n >= 5 && t.rest.n >= 5).every((t) => (t.experts.good.rate ?? 0) >= (t.rest.good.rate ?? 0)));
  const live = knowHow({ events: all, exceptions: exc, practice: false });
  ok('outside the sandbox the simulator is nobody: no people and no drafts', live.people.length === 0 && live.drafts.length === 0);
}
done();
