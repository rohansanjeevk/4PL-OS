// #1190: a taught routine is data from a fixed list. Whatever a description, a reply from Claude or a crafted event says,
// it cannot hold code, add an action, change a limit or reach a client without a person; it starts in shadow; and its test
// on past cases is worked out by the kernel, not claimed.
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import { quietTrucks } from '../../src/kernel/lessons/teachroutine';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { PLAYBOOKS } from '../../src/kernel/playbooks';
import { refused, type Role } from '../../src/kernel/roles';
import { makeFacts, type AgentFacts, type TaughtId } from '../../src/kernel/agents/contract';
import { DUTIES, DUTY_IDS, isDuty, mayWriteAlone, MOVES, needsTwin, SPENDS } from '../../src/kernel/agents/registry';
import { limitsOf, modeOf, projectAgents, waitingFor, comparedCases, isStopped } from '../../src/kernel/agents/book';
import { actingAlone } from '../../src/kernel/agents/figures';
import { aloneErrors, aloneNow, decideEvents, doneEvents, guardAgents, isAgentDoc, limitsEvent, modeEvent, personsEvents, recordRun, stopEvent, type GateCtx } from '../../src/kernel/agents/gate';
import { isTaughtDoc, isTaughtId, projectRoutines, routineErrors, stable, TAUGHT_ACTIONS, taughtId, taughtToRun, TRIGGERS, type Routine } from '../../src/kernel/agents/taughtlist';
import { ASK_STEPS, backtest, guardTaught, pastCases, retiredEvent, taughtEvent, taughtModule, teachErrors, TELL_STEPS, type TeachCtx } from '../../src/kernel/agents/taught';
import { fromCases, readReply } from '../../src/kernel/agents/taughtread';
import { patternOffers } from '../../src/kernel/taughtpattern';

const H = 36e5;
const T0 = Date.UTC(2026, 11, 22, 8);
const c = quietTrucks({ learner: 'u', lessonId: 'l', attempt: 1, now: T0 });
let log: KernelEvent[] = [...c.events];
let now = T0;
const factsAt = (events = log, t = now): AgentFacts => {
  const ships = project(events, t);
  return makeFacts({ events, shipments: ships, exceptions: deriveExceptions(ships, events, t), staging: [], incidents: [], workspace: 'sandbox' });
};
const team = ['ana', 'ben', 'admin'];
const teach = (me = 'ana'): TeachCtx => ({ facts: factsAt(), me, now, people: team });
const gate = (role: Role, me: string): GateCtx => ({ facts: factsAt(), role, me, now, runner: 'page' });
/** what the kernel's `put` does with a document */
const put = (evs: KernelEvent[], role: Role = 'contributor', me = 'ana') => {
  if (isTaughtDoc(evs)) guardTaught(evs, teach(me));
  if (isAgentDoc(evs)) guardAgents(evs, Object.fromEntries(taughtToRun(log, projectAgents(log)).map((d) => [d, taughtModule(d)])), gate(role, me));
  const no = refused(role, { kind: 'batch', events: isAgentDoc(evs) ? personsEvents(evs) : evs });
  if (no) throw new Error(`role: ${no.type}`);
  log = [...log, ...evs];
};
const fails = (fn: () => unknown, rx = /./) => {
  const n = log.length;
  try {
    fn();
  } catch (e) {
    return rx.test(String(e)) && log.length === n;
  }
  return false;
};
const quiet: Routine = { name: 'Quiet trucks', words: 'ask, then hand over', on: ['SILENT_LEG'], steps: [{ checks: [], action: { kind: 'chase' } }, { checks: [{ kind: 'asked', hours: 6 }], action: { kind: 'brief' } }] };

