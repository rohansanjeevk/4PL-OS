// The one paid test of the reading step (#1525): the rules alone beside the rules with Claude, on clients neither has seen.
// This part holds the money and the score, and calls nothing itself: `send` and `count` are given to it, so the whole of it
// is tried with stand-ins (tests/logic/setuplivetest.ts) before a real call is made.
import { costOf, parseJson } from '../../server/ai/handler';
import { openItems, runCrew } from '../../src/kernel/setupcrew';
import { MOST_OUT, readSetup } from '../../src/kernel/setupreader';
import type { ScoreCounts } from './clientpacks';
import type { HeldOutPack } from './heldoutclients';
import { addUp, crewOn, dropped, gaz, ordersOn, scoreBilled, scoreHeldOut, TODAY, type Billed } from './scorecrew';

/** What the owner said yes to, in millionths of a dollar. A lower one can be set for a run, never a higher one. */
export const BUDGET = 6_600_000;
export type LivePack = Omit<HeldOutPack, 'key'> & { key: HeldOutPack['key'] & { billed: Record<string, Billed> } };
export interface Reply {
  text: string;
  input: number;
  output: number;
  stop: string | null;
}
export interface Api {
  /** the exact size of a prompt in tokens; free */
  count(prompt: string): Promise<number>;
  send(prompt: string): Promise<Reply>;
}
export interface Call {
  client: string;
  input: number;
  output: number;
  cost: number;
  stop: string | null;
  text: string;
  error?: string;
}
export class BudgetStop extends Error {}
/** An answer of the service that nothing was read or written for, so nothing is charged: too many requests, or overloaded. */
export class NotStarted extends Error {}
/** The service turns every call away: a wrong key, no credit, or the key's own limit. Nothing is charged, and going on is no use. */
export class TurnedAway extends Error {}

/**
 * Keeps the money. Before a call it sets aside the most the call can cost, and refuses it when that no longer fits. A call that
 * breaks off is counted at that most, since how far it got is not known.
 */
