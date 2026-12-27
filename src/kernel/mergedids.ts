// The one place that says which record a merged duplicate now reads as (#744, after #727).
//
// Master data governance records an approved merge as `fromId -> toId` and never rewrites the events that named the
// duplicate. Lists keyed by an id (items, rate cards, client rates, client contracts) are folded here, so the
// duplicate is no longer listed or priced under its old id, and a lookup by the old id answers with the record that
// stayed. Everything is worked out from the events passed in, so a projection gives the same answer in the page, in a
// background worker and on the server.
//
// Only a merge that makes sense for the record is followed: a rate card is one carrier's price on one lane, so a merge
// into a card of another carrier or lane is not, whatever was approved; both cards then stay on file.
import type { KernelEvent } from './types';
import { canonicalMasterId, projectMasterGovernance, type MasterDomain, type MasterMerge } from './masterdata';

/** The events a projection must be given (and keyed on) for its merges to be seen. */
export const MERGE_EVENT_TYPES = ['MASTER_CHANGE_PROPOSED', 'MASTER_CHANGE_DECIDED'] as const;

export interface MergedIds {
  /** nothing has been merged: every id is its own */
  none: boolean;
  carrier: (id: string) => string;
  client: (id: string) => string;
  place: (id: string) => string;
  /** every merged place and the one it now reads as, as plain data a worker can be sent */
  places: Record<string, string>;
  item: (sku: string) => string;
  /** a rate card's or client rate's own merge, before the carrier, client or places it names are read */
  rate: (id: string) => string;
  /** the client whose contract holds for this client: its own merge, or its contract's */
  contract: (clientId: string) => string;
  /** the client whose contract an approved contract merge kept, following contract merges alone */
  contractKept: (clientId: string) => string;
  /** every client named by a client or contract merge */
  mergedClients: string[];
  /** when the latest merge that touches any of these ids was approved; -Infinity when none does */
  since: (domain: MasterDomain, ids: string[], kind?: 'carrier' | 'client') => number;
}

const same = (id: string) => id;
export const NO_MERGES: MergedIds = { none: true, carrier: same, client: same, place: same, places: {}, item: same, rate: same, contract: same, contractKept: same, mergedClients: [], since: () => -Infinity };

export function idsOf(merges: MasterMerge[]): MergedIds {
  if (!merges.length) return NO_MERGES;
  const follow = (domain: MasterDomain, kind?: 'carrier' | 'client') => {
    const memo = new Map<string, string>();
    return (id: string) => {
      let to = memo.get(id);
      if (to === undefined) memo.set(id, (to = canonicalMasterId(merges, domain, id, kind)));
      return to;
    };
  };
  const client = follow('parties', 'client');
  const place = follow('places');
  const places = Object.fromEntries(merges.filter((m) => m.domain === 'places').map((m) => [m.fromId, place(m.fromId)]));
  const contractKept = follow('contracts');
  // a contract is held by a client, so the two kinds of merge are followed in turn until neither moves the id
  const contract = (id: string) => {
    let cur = id;
    const seen = new Set([cur]);
    for (;;) {
      const next = client(contractKept(cur));
      if (seen.has(next)) return next;
      seen.add((cur = next));
    }
  };
  return {
    none: false, carrier: follow('parties', 'carrier'), client, place, places, item: follow('items'), rate: follow('rates'), contract, contractKept,
    mergedClients: [...new Set(merges.filter((m) => m.domain === 'contracts' || (m.domain === 'parties' && m.recordKind === 'client')).flatMap((m) => [m.fromId, m.toId]))],
    since: (domain, ids, kind) =>
      merges.reduce((a, m) => (m.domain === domain && (domain !== 'parties' || (m.recordKind ?? 'carrier') === (kind ?? 'carrier')) && (ids.includes(m.fromId) || ids.includes(m.toId)) ? Math.max(a, m.at) : a), -Infinity),
  };
}

