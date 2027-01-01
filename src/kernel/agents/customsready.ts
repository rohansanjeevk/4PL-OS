// The Customs desk's everyday work (#1186): its judgement on the common contract. What is missing or differs comes from
// customsready.ts, the same check the Audit → Customs papers screen shows; this file only turns it into proposals.
//
//   chase   ask the supplier, the carrier or the bill's holder for what is open. One proposal a holder and shipment, with
//           the message ready. It writes nothing: a person sends the message and says so (CUSTOMS_ASKED)
//   brief   the same, where our own client holds the paper. Handed to a person, since a client is never contacted from here
//
// It proposes no filing and no customs code, because it has no action for either.
import type { KernelEvent, ShipmentState } from '../types';
import type { AgentFacts, ChangedTargets, Comparison, Draft, DutyModule, Outcome, Proposal } from './contract';
import { factsKey } from './contract';
import { answersIn, customsReadiness, importLeg, openGaps, papersDue, projectAsked, READY_DAYS, transportDueAt, type ChaseDraft, type Gap, type ReadyInput, type ReadyRow } from '../customsready';
import { projectDocs } from '../docs';
import { projectBills } from '../etrade';
import { dutyTable } from '../sources';
import { LOC } from '../ref';

const ID = 'customs.readiness' as const;
/** What the check reads, as it stood at `until`; from the log only, so the page and the worker agree. */
function input(f: AgentFacts, until = Infinity): Omit<ReadyInput, 'now' | 'ships'> {
  return f.once(`customs:input:${until}`, () => {
    const events = until === Infinity ? (f.events as KernelEvent[]) : f.events.filter((e) => e.recordedAt <= until);
    const live = f.workspace === 'live';
    const { docs, decisions } = projectDocs(events);
    return { docs, decisions, live, bills: live ? undefined : projectBills(events), duty: dutyTable({ events, live }) };
  });
}
const asked = (f: AgentFacts, shipmentId: string) => f.once('customs:asked', () => projectAsked(f.events)).get(shipmentId) ?? [];
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function toDraft(r: ReadyRow, d: ChaseDraft): Draft {
  const gaps = d.gaps.map((id) => r.gaps.find((g) => g.id === id)!);
  const who = d.holder.name ?? (d.holder.role === 'carrier' ? 'the carrier' : 'the supplier');
  const needed = gaps.filter((g) => !g.optional).length;
  return {
    action: d.holder.client ? 'brief' : 'chase',
    // a shipment can wait for the supplier and the carrier at once: each is its own item
    target: { kind: 'document', id: `${d.shipmentId}:${d.holder.role}:${factsKey(d.holder.name)}`, ref: r.ref, shipmentId: d.shipmentId },
    key: factsKey(d.id, d.body),
    title: cut(d.reminds != null ? `${r.ref}: no answer yet, remind ${d.holder.client ? 'our client' : who}` : d.holder.client ? `${r.ref}: our client holds papers customs will want` : `${r.ref}: ask ${who} for ${gaps.length === 1 ? 'a paper' : `${gaps.length} things`}`, 200),
    reason: cut(`${gaps.map((g) => g.title).join('. ')}. ${needed ? `Needed at ${LOC[r.port]?.name ?? r.port} because ${r.due.why}.` : 'Only needed to pay the lower duty.'}`, 600),
    evidence: gaps.slice(0, 12).map((g) => ({ text: cut(`${g.title}. ${g.detail}`, 400), source: cut(g.basis.kind === 'official' ? g.basis.source.label : `Papers and booking of ${r.ref}`, 200) })),
    moneyInr: 0,
    contacts: d.holder.client ? 'none' : 'carrier',
    params: { message: d.id, gaps: d.gaps, subject: d.subject, body: cut(d.body, 4000), ...(d.reminds != null ? { after: d.reminds } : {}) },
  };
}
const gapsIn = (p: Proposal) => (Array.isArray(p.params?.gaps) ? p.params.gaps.map(String) : []);
const shipOf = (p: Proposal, f: AgentFacts) => f.shipments.get(p.target.shipmentId ?? '');
/** Which of the proposal's gaps are open; only the needed ones, unless it asked for nothing else. */
function stillOpen(p: Proposal, s: ShipmentState, f: AgentFacts, until?: number): Gap[] {
  // asked for everything at once: settled only when none of it is missing
  const all = gapsIn(p).includes('none');
  const mine = openGaps(s, { ...input(f, until), now: until ?? Infinity }).filter((g) => gapsIn(p).includes(g.id) || (all && g.kind === 'missing'));
  return mine.some((g) => !g.optional) ? mine.filter((g) => !g.optional) : gapsIn(p).every((id) => id === 'missing:COO') ? mine : [];
}
const arrivedAt = (s: ShipmentState) => importLeg(s)?.milestones.find((m) => m.code === 'ARRIVED')?.act;