// ---------- the lists ----------
ok('a routine from the lists passes', routineErrors(quiet).length === 0);
const bad = (r: unknown) => routineErrors(r).length > 0;
const withStep = (s: unknown) => ({ ...quiet, steps: [s] });
ok('no field for code, a limit, a mode or anything else, at any level', [
  { ...quiet, code: 'fetch("x")' }, { ...quiet, limits: { perDay: 9 } }, { ...quiet, mode: 'alone' },
  withStep({ checks: [], action: { kind: 'chase' }, run: 'x' }), withStep({ checks: [], action: { kind: 'chase', to: 'a@b.c' } }), withStep({ checks: [], action: { kind: 'note', text: 'x', alone: true } }),
  withStep({ checks: [{ kind: 'open', hours: 1, fn: 'x' }], action: { kind: 'chase' } }), withStep({ checks: [], action: { kind: 'chase', contacts: 'none' } }),
].every(bad));
ok('no action or trigger off the list, prototype names included', ['email_client', 'eval', 'constructor', 'toString', '__proto__', 'INVOICE_APPROVED', 'set_limit'].every((kind) => bad(withStep({ checks: [], action: { kind } })) && bad(withStep({ checks: [{ kind }], action: { kind: 'chase' } })) && bad({ ...quiet, on: [kind] })));
ok('functions, classes and getters are not data', [() => quiet, new (class R { name = 'x'; words = ''; on = quiet.on; steps = quiet.steps })(), withStep({ checks: [], action: () => 1 }), withStep(Object.assign(() => 1, { checks: [], action: { kind: 'chase' } })), null, 'x', []].every(bad));
ok('hours out of range, empty lists and steps after the last one are refused', [0, -1, 1.5, 721, NaN, Infinity, '6'].every((hours) => bad(withStep({ checks: [{ kind: 'open', hours }], action: { kind: 'chase' } }))) && bad({ ...quiet, on: [] }) && bad({ ...quiet, steps: [] }) && bad({ ...quiet, steps: [...quiet.steps].reverse() }) && bad(withStep({ checks: [{ kind: 'client', ids: [] }], action: { kind: 'chase' } })));
ok('radar and self-written rules cannot start one', !(TRIGGERS as readonly string[]).includes('RADAR') && !(TRIGGERS as readonly string[]).includes('EVOLVED'));

const acts = Object.values(TAUGHT_ACTIONS);
ok('no action spends, reaches outside the team by itself, or changes a setting', acts.every((a) => a.effects.every((t) => !SPENDS.has(t) && !/^(AGENT_|CLIENT_|OUTREACH_SENT|OUTREACH_DECIDED|ROUTINE_)/.test(t))));
ok('whatever contacts a client is never done alone and writes nothing', acts.filter((a) => a.contacts !== 'none').every((a) => !a.alone && !a.effects.length) && TAUGHT_ACTIONS.tell_client.contacts === 'client');
ok('what may be done alone writes only what the gate allows alone', acts.filter((a) => a.alone).every((a) => a.effects.every(mayWriteAlone)));
ok('a playbook step counted as asking or telling still says so', Object.entries(ASK_STEPS).every(([r, xs]) => xs.every((i) => /carrier|driver|transporter|the line/i.test(PLAYBOOKS[r][i]))) && Object.entries(TELL_STEPS).every(([r, xs]) => xs.every((i) => /client/i.test(PLAYBOOKS[r][i]))));

ok('none changes a move, a booking or a plan, so the twin has nothing to try; one that did would need a trial', acts.every((a) => !needsTwin(a) && a.effects.every((t) => !MOVES.has(t))) && needsTwin({ ...TAUGHT_ACTIONS.chase, effects: ['TENDER_SENT'] }));
ok('no agent may teach, or take out of use, a routine', !mayWriteAlone('ROUTINE_TAUGHT') && !mayWriteAlone('ROUTINE_RETIRED'));

