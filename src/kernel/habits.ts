// How a person usually decides (#1413), read from decisions already in the log, so that the choice they nearly always make
// can be offered first. It moves a choice up a list and says why. It never decides, approves, ticks or hides anything.
//
//   case      one decision a person made, with the choice the OS put first at the time. Two areas for now:
//             plan      a move the twin priced for a client's shipments: paid for, or left out (ops.ts)
//             invoice   a charge above or outside the contract: disputed, accepted, or approved as billed (audit.ts). Never
//                       one billed twice. "Approve as billed" is never moved up, only said, with what it has cost
//             price     a carrier's bid above the agreed rate: awarded, countered, or not awarded (habitmore.ts)
//             agent     an agent's proposal: agreed to, done another way, or refused (habitmore.ts)
//             Never one an agent or the room made alone, and never one where the choices cannot be read from the record
//   kind      what is counted together: the move or charge for one client or carrier, and the move or charge for everyone
//   pattern   at least MIN_N decisions on MIN_DAYS days, SHARE of them the same way, and unlikely to be chance once every
//             kind looked at in its area is allowed for (Benjamini-Hochberg). For one client or carrier "by chance" is half, or what
//             the person does for all the others (from MIN_N decisions) if that is more: a habit for one must differ from the habit for everyone.
//             For everyone together it is LEAN, so that leaning one way is not called a habit
//   asked     five times running the same way, before there is a pattern: the screen may ask once whether to offer it first.
//             A yes is the person's setting (HABIT_SET) and is never called learned
//
//   firm      also unlikely to be chance once every kind in every area is allowed for together. Only then does refusing move a
//             proposal down its list, since that costs attention on work an agent thinks matters. Below it, it is only listed
//
// Three guards against habits that are not there. A choice the OS already puts first is not offered: that is our own
// default coming back. A choice made while it was being offered first is not new evidence, though going against it is.
// And one busy afternoon is not a habit: at most DAY_CAP decisions of a kind count from one day.
//
// A pattern whose outcomes on record are worse than the other choice's is listed with that warning and not offered first.
// Pure: reads projections, writes nothing. It says what was decided, never how fast or how well a person works.
import type { KernelEvent, ShipmentState } from './types';
import { CHARGE_LABEL, conv, type ChargeCode, type InvoiceState, type LineMatch } from './audit';
import { FLAGGED } from './dispute';
import { LEVER, type LeverKind } from './mitigate';
import { AGENT, type Plan, type PlanAction } from './ops';
import { DUTIES } from './agents/registry';
import { onTime } from './analytics';
import { isPerson, optedOut } from './knowhow';
import { isDesk, type DutyId } from './agents/contract';
import { MIN_N, turnedOut, wilson, type Verdict } from './metrics';
import { CLIENT, PARTY } from './ref';

const D = 864e5;
const IST = 5.5 * 36e5;
export const MIN_DAYS = 3;
export const SHARE = 0.75;
export const DAY_CAP = 3;
export const WINDOW_DAYS = 180;
/** The share of patterns shown that may be chance. Checked by simulation in tests/logic/habitstest.ts, looking after every decision. */
export const FALSE_SHARE = 0.01;
/** For every client or carrier together there are many decisions, so a mild lean would beat a coin toss: it must beat this. */
export const LEAN = 0.65;
export const ASK_RUN = 5;
export const TEAM_MIN = 5;

