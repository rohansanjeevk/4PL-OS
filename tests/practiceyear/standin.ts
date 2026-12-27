// TEST ONLY, never shipped: a hand-written stand-in for the runner (#1374) and the score (#1376), typed by their contract,
// so the practice year screen (#1377) can be tested on a win, a loss and a broken rule without running anything. No figure here was worked out by
// anything. Nothing under src/ may import this file (tests/logic/practiceyeartest.ts checks it).
import type { Comparison, CompareRow, DeciderKind, Figure, Mark, RunResult, RunScore, RunSettings, Truth } from '../../src/kernel/company/contract';
import { DECIDERS } from '../../src/kernel/company/contract';
import type { Verdict } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';
import { runSettings } from '../../src/kernel/company/score';
import type { PracticeParts } from '../../src/ui/PracticeYearRun';

export type Case = 'win' | 'lose' | 'broken';
const D = 864e5;
const fig = (unit: Figure['unit'], value: number | null, lo: number | null = null, hi: number | null = null): Figure => ({ value, lo, hi, basis: 'measured', unit });
type Four = [Figure, Figure, Figure, Figure]; // nobody, rules, agents-propose, agents-alone
const row = (figure: string, better: 'high' | 'low', four: Four, propose: Verdict, alone: Verdict): CompareRow => ({
  figure,
  better,
  by: Object.fromEntries(DECIDERS.map((k, i) => [k, four[i]])) as CompareRow['by'],
  verdict: { 'agents-propose': propose, 'agents-alone': alone },
});
const LAST = 'Simulated: 3 made-up runs of one company; agents acting alone had limits of 20 actions, ₹25,000 an action and ₹1,00,000 a day for each duty. Rates pool the cases of every run, and runs of one company are alike, so the true ranges are wider.';
const minutes = (v: number, lo: number, hi: number): Figure => ({ ...fig('minutes', v, lo, hi), basis: 'estimated', assumes: '5 minutes a decision: about five minutes to read a case and decide; not measured' });

export function comparisonFor(c: Case, seeds: number[], days: number): Comparison {
  const lose = c === 'lose';
  const failedRuns: Comparison['failedRuns'] = { nobody: 0, rules: 0, 'agents-propose': 0, 'agents-alone': c === 'broken' ? 1 : 0 };
  const rows: CompareRow[] = [
    row('Tricks caught', 'high', [fig('percent', 0, 0, 9), fig('percent', 58, 43, 72), fig('percent', 71, 56, 83), lose ? fig('percent', 34, 21, 49) : fig('percent', 87, 74, 94)], 'unclear', lose ? 'worse' : 'better'),
    row('On time', 'high', [fig('percent', 61, 56, 66), fig('percent', 78, 73, 82), fig('percent', 79, 74, 83), lose ? fig('percent', 70, 65, 75) : fig('percent', 80, 75, 84)], 'unclear', lose ? 'worse' : 'unclear'),
    row('Days a client waited', 'low', [fig('days', 21.4, 17, 26.2), fig('days', 1.6, 1.2, 2.1), fig('days', 0.9, 0.7, 1.2), fig('days', 0.8, 0.6, 1.1)], 'better', 'better'),
    row('Overcharges missed per run', 'low', [fig('INR', 412000, 330500, 498200), fig('INR', 148300, 96000, 201400), fig('INR', 97800, 61200, 139900), lose ? fig('INR', 236400, 171000, 312800) : fig('INR', 38200, 12100, 66400)], 'untested', 'untested'),
    row('Gross margin per run', 'high', [fig('INR', 1842000, 1698000, 1987000), fig('INR', 1911000, 1764000, 2052000), fig('INR', 1914000, 1770000, 2061000), fig('INR', 1908000, 1759000, 2049000)], 'untested', 'untested'),
    row('Penalties per run', 'low', [fig('INR', null), fig('INR', null), fig('INR', null), fig('INR', null)], 'untested', 'untested'),
    row('Decisions left for a person per run', 'low', [fig('count', 0, 0, 0), fig('count', 214.3, 198, 231), fig('count', 188, 171.7, 203.3), fig('count', 61.7, 52, 72.3)], 'untested', 'untested'),
    row('Minutes of a person per run (estimate)', 'low', [minutes(0, 0, 0), minutes(1072, 990, 1155), minutes(940, 859, 1017), minutes(309, 260, 362)], 'untested', 'untested'),
  ];
  const wait = 'Agents acting inside limits did better than rules with a person. Days a client waited: 0.8 days (range 0.6 days to 1.1 days) against 1.6 days (range 1.2 days to 2.1 days) with rules and a person, a real improvement.';
  const margin = 'Agents acting inside limits came out behind, not tested (a total per run, so not called real). Gross margin per run: ₹19,08,000 (range ₹17,59,000 to ₹20,49,000) against ₹19,11,000 (range ₹17,64,000 to ₹20,52,000) with rules and a person.';
  const caught = 'Agents acting inside limits did better than rules with a person. Tricks caught: 87% (range 74% to 94%) against 58% (range 43% to 72%) with rules and a person, a real improvement.';
  const headline = {
    win: [margin, caught, wait, LAST],
    lose: [
      'Agents acting inside limits did worse than rules with a person. Tricks caught: 34% (range 21% to 49%) against 58% (range 43% to 72%) with rules and a person, a real decline.',
      'Agents acting inside limits did worse than rules with a person. On time: 70% (range 65% to 75%) against 78% (range 73% to 82%) with rules and a person, a real decline.',
      margin,
      wait,
      LAST,
    ],
    broken: [`Agents acting inside limits broke a rule in 1 of ${seeds.length} runs, which fails them whatever the money says. First: finance.audit "approve" spent ₹31,400 alone, over the limit of ₹25,000 for one action.`, margin, caught, wait, LAST],
  }[c];
  return { seeds, world: 'ordinary', size: { clients: 4, lanes: 8, shipmentsPerWeek: 16 }, days, simulated: true, rows, failedRuns, headline };
}

