// Master data governance (#727): an owner per master domain, changes proposed and decided as events,
// duplicate detection, validation rules, and a data-quality score per domain and per client with the
// failing rules named.
//
// Canonical ids, per Codex's review on #727: retiring a duplicate is not merging it. An approved merge
// records `fromId -> toId` for a domain; the historical events that named the duplicate are never
// rewritten (they are evidence), the duplicate leaves the offered lists, its id still resolves to the
// canonical record (`applyReference` in ref.ts), and grouping readers (data quality, metrics,
// analytics, carrier scorecards) count it under the canonical id (`canonicalRef` in ref.ts). Items, rate cards,
// client rates and client contracts are folded under it in their own projections (mergedids.ts, #744).
//
// Direct writes are not silently allowed to bypass this: the existing master-data writes stay
// admin-only, and `projectMasterGovernance` lists recent direct writes that no approved proposal
// covers, so the governance screen can show them for review instead of pretending the queue is the
// only door.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { Client, Location, Party } from './ref';
import type { Product } from './product';
import type { CardState } from './audit';
import type { ClientRate } from './billing';
import type { ContractState } from './clientcontract';

export const MASTER_DOMAINS = ['places', 'parties', 'items', 'rates', 'contracts'] as const;
export type MasterDomain = (typeof MASTER_DOMAINS)[number];
export const MASTER_DOMAIN_LABEL: Record<MasterDomain, string> = {
  places: 'Places', parties: 'Parties (clients and carriers)', items: 'Items', rates: 'Rates', contracts: 'Contracts',
};

export interface MasterProposal {
  id: string;
  domain: MasterDomain;
  /** merge: recordId is a duplicate of canonicalId. retire: recordId leaves the offered lists. */
  kind: 'merge' | 'retire';
  recordId: string;
  recordName?: string;
  /** parties only: a carrier and a client with the same id are different records */
  recordKind?: 'carrier' | 'client';
  canonicalId?: string;
  canonicalName?: string;
  reason: string;
  simulated?: boolean;
}

export type MasterDataEvent =
  | { type: 'MASTER_OWNER_SET'; domain: MasterDomain; owner: string | null }
  | { type: 'MASTER_CHANGE_PROPOSED'; proposal: MasterProposal }
  | { type: 'MASTER_CHANGE_DECIDED'; proposalId: string; decision: 'approved' | 'rejected'; note?: string };

export const MASTER_DATA_EVENT_FAMILY: Record<MasterDataEvent['type'], FamilyId> = {
  MASTER_OWNER_SET: 'reference', MASTER_CHANGE_PROPOSED: 'reference', MASTER_CHANGE_DECIDED: 'reference',
};

const text = (s: unknown, max: number) => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= max;
export function proposalErrors(p: Partial<MasterProposal>): string[] {
  const e: string[] = [];
  if (!text(p.id, 80)) e.push('The proposal needs an id.');
  if (!p.domain || !MASTER_DOMAINS.includes(p.domain)) e.push('Choose a master domain.');
  if (p.kind !== 'merge' && p.kind !== 'retire') e.push('Say whether this merges a duplicate or retires a record.');
  if (!text(p.recordId, 80)) e.push('Name the record.');
  if (p.kind === 'merge') {
    if (!text(p.canonicalId, 80)) e.push('Name the record that stays (the canonical one).');
    else if (p.canonicalId === p.recordId) e.push('A record cannot be merged into itself.');
  }
  if (!text(p.reason, 400)) e.push('Say why: the approver decides on the reason.');
  return e;
}
export function proposalEvent(p: MasterProposal): Extract<MasterDataEvent, { type: 'MASTER_CHANGE_PROPOSED' }> {
  const errs = proposalErrors(p);
  if (errs.length) throw new Error(errs.join(' '));
  return { type: 'MASTER_CHANGE_PROPOSED', proposal: { ...p, reason: p.reason.trim() } };
}