export type Choice = 'take' | 'leave' | 'dispute' | 'accept' | 'approve' | 'award' | 'counter' | 'pass' | 'agree' | 'change' | 'refuse';
export interface DecisionCase {
  id: string;
  key: string;
  /** the client or carrier it was for; '*' when one decision covered several */
  of: string;
  by: string;
  at: number;
  choice: Choice;
  /** what the OS put first */
  first: Choice;
  /** what it was about, for the list behind a pattern */
  ref: string;
  /** did it turn out well: delivered on time, or money came back; null while not known */
  good: boolean | null;
  /** what the choice cost, INR: the price of the moves paid for */
  costInr: number;
  /** for a carrier charge: how far it was above the contract, INR, whatever was then chosen */
  overInr?: number;
}
export const planKey = (kind: LeverKind, clientId = '*') => `plan|${kind}|${clientId}`;
export const invoiceKey = (code: ChargeCode, partyId = '*') => `invoice|${code}|${partyId}`;
export const wideOf = (key: string) => [...key.split('|').slice(0, 2), '*'].join('|');
export const isWide = (key: string) => key.endsWith('|*');
/** "Any client" must not be one client under another name: no more than ONE_SHARE of its decisions may be for the same one. */
const ONE_SHARE = 0.6;
function broad(cases: readonly DecisionCase[]): boolean {
  const n = new Map<string, number>();
  for (const c of cases) if (c.of !== '*') n.set(c.of, (n.get(c.of) ?? 0) + 1);
  return Math.max(0, ...n.values()) <= ONE_SHARE * cases.length;
}
export const human = (id: string) => isPerson(id) && !isDesk(id);

/**
 * A charge above what the contract gives. A line billed twice, or by a carrier that did not carry the load, has nothing to be
 * compared with (no expected amount): paying one is never a habit to learn or to offer.
 */
export const comparable = (m: Pick<LineMatch, 'variance' | 'expected'>) => m.variance > 0 && m.expected != null;

/** How far an invoice's lines for one charge are above the contract, INR. */
export const overOf = (i: InvoiceState, code: ChargeCode) => conv(i.matches.filter((m) => m.code === code && comparable(m)).reduce((a, m) => a + m.variance, 0), i.ccy, 'INR');

