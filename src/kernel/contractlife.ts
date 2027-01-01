// Contract lifecycle management (#722): one register across client, carrier and warehouse contracts,
// a renewal calendar, obligations tracked on both sides, version history, and missed value flagged
// automatically.
//
// Reuse, per Codex's review on #722: renewal arithmetic is `renewalOf` in clientcontract.ts (one
// definition for every contract kind), and the money detectors are findings.ts (`volumeRebates` for
// volume tiers not applied, `indexErrors` for fuel/FX indexation billed above the clause). Their
// findings are read here, never recomputed, and de-duplicated by finding id and invoice line so the
// same rupee is never counted twice. What is new here: the register itself (client contracts and
// carrier rate cards folded into one record per contract, plus recorded carrier/warehouse contracts
// the rate cards do not describe), event-backed obligations, expired rates still billed, and
// indexation agreed but not passed into client rates.
//
// A flag is not a claim: missed value feeds the recovery findings (#567) as evidence for a person;
// nothing is raised or sent from here.
import type { KernelEvent, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';
import { renewalOf, renewalText, type ContractState, type RenewalState } from './clientcontract';
import type { CardState, InvoiceState } from './audit';
import { conv } from './audit';
import type { ClientRate } from './billing';
import type { Finding } from './findings';
import { PARTY, CLIENT } from './ref';
import { mergedIds } from './mergedids';

const D = 864e5;
export const CONTRACT_KINDS = ['client', 'carrier', 'warehouse'] as const;
export type ContractKind = (typeof CONTRACT_KINDS)[number];

export interface Indexation {
  kind: 'annual' | 'fuel' | 'fx';
  /** annual uplift, percent */
  pct?: number;
  /** when the indexation takes effect */
  effectiveAt: number;
  note?: string;
}

/** A contract as recorded by a person, for the contracts the existing projections do not describe
 *  (carrier and warehouse agreements, and indexation on a client contract). */
export interface ContractRecord {
  id: string;
  kind: ContractKind;
  /** client id for a client contract, party id for carrier/warehouse */
  partyId: string;
  title: string;
  ref?: string;
  startAt?: number;
  renewalAt?: number;
  noticeDays?: number;
  paymentDays?: number;
  /** SLA terms in words, e.g. "95% on time; POD in 24 h" */
  sla?: string;
  indexation?: Indexation;
  simulated?: boolean;
}

export interface Obligation {
  id: string;
  /** register id: `client:KES`, `carrier:DLV`, `warehouse:W3PL`, or a recorded record's id */
  contractId: string;
  side: 'ours' | 'theirs';
  title: string;
  dueAt: number;
  doneAt?: number;
  note?: string;
  simulated?: boolean;
}

export type ContractLifeEvent =
  | { type: 'CONTRACT_RECORD_SET'; record: ContractRecord | null; recordId?: string }
  | { type: 'CONTRACT_OBLIGATION_SET'; obligation: Obligation | null; obligationId?: string };

export const CONTRACT_LIFE_EVENT_FAMILY: Record<ContractLifeEvent['type'], FamilyId> = {
  CONTRACT_RECORD_SET: 'terms', CONTRACT_OBLIGATION_SET: 'terms',
};

const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
const dateOk = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 4e12;
export function contractRecordErrors(r: Partial<ContractRecord>): string[] {
  const e: string[] = [];
  if (!text(r.id, 80)) e.push('The contract record needs an id.');
  if (!r.kind || !CONTRACT_KINDS.includes(r.kind)) e.push('Say whether this is a client, carrier or warehouse contract.');
  if (!text(r.partyId, 40)) e.push('Name the other party.');
  if (!text(r.title, 160)) e.push('Give the contract a title.');
  if (r.startAt != null && !dateOk(r.startAt)) e.push('The start date is not a real date.');
  if (r.renewalAt != null && !dateOk(r.renewalAt)) e.push('The renewal date is not a real date.');
  if (r.startAt != null && r.renewalAt != null && r.renewalAt <= r.startAt) e.push('The contract ends before it starts.');
  if (r.noticeDays != null && !(r.noticeDays >= 0 && r.noticeDays <= 730)) e.push('Notice is 0 to 730 days.');
  if (r.indexation) {
    if (!dateOk(r.indexation.effectiveAt)) e.push('Indexation needs the date it takes effect.');
    if (r.indexation.kind === 'annual' && !(typeof r.indexation.pct === 'number' && r.indexation.pct > 0 && r.indexation.pct <= 50))
      e.push('Annual indexation needs a percentage above zero.');
  }
  return e;
}
export function obligationErrors(o: Partial<Obligation>): string[] {
  const e: string[] = [];
  if (!text(o.id, 80)) e.push('The obligation needs an id.');
  if (!text(o.contractId, 80)) e.push('Say which contract it belongs to.');
  if (o.side !== 'ours' && o.side !== 'theirs') e.push('Say whether it is ours or theirs.');
  if (!text(o.title, 200)) e.push('Say what must happen.');
  if (!dateOk(o.dueAt)) e.push('Give it a due date.');
  return e;
}

export interface VersionEntry { version: number; by: string; at: number; note: string }
export interface RegisterContract {
  id: string;
  kind: ContractKind;
  partyId: string;
  partyName: string;
  title: string;
  ref?: string;
  startAt?: number;
  renewalAt?: number;
  noticeDays?: number;
  paymentDays?: number;
  sla?: string;
  indexation?: Indexation;
  /** where the record comes from, in words */
  source: string;
  version: number;
  history: VersionEntry[];
  obligations: (Obligation & { state: 'done' | 'overdue' | 'due-soon' | 'open'; days: number })[];
  renewal?: { state: RenewalState; noticeBy: number; days: number; text: string };
  simulated?: boolean;
}

export interface ContractLifeState {
  records: Map<string, ContractRecord>;
  obligations: Map<string, Obligation>;
  /** every recorded version, oldest first, by record id */
  recordHistory: Map<string, VersionEntry[]>;
  /** client contract versions from CLIENT_CONTRACT_SET, by client id */
  clientHistory: Map<string, VersionEntry[]>;
}

export function projectContractLife(events: KernelEvent[]): ContractLifeState {
  const records = new Map<string, ContractRecord>();
  const obligations = new Map<string, Obligation>();
  const recordHistory = new Map<string, VersionEntry[]>();
  const clientHistory = new Map<string, VersionEntry[]>();
  // only these types are read below; filtering first keeps their order and
  // avoids sorting the whole log (#1472)
  const sorted = events
    .filter((e) => e.type === 'CONTRACT_RECORD_SET' || e.type === 'CONTRACT_OBLIGATION_SET' || e.type === 'CLIENT_CONTRACT_SET')
    .sort((x, y) => x.recordedAt - y.recordedAt || x.id.localeCompare(y.id));
  // a record, obligation or saved contract that names a merged duplicate reads under the record that stayed (#744)
  const ids = mergedIds(events);
  const partyOf = (kind: ContractKind, id: string) => (kind === 'client' ? ids.contract(id) : ids.carrier(id));
  const contractOf = (id: string) => {
    const [kind, ...rest] = id.split(':');
    return kind === 'client' || kind === 'carrier' || kind === 'warehouse' ? `${kind}:${partyOf(kind, rest.join(':'))}` : id;
  };
  for (const e of sorted) {
    if (e.type === 'CONTRACT_RECORD_SET') {
      const id = e.record?.id ?? e.recordId;
      if (!id) continue;
      const hist = recordHistory.get(id) ?? recordHistory.set(id, []).get(id)!;
      if (!e.record) {
        records.delete(id);
        hist.push({ version: hist.length + 1, by: e.actor, at: e.recordedAt, note: 'Record removed' });
      } else if (!contractRecordErrors(e.record).length) {
        records.set(id, ids.none ? e.record : { ...e.record, partyId: partyOf(e.record.kind, e.record.partyId) });
        hist.push({ version: hist.length + 1, by: e.actor, at: e.recordedAt, note: hist.length ? 'Record updated' : 'Record created' });
      }
    } else if (e.type === 'CONTRACT_OBLIGATION_SET') {
      const id = e.obligation?.id ?? e.obligationId;
      if (!id) continue;
      if (!e.obligation) obligations.delete(id);
      else if (!obligationErrors(e.obligation).length) obligations.set(id, ids.none ? e.obligation : { ...e.obligation, contractId: contractOf(e.obligation.contractId) });
    } else if (e.type === 'CLIENT_CONTRACT_SET') {
      const hist = clientHistory.get(ids.contract(e.clientId)) ?? clientHistory.set(ids.contract(e.clientId), []).get(ids.contract(e.clientId))!;
      hist.push({ version: hist.length + 1, by: e.actor, at: e.recordedAt, note: e.terms ? 'Client contract terms saved' : 'Client contract terms removed' });
    }
  }
  return { records, obligations, recordHistory, clientHistory };
}

const partyName = (kind: ContractKind, partyId: string) =>
  kind === 'client' ? (CLIENT[partyId]?.name ?? partyId) : (PARTY[partyId]?.name ?? partyId);

/** One register: client contracts (#126), carrier/warehouse rate cards grouped by party, and
 *  recorded contracts folded over them by party (a recorded record fills the gaps the cards and
 *  client terms do not describe: notice, indexation, the agreement itself). */
export function contractRegister(input: {
  clientContracts: Map<string, ContractState>;
  rateCards: CardState[];
  state: ContractLifeState;
  now: number;
}): RegisterContract[] {
  const out = new Map<string, RegisterContract>();
  const base = (id: string, kind: ContractKind, partyId: string, title: string, source: string): RegisterContract => ({
    id, kind, partyId, partyName: partyName(kind, partyId), title, source, version: 1, history: [], obligations: [],
  });

  for (const c of input.clientContracts.values()) {
    const r = base(`client:${c.clientId}`, 'client', c.clientId, `Client contract${c.terms.ref ? ` ${c.terms.ref}` : ''}`, 'Client contract terms (#126)');
    r.ref = c.terms.ref;
    r.startAt = c.terms.startAt;
    r.renewalAt = c.terms.renewalAt;
    r.noticeDays = c.terms.noticeDays;
    r.paymentDays = c.terms.paymentDays;
    const sla: string[] = [];
    if (c.terms.onTimeTarget != null) sla.push(`${Math.round(c.terms.onTimeTarget * 100)}% on time`);
    if (c.terms.podH != null) sla.push(`POD in ${c.terms.podH} h`);
    if (c.terms.penalty?.perLate || c.terms.penalty?.perDay) sla.push('late-delivery penalty agreed');
    r.sla = sla.join('; ') || undefined;
    r.history = input.state.clientHistory.get(c.clientId) ?? [{ version: 1, by: c.by, at: c.at, note: 'Client contract terms saved' }];
    r.version = r.history.length;
    out.set(r.id, r);
  }

  const cardsByParty = new Map<string, CardState[]>();
  for (const card of input.rateCards) (cardsByParty.get(card.partyId) ?? cardsByParty.set(card.partyId, []).get(card.partyId)!).push(card);
  for (const [partyId, cards] of cardsByParty) {
    const kind: ContractKind = PARTY[partyId]?.kind === 'warehouse' ? 'warehouse' : 'carrier';
    const r = base(`${kind}:${partyId}`, kind, partyId, `${partyName(kind, partyId)} ${kind === 'warehouse' ? 'warehouse' : 'carrier'} contract`, 'Rate cards on file');
    r.startAt = Math.min(...cards.map((c) => c.validFrom));
    r.renewalAt = Math.max(...cards.map((c) => c.validTo));
    r.version = Math.max(...cards.map((c) => c.version));
    const terms: string[] = [`${cards.length} rate card${cards.length === 1 ? '' : 's'}`];
    if (cards.some((c) => c.fuel)) terms.push('fuel indexation clause');
    if (cards.some((c) => c.volumeTiers)) terms.push('volume tiers');
    if (cards.some((c) => c.serviceCredit)) terms.push('service credit guarantee');
    r.sla = terms.join('; ');
    r.history = cards
      .flatMap((c) => (c.versions?.length ? c.versions : [{ ...c, publishedBy: c.publishedBy, publishedAt: c.publishedAt }])
        .map((v) => ({ version: v.version, by: v.publishedBy, at: v.publishedAt, note: `Rate card ${c.from} to ${c.to} v${v.version}` })))
      .sort((a, b) => a.at - b.at);
    out.set(r.id, r);
  }

  for (const rec of input.state.records.values()) {
    const id = `${rec.kind}:${rec.partyId}`;
    const existing = out.get(id);
    const r = existing ?? base(id, rec.kind, rec.partyId, rec.title, 'Recorded contract');
    r.title = rec.title;
    r.ref = rec.ref ?? r.ref;
    r.startAt = rec.startAt ?? r.startAt;
    r.renewalAt = rec.renewalAt ?? r.renewalAt;
    r.noticeDays = rec.noticeDays ?? r.noticeDays;
    r.paymentDays = rec.paymentDays ?? r.paymentDays;
    r.sla = rec.sla ?? r.sla;
    r.indexation = rec.indexation ?? r.indexation;
    r.simulated = rec.simulated;
    if (existing) r.source = `${existing.source} + recorded contract`;
    const hist = input.state.recordHistory.get(rec.id) ?? [];
    r.history = [...r.history, ...hist].sort((a, b) => a.at - b.at);
    r.version = Math.max(r.version, hist.length);
    out.set(id, r);
  }

  for (const o of input.state.obligations.values()) {
    const r = out.get(o.contractId);
    if (!r) continue;
    const days = Math.ceil((o.dueAt - input.now) / D);
    r.obligations.push({ ...o, days, state: o.doneAt ? 'done' : days < 0 ? 'overdue' : days <= 14 ? 'due-soon' : 'open' });
  }
  for (const r of out.values()) {
    r.obligations.sort((a, b) => a.dueAt - b.dueAt);
    if (r.renewalAt != null) {
      const ren = renewalOf(r.renewalAt, r.noticeDays, input.now);
      r.renewal = { state: ren.state, noticeBy: ren.noticeBy, days: ren.days, text: renewalText({ clientId: r.partyId, ...ren }) };
    }
  }
  const rank = (r: RegisterContract) =>
    r.obligations.some((o) => o.state === 'overdue') ? 0
    : r.renewal?.state === 'ended' || r.renewal?.state === 'notice passed' ? 1
    : r.renewal?.state === 'notice due' ? 2 : 3;
  return [...out.values()].sort((a, b) => rank(a) - rank(b) || (a.renewal?.noticeBy ?? Infinity) - (b.renewal?.noticeBy ?? Infinity) || a.title.localeCompare(b.title));
}

// ---------- missed value ----------

export interface MissedValue {
  id: string;
  kind: 'tier-missed' | 'fuel-index' | 'fx-index' | 'expired-rate' | 'indexation-not-passed';
  contractId: string;
  title: string;
  /** recoverable rupees where a detector priced it; null where only the flag is known (never a fake figure) */
  amountInr: number | null;
  evidence: string[];
  at: number;
  simulated: boolean;
}

/** Missed value across the register. Detector findings are read as-is and de-duplicated by id and
 *  invoice line (the same line in two findings counts once, in the first). Expired-rate and
 *  indexation flags carry no invented amount. */
export function missedValue(input: {
  register: RegisterContract[];
  findings: Finding[];
  invoices: InvoiceState[];
  ships: Map<string, ShipmentState>;
  rateCards: CardState[];
  clientRates: ClientRate[];
  now: number;
  sandbox: boolean;
}): { flags: MissedValue[]; recoverableInr: number } {
  const flags: MissedValue[] = [];
  const seenFindings = new Set<string>();
  const seenLines = new Set<string>();
  for (const f of input.findings) {
    if (f.rule !== 'tier-missed' && f.rule !== 'fuel-index' && f.rule !== 'fx-index') continue;
    if (seenFindings.has(f.id)) continue;
    if (f.lines.some((l) => seenLines.has(`${l.invoiceId}:${l.n}`))) continue;
    seenFindings.add(f.id);
    for (const l of f.lines) seenLines.add(`${l.invoiceId}:${l.n}`);
    flags.push({
      id: f.id, kind: f.rule, contractId: `carrier:${f.partyId}`, title: f.title,
      amountInr: Math.round(f.amountInr), evidence: f.evidence, at: f.at, simulated: f.simulated,
    });
  }

  // expired rates still billed: an invoice dated after every version of the lane's card had ended
  const cardByKey = new Map(input.rateCards.map((c) => [`${c.partyId}:${c.from}:${c.to}`, c]));
  for (const inv of input.invoices) {
    if (inv.duplicateOf) continue;
    for (const m of inv.matches) {
      if (!m.shipmentId || m.legSeq == null || seenLines.has(`${inv.id}:${m.n}`)) continue;
      const leg = input.ships.get(m.shipmentId)?.legs.find((l) => l.seq === m.legSeq);
      if (!leg) continue;
      const card0 = cardByKey.get(`${inv.partyId}:${leg.from}:${leg.to}`);
      const card = card0 && inv.date > card0.validTo &&
        !(card0.versions ?? []).some((v) => v.validFrom <= inv.date && inv.date <= v.validTo) ? card0 : undefined;
      if (!card) continue;
      seenLines.add(`${inv.id}:${m.n}`);
      flags.push({
        id: `expired:${inv.id}:${m.n}`, kind: 'expired-rate', contractId: `carrier:${inv.partyId}`,
        title: `Expired rate still billed: ${partyName('carrier', inv.partyId)} invoice ${inv.number}, card ${card.from} to ${card.to} ended ${new Date(card.validTo).toISOString().slice(0, 10)}`,
        amountInr: null,
        evidence: [
          `Invoice dated ${new Date(inv.date).toISOString().slice(0, 10)}, after the card's validity ended ${new Date(card.validTo).toISOString().slice(0, 10)}; no newer version covers it.`,
          `Billed on this line: ${m.amount.toLocaleString('en-IN')} ${inv.ccy} (about ₹${Math.round(conv(m.amount, inv.ccy, 'INR')).toLocaleString('en-IN')}). What the renewed rate should have been is not on file, so no recoverable figure is claimed.`,
        ],
        at: inv.date, simulated: input.sandbox,
      });
    }
  }

  // indexation agreed on a client contract but not passed into that client's rates
  for (const r of input.register) {
    if (r.kind !== 'client' || !r.indexation || r.indexation.effectiveAt > input.now) continue;
    const latest = input.clientRates.filter((x) => x.clientId === r.partyId).sort((a, b) => b.validFrom - a.validFrom)[0];
    if (latest && latest.validFrom >= r.indexation.effectiveAt) continue;
    flags.push({
      id: `indexation:${r.id}:${r.indexation.effectiveAt}`, kind: 'indexation-not-passed', contractId: r.id,
      title: `Indexation not passed on: ${r.partyName}${r.indexation.pct ? ` ${r.indexation.pct}% annual uplift` : ''} took effect ${new Date(r.indexation.effectiveAt).toISOString().slice(0, 10)}`,
      amountInr: null,
      evidence: [
        r.indexation.note ?? 'Indexation recorded on the contract.',
        latest
          ? `The newest client rate on file starts ${new Date(latest.validFrom).toISOString().slice(0, 10)}, before the indexation date, so bills since then miss the uplift.`
          : 'No client rate on file at all, so nothing carries the uplift.',
        'No amount is claimed here: it depends on what was billed since the effective date.',
      ],
      at: r.indexation.effectiveAt, simulated: !!r.simulated || input.sandbox,
    });
  }

  flags.sort((a, b) => (b.amountInr ?? -1) - (a.amountInr ?? -1) || b.at - a.at);
  return { flags, recoverableInr: flags.reduce((s, f) => s + (f.amountInr ?? 0), 0) };
}

/** Renewal calendar: every contract with an end date, soonest notice deadline first. */
export function renewalCalendar(register: RegisterContract[]): RegisterContract[] {
  return register.filter((r) => r.renewal).sort((a, b) => a.renewal!.noticeBy - b.renewal!.noticeBy);
}

/** Register queues (#1866): the same overdue-obligation, renewal and missed-value meanings each
 *  register row already shows. Needs action is any of the three; the narrower queues overlap on
 *  purpose, so a contract can sit in more than one. */
export type ContractQueue = 'action' | 'overdue' | 'renewal' | 'missed' | 'all';
export function filterContracts<T extends Pick<RegisterContract, 'id' | 'obligations' | 'renewal'>>(
  register: readonly T[],
  queue: ContractQueue,
  flagged: ReadonlySet<string>,
): T[] {
  const overdue = (r: T) => r.obligations.some((o) => o.state === 'overdue');
  const renewal = (r: T) => r.renewal != null && r.renewal.state !== 'ok';
  const missed = (r: T) => flagged.has(r.id);
  switch (queue) {
    case 'overdue': return register.filter(overdue);
    case 'renewal': return register.filter(renewal);
    case 'missed': return register.filter(missed);
    case 'action': return register.filter((r) => overdue(r) || renewal(r) || missed(r));
    case 'all': return [...register];
  }
}

/** Practice contract for the sandbox (#722 done-when): a client contract whose notice deadline has
 *  passed, an obligation of theirs overdue, and annual indexation that took effect without reaching
 *  the client's rates. Written by a person in the sandbox and marked simulated. */
export function practiceContract(now: number): { record: ContractRecord; obligation: Obligation } {
  const record: ContractRecord = {
    id: 'practice-client-contract', kind: 'client', partyId: 'KES',
    title: 'Kestrel logistics agreement (practice)', ref: 'LSA-PRACTICE',
    startAt: now - 300 * D, renewalAt: now + 45 * D, noticeDays: 60, paymentDays: 30,
    sla: '95% on time; POD in 24 h',
    indexation: { kind: 'annual', pct: 5, effectiveAt: now - 30 * D, note: '5% annual uplift from the anniversary date (practice).' },
    simulated: true,
  };
  const obligation: Obligation = {
    id: 'practice-obligation', contractId: 'client:KES', side: 'theirs',
    title: 'Send the signed renewal addendum (practice)', dueAt: now - 5 * D, simulated: true,
  };
  return { record, obligation };
}