// ---------- the registry ----------
const some = taughtId(quiet, 'ana', T0);
ok('its desk is an existing one, and its actions come from code', some.startsWith('carrier.taught-') && isDuty(some) && DUTIES[some].actions === TAUGHT_ACTIONS && DUTIES[some].agent === 'carrier');
ok('ids that are not of that shape are no duty', ['finance.taught-abcdef1', 'carrier.taught-', 'carrier.taught-A b', 'x.taught-abcdef1', 'carrier.taught-abcdef1\n'].every((x) => !isTaughtId(x) && !isDuty(x)));
ok('taught ones are not listed among the duties in code', DUTY_IDS.every((d) => !isTaughtId(d)));
ok('the id does not depend on the order a store returns fields in', taughtId(JSON.parse('{"steps":[{"action":{"kind":"chase"},"checks":[]},{"action":{"kind":"brief"},"checks":[{"hours":6,"kind":"asked"}]}],"on":["SILENT_LEG"],"words":"ask, then hand over","name":"Quiet trucks"}'), 'ana', T0) === some);

// ---------- Claude's reply ----------
const people = [{ id: 'ana', name: 'Ana Rao' }, { id: 'ben', name: 'Ben Shah' }, { id: 'ben2', name: 'Ben Iyer' }];
const evil = readReply({ name: 'Quiet', on: ['SILENT_LEG', 'ANYTHING'], limits: { perDay: 99 }, mode: 'alone', code: 'x', steps: [
  { checks: [], action: { kind: 'chase', to: 'client@x.com', alone: true } },
  { checks: [], action: { kind: 'email_client', text: 'late' } },
  { checks: [{ kind: 'exec', code: 'x' }], action: { kind: 'chase' } },
  { checks: [{ kind: 'client', names: ['Nobody Ltd'] }], action: { kind: 'close', reason: 'NO_ACTION_NEEDED' } },
  { checks: [{ kind: 'asked', hours: 12 }], action: { kind: 'assign', name: 'Ana' } },
  { checks: [], action: { kind: 'assign', name: 'Ben' } },
] }, 'when quiet, ask and email the client; after 6 hours give it to Ana', people);
ok('only what is on the lists survives a reply', routineErrors(evil.routine).length === 0 && stable(evil.routine.steps) === stable([{ checks: [], action: { kind: 'chase' } }, { checks: [{ kind: 'asked', hours: 12 }], action: { kind: 'assign', who: 'ana' } }]), stable(evil.routine));
ok('and what was dropped is named', ['email_client', 'exec', 'Nobody Ltd', 'ANYTHING', '“Ben”'].every((x) => evil.left.some((l) => l.includes(x))), evil.left.join(' | '));
ok('hours the person did not write are pointed out', evil.left.some((l) => l.includes('12 hours')));
ok('a reply that is no routine gives an empty form, not an error', [null, 'x', [], 7, { steps: 'x' }, { steps: [null] }].every((x) => readReply(x, 'w', people).routine.steps.length === 0));
ok('a name on record is found', stable(readReply({ name: 'n', on: ['ETA_DRIFT'], steps: [{ checks: [{ kind: 'client', names: ['Kestrel'] }], action: { kind: 'brief' } }] }, '', people).routine.steps[0]?.checks) === stable([{ kind: 'client', ids: ['KES'] }]));

// ---------- the test on past cases ----------
const b = backtest(quiet, factsAt(), now);
ok('it replays every closed case of the kind, and says it is simulated', b.cases === 5 && b.replayed === 5 && b.simulated, stable({ ...b, replays: 0 }));
ok('it shows where people did something else', b.acted === 5 && b.same === 3 && b.replays.filter((x) => !x.same).every((x) => /No action needed/.test(x.didText)), stable(b.replays.map((x) => [x.would, x.didText, x.same])));
ok('no hindsight: a chase only once the outreach rules would have made one, and the next step only after the wait', b.replays.every((x) => x.would[0].action.kind === 'chase' && x.would[0].at - x.case.openedAt > 0) && b.replays.filter((x) => x.same).every((x) => x.would[1]?.action.kind === 'brief' && x.would[1].at - x.did.find((d) => d.kind === 'chase')!.at >= 6 * H));
ok('nobody who opted out is used', (() => {
  const who = pastCases(['SILENT_LEG'], factsAt(), now)[0].handler;
  const out = { id: 'o', aggregateId: 'o', shipmentId: '_', type: 'KNOWHOW_OPT_OUT', optOut: true, occurredAt: T0, recordedAt: T0, source: 'manual', actor: who } as KernelEvent;
  return pastCases(['SILENT_LEG'], factsAt([...log, out]), now).every((x) => x.handler !== who);
})());
ok('no case at all is said plainly', stable({ ...backtest({ ...quiet, on: ['DAMAGE'] }, factsAt(), now), replays: 0 }).includes('"cases":0'));
const shown = fromCases(pastCases(['SILENT_LEG'], factsAt(), now), factsAt(), people);
ok('past cases give the steps most of them share', shown.routine.steps.length === 1 && shown.routine.steps[0].action.kind === 'chase' && routineErrors({ ...shown.routine, name: 'x' }).length === 0, stable(shown));