export function purse(api: Api, model: string, budget: number, onCall: (c: Call, spent: number) => void = () => {}, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {
  const most = Math.min(BUDGET, Math.max(0, budget));
  const calls: Call[] = [];
  let shut = '';
  const spent = () => calls.reduce((a, c) => a + c.cost, 0);
  const ask = (client: string) => async (prompt: string): Promise<unknown> => {
    const closed = (e: unknown) => { if (e instanceof TurnedAway) shut = e.message; return e; };
    const input = await api.count(prompt).catch((e) => Promise.reject(closed(e)));
    // a margin on the count, which is called an estimate where it is documented
    const top = costOf(model, Math.ceil(input * 1.05) + 200, MOST_OUT);
    if (spent() + top > most) throw new BudgetStop(`Stopped: $${(spent() / 1e6).toFixed(2)} is used, and the next call could cost $${(top / 1e6).toFixed(2)}, more than is left of $${(most / 1e6).toFixed(2)}.`);
    const done = (c: Omit<Call, 'client'>) => { calls.push({ client, ...c }); onCall(calls[calls.length - 1], spent()); };
    for (let go = 1; ; go++) {
      try {
        const r = await api.send(prompt);
        done({ input: r.input, output: r.output, cost: costOf(model, r.input, r.output), stop: r.stop, text: r.text });
        if (r.stop === 'refusal') throw new Refused('Claude declined to answer.');
        if (r.stop === 'max_tokens') throw new Refused('The answer was cut off at its limit.');
        return parseJson(r.text);
      } catch (e) {
        closed(e);
        if (e instanceof NotStarted && go < 4) {
          await wait(go * 15_000);
          continue;
        }
        if (!(e instanceof NotStarted) && !(e instanceof TurnedAway) && !(e instanceof Refused) && !(e instanceof SyntaxError) && !/no JSON/.test((e as Error).message)) done({ input, output: 0, cost: top, stop: null, text: '', error: (e as Error).message });
        throw e;
      }
    }
  };
  return { ask, calls, spent, most, shut: () => shut };
}
class Refused extends Error {}

export interface Row {
  id: string;
  /** orders the key says can be billed */
  can: number;
  /** false when the money ran out before this client was read to its end */
  read: boolean;
  failed?: string;
  values: { rules: ScoreCounts; both: ScoreCounts };
  bills: { rules: ScoreCounts; both: ScoreCounts };
  open: { rules: number; both: number };
  taken: number;
  refused: number;
  /** answers the checks refused that would have been right, tried one at a time */
  refusedRight: number;
  wrongValues: string[];
  wrongBills: string[];
}
export async function runLive(packs: LivePack[], money: ReturnType<typeof purse>): Promise<Row[]> {
  const known = { gaz, now: TODAY };
  const rows: Row[] = [];
  let over = false;
  for (const p of packs) {
    const files = dropped(p.files);
    const before = crewOn(p.files);
    const was = scoreHeldOut(p, before);
    let stopped = over;
    const run = over
      ? { crew: before, told: {}, checked: [], calls: [], failed: 'Not read: the budget was used up.' }
      : await readSetup(files, known, {}, async (prompt) => {
          try {
            return await money.ask(p.id)(prompt);
          } catch (e) {
            if (e instanceof BudgetStop) over = stopped = true;
            throw e;
          }
        });
    if (money.shut()) throw new TurnedAway(money.shut());
    const is = scoreHeldOut(p, run.crew);
    const bills = scoreBilled(p, ordersOn(run.crew));
    const no = run.checked.filter((c) => !c.ok);
    const refusedRight = no.filter((c) => {
      const next = runCrew(files, known, { ...run.told, answers: { ...run.told.answers, [c.id]: c.answer }, columns: { ...run.told.columns, ...(c.columns ? { [c.id.slice(5)]: { ...c.columns, src: c.src } } : {}) } });
      const x = scoreHeldOut(p, next).n;
      return x.right > is.n.right && x.wrong <= is.n.wrong;
    }).length;
    const wrong = (m: { misses: { kind: string; what: string; want: string; got: string }[] }) => m.misses.filter((x) => x.kind === 'wrong').map((x) => `${x.what}: wants ${x.want}, got ${x.got}`);
    rows.push({
      id: p.id, can: Object.values(p.key.billed).filter((b) => b.state === 'value').length, read: !stopped, ...(run.failed ? { failed: run.failed } : {}),
      values: { rules: was.n, both: is.n }, bills: { rules: scoreBilled(p, ordersOn(before)).n, both: bills.n },
      open: { rules: openItems(before).length, both: openItems(run.crew).length },
      taken: run.checked.length - no.length, refused: no.length, refusedRight,
      wrongValues: wrong(is), wrongBills: wrong(bills),
    });
  }
  return rows;
}

/** More orders billed right than the rules alone, a client at a time: the clients are drawn again, since one's orders share its files. */
export function gain(rows: Row[], draws = 4000): { more: number; lo: number; hi: number } {
  const d = rows.map((r) => r.bills.both.right - r.bills.rules.right);
  let seed = 7;
  const next = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const all = Array.from({ length: draws }, () => d.reduce((a) => a + d[Math.floor(next() * d.length)], 0)).sort((a, b) => a - b);
  return { more: d.reduce((a, x) => a + x, 0), lo: all[Math.floor(draws * 0.025)] ?? 0, hi: all[Math.floor(draws * 0.975)] ?? 0 };
}
/** The rule set in docs/SETUP_CREW.md before the test: wrong bills first, then wrong values, then whether it helps. */
export function verdict(rows: Row[]): string {
  const bills = addUp(rows.map((r) => r.bills.both));
  const added = rows.reduce((a, r) => a + Math.max(0, r.values.both.wrong - r.values.rules.wrong), 0);
  const taken = rows.reduce((a, r) => a + r.taken, 0);
  if (rows.some((r) => !r.read)) return 'Not finished: the budget was used up before every client was read, so this is no result.';
  if (bills.wrong) return `It stays off: ${bills.wrong} ${bills.wrong === 1 ? 'order' : 'orders'} billed wrong.`;
  if (added > taken / 100) return `It stays off: ${added} of the ${taken} answers taken put a wrong value in the setup, more than 1 in 100.`;
  return gain(rows).lo > 0 ? 'It passed: no wrong bill, and more orders billed right than chance between clients would give.' : 'It stays off: no wrong bill, but the gain could be chance between clients.';
}
export function report(rows: Row[], money: ReturnType<typeof purse>, model: string): string {
  const n = (f: (r: Row) => ScoreCounts) => addUp(rows.map(f));
  const [rb, bb, rv, bv] = [n((r) => r.bills.rules), n((r) => r.bills.both), n((r) => r.values.rules), n((r) => r.values.both)];
  const g = gain(rows);
  const s = (x: number) => rows.reduce((a, r) => a + [r.open.rules, r.open.both, r.taken, r.refused, r.refusedRight][x], 0);
  return [
    `### ${verdict(rows)}`, '',
    `| ${rows.length} made-up clients | Rules alone | Rules with Claude |`, '|---|---|---|',
    `| Orders billed wrong | ${rb.wrong} | ${bb.wrong} |`,
    `| Orders billed right, of ${rows.reduce((a, r) => a + r.can, 0)} that can be | ${rb.right} | ${bb.right} |`,
    `| Values right, wrong, asked, missed | ${rv.right}, ${rv.wrong}, ${rv.asked}, ${rv.missed} | ${bv.right}, ${bv.wrong}, ${bv.asked}, ${bv.missed} |`,
    `| Questions open | ${s(0)} | ${s(1)} |`, '',
    `More orders billed right: ${g.more}, 95% range ${g.lo} to ${g.hi}. Answers taken ${s(2)}, refused ${s(3)}, of which ${s(4)} would have been right.`,
    `Spent $${(money.spent() / 1e6).toFixed(2)} of $${(money.most / 1e6).toFixed(2)} in ${money.calls.length} calls to ${model}.`, '',
    '| Client | Billed right, rules | with Claude | Billed wrong | Taken, refused | Note |', '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.bills.rules.right} | ${r.bills.both.right} | ${r.bills.both.wrong} | ${r.taken}, ${r.refused} | ${r.failed ?? ''} |`),
    ...rows.flatMap((r) => [...r.wrongBills.map((w) => `- wrong bill, ${r.id} ${w}`), ...r.wrongValues.map((w) => `- wrong value, ${r.id} ${w}`)]),
  ].join('\n');
}