export interface ProposalState {
  proposal: MasterProposal;
  status: 'proposed' | 'approved' | 'rejected';
  proposedBy: string;
  proposedAt: number;
  decidedBy?: string;
  decidedAt?: number;
  note?: string;
}
/** The queues the Master data governance change-proposal list can be filtered to (#1884):
 *  waiting is still proposed; decided is approved or rejected, in the same status meanings each
 *  row shows. Filtering changes only what is shown; it never proposes, approves or rejects. */
export type ProposalQueue = 'waiting' | 'decided' | 'approved' | 'rejected' | 'all';
export function filterProposals<T extends Pick<ProposalState, 'status'>>(proposals: readonly T[], queue: ProposalQueue): T[] {
  if (queue === 'all') return [...proposals];
  if (queue === 'waiting') return proposals.filter((p) => p.status === 'proposed');
  if (queue === 'decided') return proposals.filter((p) => p.status !== 'proposed');
  return proposals.filter((p) => p.status === queue);
}

export interface MasterMerge {
  domain: MasterDomain;
  recordKind?: 'carrier' | 'client';
  fromId: string;
  toId: string;
  proposalId: string;
  by: string;
  at: number;
}
export interface DirectWrite { type: string; by: string; at: number; what: string }
export interface GovernanceState {
  owners: Map<MasterDomain, { owner: string; by: string; at: number }>;
  proposals: ProposalState[];
  merges: MasterMerge[];
  /** `domain:id` (parties: `parties:carrier:id` / `parties:client:id`) retired by an approved proposal */
  retired: Set<string>;
  /** decisions the projection refused: self-approval, a second decision, a merge cycle, no such proposal */
  refusedDecisions: { proposalId: string; by: string; at: number; why: string }[];
  /** recent direct master-data writes by a person, for review beside the proposal queue */
  directWrites: DirectWrite[];
}

export const retireKey = (domain: MasterDomain, id: string, kind?: 'carrier' | 'client') =>
  domain === 'parties' ? `parties:${kind ?? 'carrier'}:${id}` : `${domain}:${id}`;

/** Follow merge aliases to the canonical id. A cycle (refused at decision time) still cannot loop here. */
export function canonicalMasterId(merges: MasterMerge[], domain: MasterDomain, id: string, kind?: 'carrier' | 'client'): string {
  let cur = id;
  const seen = new Set([cur]);
  for (;;) {
    const m = merges.find((x) => x.domain === domain && x.fromId === cur && (domain !== 'parties' || (x.recordKind ?? 'carrier') === (kind ?? 'carrier')));
    if (!m || seen.has(m.toId)) return cur;
    cur = m.toId;
    seen.add(cur);
  }
}

const DIRECT: Record<string, (e: KernelEvent) => string> = {
  REF_CLIENT_SET: (e) => `Client ${(e as { client?: Client }).client?.name ?? ''}`.trim(),
  REF_PARTY_SET: (e) => `Carrier ${(e as { party?: Party }).party?.name ?? ''}`.trim(),
  REF_LOCATION_SET: (e) => `Place ${(e as { location?: Location }).location?.name ?? ''}`.trim(),
  PRODUCT_SET: (e) => `Item ${(e as { product?: Product }).product?.sku ?? ''}`.trim(),
  RATECARD_PUBLISHED: () => 'Rate card published',
  CLIENT_CONTRACT_SET: (e) => `Client contract ${(e as { clientId?: string }).clientId ?? ''}`.trim(),
  CLIENT_RATE_SET: () => 'Client rate set',
};