// Where each draft's row stands in customsReadiness's order: required gaps first, then the least time left, then the
// reference, then the shipments' own order. Time left is the due time less the moment, so the due time orders the same
// at any moment. proposeChanged keeps the drafts of shipments nothing touched, and puts them back in that order (#2128).
type RowKey = { ready: number; dueAt: number; ref: string; pos: number };
const rowKeys = new WeakMap<Draft, RowKey>();
const draftsOfRows = (rows: ReadyRow[], pos: Map<string, number>): Draft[] =>
  rows.flatMap((r) => r.drafts.map((d) => {
    const out = toDraft(r, d);
    rowKeys.set(out, { ready: Number(r.ready), dueAt: r.due.at, ref: r.ref, pos: pos.get(r.shipmentId) ?? 1e9 });
    return out;
  }));
const byRow = (a: RowKey, b: RowKey) => a.ready - b.ready || a.dueAt - b.dueAt || a.ref.localeCompare(b.ref) || a.pos - b.pos;
const positions = (f: AgentFacts) => new Map([...f.shipments.keys()].map((id, i) => [id, i]));

export const CUSTOMS_READINESS: DutyModule = {
  id: ID,
  propose(f, now) {
    // what is waiting for its answer has no draft; one nobody answered comes back as a reminder (#1238)
    const rows = customsReadiness({ ...input(f), ships: f.shipments.values(), now, asked: f.once('customs:asked', () => projectAsked(f.events)), answers: answersIn(f.staging) });
    return draftsOfRows(rows, positions(f));
  },
  // Only the shipments whose events changed, at the same moment: a row reads
  // its own shipment, papers and asked record. The duty table changing is
  // asked in full.
  proposeChanged(f, now, _policy, changed: ChangedTargets) {
    if ([...changed.types].some((t) => /TARIFF|DUTY_TABLE|HS_/.test(t))) return null;
    const order = positions(f);
    // time alone brings a shipment into the readiness window, makes its
    // papers due, or makes an unanswered ask a reminder: those rows too
    const scope = new Set(changed.shipmentIds);
    if (changed.timeChanged) {
      for (const sid of f.once('customs:asked', () => projectAsked(f.events)).keys()) scope.add(sid);
      for (const s of f.shipments.values()) {
        const leg = importLeg(s);
        // the arrival customsReadiness reads: the arrival milestone's estimate, or its plan (#2128)
        const am = leg?.milestones.find((m) => m.code === 'ARRIVED');
        const arrival = am ? (am.est ?? am.plannedAt) : undefined;
        if (arrival != null && arrival <= now + READY_DAYS * 864e5 && arrival > changed.lastNow + READY_DAYS * 864e5) scope.add(s.id);
        if (arrival != null && arrival <= now && arrival > changed.lastNow) scope.add(s.id);
        // the transport document becomes expected, or the papers' due day passes and the message says "today" (#2128)
        if (leg) {
          const expected = transportDueAt(leg);
          if (expected <= now && expected > changed.lastNow) scope.add(s.id);
          const m = leg.milestones.find((x) => x.code === 'ARRIVED');
          if (m) { const due = papersDue(leg, m.est ?? m.plannedAt).at - 1; if (due <= now && due > changed.lastNow) scope.add(s.id); }
        }
      }
    }
    const ships = [...f.shipments.values()].filter((s) => scope.has(s.id));
    const rows = customsReadiness({ ...input(f), ships, now, asked: f.once('customs:asked', () => projectAsked(f.events)), answers: answersIn(f.staging) });
    const fresh = draftsOfRows(rows, order);
    const kept = changed.last.filter((d) => !scope.has(d.target.shipmentId ?? ''));
    // a kept draft whose place is not known, or a shipment that moved in the shipments' order, is asked in full
    if (kept.some((d) => { const k = rowKeys.get(d); return !k || k.pos !== (order.get(d.target.shipmentId ?? '') ?? 1e9); })) return null;
    const all = [...kept, ...fresh];
    return all.sort((a, b) => byRow(rowKeys.get(a)!, rowKeys.get(b)!));
  },
  draftStands(p, appended) {
    const sid = p.target.shipmentId ?? '';
    return appended.every((e) => !/TARIFF|DUTY_TABLE|HS_/.test(e.type) && e.shipmentId !== sid && e.aggregateId !== sid);
  },
  effects: () => [],
  compare(p, f): Comparison | null {
    const s = shipOf(p, f);
    if (!s) return null;
    const a = asked(f, s.id).find((x) => x.at > Number(p.params?.after ?? 0) && x.gaps.some((g) => gapsIn(p).includes(g)));
    if (a) return { agreed: true, did: `Asked ${a.holder.name ?? `the ${a.holder.role}`} for it` };
    if (!stillOpen(p, s, f).length) return { agreed: false, did: 'Nobody asked, and it was settled anyway' };
    return arrivedAt(s) != null ? { agreed: false, did: 'Nobody asked before it arrived' } : null;
  },
  outcome(p, f): Outcome | null {
    const s = shipOf(p, f);
    const leg = s && importLeg(s);
    if (!s || !leg) return null;
    const at = arrivedAt(s);
    if (at == null) return stillOpen(p, s, f).length ? null : { good: true, why: 'Settled before it arrived' };
    const late = stillOpen(p, s, f, papersDue(leg, at).at);
    return late.length ? { good: false, why: `Still open when the papers were due: ${late.map((g) => g.title).join(', ')}` } : { good: true, why: 'Settled before the papers were due' };
  },
};
