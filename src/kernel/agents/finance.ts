// Finance's freight audit as a duty on the common contract (#1183 on #1181). The judgement is kernel/financeaudit.ts;
// this file only fits it to the contract, and says what a person did and how a choice turned out.
import type { KernelEvent, ShipmentState } from '../types';
import { matchInvoices, money, projectAudit, withArchived } from '../audit';
import { gatesFrom } from '../surcharges';
import { projectDocks } from '../docks';
import { projectOrders } from '../orders';
import { projectEua } from '../eucarbon';
import { projectRecoveries } from '../recovery';
import { financeProposals, financeProposalsFor, financeStepOrder, mayGoAlone, projectThreads, stepEvents, type FinanceProposal, type FinanceState, type FinanceStep } from '../financeaudit';
import { effectId, type AgentFacts, type ChangedTargets, type Comparison, type Draft, type DutyModule, type Json, type Outcome, type Proposal } from './contract';
import { logFingerprint } from './book';

/** With no recovery raised on it this long after, an approved invoice counts as approved rightly. */
export const SETTLED_DAYS = 30;
const D = 864e5;
const CONTACTS = new Set<FinanceStep>(['dispute', 'question', 'counter', 'chase']);

/** The freight audit's projections for these facts, worked out once. */
// The last state worked out, and the log it was worked out from: between
// decisions the log grows by events the audit never reads, and rebuilding
// the whole audit for each of those is its biggest cost in a practice
// year. Reuse only while the shipments are the very objects it rested on
// and every appended event is one the audit, recoveries, threads, orders,
// docks and EUA prices do not read (#1627).
const FINANCE_READS = /INVOICE|RECOVERY|DISPUTE|RATE|TOLERANCE|CONTRACT|FX|EUA|DOCK|ORDER|LOAD|GAINSHARE|DIESEL|FUEL|AUTONOMY|CONTAINER/;
let lastState: { workspace: string; count: number; print: string; ships: unknown; archived: unknown; state: FinanceState } | null = null;
export function financeState(f: AgentFacts): FinanceState {
  const events0 = f.events as KernelEvent[];
  if (lastState && lastState.workspace === f.workspace && lastState.ships === f.shipments && lastState.archived === f.archived && lastState.count <= events0.length && logFingerprint(events0, lastState.count) === lastState.print && events0.slice(lastState.count).every((e) => !FINANCE_READS.test(e.type))) return lastState.state;
  return f.once('finance.audit', () => {
    const events = f.events as KernelEvent[];
    const ships = f.shipments as Map<string, ShipmentState>;
    const archived = f.archived as Map<string, ShipmentState> | undefined;
    const last = events.reduce((a, e) => Math.max(a, e.recordedAt), 0);
    const gates = gatesFrom(projectDocks(events, ships, 0, archived));
    const p = projectAudit(events, ships, projectOrders(events, ships, last).loads, gates, f.workspace === 'sandbox', undefined, archived);
    const m = matchInvoices(p);
    for (const inv of m.invoices) invoiceShips.set(inv.id, new Set(inv.matches.flatMap((x) => (x.shipmentId ? [x.shipmentId] : []))));
    const state = { invoices: m.invoices, ledger: projectRecoveries(events, last), threads: projectThreads(events), ships: withArchived(ships, archived), cards: p.cards, contractFor: m.contractFor, gates, euaPrices: projectEua(events), sandbox: f.workspace === 'sandbox' };
    lastState = { workspace: f.workspace, count: events.length, print: logFingerprint(events), ships: f.shipments, archived: f.archived, state };
    return state;
  });
}
/** Which shipments each invoice bills, from the last state worked out: a
 *  draft stands while nothing appended touches its invoice or those
 *  shipments (#1543). */
const invoiceShips = new Map<string, Set<string>>();
const FINANCE_GLOBAL = /RATE|TOLERANCE|CONTRACT|FX|EUA|DOCK|ORDER|LOAD|GAINSHARE|DIESEL|FUEL|AUTONOMY/;
const financeStands = (p: Proposal, appended: readonly KernelEvent[]): boolean => {
  const ships = invoiceShips.get(p.target.id);
  if (!ships) return false;
  const mine = new Set([p.target.id, ...ships, String(p.params?.caseId ?? ''), String(p.params?.replyId ?? '')]);
  return appended.every((e) => e.type.startsWith('AGENT_') || (!FINANCE_GLOBAL.test(e.type) && !mine.has(e.shipmentId) && !mine.has(e.aggregateId) && !Object.values(e).some((v) => typeof v === 'string' && mine.has(v))));
};
/** Invoices and their recovery cases by id, indexed once per state (#1543):
 *  compare and outcome run for every finished proposal at every step. */