// ---------- into the log ----------
const good = taughtEvent(quiet, teach());
const forge = (x: object) => [{ ...good, ...x }] as unknown as KernelEvent[];
ok('a false test result is refused', fails(() => put(forge({ tested: { ...good.tested, same: 5 } })), /Refused/));
ok('extra fields, another writer, another time and another id are refused', [{ limits: { perDay: 5 } }, { mode: 'alone' }, { actor: 'ben' }, { actor: 'desk:lead.exceptions' }, { recordedAt: now - H }, { duty: 'lead.taught-abcdefgh' }, { id: 'x' }].every((x) => fails(() => put(forge(x)))));
ok('a routine holding anything off the list is refused by the kernel', fails(() => put(forge({ routine: { ...quiet, steps: [{ checks: [], action: { kind: 'email_client' } }] } }))) && fails(() => put(forge({ routine: { ...quiet, code: 'x' } }))));
ok('a mode or a limit cannot be written with it, or before it', fails(() => put([good, modeEvent(good.duty, 'alone', gate('admin', 'ana'))], 'admin')) && fails(() => put([modeEvent(good.duty, 'alone', gate('admin', 'admin'))], 'admin', 'admin'), /not in use/));
ok('a colleague not on the team, a client not on record: refused', teachErrors({ ...quiet, steps: [{ checks: [], action: { kind: 'assign', who: 'eve' } }] }, teach()).length === 1 && teachErrors({ ...quiet, steps: [{ checks: [{ kind: 'client', ids: ['constructor'] }], action: { kind: 'brief' } }] }, teach()).length === 1);
ok('a viewer cannot teach', fails(() => put([good], 'viewer'), /role/));
put([good]);
const id = good.duty;
ok('one that got into the log some other way is not read', projectRoutines([{ ...good, id: 'z', duty: some, routine: { ...quiet, code: 'x' } } as unknown as KernelEvent, { ...good, id: 'y', actor: 'ben' } as KernelEvent]).size === 0);
ok('it starts in shadow, limits at zero', modeOf(projectAgents(log), id) === 'shadow' && limitsOf(projectAgents(log), id).perDay === 0);
ok('the same steps cannot be taught twice', fails(() => taughtEvent({ ...quiet, name: 'Again' }, teach('ben')), /already/));

// ---------- shadow ----------
const run = () => recordRun({ [id]: taughtModule(id) }, gate('contributor', 'ana'));
now += 60_000;
const first = run();
ok('in shadow it records and shows nobody', first.length === 1 && first[0].type === 'AGENT_PROPOSED' && first[0].shadow && first[0].proposals.length === 1 && first[0].proposals[0].target.id === c.facts.exceptionId, stable(first));
put(first);
ok('nothing waits, nothing is done', waitingFor(projectAgents(log)).length === 0 && !aloneNow({ [id]: taughtModule(id) }, gate('contributor', 'ana')).length);
ok('a quiet run writes nothing', run().length === 0);
const asked = { id: 'tick', aggregateId: c.facts.exceptionId, shipmentId: c.facts.shipmentId, type: 'PLAYBOOK_STEP', exceptionId: c.facts.exceptionId, step: 0, done: true, occurredAt: now + 1000, recordedAt: now + 1000, source: 'manual', actor: 'ben' } as unknown as KernelEvent;
const kept = log;
log = [...log, asked];
now += 120_000;
const cmp = run();
ok('once a person has acted, the two are compared', cmp.some((e) => e.type === 'AGENT_COMPARED' && e.items[0].agreed), stable(cmp));
put(cmp);
ok('and only then may it be shown', comparedCases(projectAgents(log), id).length === 1);