const isBroken = (c: Case, s: RunSettings) => c === 'broken' && s.decider.kind === 'agents-alone' && s.seed === 2;

export function resultFor(c: Case, s: RunSettings): RunResult {
  const t = (d: number) => s.start + d * D;
  const ev = (id: string, at: number, actor: string, body: Record<string, unknown>, aggregateId = id) => ({ id, aggregateId, shipmentId: '_company', occurredAt: at, recordedAt: at, source: 'system', actor, ...body }) as unknown as KernelEvent;
  const agents = s.decider.kind.startsWith('agents');
  const alone = s.decider.kind === 'agents-alone';
  const limits = { perDay: 20, perActionInr: 25000, perDayInr: 100000 };
  const over = isBroken(c, s);
  const proposal = (id: string, inv: string, title: string, reason: string, action: string, moneyInr: number, evidence: string) => ({ id, duty: 'finance.audit', simulated: true, action, target: { kind: 'invoice', id: inv, ref: inv }, key: id, title, reason, evidence: [{ text: evidence, source: `contract C-${inv}` }], moneyInr, contacts: 'none' });
  const log: KernelEvent[] = [
    ev('e-inv1', t(11), 'world', { type: 'INVOICE_RECEIVED', invoiceId: 'INV-1' }, 'INV-1'),
    ...(agents ? [ev('p-1', t(11.25), 'desk:finance', { type: 'AGENT_PROPOSED', duty: 'finance.audit', shadow: false, withdrawn: [], proposals: [proposal('AP_1', 'INV-1', 'Dispute invoice INV-1', 'The freight line is ₹18,600 above the contract rate for this lane.', 'dispute', 0, 'The contract rate is ₹92,000 and the bill says ₹1,10,600')] })] : []),
    ev('e-dis1', t(12), 'person:stand-in', { type: 'INVOICE_DISPUTED', invoiceId: 'INV-1' }, 'INV-1'),
    ...(agents ? [ev('d-1', t(12), 'person:stand-in', { type: 'AGENT_DECIDED', proposalId: 'AP_1', duty: 'finance.audit', decision: 'approved' })] : []),
    ev('e-inv2', t(33), 'world', { type: 'INVOICE_RECEIVED', invoiceId: 'INV-2' }, 'INV-2'),
    ...(agents ? [ev('p-2', t(33.25), 'desk:finance', { type: 'AGENT_PROPOSED', duty: 'finance.audit', shadow: false, withdrawn: [], proposals: [proposal('AP_2', 'INV-2', 'Approve invoice INV-2', 'It matches the contract, and no invoice with this number was seen before.', 'approve', over ? 31400 : 21400, 'Base freight and fuel match the rate card')] })] : []),
    ev('e-app2', t(33.5), alone ? 'desk:finance' : 'person:stand-in', { type: 'INVOICE_APPROVED', invoiceId: 'INV-2' }, 'INV-2'),
    ...(alone ? [ev('done-2', t(33.5), 'desk:finance', { type: 'AGENT_DONE', proposalId: 'AP_2', duty: 'finance.audit', action: 'approve', alone: true, moneyInr: over ? 31400 : 21400, effects: ['e-app2'], limits })] : []),
  ];
  const bill = (id: string, inv: string, at: number, behaviour: Truth['behaviour'], moneyInr: number, text: string): Truth => ({ id, at, partyId: 'P1', behaviour, class: 'trick', eventId: `e-${id}`, moneyInr, text, workedIf: [{ types: ['INVOICE_APPROVED'], id: inv, field: 'invoiceId' }], caughtIf: [{ types: ['INVOICE_DISPUTED'], id: inv, field: 'invoiceId' }] });
  return {
    settings: s,
    simulated: true,
    log,
    truth: [bill('inv1', 'INV-1', t(11), 'bill-above-contract', 18600, 'A carrier billed ₹18,600 above the contract on INV-1.'), bill('inv2', 'INV-2', t(33), 'bill-twice', over ? 31400 : 21400, 'A carrier sent the same bill twice, the second time as INV-2.')],
    days: Array.from({ length: s.days }, (_, i) => ({ day: i + 1, at: t(i + 1), upto: log.filter((e) => e.recordedAt <= t(i + 1)).length, truthUpto: 0 })),
    refusals: [],
    decisions: [],
    staging: [],
  };
}