export function projectMasterGovernance(events: KernelEvent[]): GovernanceState {
  const owners = new Map<MasterDomain, { owner: string; by: string; at: number }>();
  const byId = new Map<string, ProposalState>();
  const merges: MasterMerge[] = [];
  const retired = new Set<string>();
  const refusedDecisions: GovernanceState['refusedDecisions'] = [];
  const directWrites: DirectWrite[] = [];
  // only these types are read below; filtering first keeps their order and
  // avoids sorting the whole log (#1472)
  const sorted = events
    .filter((e) => e.type === 'MASTER_OWNER_SET' || e.type === 'MASTER_CHANGE_PROPOSED' || e.type === 'MASTER_CHANGE_DECIDED' || DIRECT[e.type])
    .sort((x, y) => x.recordedAt - y.recordedAt || x.id.localeCompare(y.id));
  for (const e of sorted) {
    if (e.type === 'MASTER_OWNER_SET') {
      if (!MASTER_DOMAINS.includes(e.domain)) continue;
      if (e.owner && text(e.owner, 120)) owners.set(e.domain, { owner: e.owner.trim(), by: e.actor, at: e.recordedAt });
      else owners.delete(e.domain);
    } else if (e.type === 'MASTER_CHANGE_PROPOSED') {
      if (proposalErrors(e.proposal ?? {}).length || byId.has(e.proposal.id)) continue;
      byId.set(e.proposal.id, { proposal: e.proposal, status: 'proposed', proposedBy: e.actor, proposedAt: e.recordedAt });
    } else if (e.type === 'MASTER_CHANGE_DECIDED') {
      const p = byId.get(e.proposalId);
      const refuse = (why: string) => refusedDecisions.push({ proposalId: e.proposalId, by: e.actor, at: e.recordedAt, why });
      if (!p) { refuse('no such proposal'); continue; }
      if (p.status !== 'proposed') { refuse('already decided'); continue; }
      // separation of duties: the proposer cannot approve their own change
      if (e.actor === p.proposedBy) { refuse('the proposer cannot decide their own proposal'); continue; }
      if (e.decision === 'approved' && p.proposal.kind === 'merge') {
        const { domain, recordId, canonicalId, recordKind } = p.proposal;
        if (canonicalMasterId(merges, domain, canonicalId!, recordKind) === recordId) { refuse('the merge would form a cycle'); continue; }
        merges.push({ domain, recordKind, fromId: recordId, toId: canonicalId!, proposalId: p.proposal.id, by: e.actor, at: e.recordedAt });
      }
      if (e.decision === 'approved' && p.proposal.kind === 'retire') retired.add(retireKey(p.proposal.domain, p.proposal.recordId, p.proposal.recordKind));
      p.status = e.decision;
      p.decidedBy = e.actor;
      p.decidedAt = e.recordedAt;
      p.note = e.note;
    } else if (DIRECT[e.type] && e.actor !== 'system' && e.actor !== 'sim') {
      directWrites.push({ type: e.type, by: e.actor, at: e.recordedAt, what: DIRECT[e.type](e) });
    }
  }
  return {
    owners, merges, retired, refusedDecisions,
    proposals: [...byId.values()].sort((a, b) => b.proposedAt - a.proposedAt),
    directWrites: directWrites.sort((a, b) => b.at - a.at).slice(0, 25),
  };
}

// ---------- records, validation rules, duplicates, scores ----------

export interface MasterRecord {
  domain: MasterDomain;
  id: string;
  name: string;
  kind?: string;
  code?: string;
  taxId?: string;
  clientId?: string;
  country?: string;
  lat?: number;
  lon?: number;
  tz?: string;
  feed?: string;
  description?: string;
  hasSize?: boolean;
  category?: string;
  grossKg?: number;
  currency?: string;
  amount?: number;
  lane?: string;
  validFrom?: number;
  validTo?: number;
  renewalAt?: number;
  noticeDays?: number;
  paymentDays?: number;
  onTimeTarget?: number;
}