// ---------- the reader ----------
/** Every decision a person made that can be read with the choices it had, oldest first. */
export function decisionCases(inp: { events: readonly KernelEvent[]; invoices: readonly InvoiceState[]; ships: ReadonlyMap<string, ShipmentState> }): DecisionCase[] {
  const out: DecisionCase[] = [];
  const plans = new Map<string, Plan>();
  const decided = new Map<string, { by: string; at: number; taken: Set<string> }>(); // by the first plan of a chain
  const alone = new Map<string, Set<string>>();
  type Act = { at: number; by: string; what: Choice; lines?: Set<number> };
  const acts = new Map<string, Act[]>();
  const act = (id: string, a: Act) => (acts.has(id) ? acts.get(id)!.push(a) : void acts.set(id, [a]));
  for (const e of inp.events) {
    if (e.type === 'OPS_PLAN') plans.set(e.plan.id, e.plan);
    else if (e.type === 'OPS_PLAN_DECIDED') {
      const p = plans.get(e.planId);
      if (!p) continue;
      const root = p.revises ?? p.id;
      if (e.auto || !human(e.actor)) alone.set(root, new Set([...(alone.get(root) ?? []), ...e.approved]));
      else {
        const d = decided.get(root);
        decided.set(root, { by: d?.by ?? e.actor, at: d?.at ?? e.recordedAt, taken: new Set([...(d?.taken ?? []), ...e.approved]) });
      }
    } else if (e.type === 'INVOICE_LINE_OVERRIDE') act(e.invoiceId, { at: e.recordedAt, by: e.actor, what: 'accept', lines: new Set([e.line]) });
    else if (e.type === 'INVOICE_DISPUTED') act(e.invoiceId, { at: e.recordedAt, by: e.actor, what: 'dispute', lines: new Set(e.lines) });
    else if (e.type === 'INVOICE_APPROVED') act(e.invoiceId, { at: e.recordedAt, by: e.actor, what: 'approve' });
  }

  for (const [root, d] of decided) {
    const p = plans.get(root);
    if (!p?.candidates?.length) continue; // an older plan did not keep what it had to choose from
    const was = alone.get(root);
    const put = new Set(p.actions.map((a) => a.id));
    const add = (key: string, all: PlanAction[]) => {
      // the moves the room put in its plan are the question; those it left out are, only where it put none of the kind
      const firsts = all.filter((c) => put.has(c.id));
      const cands = firsts.length ? firsts : all;
      const taken = cands.filter((c) => d.taken.has(c.id));
      if (taken.length && taken.length < cands.length) return; // some taken and some left is not one choice
      const ends = [...new Set(cands.map((c) => c.sid))].map((id) => inp.ships.get(id));
      const good = ends.every((s) => s?.actualDelivery) ? ends.every((s) => onTime(s!)) : null;
      const whose = new Set(cands.map((c) => c.clientId));
      out.push({ id: `${root}|${key}`, key, of: whose.size === 1 ? [...whose][0] : '*', by: d.by, at: d.at, choice: taken.length ? 'take' : 'leave', first: firsts.length ? 'take' : 'leave', ref: `${p.ref}, ${[...new Set(cands.map((c) => c.ref))].join(', ')}`, good, costInr: taken.reduce((a, c) => a + c.costInr, 0) });
    };
    const groups = new Map<string, PlanAction[]>();
    for (const c of p.candidates) {
      if (was?.has(c.id)) continue;
      for (const key of [planKey(c.kind, c.clientId), planKey(c.kind)]) groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    for (const [key, cands] of groups) add(key, cands);
  }

  for (const i of inp.invoices) {
    const list = acts.get(i.id);
    if (!list) continue;
    const codes = new Map<ChargeCode, Set<number>>();
    // a line a person accepted keeps the difference it was flagged for
    for (const m of i.matches) if (comparable(m) && (FLAGGED.has(m.status) || m.status === 'accepted')) codes.set(m.code, new Set([...(codes.get(m.code) ?? []), m.n]));
    for (const [code, lines] of codes) {
      const a = list.filter((x) => !x.lines || [...x.lines].some((n) => lines.has(n))).sort((x, y) => x.at - y.at)[0];
      if (!a || !human(a.by)) continue;
      const over = i.status === 'Approved' || i.status === 'Exported';
      const good = !over ? null : a.what === 'dispute' ? (i.credit == null ? false : i.credit > 0) : false;
      for (const key of [invoiceKey(code, i.partyId), invoiceKey(code)]) out.push({ id: `${i.id}|${key}`, key, of: i.partyId, by: a.by, at: a.at, choice: a.what, first: 'dispute', ref: i.number, good, costInr: 0, overInr: overOf(i, code) });
    }
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

// ---------- a person's own settings ----------
export interface Setting {
  /** switched off by the person */
  off: boolean;
  /** what they asked to be offered first */
  first?: Choice;
  /** they were asked once, whatever they said */
  asked: boolean;
}
type SetEvent = { at: number; key: string; state: 'off' | 'on' | 'first' | 'no'; choice?: Choice };
export const settingsOf = (events: readonly KernelEvent[], who: string): SetEvent[] => {
  const out: SetEvent[] = [];
  for (const e of events) if (e.type === 'HABIT_SET' && e.actor === who) out.push({ at: e.recordedAt, key: e.key, state: e.state, ...(e.choice ? { choice: e.choice as Choice } : {}) });
  return out.sort((a, b) => a.at - b.at);
};
function apply(s: Setting | undefined, e: SetEvent): Setting {
  const was = s ?? { off: false, asked: false };
  if (e.state === 'first') return { off: false, asked: true, ...(e.choice ? { first: e.choice } : {}) };
  if (e.state === 'no') return { ...was, asked: true };
  return e.state === 'off' ? { off: true, asked: true } : { ...was, off: false };
}

// ---------- the test ----------
const fact = [0];
const lf = (n: number) => {
  for (let i = fact.length; i <= n; i++) fact[i] = fact[i - 1] + Math.log(i);
  return fact[n];
};
/** The chance of k or more out of n at a rate of p. */
export function tail(k: number, n: number, p: number): number {
  let s = 0;
  for (let i = k; i <= n; i++) s += Math.exp(lf(n) - lf(i) - lf(n - i) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  return Math.min(1, s);
}
interface Read {
  key: string;
  choice: Choice;
  k: number;
  n: number;
  days: number;
  p: number;
  cases: DecisionCase[];
}
const dayOf = (t: number) => Math.floor((t + IST) / D);
/** The cases of one kind that count: inside the window, at most DAY_CAP from one day, the earliest of each day. */
function counted(cases: readonly DecisionCase[], now: number): DecisionCase[] {
  const per = new Map<number, number>();
  return cases.filter((c) => {
    if (c.at < now - WINDOW_DAYS * D) return false;
    const n = (per.get(dayOf(c.at)) ?? 0) + 1;
    per.set(dayOf(c.at), n);
    return n <= DAY_CAP;
  });
}
function top(cases: readonly DecisionCase[]): [Choice, number] {
  const n = new Map<Choice, number>();
  for (const c of cases) n.set(c.choice, (n.get(c.choice) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
}
interface Tally {
  cases: DecisionCase[];
  n: Map<Choice, number>;
  days: number;
  /** when its oldest decision leaves the window, so it is counted again only then or when one is added */
  until: number;
}
type Tallies = Map<string, Tally>;
function tallyOf(all: readonly DecisionCase[], now: number): Tally {
  const cases = counted(all, now);
  const n = new Map<Choice, number>();
  for (const c of cases) n.set(c.choice, (n.get(c.choice) ?? 0) + 1);
  return { cases, n, days: new Set(cases.map((c) => dayOf(c.at))).size, until: cases.length ? cases[0].at + WINDOW_DAYS * D : Infinity };
}
/** Every kind with enough decisions to be looked at, with how likely its count is by chance. */
function readings(groups: ReadonlyMap<string, DecisionCase[]>, tallies: Tallies, now: number): Read[] {
  const family = new Map<string, { n: number; by: Map<Choice, number> }>();
  for (const [key, all] of groups) {
    let t = tallies.get(key);
    if (!t || t.until < now) tallies.set(key, (t = tallyOf(all, now)));
    if (isWide(key)) continue;
    const f = family.get(wideOf(key)) ?? { n: 0, by: new Map<Choice, number>() };
    f.n += t.cases.length;
    for (const [c, k] of t.n) f.by.set(c, (f.by.get(c) ?? 0) + k);
    family.set(wideOf(key), f);
  }
  const out: Read[] = [];
  for (const [key, t] of tallies) {
    const n = t.cases.length;
    if (n < MIN_N || t.days < MIN_DAYS || (isWide(key) && !broad(t.cases))) continue;
    const [choice, k] = [...t.n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    let chance = isWide(key) ? LEAN : 0.5;
    if (!isWide(key)) {
      const f = family.get(wideOf(key))!;
      // fewer than MIN_N for the others is too few to say what this person does for them
      if (f.n - n >= MIN_N) chance = Math.min(0.95, Math.max(chance, (f.by.get(choice)! - k + 1) / (f.n - n + 2)));
    }
    out.push({ key, choice, k, n, days: t.days, p: Math.min(1, 2 * tail(k, n, chance)), cases: t.cases });
  }
  return out;
}
const strong = (r: Read) => r.k / r.n >= SHARE;
/** Our own default coming back: most of these had this choice first already. */
const echo = (r: Read) => r.cases.filter((c) => c.first === r.choice).length * 2 > r.n;
/** The kinds whose count stands out, allowing for how many of its area were looked at. Each area by itself, so that answering
 *  agents does not make a habit about invoices harder to see; the test measures what that costs over all areas together. */
function stand(rs: Read[]): Read[] {
  const areas = new Map<string, Read[]>();
  for (const r of rs) areas.set(r.key.split('|')[0], [...(areas.get(r.key.split('|')[0]) ?? []), r]);
  return [...areas.values()].flatMap(standIn);
}
function standIn(rs: Read[]): Read[] {
  const s = [...rs].sort((a, b) => a.p - b.p);
  let m = 0;
  s.forEach((r, i) => {
    if (r.p <= (FALSE_SHARE * (i + 1)) / s.length) m = i + 1;
  });
  return s.slice(0, m).filter((r) => strong(r) && !echo(r));
}

export interface Pattern {
  key: string;
  choice: Choice;
  k: number;
  n: number;
  days: number;
  lo: number;
  hi: number;
  cases: DecisionCase[];
  off: boolean;
  /** it stands out among every kind of every area too, not only its own */
  firm: boolean;
  outcome: OutcomeNote | null;
}
export interface Run {
  key: string;
  choice: Choice;
  n: number;
}
export interface Habits {
  who: string;
  /** decisions of the person that could be read, one for each move or charge */
  read: number;
  /** kinds with enough decisions to be looked at */
  looked: number;
  patterns: Pattern[];
  settings: Map<string, Setting>;
  /** the same choice ASK_RUN times running: the screen may ask */
  runs: Map<string, Run>;
  /** every kind that was ever offered along the way, for checking how often one is invented */
  ever: Set<string>;
  /** every kind of proposal that was ever listed last by itself along the way */
  down: Set<string>;
}
/** Whether a pattern changes the order: refusing needs the higher bar. */
const acts = (choice: Choice, firm: boolean) => choice !== 'refuse' || firm;
export const changesOrder = (p: Pick<Pattern, 'choice' | 'firm'>) => movesUp(p.choice) && acts(p.choice, p.firm);
/**
 * One person's patterns now. The decisions are replayed in order, because whether one is evidence depends on what was
 * being offered when it was made.
 */
export function habitsOf(who: string, all: readonly DecisionCase[], sets: readonly SetEvent[], now: number, others: readonly DecisionCase[] = all): Habits {
  const mine = all.filter((c) => c.by === who && c.at <= now);
  const groups = new Map<string, DecisionCase[]>();
  const settings = new Map<string, Setting>();
  let offered = new Map<string, Choice>();
  let firm = new Set<string>();
  const ever = new Set<string>();
  const down = new Set<string>();
  const tallies: Tallies = new Map();
  let si = 0;
  const upTo = (t: number) => {
    for (; si < sets.length && sets[si].at <= t; si++) settings.set(sets[si].key, apply(settings.get(sets[si].key), sets[si]));
  };
  const offeredFor = (key: string): Choice | undefined => {
    const s = settings.get(key);
    if (s?.first || s?.off) return s.first;
    const c = offered.get(key);
    return c && acts(c, firm.has(key)) ? c : undefined; // one only listed was not offered, so following it is still evidence
  };
  const refresh = (t: number) => {
    const rs = readings(groups, tallies, t);
    const next = new Map(stand(rs).map((r) => [r.key, r.choice]));
    // one that is shown stays while it still holds by itself, so it does not come and go as other kinds are added
    for (const r of rs) if (offered.get(r.key) === r.choice && r.p < 0.05 && strong(r) && !echo(r)) next.set(r.key, r.choice);
    offered = next;
    firm = new Set(standIn(rs).map((r) => r.key));
    for (const [k, c] of next) if (c === 'refuse' && firm.has(k)) down.add(k);
    for (const k of next.keys()) ever.add(k);
    return rs;
  };
  for (let i = 0; i < mine.length; ) {
    const t = mine[i].at;
    upTo(t);
    // what one press decided is read together, against what was offered before it
    const batch: DecisionCase[] = [];
    for (; i < mine.length && mine[i].at === t; i++) batch.push(mine[i]);
    for (const c of batch) {
      const said = offeredFor(c.key) ?? offeredFor(wideOf(c.key));
      if (said === c.choice && c.first !== c.choice && movesUp(c.choice)) continue;
      const g = groups.get(c.key);
      if (g) g.push(c);
      else groups.set(c.key, [c]);
      tallies.delete(c.key);
    }
    refresh(t);
  }
  upTo(now);
  const rs = refresh(now);
  const patterns = rs
    .filter((r) => offered.get(r.key) === r.choice)
    .map((r): Pattern => {
      const [lo, hi] = wilson(r.k, r.n);
      return { key: r.key, choice: r.choice, k: r.k, n: r.n, days: r.days, lo, hi, cases: r.cases, off: !!settings.get(r.key)?.off, firm: firm.has(r.key), outcome: outcomeOf(r.key, r.choice, others) };
    })
    .sort((a, b) => b.k / b.n - a.k / a.n || b.n - a.n || a.key.localeCompare(b.key));
  const runs = new Map<string, Run>();
  for (const [key, cases] of groups) {
    const last = cases.filter((c) => c.at >= now - WINDOW_DAYS * D).slice(-ASK_RUN);
    if (isWide(key) && !broad(last)) continue;
    if (last.length === ASK_RUN && last.every((c) => c.choice === last[0].choice) && new Set(last.map((c) => dayOf(c.at))).size >= MIN_DAYS) runs.set(key, { key, choice: last[0].choice, n: ASK_RUN });
  }
  return { who, read: mine.length, looked: rs.length, patterns, settings, runs, ever, down };
}

// ---------- how it turned out ----------
export interface OutcomeNote {
  chosen: { good: number; n: number };
  other: { good: number; n: number };
  verdict: Verdict;
  costInr: number;
}
/** What followed this choice against the other choices, over everybody's cases of the kind. Null until both have MIN_N known. */
export function outcomeOf(key: string, choice: Choice, cases: readonly DecisionCase[]): OutcomeNote | null {
  const known = cases.filter((c) => c.key === key && c.good != null);
  const sum = (xs: DecisionCase[]) => ({ good: xs.filter((c) => c.good).length, n: xs.length });
  const mine = known.filter((c) => c.choice === choice);
  const chosen = sum(mine);
  const other = sum(known.filter((c) => c.choice !== choice));
  if (chosen.n < MIN_N || other.n < MIN_N) return null;
  return { chosen, other, verdict: turnedOut(chosen, other), costInr: mine.reduce((a, c) => a + c.costInr, 0) };
}

// ---------- at the moment of deciding ----------
export type Offer =
  | { why: 'learned'; key: string; choice: Choice; pattern: Pattern }
  | { why: 'asked'; key: string; choice: Choice; outcome: OutcomeNote | null }
  /** a question, not an offer: nothing moves until the person says yes */
  | { why: 'ask'; key: string; choice: Choice; n: number };
/** The most a person accepted above the contract in the cases of this kind, INR: a larger one is not what they are used to. */
export const mostAccepted = (cases: readonly DecisionCase[], who: string, key: string) => Math.max(0, ...cases.filter((c) => c.by === who && c.key === key && c.choice === 'accept').map((c) => c.overInr ?? 0));
/** Whether a choice pays more than was agreed. */
export const paysOver = (c: Choice) => c === 'approve' || c === 'award';
/** What that has cost above the contract or the agreed rate, INR, in the cases a pattern counts. */
export const paidOver = (p: Pattern) => p.cases.filter((c) => paysOver(c.choice)).reduce((a, c) => a + (c.overInr ?? 0), 0);
/** Paying a bill as it stands, or a price above the agreed one, is never put first: the line only says what it has cost. Nor is
 *  agreeing with an agent. Refusing moves a proposal down its list, and countering a price moves up. */
const SAID_ONLY = new Set<Choice>(['approve', 'award', 'pass', 'agree', 'change']);
export const movesUp = (c: Choice) => !SAID_ONLY.has(c);
/** What to put first for a decision of this kind, and why; null to leave the order alone. `first` is what is first now. */
export function offerFor(h: Habits, key: string, first: Choice, cases: readonly DecisionCase[] = []): Offer | null {
  for (const x of [key, wideOf(key)]) {
    const s = h.settings.get(x);
    if (s?.first) return s.first === first || !movesUp(s.first) ? null : { why: 'asked', key: x, choice: s.first, outcome: outcomeOf(x, s.first, cases) };
    if (s?.off) {
      if (x === key) return null; // off for this client or carrier: the wider pattern does not come in by the back door
      continue;
    }
    const p = h.patterns.find((q) => q.key === x && acts(q.choice, q.firm));
    if (p) return p.choice === first || (movesUp(p.choice) && p.outcome?.verdict === 'worse') ? null : { why: 'learned', key: x, choice: p.choice, pattern: p };
  }
  for (const x of [key, wideOf(key)]) {
    const r = h.runs.get(x);
    if (r && movesUp(r.choice) && r.choice !== first && !h.settings.get(x)?.asked && outcomeOf(x, r.choice, cases)?.verdict !== 'worse') return { why: 'ask', key: x, choice: r.choice, n: r.n };
  }
  return null;
}

// ---------- the team, for a lead ----------
export interface TeamPattern {
  key: string;
  choice: Choice;
  k: number;
  n: number;
  people: number;
  lo: number;
  hi: number;
}
/** What the team usually does, never who: at least TEAM_MIN people, most of them leaning the same way, nobody counting for more than MIN_N. */
export function teamPatterns(cases: readonly DecisionCase[], events: readonly KernelEvent[], now: number): TeamPattern[] {
  const out = optedOut(events);
  const groups = new Map<string, Map<string, DecisionCase[]>>();
  for (const c of cases) {
    if (out.has(c.by) || c.at < now - WINDOW_DAYS * D) continue;
    const g = groups.get(c.key) ?? new Map<string, DecisionCase[]>();
    g.set(c.by, [...(g.get(c.by) ?? []), c]);
    groups.set(c.key, g);
  }
  const rs: (Read & { people: number })[] = [];
  for (const [key, by] of groups) {
    if (by.size < TEAM_MIN) continue;
    const each = [...by.values()].map((x) => counted(x, now).slice(-MIN_N));
    const list = each.flat();
    const days = new Set(list.map((c) => dayOf(c.at))).size;
    if (list.length < MIN_N || days < MIN_DAYS || (isWide(key) && !broad(list))) continue;
    const [choice, k] = top(list);
    if (each.filter((x) => top(x)[0] === choice).length < 0.8 * by.size) continue;
    rs.push({ key, choice, k, n: list.length, days, p: Math.min(1, 2 * tail(k, list.length, 0.5)), cases: list, people: by.size });
  }
  return (stand(rs) as typeof rs).map((r) => {
    const [lo, hi] = wilson(r.k, r.n);
    return { key: r.key, choice: r.choice, k: r.k, n: r.n, people: r.people, lo, hi };
  });
}

// ---------- words ----------
/** How far a bid is above the agreed rate. Fixed, so that no line is drawn to fit somebody's history. */
export type Band = 'some' | 'much';
export const BAND_PCT = 5;
const BAND_TEXT: Record<Band, string> = { some: `up to ${BAND_PCT}% above`, much: `more than ${BAND_PCT}% above` };
/** "Express final leg for Aurum", "Detention from TCI Freight", "Detention from any carrier" */
export function kindText(key: string): string {
  const [area, what, who] = key.split('|');
  if (area === 'plan') return `${LEVER[what as LeverKind]?.label ?? what} for ${who === '*' ? 'any client' : (CLIENT[who]?.short ?? who)}`;
  if (area === 'price') return `Bids ${BAND_TEXT[what as Band]} the agreed rate from ${who === '*' ? 'any carrier' : (PARTY[who]?.name ?? who)}`;
  if (area === 'agent') {
    const [duty, action] = what.split(':');
    return `“${DUTIES[duty as DutyId]?.actions[action]?.label ?? action}”, proposed by ${AGENT[DUTIES[duty as DutyId]?.agent]?.name ?? 'an agent'}, for ${who === '*' ? 'anyone' : (CLIENT[who]?.short ?? PARTY[who]?.name ?? who)}`;
  }
  return `${CHARGE_LABEL[what as ChargeCode] ?? what} above the contract from ${who === '*' ? 'any carrier' : (PARTY[who]?.name ?? who)}`;
}
const DID: Record<Choice, string> = { take: 'paid for it', leave: 'left it out', dispute: 'disputed it', accept: 'accepted the line', approve: 'approved it as billed', award: 'awarded it', counter: 'asked for a better price', pass: 'did not award it', agree: 'agreed', change: 'did something else', refuse: 'refused' };
export const didText = (c: Choice) => DID[c];
export const GOOD_TEXT = (key: string) => (key.startsWith('plan') ? 'arrived on time' : 'brought money back');
export function outcomeText(key: string, choice: Choice, o: OutcomeNote): string {
  const [a, b] = [`${o.chosen.good} of ${o.chosen.n}`, `${o.other.good} of ${o.other.n}`];
  const said = `When someone ${DID[choice]}, ${a} ${GOOD_TEXT(key)}; with another choice, ${b} did.`;
  if (o.verdict === 'worse') return `This choice has turned out worse. ${said} The cases may differ, so this does not prove the choice caused it.`;
  if (o.verdict === 'better') return `This choice has turned out better. ${said} The cases may differ.`;
  return `${said} That is no clear difference${o.costInr > 0 ? ', and the moves were paid for' : ''}.`;
}