const financeIndex = new WeakMap<FinanceState, { invoices: Map<string, FinanceState['invoices'][number]>; cases: Map<string, FinanceState['ledger']['cases']>; heldInvoices: FinanceState['invoices']; heldCases: FinanceState['ledger']['cases'] }>();
function indexOf(st: FinanceState) {
  let ix = financeIndex.get(st);
  if (!ix || ix.heldInvoices !== st.invoices || ix.heldInvoices.length !== st.invoices.length || ix.heldCases !== st.ledger.cases || ix.heldCases.length !== st.ledger.cases.length) {
    const cases = new Map<string, FinanceState['ledger']['cases']>();
    for (const c of st.ledger.cases) {
      const ids = c.source.kind === 'audit' ? [c.source.invoiceId] : c.source.kind === 'finding' ? [...new Set((c.source.lines ?? []).map((l) => l.invoiceId))] : [];
      for (const id of ids) cases.set(id, [...(cases.get(id) ?? []), c]);
    }
    ix = { invoices: new Map(st.invoices.map((i) => [i.id, i])), cases, heldInvoices: st.invoices, heldCases: st.ledger.cases };
    financeIndex.set(st, ix);
  }
  return ix;
}
const lastByLog = new Map<string, number>();
const lastRecordedAt = (f: AgentFacts) => {
  const key = `${f.workspace}|${f.events.length}|${logFingerprint(f.events as KernelEvent[])}`;
  if (!lastByLog.has(key)) {
    if (lastByLog.size > 64) lastByLog.clear();
    lastByLog.set(key, f.events.reduce((a, e) => Math.max(a, e.recordedAt), 0));
  }
  return lastByLog.get(key)!;
};
const invoiceOf = (st: FinanceState, id: string) => indexOf(st).invoices.get(id);
const casesOf = (st: FinanceState, id: string) => indexOf(st).cases.get(id) ?? [];

/** An approval a person must make is its own action, which the registry never lets go alone. */
export function actionOf(p: FinanceProposal, st: FinanceState, now: number): string {
  if (p.step === 'escalate') return 'brief';
  if (p.step === 'approve' && mayGoAlone(p, invoiceOf(st, p.invoiceId), now)) return 'approve_checked';
  return p.step;
}
export function toDraft(p: FinanceProposal, st: FinanceState, now: number): Draft {
  // the letter is not stored with the proposal: it is long, and `financeProposals` writes the same one again
  const params: Record<string, Json> = { step: p.step, ccy: p.ccy, creditAsked: p.creditAsked, ...(p.replyId ? { replyId: p.replyId } : {}), ...(p.caseId ? { caseId: p.caseId } : {}) };
  const why = p.step === 'approve' ? mayGoAlone(p, invoiceOf(st, p.invoiceId), now) : null;
  return {
    action: actionOf(p, st, now),
    target: { kind: 'invoice', id: p.invoiceId, ref: p.number },
    key: p.id,
    title: p.title,
    reason: why ? `${p.reason} ${why}` : p.reason,
    evidence: p.evidence.slice(0, 12).map((text) => ({ text: text.slice(0, 400), source: p.replyId ?? p.invoiceId })),
    moneyInr: p.spendInr,
    contacts: CONTACTS.has(p.step) ? 'carrier' : 'none',
    params,
  };
}