/** The approved merges in a log. The log must hold `MERGE_EVENT_TYPES`; without them nothing reads as merged. */
export function mergedIds(events: Iterable<{ type: string }>): MergedIds {
  const own: KernelEvent[] = [];
  let decided = false;
  for (const e of events)
    if (e.type === 'MASTER_CHANGE_PROPOSED' || e.type === 'MASTER_CHANGE_DECIDED') {
      own.push(e as KernelEvent);
      decided ||= e.type === 'MASTER_CHANGE_DECIDED';
    }
  return decided ? idsOf(projectMasterGovernance(own).merges) : NO_MERGES;
}

/** A map of records by canonical id that also answers to a merged duplicate's old id. Listing it gives each record
 *  once. A copy (`new Map(m)`, or one sent to or from a worker) answers to canonical ids only. */
export class MergedMap<V> extends Map<string, V> {
  private readonly to?: (id: string) => string;
  constructor(entries: Iterable<readonly [string, V]>, to: (id: string) => string) {
    super(entries);
    this.to = to;
  }
  override get(id: string) {
    return super.get(this.to ? this.to(id) : id);
  }
  override has(id: string) {
    return super.has(this.to ? this.to(id) : id);
  }
}

/** A rate card's id is its carrier and lane (`rc:carrier:from:to`): the id it reads under once those are canonical. */
export const cardKey = (ids: MergedIds) => (id: string) => {
  if (ids.none) return id;
  const p = id.split(':');
  return p.length === 4 && p[0] === 'rc' ? `rc:${ids.carrier(p[1])}:${ids.place(p[2])}:${ids.place(p[3])}` : id;
};

/** What was saved for a client's contract, as the event holds it. */
interface ContractSaved<T> { clientId: string; terms: T | null; evidence?: Record<string, string>; actor: string; recordedAt: number }
export interface ContractInForce<T> {
  /** the client it is listed under */
  clientId: string;
  /** every client it holds for: more than one after a merge */
  covers: string[];
  terms: T;
  evidence?: Record<string, string>;
  by: string;
  at: number;
}
/**
 * The contract in force for each client, one per canonical client. Two contracts become one when the clients or the
 * contracts are merged: the one the merge kept holds, and the other's terms are not mixed into it. What is saved
 * after the merge, under either id, is a change to the one that stayed.
 */
export function contractsInForce<T>(events: Iterable<{ type: string }>, ids: MergedIds): ContractInForce<T>[] {
  const saved: ContractSaved<T>[] = [];
  for (const e of events) if (e.type === 'CLIENT_CONTRACT_SET' && (e as unknown as ContractSaved<T>).clientId) saved.push(e as unknown as ContractSaved<T>);
  const members = new Map<string, Set<string>>();
  for (const id of [...saved.map((e) => e.clientId), ...ids.mergedClients]) {
    const key = ids.contract(id);
    (members.get(key) ?? members.set(key, new Set([key])).get(key)!).add(id);
  }
  const before = new Map<string, Map<string, ContractSaved<T>>>(); // canonical client -> what each id held at the merge
  const now = new Map<string, ContractSaved<T>>();
  const cutoff = new Map<string, number>();
  const settle = (key: string) => {
    // the contract an approved contract merge kept, else the surviving client's own, else the latest on file
    const held = before.get(key);
    if (!held) return;
    before.delete(key);
    const all = [...held.values()];
    const kept = all.find((c) => all.some((o) => o.clientId !== c.clientId && ids.contractKept(o.clientId) === c.clientId)) ?? held.get(key) ?? all.sort((a, b) => b.recordedAt - a.recordedAt)[0];
    if (kept) now.set(key, kept);
  };
  for (const e of saved) {
    const key = ids.contract(e.clientId);
    if (!cutoff.has(key)) {
      const m = [...members.get(key)!];
      cutoff.set(key, Math.max(ids.since('contracts', m), ids.since('parties', m, 'client')));
    }
    if (e.recordedAt <= cutoff.get(key)!) {
      const held = before.get(key) ?? before.set(key, new Map()).get(key)!;
      if (e.terms) held.set(e.clientId, e);
      else held.delete(e.clientId);
      continue;
    }
    settle(key);
    if (e.terms) now.set(key, e);
    else now.delete(key);
  }
  for (const key of [...before.keys()]) settle(key);
  return [...now].map(([key, c]) => ({ clientId: key, covers: [...members.get(key)!], terms: c.terms as T, evidence: c.evidence, by: c.actor, at: c.recordedAt }));
}