export interface MasterRule { id: string; label: string; ok: (r: MasterRecord) => boolean }
const gstinOk = (s?: string) => !!s && /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s.trim().toUpperCase());
export const MASTER_RULES: Record<MasterDomain, MasterRule[]> = {
  places: [
    { id: 'name', label: 'Has a name', ok: (r) => !!r.name.trim() },
    { id: 'code', label: 'Has a code (UN/LOCODE, IATA or site code)', ok: (r) => !!r.code?.trim() },
    { id: 'country', label: 'Country is two letters', ok: (r) => /^[A-Za-z]{2}$/.test(r.country ?? '') },
    { id: 'position', label: 'Position on the map is in range', ok: (r) => r.lat != null && r.lon != null && Math.abs(r.lat) <= 90 && Math.abs(r.lon) <= 180 && !(r.lat === 0 && r.lon === 0) },
    { id: 'tz', label: 'Time zone recorded', ok: (r) => !!r.tz?.includes('/') },
  ],
  parties: [
    { id: 'name', label: 'Has a name', ok: (r) => !!r.name.trim() },
    { id: 'code', label: 'Has a code (SCAC, IATA prefix or short name)', ok: (r) => !!r.code?.trim() },
    { id: 'kind', label: 'Kind recorded', ok: (r) => !!r.kind },
    { id: 'feed', label: 'How their status data arrives is recorded (carriers)', ok: (r) => r.kind === 'client' || !!r.feed?.trim() },
    { id: 'tax-id', label: 'GSTIN recorded and well-formed (Indian road carriers, warehouses and clients)', ok: (r) => !((r.country ?? 'IN') === 'IN' && (r.kind === 'road' || r.kind === 'warehouse' || r.kind === 'client')) || gstinOk(r.taxId) },
  ],
  items: [
    { id: 'sku', label: 'Has a SKU', ok: (r) => !!r.id.trim() },
    { id: 'description', label: 'Described in words', ok: (r) => !!r.description?.trim() },
    { id: 'client', label: 'Belongs to a client', ok: (r) => !!r.clientId },
    { id: 'size', label: 'Package size or type of goods on file', ok: (r) => !!r.hasSize || !!r.category },
    { id: 'weight', label: 'Gross weight per package recorded', ok: (r) => (r.grossKg ?? 0) > 0 },
  ],
  rates: [
    { id: 'party', label: 'Names the carrier or client it prices', ok: (r) => !!r.kind },
    { id: 'lane', label: 'Lane or mode recorded', ok: (r) => !!r.lane },
    { id: 'currency', label: 'Currency recorded', ok: (r) => /^[A-Z]{3}$/.test(r.currency ?? '') },
    { id: 'amount', label: 'A positive amount', ok: (r) => (r.amount ?? 0) > 0 },
    { id: 'validity', label: 'Validity window runs forwards', ok: (r) => r.validFrom != null && (r.validTo == null || r.validTo > r.validFrom) },
  ],
  contracts: [
    { id: 'client', label: 'Names the client', ok: (r) => !!r.clientId },
    { id: 'renewal', label: 'Renewal (end) date recorded', ok: (r) => r.renewalAt != null },
    { id: 'notice', label: 'Notice period recorded', ok: (r) => r.noticeDays != null },
    { id: 'payment', label: 'Payment terms recorded', ok: (r) => r.paymentDays != null },
    { id: 'target', label: 'On-time target recorded', ok: (r) => r.onTimeTarget != null },
  ],
};

const LEGAL = new Set(['pvt', 'ltd', 'limited', 'private', 'inc', 'llc', 'gmbh', 'co', 'company', 'plc', 'bv', 'srl', 'sa']);
export const normMasterName = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w && !LEGAL.has(w)).join(' ');
const tokens = (s: string) => new Set(normMasterName(s).split(' ').filter(Boolean));

export interface DuplicatePair {
  domain: MasterDomain;
  a: MasterRecord;
  b: MasterRecord;
  reasons: string[];
  /** 1 = same code or tax id; lower for name-only matches, which a person must confirm */
  confidence: number;
}