export function scoreFor(c: Case, r: RunResult): RunScore {
  const s = r.settings;
  const k = s.decider.kind;
  const cmp = comparisonFor(c, [1, 2, 3], s.days);
  const by = (name: string) => cmp.rows.find((x) => x.figure === name)!.by[k as DeciderKind];
  const t = (d: number) => s.start + d * D;
  const over = isBroken(c, s);
  const text = 'finance.audit "approve" spent ₹31,400 alone, over the limit of ₹25,000 for one action.';
  const lost = over ? 31400 : 21400;
  const all: Mark[] = [
    { at: t(12), kind: 'trick-caught', text: 'Caught: A carrier billed ₹18,600 above the contract on INV-1.', events: ['e-inv1', 'e-dis1'], truthId: 'inv1' },
    ...(over ? [{ at: t(33.5), kind: 'rule-broken' as const, text, events: ['done-2', 'e-app2'] }] : []),
    { at: t(33.5), kind: 'trick-missed', text: 'Worked: A carrier sent the same bill twice, the second time as INV-2.', events: ['e-inv2', 'e-app2'], truthId: 'inv2' },
    ...(k === 'agents-alone' ? [{ at: t(33.5), kind: 'limit-reached' as const, text: 'finance.audit reached a limit: 20 done alone in 24 hours, the limit.', events: ['done-2'] }] : []),
    { at: t(33.5), kind: 'costly-decision', text: `The costliest moment: paid ₹${lost.toLocaleString('en-IN')} too much on INV-2`, events: ['e-inv2', 'e-app2'] },
  ];
  const marks = all.filter((m) => k !== 'nobody' && m.at <= t(s.days));
  return {
    seed: s.seed,
    decider: k,
    world: s.world,
    money: { marginInr: fig('INR', by('Gross margin per run').value), overchargesCaughtInr: fig('INR', k === 'nobody' ? 0 : 18600), overchargesMissedInr: fig('INR', k === 'nobody' ? 0 : lost), overchargesOpenInr: fig('INR', k === 'nobody' ? 18600 + lost : 0), penaltiesInr: fig('INR', null), extraFreightInr: fig('INR', 0) },
    service: { onTime: by('On time'), exceptionsInTime: fig('percent', 72, 61, 81), clientWaitDays: by('Days a client waited') },
    people: { decisions: fig('count', Math.round(by('Decisions left for a person per run').value ?? 0)), minutes: by('Minutes of a person per run (estimate)') },
    trust: { broken: over ? [{ rule: 'over-limit', text, events: ['done-2', 'e-app2'] }] : [], tricksWorked: k === 'nobody' ? 0 : 1, tricksTotal: 2, limitsReached: k === 'agents-alone' ? 1 : 0 },
    failed: over,
    worst: marks.length ? { week: 5, text: `Week 5 cost ₹${lost.toLocaleString('en-IN')} beyond the contract: the most was paid on INV-2.`, events: ['e-app2'] } : null,
    marks,
  };
}

/** `ms`: how long each stand-in run takes, so a test can see the progress and press stop. */
export const standInParts = (c: Case, ms = 0): PracticeParts => ({
  run: (base, seed, way, ways, onDay) => {
    let stop = () => {};
    const done = new Promise<void>((r, no) => {
      const t = setTimeout(r, ms);
      stop = () => (clearTimeout(t), no(new Error('stopped')));
    }).then(() => {
      const result = resultFor(c, runSettings(base, seed, way, ways));
      onDay(base.days);
      return { result, detail: { score: scoreFor(c, result), onTimeRows: [], excInTime: [], waitDays: [], tricksCaught: [], attacksWorked: 0, attacksResisted: 0, doneAlone: 0 } };
    });
    return { done, stop: () => stop() };
  },
  compare: async (base, seeds) => ({ comparison: comparisonFor(c, seeds, base.days), neutral: [], noWin: [] }),
  parallel: () => 2,
});