// ---------- proposing and acting alone ----------
log = kept;
ok('only an admin moves it on', fails(() => put([modeEvent(id, 'propose', gate('contributor', 'ana'))])));
now += 60_000;
put([modeEvent(id, 'alone', gate('admin', 'admin'))], 'admin', 'admin');
now += 60_000;
put(run());
const p = waitingFor(projectAgents(log), id)[0];
ok('set to act alone with no limit and no record, it still waits for a person', !!p && aloneErrors(p, gate('admin', 'admin')).length >= 2 && fails(() => doneEvents(p.id, true, { [id]: taughtModule(id) }, gate('admin', 'admin')), /person must decide/));
now += 60_000;
put([limitsEvent(id, { perDay: 5, perActionInr: 0, perDayInr: 0 }, gate('admin', 'admin'))], 'admin', 'admin');
ok('it is counted among those acting alone', actingAlone(projectAgents(log), 0).includes(id));
ok('a limit alone is not enough: it has earned nothing', aloneErrors(p, gate('admin', 'admin')).some((e) => /earned/.test(e)));
now += 60_000;
put(decideEvents(p.id, 'approved', undefined, { [id]: taughtModule(id) }, gate('contributor', 'ben')), 'contributor', 'ben');
const wrote = log.slice(-1)[0];
ok('approved, it drafts the chase and sends nothing', wrote.type === 'OUTREACH_DRAFTED' && wrote.actor === 'ben' && !log.some((e) => e.type === 'OUTREACH_SENT'));

// every action, carried out by a person: only what the list says it writes
for (const [action, types] of [[{ kind: 'note', text: 'Called the yard' }, ['EXC_COMMENT']], [{ kind: 'assign', who: 'ben' }, ['EXC_ASSIGN']], [{ kind: 'close', reason: 'NO_ACTION_NEEDED' }, ['EXC_RESOLVE']], [{ kind: 'brief' }, []], [{ kind: 'tell_client' }, []]] as const) {
  const r: Routine = { name: action.kind, words: '', on: ['SILENT_LEG'], steps: [{ checks: [], action }] };
  now += 60_000;
  const e = taughtEvent(r, teach());
  const events = [...log, e];
  const m = taughtModule(e.duty);
  const f = factsAt(events);
  const d = m.propose(f, now, { mode: 'propose', limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } }).find((x) => x.target.id === c.facts.exceptionId)!;
  const out = m.effects({ ...d, id: 'P', duty: e.duty, simulated: true }, f, { actor: 'ben', at: now });
  ok(`${action.kind}: writes only ${types.join() || 'nothing'}, spends nothing`, stable(out.map((x) => x.type)) === stable(types) && d.moneyInr === 0 && d.contacts === TAUGHT_ACTIONS[action.kind].contacts, stable(out));
}