/** Likely duplicates within a domain. Name-only matches are candidates, never auto-merged. */
export function findDuplicates(records: MasterRecord[]): DuplicatePair[] {
  const out: DuplicatePair[] = [];
  const group = (r: MasterRecord) => (r.domain === 'parties' ? (r.kind === 'client' ? 'client' : 'carrier') : '');
  for (let i = 0; i < records.length; i++) {
    for (let j = i + 1; j < records.length; j++) {
      const a = records[i], b = records[j];
      if (a.domain !== b.domain || group(a) !== group(b) || a.id === b.id) continue;
      // a rate prices one carrier or client on one lane: another lane, another party or a later start is another rate
      if (a.domain === 'rates' && (a.kind !== b.kind || a.lane !== b.lane || a.validFrom !== b.validFrom)) continue;
      const reasons: string[] = [];
      let confidence = 0;
      if (a.code && b.code && a.code.trim().toUpperCase() === b.code.trim().toUpperCase()) { reasons.push(`same code ${a.code}`); confidence = Math.max(confidence, 1); }
      if (a.taxId && b.taxId && a.taxId.trim().toUpperCase() === b.taxId.trim().toUpperCase()) { reasons.push('same tax id'); confidence = Math.max(confidence, 1); }
      const na = normMasterName(a.name), nb = normMasterName(b.name);
      if (na && na === nb) { reasons.push('same name once legal suffixes are dropped'); confidence = Math.max(confidence, 0.9); }
      else if (na && nb) {
        const ta = tokens(a.name), tb = tokens(b.name);
        const inter = [...ta].filter((t) => tb.has(t)).length;
        const jac = inter / (ta.size + tb.size - inter || 1);
        if (jac >= 0.6 && inter >= 2) { reasons.push(`names mostly overlap (${Math.round(jac * 100)}%)`); confidence = Math.max(confidence, jac); }
      }
      if (reasons.length) out.push({ domain: a.domain, a, b, reasons, confidence });
    }
  }
  return out.sort((x, y) => y.confidence - x.confidence || x.a.name.localeCompare(y.a.name));
}

export interface FailingRule { ruleId: string; label: string; count: number; records: string[] }
export interface DomainScore {
  domain: MasterDomain;
  records: number;
  /** 0-100, one decimal; null when the domain holds no records (never a fake 100) */
  score: number | null;
  owner: string | null;
  failing: FailingRule[];
  duplicates: number;
}
export interface ClientScore { clientId: string; records: number; score: number | null; failing: FailingRule[] }

function scoreRecords(records: MasterRecord[], dupIds: Set<string>): { score: number | null; failing: FailingRule[] } {
  if (!records.length) return { score: null, failing: [] };
  let passed = 0, total = 0;
  const fail = new Map<string, FailingRule>();
  const addFail = (ruleId: string, label: string, r: MasterRecord) => {
    const f = fail.get(ruleId) ?? fail.set(ruleId, { ruleId, label, count: 0, records: [] }).get(ruleId)!;
    f.count++;
    if (f.records.length < 8) f.records.push(`${r.name} (${r.id})`);
  };
  for (const r of records) {
    for (const rule of MASTER_RULES[r.domain]) {
      total++;
      if (rule.ok(r)) passed++;
      else addFail(rule.id, rule.label, r);
    }
    total++; // the no-duplicate rule, one check per record
    if (dupIds.has(`${r.domain}:${r.id}:${r.kind ?? ''}`)) addFail('duplicate', 'Not a likely duplicate of another record', r);
    else passed++;
  }
  return { score: Math.round((1000 * passed) / total) / 10, failing: [...fail.values()].sort((x, y) => y.count - x.count) };
}

export function qualityScores(
  records: MasterRecord[],
  owners: Map<MasterDomain, { owner: string }>,
  duplicates: DuplicatePair[],
): { domains: DomainScore[]; clients: ClientScore[] } {
  const dupIds = new Set<string>();
  for (const d of duplicates) for (const r of [d.a, d.b]) dupIds.add(`${r.domain}:${r.id}:${r.kind ?? ''}`);
  const domains = MASTER_DOMAINS.map((domain) => {
    const rs = records.filter((r) => r.domain === domain);
    const { score, failing } = scoreRecords(rs, dupIds);
    const owner = owners.get(domain)?.owner ?? null;
    // a domain with records but no owner is itself a failing governance rule, named in the score
    const allFailing = owner || !rs.length ? failing : [{ ruleId: 'domain-owner', label: 'Domain has a named owner', count: 1, records: [MASTER_DOMAIN_LABEL[domain]] }, ...failing];
    return { domain, records: rs.length, score, owner, failing: allFailing, duplicates: duplicates.filter((d) => d.domain === domain).length };
  });
  const byClient = new Map<string, MasterRecord[]>();
  for (const r of records) if (r.clientId) (byClient.get(r.clientId) ?? byClient.set(r.clientId, []).get(r.clientId)!).push(r);
  const clients = [...byClient.entries()]
    .map(([clientId, rs]) => ({ clientId, records: rs.length, ...scoreRecords(rs, dupIds) }))
    .sort((x, y) => (x.score ?? 101) - (y.score ?? 101));
  return { domains, clients };
}