function compare(p: Proposal, f: AgentFacts): Comparison | null {
  const st = financeState(f);
  const inv = invoiceOf(st, p.target.id);
  if (!inv) return null;
  const t = st.threads.get(inv.id);
  const cases = casesOf(st, inv.id).filter((c) => c.source.kind === 'audit');
  const paid = inv.status === 'Approved' || inv.status === 'Exported';
  const settled = inv.credit != null;
  const said = (agreed: boolean, did: string): Comparison => ({ agreed, did });
  const asked = Number(p.params?.creditAsked ?? 0);
  const same = (a: number | undefined) => a != null && Math.abs(a - asked) <= 1;
  const paidText = `Approved ${money(inv.approvedAmount ?? 0, inv.ccy)}`;
  switch (p.params?.step as FinanceStep) {
    case 'approve':
      if (inv.dispute) return said(false, `Disputed ${money(inv.dispute.amount, inv.ccy)}`);
      return paid ? said(Math.abs(inv.approvedAmount! - inv.total) < 0.01, paidText) : null;
    case 'dispute':
      if (inv.dispute) return said(same(inv.dispute.amount), `Disputed ${money(inv.dispute.amount, inv.ccy)}`);
      return paid ? said(false, paidText) : null;
    case 'question':
      if (t?.asked.length) return said(true, 'Asked the carrier');
      if (inv.dispute) return said(false, `Disputed ${money(inv.dispute.amount, inv.ccy)}`);
      return paid ? said(false, paidText) : null;
    case 'follow':
      return cases.length ? said(true, 'Opened a recovery case') : settled ? said(false, 'Settled without a case') : null;
    case 'accept': {
      const agreed = cases.reduce((a, c) => a + (c.agreedAmount ?? c.realisedAmount ?? 0), 0);
      if (agreed > 0) return said(same(agreed), `Recorded ${money(agreed, inv.ccy)}`);
      return cases.some((c) => c.closedAt != null) || settled ? said(false, 'Closed it without that agreement') : null;
    }
    case 'counter':
      if (t?.counters.some((c) => c.replyId === p.params?.replyId)) return said(true, 'Answered the carrier');
      return settled || cases.some((c) => c.agreedAt != null || c.closedAt != null) ? said(false, 'Took the carrier’s answer') : null;
    case 'settle':
      return settled ? said(same(inv.credit), `Settled with a credit of ${money(inv.credit!, inv.ccy)}`) : null;
    case 'chase': {
      // the key holds how many chases there were; a later chase, or a case closed without one, is the person's answer
      const c = cases.find((x) => x.id === p.params?.caseId);
      const last = c?.chases[c.chases.length - 1];
      const raised = (p as { at?: number }).at; // the book carries when it was proposed (#1543)
      if (!c || raised == null) return null;
      if (last && last.at >= raised) return said(true, 'Chased the carrier');
      return c.closedAt != null && c.closedAt >= raised ? said(false, 'Closed the case') : null;
    }
    default:
      return null;
  }
}
function outcome(p: Proposal, f: AgentFacts, doneAt: number): Outcome | null {
  const st = financeState(f);
  const inv = invoiceOf(st, p.target.id);
  if (!inv) return null;
  const cases = casesOf(st, inv.id);
  switch (p.params?.step as FinanceStep) {
    case 'approve': {
      const late = cases.find((c) => c.raisedAt > doneAt && c.status !== 'rejected');
      if (late) return { good: false, why: `Money was asked back on it later: ${late.description}` };
      const last = lastRecordedAt(f);
      return last - doneAt >= SETTLED_DAYS * D ? { good: true, why: `Nothing was asked back on it in ${SETTLED_DAYS} days` } : null;
    }
    case 'dispute':
      if (inv.credit != null) return inv.credit > 0 ? { good: true, why: `The carrier credited ${money(inv.credit, inv.ccy)}` } : { good: false, why: 'Settled with no credit' };
      if (cases.some((c) => c.status === 'realised')) return { good: true, why: 'The money came back' };
      return cases.length && cases.every((c) => c.status === 'written-off' || c.status === 'rejected') ? { good: false, why: 'Rejected or written off' } : null;
    default:
      return null;
  }
}

export const financeAudit: DutyModule = {
  id: 'finance.audit',
  propose: (facts, now) => {
    const st = financeState(facts);
    return financeProposals(st, now).map((p) => toDraft(p, st, now));
  },
  // Only the invoices whose events changed since the last look, at the same
  // moment: an invoice's step reads its own lines, thread and cases. A moved
  // moment (chase dates, the seven-day card rule) or a card, contract or
  // rate change is asked in full.
  proposeChanged: (facts, now, _policy, changed: ChangedTargets) => {
    if ([...changed.types].some((t) => FINANCE_GLOBAL.test(t))) return null;
    const st = financeState(facts);
    const scope = new Set([...st.invoices.filter((inv) => changed.ids.has(inv.id) || inv.matches.some((x) => x.shipmentId && changed.shipmentIds.has(x.shipmentId))).map((inv) => inv.id), ...changed.last.filter((d) => changed.ids.has(d.target.id)).map((d) => d.target.id)]);
    // a recovery event names its case, not the invoice: the case's invoices are worked out again (#2128)
    for (const c of st.ledger.cases) {
      if (!changed.ids.has(c.id)) continue;
      if (c.source.kind === 'audit') scope.add(c.source.invoiceId);
      else if (c.source.kind === 'finding') for (const l of c.source.lines ?? []) scope.add(l.invoiceId);
    }
    if (changed.timeChanged) {
      // time alone makes a recovery chase due, and ends the week in which
      // an approval may go alone: those invoices are worked out again
      for (const c of st.ledger.cases) if (c.source.kind === 'audit' && c.nextChase != null && c.nextChase <= now) scope.add(c.source.invoiceId);
      for (const inv of st.invoices) if (inv.usesCardsBy.some((u) => u.at + 7 * D > changed.lastNow && u.at + 7 * D <= now)) scope.add(inv.id);
    }
    const fresh = financeProposalsFor(st, now, scope).map((p) => ({ p, d: toDraft(p, st, now) }));
    const kept = changed.last.filter((d) => !scope.has(d.target.id)).map((d) => ({
      p: { step: d.params?.step as FinanceStep, spendInr: d.moneyInr ?? 0, id: d.key },
      d,
    }));
    return [...kept, ...fresh].sort((a, b) => financeStepOrder(a.p, b.p)).map((x) => x.d);
  },
  draftStands: financeStands,
  effects: (p, facts, by) => (p.action === 'brief' ? [] : stepEvents({ id: p.key }, financeState(facts), by.actor, by.at, undefined, p.target.id).map((e, i) => ({ ...e, id: effectId(p, i) }) as KernelEvent)),
  compare,
  outcome,
};