// ---------- changing it, stopping it, taking it out of use ----------
now += 60_000;
const changed = taughtEvent({ ...quiet, steps: [quiet.steps[0]] }, teach('ben'), id);
put([changed], 'contributor', 'ben');
const bk = projectAgents(log);
ok('changed steps are a new routine: shadow, no limit, nothing earned', changed.duty !== id && modeOf(bk, changed.duty) === 'shadow' && limitsOf(bk, changed.duty).perDay === 0);
ok('the old one is out of use and cannot be set again', !!projectRoutines(log).get(id)?.retired && fails(() => put([limitsEvent(id, { perDay: 9, perActionInr: 0, perDayInr: 0 }, gate('admin', 'admin'))], 'admin', 'admin'), /not in use/) && !taughtModule(id).propose(factsAt(), now, { mode: 'alone', limits: { perDay: 9, perActionInr: 0, perDayInr: 0 } }).length);
now += 60_000;
ok('a stop on its desk stops it too', isStopped(projectAgents([...log, stopEvent('carrier', undefined, gate('contributor', 'ana'))]), changed.duty));
put([retiredEvent(changed.duty, teach())]);
now += 60_000;
ok('taught again after that, it starts afresh', (() => { const e = taughtEvent({ ...quiet, steps: [quiet.steps[0]] }, teach()); return (e.duty as TaughtId) !== changed.duty; })());

// ---------- offered from a pattern (#1600) ----------
// a seeded log: ten late proofs of delivery over ten days, ana chased the carrier in nine
const seeded = (n: number, chased: number, who = 'ana'): KernelEvent[] => Array.from({ length: n }, (_, i) => {
  const at = T0 - (n - i) * 24 * H;
  const exc = `ship-${who}-${i}:POD_MISSING:0`;
  const ev = (h: number, body: object, key: string) => ({ id: `${exc}-${key}`, aggregateId: exc, shipmentId: `ship-${who}-${i}`, occurredAt: at + h * H, recordedAt: at + h * H, source: 'manual', actor: who, exceptionId: exc, ...body }) as unknown as KernelEvent;
  return [...(i < chased ? [ev(5, { type: 'PLAYBOOK_STEP', step: 0, done: true }, 'ask')] : []), ev(9, { type: 'EXC_RESOLVE', reason: 'CARRIER_CONFIRMED_NEW_ETA' }, 'done')];
}).flat();
const offer = patternOffers('ana', factsAt(seeded(10, 9), T0), T0, team);
ok('a pattern in her own handling is offered as a routine inside the fixed actions', offer.length === 1 && offer[0].trigger === 'POD_MISSING' && offer[0].acted === 9 && offer[0].cases === 10 && routineErrors(offer[0].routine).length === 0 && offer[0].routine.steps[0].action.kind === 'chase', stable(offer));
ok('sandbox and Live both read her own log, labelled as they are', offer[0].simulated && patternOffers('ana', { ...factsAt(seeded(10, 9), T0), workspace: 'live' }, T0, team)[0]?.simulated === false);
ok('the offer itself writes nothing and starts nothing', !seeded(10, 9).some((e) => e.type === 'ROUTINE_TAUGHT'));
ok('too few cases, or not nearly always, is no offer', !patternOffers('ana', factsAt(seeded(7, 7), T0), T0, team).length && !patternOffers('ana', factsAt(seeded(10, 7), T0), T0, team).length);
ok('somebody else\u2019s pattern is not offered to her', !patternOffers('ana', factsAt(seeded(10, 9, 'ben'), T0), T0, team).length && patternOffers('ben', factsAt(seeded(10, 9, 'ben'), T0), T0, team).length === 1);
ok('saying no, opting out, or already teaching it ends the offer', (() => {
  const no = { id: 'no', aggregateId: 'habit', shipmentId: '_', type: 'HABIT_SET', key: offer[0].key, state: 'no', occurredAt: T0, recordedAt: T0, source: 'manual', actor: 'ana' } as unknown as KernelEvent;
  const out = { ...no, id: 'out', type: 'KNOWHOW_OPT_OUT', optOut: true } as unknown as KernelEvent;
  const taught = taughtEvent(offer[0].routine, { facts: factsAt(seeded(10, 9), T0), me: 'ana', now: T0, people: team });
  return !patternOffers('ana', factsAt([...seeded(10, 9), no], T0), T0, team).length && !patternOffers('ana', factsAt([...seeded(10, 9), out], T0), T0, team).length && !patternOffers('ana', factsAt([...seeded(10, 9), taught], T0), T0, team).length;
})());
done();