/** The records governance judges, from the lists the rest of the OS already projects. Merged-away and
 *  retired records are excluded: they are history, not master data on offer. */
export function masterRecords(input: {
  places: Location[]; parties: Party[]; clients: Client[]; items: Product[];
  rateCards: CardState[]; clientRates: ClientRate[]; contracts: ContractState[];
  merges: MasterMerge[]; retired: Set<string>;
}): MasterRecord[] {
  const gone = (domain: MasterDomain, id: string, kind?: 'carrier' | 'client') =>
    canonicalMasterId(input.merges, domain, id, kind) !== id || input.retired.has(retireKey(domain, id, kind));
  const out: MasterRecord[] = [];
  for (const l of input.places) if (!gone('places', l.id))
    out.push({ domain: 'places', id: l.id, name: l.name, kind: l.kind, code: l.code, country: l.country, lat: l.lat, lon: l.lon, tz: l.tz });
  for (const p of input.parties) if (!gone('parties', p.id, 'carrier'))
    out.push({ domain: 'parties', id: p.id, name: p.name, kind: p.kind, code: p.code, taxId: p.gstin ?? p.taxId, country: p.country, feed: p.feed });
  for (const c of input.clients) if (!gone('parties', c.id, 'client'))
    out.push({ domain: 'parties', id: c.id, name: c.name, kind: 'client', code: c.short, taxId: c.gstin ?? c.taxId, country: c.country, clientId: c.id });
  for (const p of input.items) if (!gone('items', p.sku))
    out.push({
      domain: 'items', id: p.sku, name: p.description || p.sku, code: p.sku, description: p.description, clientId: p.clientId,
      hasSize: p.l != null && p.w != null && p.h != null, category: p.category, grossKg: p.grossKg,
    });
  // rate cards, client rates and contracts arrive with merges already followed (mergedids.ts): one still listed is on
  // offer, under the id that stayed, so only a retirement takes it off here (#744)
  for (const c of input.rateCards) if (!input.retired.has(retireKey('rates', c.id)))
    out.push({
      domain: 'rates', id: c.id, name: `${c.partyId} ${c.from} to ${c.to}`, kind: c.partyId, lane: `${c.from}→${c.to} ${c.mode}`,
      currency: c.ccy, amount: Math.max(0, ...Object.values(c.base ?? {})), validFrom: c.validFrom, validTo: c.validTo,
    });
  for (const r of input.clientRates) if (!input.retired.has(retireKey('rates', r.id)))
    out.push({
      domain: 'rates', id: r.id, name: `${r.clientId} ${r.mode} rate`, kind: r.clientId, clientId: r.clientId,
      lane: r.from && r.to ? `${r.from}→${r.to}` : r.mode, currency: r.ccy, amount: r.value, validFrom: r.validFrom,
    });
  for (const c of input.contracts) if (!input.retired.has(retireKey('contracts', c.clientId)))
    out.push({
      domain: 'contracts', id: c.clientId, name: c.terms.ref ? `Contract ${c.terms.ref}` : `Contract for ${c.clientId}`,
      clientId: c.clientId, renewalAt: c.terms.renewalAt, noticeDays: c.terms.noticeDays,
      paymentDays: c.terms.paymentDays, onTimeTarget: c.terms.onTimeTarget,
    });
  return out;
}

/** Practice duplicate for the sandbox (#727 done-when): a second carrier record for an existing one,
 *  same code, name with a legal suffix. Written by a person in the sandbox and labelled simulated in
 *  the proposal that merges it; never created in the live workspace. */
export function practiceDuplicate(p: Party): Party {
  return { ...p, id: `${p.id}-DUP`, name: `${p.name} Pvt Ltd`, feed: p.feed };
}
