// The OS learns how you decide (#1413): planted habits are found, habits that are not there are not invented, and one that
// turned out worse carries a warning. Every history goes through the real reader; the counts are printed for the report.
import { ok, done } from './_ok';
import { ASK_RUN, comparable, decisionCases, habitsOf, offerFor, outcomeOf, outcomeText, paidOver, planKey, settingsOf, tail, teamPatterns, type DecisionCase, invoiceKey, mostAccepted, movesUp } from '../../src/kernel/habits';
import { planHistory, type Planted } from '../../src/kernel/habitpractice';
import { refused } from '../../src/kernel/roles';
import { matchInvoices, projectAudit } from '../../src/kernel/audit';
import type { KernelEvent } from '../../src/kernel/types';
import type { LeverKind } from '../../src/kernel/mitigate';

const D = 864e5;
const now = Date.UTC(2026, 11, 20, 6);
const KINDS: LeverKind[] = ['PRIORITY_CUSTOMS', 'HOT_BOX', 'EXPRESS_ROAD'];
const CLIENTS = ['KES', 'AUR', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10'];
const cells = (n: (i: number) => number, take: number | ((i: number) => number), put: number): Planted[] => KINDS.flatMap((kind, a) => CLIENTS.map((clientId, b) => ({ kind, clientId, n: n(a * 10 + b), take: typeof take === 'number' ? take : take(a * 10 + b), put })));
const casesOf = (who: string, p: Planted[], seed: number) => {
  const h = planHistory(who, p, now, seed);
  return decisionCases({ events: h.events, invoices: [], ships: h.ships });
};
/** Every kind ever shown, as the replay after each decision had it. */
const everShown = (cases: DecisionCase[], who: string) => habitsOf(who, cases, [], now, []).ever;
const sized = (i: number) => 8 + (i % 9); // 8 to 16 decisions of each kind

// ---- no habits: what it invents ----
// 300 people for the figures in the change note (HABIT_PEOPLE=300 pnpm check habitstest); fewer in every run, as it is slow
const PEOPLE = Number(process.env.HABIT_PEOPLE) || 60;
const kindsSeen: Record<string, number> = {};
const invented = (label: string, take: number | ((i: number) => number), put: number) => {
  let people = 0, patterns = 0;
  for (let s = 0; s < PEOPLE; s++) {
    const seen = everShown(casesOf('u', cells(sized, take, put), 1000 + s), 'u');
    if (seen.size) people++;
    patterns += seen.size;
    for (const x of seen) kindsSeen[`${label} ${x.endsWith('*') ? 'any client' : 'one client'}`] = (kindsSeen[`${label} ${x.endsWith('*') ? 'any client' : 'one client'}`] ?? 0) + 1;
  }
  console.log(`invented, ${label}: ${people} of ${PEOPLE} people ever shown one, ${patterns} patterns`);
  return people / PEOPLE;
};
ok('choosing at random: at most 5% of people are ever shown a habit', invented('even choices', 0.5, 0) <= 0.05);
ok('uneven but random (60 to 40), the same for everyone: at most 5%', invented('60 to 40', 0.6, 0) <= 0.05);
invented('70 to 30', 0.7, 0);
console.log(JSON.stringify(kindsSeen));
ok('taking what the OS puts first is never called a habit', invented('the OS default', 0.95, 1) === 0);

// ---- planted habits: what it finds ----
for (const n of [8, 12, 16, 24]) {
  let found = 0, extra = 0;
  for (let s = 0; s < PEOPLE; s++) {
    const planted = [3, 14, 25, 7];
    const p = cells((i) => (planted.includes(i) ? n : sized(i)), (i) => (planted.includes(i) ? 0.93 : 0.4), 0);
    const keys = new Set(planted.map((i) => planKey(p[i].kind, p[i].clientId)));
    const h = habitsOf('u', casesOf('u', p, 5000 + s), [], now, []);
    for (const x of h.patterns) keys.has(x.key) && x.choice === 'take' ? found++ : extra++;
  }
  console.log(`planted habits followed 93% of the time, ${n} decisions each: found ${found} of ${PEOPLE * 4} (${Math.round((found / PEOPLE / 4) * 100)}%), invented beside them ${extra}`);
  if (n === 24) ok('with 24 decisions nearly every planted habit is found', found / PEOPLE / 4 > 0.8, String(found));
  ok(`at ${n} decisions few of those shown are invented`, extra <= Math.max(1, 0.05 * (found + extra)), `${extra} of ${found + extra}`);
}

// ---- one clear habit, and the guards ----
const one = (over: Partial<Planted> = {}): Planted[] => [{ kind: 'EXPRESS_ROAD', clientId: 'AUR', n: 20, take: 1, put: 0, ...over }, { kind: 'EXPRESS_ROAD', clientId: 'KES', n: 20, take: 0.3, put: 0 }];
const key = planKey('EXPRESS_ROAD', 'AUR');
const cs = casesOf('u', one(), 1);
const h = habitsOf('u', cs, [], now);
const p = h.patterns.find((x) => x.key === key);
ok('a clear habit is shown with its count, range and cases', !!p && p.choice === 'take' && p.k === p.n && p.n >= 8 && p.lo > 0.6 && p.cases.length === p.n, JSON.stringify(p && { ...p, cases: p.cases.length }));
ok('it is offered first where the OS left the move out', offerFor(h, key, 'leave', cs)?.why === 'learned');
ok('and not where it is first already', offerFor(h, key, 'take', cs) === null);
ok('another client is not touched', offerFor(h, planKey('EXPRESS_ROAD', 'KES'), 'leave', cs) === null);
ok('one busy afternoon is not a habit', !habitsOf('u', casesOf('u', one({ oneDay: true }), 1), [], now).patterns.length);
ok('someone else’s decisions are not yours', !habitsOf('v', cs, [], now).patterns.length && habitsOf('v', cs, [], now).read === 0);
const everyone = habitsOf('u', casesOf('u', [{ kind: 'HOT_BOX', clientId: 'AUR', n: 16, take: 1, put: 0 }, { kind: 'HOT_BOX', clientId: 'KES', n: 16, take: 1, put: 0 }], 3), [], now);
ok('a habit for every client is said once, for any client', everyone.patterns.length === 1 && everyone.patterns[0].key === planKey('HOT_BOX'), everyone.patterns.map((x) => x.key).join());

// decisions made while it is offered first are not new evidence; going against it is
const later = (choice: 'take' | 'leave', n: number): DecisionCase[] => Array.from({ length: n }, (_, i) => ({ id: `x${i}`, key, of: 'AUR', by: 'u', at: now + (i + 1) * D, choice, first: 'leave', ref: '', good: null, costInr: 0 }));
const followed = habitsOf('u', [...cs, ...later('take', 10)], [], now + 11 * D);
ok('following the offer adds nothing to its count', followed.patterns.find((x) => x.key === key)?.n === p!.n, String(followed.patterns.find((x) => x.key === key)?.n));
ok('going against it often enough ends it', !habitsOf('u', [...cs, ...later('leave', 10)], [], now + 11 * D).patterns.some((x) => x.key === key));

// ---- a person's own settings ----
const set = (state: string, at: number, choice?: string, actor = 'u', k = key) => ({ id: `s${at}`, type: 'HABIT_SET', key: k, state, ...(choice ? { choice } : {}), actor, recordedAt: at }) as unknown as KernelEvent;
const withSets = (evs: KernelEvent[], cases = cs, t = now) => habitsOf('u', cases, settingsOf(evs, 'u'), t);
ok('switched off, it is listed and never offered', (() => { const x = withSets([set('off', now - 1)]); return x.patterns.some((q) => q.key === key && q.off) && offerFor(x, key, 'leave', cs) === null; })());
ok('and can be switched back on', offerFor(withSets([set('off', now - 2), set('on', now - 1)]), key, 'leave', cs)?.why === 'learned');
ok('a colleague cannot set yours', !withSets([set('off', now - 1, undefined, 'w')]).settings.size);

const others = [set('off', now - 9, undefined, 'w'), set('first', now - 8, 'leave', 'w'), set('no', now - 7, undefined, 'w'), set('on', now - 6, undefined, 'w'), set('off', now - 5, undefined, 'w', planKey('EXPRESS_ROAD'))];
const view = (evs: KernelEvent[], who = 'u') => { const x = habitsOf(who, cs, settingsOf(evs, who), now); return JSON.stringify([x.patterns, [...x.settings], [...x.runs], offerFor(x, key, 'leave', cs)]); };
ok('nothing one person sets changes anything for another', view(others) === view([]) && view([set('off', now - 1), ...others]) === view([set('off', now - 1)]) && view(others, 'w') !== view([], 'w'));
const doc = (role: 'viewer' | 'contributor') => refused(role, { kind: 'event', event: { type: 'HABIT_SET', actor: 'u' } });
ok('a viewer cannot write a setting; a contributor can', doc('viewer')?.type === 'HABIT_SET' && doc('contributor') === null && refused('viewer', { kind: 'batch', events: [{ type: 'HABIT_SET', actor: 'u' }] })?.type === 'HABIT_SET');

// ---- asking once, before there is a pattern ----
const five = (days: number, first: 'take' | 'leave' = 'leave'): DecisionCase[] => Array.from({ length: ASK_RUN }, (_, i) => ({ id: `f${i}`, key, of: 'AUR', by: 'u', at: now - (10 - Math.floor((i * days) / ASK_RUN)) * D + i * 6e5, choice: 'take', first, ref: `F${i}`, good: null, costInr: 0 }));
const ask = (evs: KernelEvent[], cases = five(3)) => offerFor(withSets(evs, cases), key, 'leave', cases);
ok('five times running on three days: it may ask', ask([])?.why === 'ask' && !withSets([], five(3)).patterns.length);
ok('not on two days', ask([], five(2)) === null);
ok('not after four', ask([], five(3).slice(1)) === null);
ok('not when one of the five went the other way', ask([], five(3).map((c, i) => (i === 2 ? { ...c, choice: 'leave' as const } : c))) === null);
ok('never when it is first already', offerFor(withSets([], five(3)), key, 'take', []) === null);
ok('a no is remembered', ask([set('no', now - 1)]) === null);
const yes = ask([set('first', now - 1, 'take')]);
ok('a yes is the person’s own setting, not a pattern', yes?.why === 'asked' && !withSets([set('first', now - 1, 'take')], five(3)).patterns.length);
ok('and it is not asked again once switched off', ask([set('first', now - 2, 'take'), set('off', now - 1)]) === null);

// "any client" is never one client under another name
const wide = planKey('EXPRESS_ROAD');
const both = (of: string[]) => five(3).flatMap((c, i) => [{ ...c, of: of[i % of.length], key: planKey('EXPRESS_ROAD', of[i % of.length]) }, { ...c, id: `w${i}`, key: wide, of: of[i % of.length] }]);
const elsewhere = (of: string[]) => offerFor(habitsOf('u', both(of), [], now), planKey('EXPRESS_ROAD', 'C9'), 'leave', []);
ok('five for one client says nothing about another client', elsewhere(['AUR']) === null);
ok('five across clients may be asked about for any client', elsewhere(['AUR', 'KES', 'C3'])?.key === wide);
ok('a habit for one client is not also shown for any client', (() => { const x = habitsOf('u', casesOf('u', [{ kind: 'HOT_BOX', clientId: 'AUR', n: 20, take: 1, put: 0 }, { kind: 'HOT_BOX', clientId: 'KES', n: 3, take: 1, put: 0 }], 5), [], now); return x.patterns.map((q) => q.key).join() === planKey('HOT_BOX', 'AUR'); })());

// ---- a habit that turns out worse ----
const bad = [...one({ n: 24, take: 0.85, goodTake: 0.25, goodLeave: 0.95 })];
let warned = 0, offeredBad = 0, falseWarn = 0;
for (let s = 0; s < PEOPLE; s++) {
  const team = (g: Planted[]) => [...casesOf('u', g, 7000 + s), ...casesOf('w', [{ ...g[0], n: 24, take: 0.2 }], 9000 + s)].sort((a, b) => a.at - b.at);
  const all = team(bad);
  const hb = habitsOf('u', all, [], now);
  if (hb.patterns.some((x) => x.key === key)) {
    if (hb.patterns.find((x) => x.key === key)!.outcome?.verdict === 'worse') warned++;
    if (offerFor(hb, key, 'leave', all)) offeredBad++;
  }
}
// a wrong warning is a small share, so it needs many people to measure; it does not need the replay
const SAME = 500;
for (let s = 0; s < SAME; s++) {
  const g = one({ n: 24, take: 0.85, goodTake: 0.7, goodLeave: 0.7 });
  if (outcomeOf(key, 'take', [...casesOf('u', g, 17000 + s), ...casesOf('w', [{ ...g[0], n: 24, take: 0.2 }], 29000 + s)])?.verdict === 'worse') falseWarn++;
}
const shownBad = (() => { let n = 0; for (let s = 0; s < PEOPLE; s++) if (habitsOf('u', casesOf('u', bad, 7000 + s), [], now, []).patterns.some((x) => x.key === key)) n++; return n; })();
console.log(`a habit that is late 75% of the time against 5%: shown for ${shownBad} of ${PEOPLE}, warned on ${warned}, still offered first ${offeredBad}; warned wrongly where there is no difference: ${falseWarn} of ${SAME}`);
ok('a losing habit is warned about nearly always', shownBad > 0 && warned / shownBad > 0.95, `${warned} of ${shownBad}`);
ok('and is not offered first when it is', offeredBad <= shownBad - warned);
ok('a habit that is no worse is seldom warned about', falseWarn / SAME <= 0.05, String(falseWarn));
const few = outcomeOf(key, 'take', five(3));
ok('no word on outcomes with too few known', few === null);
ok('the warning does not claim a cause', /does not prove/.test(outcomeText(key, 'take', { chosen: { good: 2, n: 10 }, other: { good: 9, n: 10 }, verdict: 'worse', costInr: 0 })));

// ---- the reader ----
ok('what the room ordered alone is not a person’s decision', (() => {
  const x = planHistory('u', one(), now, 1);
  return !decisionCases({ events: x.events.map((e) => (e.type === 'OPS_PLAN_DECIDED' ? { ...e, auto: true } : e)), invoices: [], ships: x.ships }).length && !decisionCases({ events: x.events.map((e) => ({ ...e, actor: 'desk:finance' }) as KernelEvent), invoices: [], ships: x.ships }).length;
})());
ok('a plan with more moves of the kind than the room put in is read on those it put in', (() => {
  const x = planHistory('u', [{ kind: 'HOT_BOX', clientId: 'AUR', n: 1, take: 1, put: 1 }], now, 1);
  const read = (approved: string[]) => decisionCases({ events: x.events.map((e): KernelEvent => {
    if (e.type === 'OPS_PLAN_DECIDED') return { ...e, approved };
    if (e.type !== 'OPS_PLAN') return e;
    const c = e.plan.candidates![0];
    const more = [c, { ...c, id: 'b' }, { ...c, id: 'c' }];
    return { ...e, plan: { ...e.plan, candidates: more, actions: more.slice(0, 2) } };
  }), invoices: [], ships: x.ships }).map((c) => `${c.first}>${c.choice}`);
  const id = (x.events.find((e) => e.type === 'OPS_PLAN') as { plan: { candidates: { id: string }[] } }).plan.candidates[0].id;
  return read([id, 'b']).join() === 'take>take,take>take' && read([]).join() === 'take>leave,take>leave' && read(['b']).length === 0;
})());
ok('a plan that did not keep its choices is left out', (() => { const x = planHistory('u', one(), now, 1); return !decisionCases({ events: x.events.map((e) => (e.type === 'OPS_PLAN' ? { ...e, plan: { ...e.plan, candidates: undefined } } : e)), invoices: [], ships: x.ships }).length; })());

// ---- carrier invoices, through the freight audit's own match ----
{
  const ship = (id: string): any => ({ id, plan: { ref: id.toUpperCase(), refs: {}, clientId: 'KES', weightKg: 8000, origin: 'GGN', destination: 'BHW' }, legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId: 'TCI', details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: now - 99 * D, act: now - 99 * D }, { code: 'DELIVERED', plannedAt: now - 98 * D, act: now - 98 * D }] }], actualDelivery: now - 98 * D, podUploaded: true, plannedEta: now - 98 * D, predictedEta: now - 98 * D, events: [] });
  const N = 14;
  const fleet = new Map(Array.from({ length: N }, (_, i) => [`v${i}`, ship(`v${i}`)] as [string, any]));
  const ev = (x: object, at: number, actor = 'u') => ({ id: `q${at}${JSON.stringify(x).length}`, aggregateId: 'a', shipmentId: 'a', occurredAt: at, recordedAt: at, source: 'manual', actor, ...x }) as unknown as KernelEvent;
  const card = { id: 'rc:TCI:GGN:BHW', version: 1, partyId: 'TCI', from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 100000 }, charges: [], validFrom: now - 200 * D, validTo: now + 100 * D };
  const evs: KernelEvent[] = [ev({ type: 'RATECARD_PUBLISHED', card }, now - 200 * D)];
  for (let i = 0; i < N; i++) {
    const t = now - (60 - i * 4) * D;
    evs.push(ev({ type: 'INVOICE_RECEIVED', invoice: { id: `i${i}`, partyId: 'TCI', number: `T-${i}`, date: t, ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: `V${i}`, amount: 110000 }], total: 110000 } }, t));
    if (i === 0) evs.push(ev({ type: 'INVOICE_APPROVED', invoiceId: 'i0', amount: 110000 }, t + 1e6, 'desk:finance'));
    else if (i === 1) evs.push(ev({ type: 'INVOICE_DISPUTED', invoiceId: 'i1', lines: [1], amount: 10000, note: '' }, t + 1e6), ev({ type: 'DISPUTE_SETTLED', invoiceId: 'i1', credit: 10000 }, t + 5e6));
    else evs.push(ev({ type: 'INVOICE_LINE_OVERRIDE', invoiceId: `i${i}`, line: 1, reason: 'agreed by phone' }, t + 1e6), ev({ type: 'INVOICE_APPROVED', invoiceId: `i${i}`, amount: 110000 }, t + 2e6));
  }
  const m = matchInvoices(projectAudit(evs, fleet, new Map()));
  const ic = decisionCases({ events: evs, invoices: m.invoices, ships: fleet });
  const k = invoiceKey('BASE', 'TCI');
  const own = ic.filter((c) => c.key === k);
  ok('an accepted line, a dispute and nothing an agent did are read', own.length === N - 1 && own.filter((c) => c.choice === 'accept').length === N - 2 && own.filter((c) => c.choice === 'dispute').length === 1, JSON.stringify(own.map((c) => c.choice)));
  // approving as billed: said with its cost, never first
  const paid = evs.filter((e) => e.type !== 'INVOICE_LINE_OVERRIDE');
  const pi = matchInvoices(projectAudit(paid, fleet, new Map())).invoices;
  const pc = decisionCases({ events: paid, invoices: pi, ships: fleet });
  const ph = habitsOf('u', pc, [], now);
  const po = offerFor(ph, k, 'dispute', pc);
  ok('a habit of paying in full is read, with what it cost above the contract', po?.why === 'learned' && po.choice === 'approve' && po.pattern.n === 13 && paidOver(po.pattern) === 120000 && !movesUp(po.choice), JSON.stringify(po && { ...po, pattern: undefined }));
  const run5 = pc.filter((c) => c.key === k && c.choice === 'approve').slice(-5);
  ok('it is never asked about, and cannot be set to come first', offerFor(habitsOf('u', run5, [], now), k, 'dispute', run5) === null && habitsOf('u', run5, [], now).runs.has(k) && offerFor(habitsOf('u', pc, settingsOf([set('first', now - 1, 'approve', 'u', k)], 'u'), now), k, 'dispute', pc) === null);
  ok('the most a person accepted is their own, for that kind', mostAccepted(ic, 'u', k) === 10000 && mostAccepted(ic, 'w', k) === 0 && mostAccepted(ic, 'u', invoiceKey('TOLL', 'TCI')) === 0);
  ok('money that came back is on the dispute only', own.every((c) => c.good === (c.choice === 'dispute')));
  const twice = matchInvoices(projectAudit([...evs, ev({ type: 'INVOICE_RECEIVED', invoice: { id: 'd1', partyId: 'TCI', number: 'T-again', date: now, ccy: 'INR', lines: [{ n: 1, code: 'BASE', description: 'Freight', ref: 'V3', amount: 110000 }], total: 110000 } }, now - 9e6), ev({ type: 'INVOICE_LINE_OVERRIDE', invoiceId: 'd1', line: 1, reason: 'pay it' }, now - 8e6)], fleet, new Map()));
  const dup = twice.invoices.find((x) => x.id === 'd1')!;
  ok('a charge billed twice is never a case, even when someone accepted it', /Already billed/.test(dup.matches[0].why) && !comparable(dup.matches[0]) && !decisionCases({ events: [...evs, ev({ type: 'INVOICE_LINE_OVERRIDE', invoiceId: 'd1', line: 1, reason: 'pay it' }, now - 8e6)], invoices: twice.invoices, ships: fleet }).some((c) => c.id.startsWith('d1')));
  const hi = habitsOf('u', ic, [], now);
  ok('the habit of accepting is found, and offered before “Dispute”', offerFor(hi, k, 'dispute', ic)?.choice === 'accept' && hi.patterns.some((x) => x.key === k && x.k === x.n - 1 && x.n >= 8), JSON.stringify(hi.patterns.map((x) => [x.key, x.k, x.n])));
}

// ---- the team ----
const crowd = (n: number, take = 1) => Array.from({ length: n }, (_, i) => casesOf(`t${i}`, one({ take }), 40 + i)).flat().sort((a, b) => a.at - b.at);
ok('a team pattern needs five people', !teamPatterns(crowd(4), [], now).length && teamPatterns(crowd(5), [], now).some((x) => x.key === key && x.people === 5));
ok('and names nobody', !/t\d/.test(JSON.stringify(teamPatterns(crowd(6), [], now).map((x) => ({ ...x, key: '' })))));
ok('someone who opted out is left out of it', !teamPatterns(crowd(5), [{ type: 'KNOWHOW_OPT_OUT', optOut: true, actor: 't0', recordedAt: now } as unknown as KernelEvent], now).length);
ok('the chance of a count is worked out right', Math.abs(tail(8, 8, 0.5) - 1 / 256) < 1e-9 && Math.abs(tail(7, 8, 0.5) - 9 / 256) < 1e-9);
done();
