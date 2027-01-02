// Returnable packaging balance (#2347): pallets, crates, totes and drums sent
// out with goods, what has come back, and who is holding the rest, so packaging
// that never returns is seen while it is still worth chasing.
//
//   recorded     a person records each movement: the kind, how many, who holds
//                them, and whether they went out or came back. A balance rests
//                on those records alone — it is never inferred from pieces
//                counted, package sizes or shipment weights, and a holder with
//                no movement recorded is not checked, not zero held
//   oldest first a return is matched against the oldest packaging still out
//                with that holder of that kind, so the age of what remains is
//                the age of the oldest lot not yet returned, stated as such
//   unmatched    more returned than went out is counted apart and never netted
//                into a negative balance: it means a movement was not recorded
//                or a count was wrong, and a person should look, not the
//                arithmetic hide it
//   unreadable   a movement whose kind, holder, quantity or direction cannot
//                be read is counted apart and never guessed into a balance
//
// Advice only for a person: nothing is charged, invoiced or contacted, and
// whether to chase a holder or charge for lost packaging is a person's
// decision. Practice figures in the sandbox are simulated.
import type { FamilyId } from './eventfamily';

const D = 864e5;

/** The kinds the screen offers; a recorded kind outside the list is kept as recorded. */
export const PACKAGING_KINDS = ['pallet', 'crate', 'tote', 'drum', 'cage', 'other'] as const;
export const PACKAGING_KIND_LABEL: Record<string, string> = {
  pallet: 'Pallets',
  crate: 'Crates',
  tote: 'Totes',
  drum: 'Drums',
  cage: 'Roll cages',
  other: 'Other packaging',
};

export type PackagingDirection = 'out' | 'returned';

export type PackagingEvent = {
  type: 'PACKAGING_MOVED';
  /** what moved, as recorded ('pallet', 'crate', …); kept as recorded, never renamed */
  kind: string;
  /** how many, a whole number above zero */
  qty: number;
  /** who holds them: a client, site or carrier id, as recorded */
  holder: string;
  /** the holder's name as recorded, where the screen knew it */
  holderName?: string;
  direction: PackagingDirection;
  /** the shipment they went out or came back on, where recorded */
  shipmentRef?: string;
  note?: string;
};

/** Security-pack family of each PackagingEvent event (#487): a new type above does not type-check until it is
 *  mapped here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const PACKAGING_EVENT_FAMILY: Record<PackagingEvent['type'], FamilyId> = {
  PACKAGING_MOVED: 'warehouse',
};

export interface PackagingRow {
  key: string; // holder|kind
  holder: string;
  holderName?: string;
  kind: string;
  out: number; // recorded as sent out
  returned: number; // recorded as returned, matched and unmatched together
  balance: number; // still out: out less the returns matched against it, never below zero
  unmatchedReturns: number; // returned beyond what went out, counted apart
  oldestOutAt: number | null; // when the oldest lot still out went out; null when nothing is out
  ageD: number | null; // whole days since then, at the time asked; null when nothing is out
  lastAt: number; // the latest movement recorded for this holder and kind
}

export interface PackagingBalance {
  rows: PackagingRow[]; // still out first, oldest outstanding first; settled rows last
  holders: number; // holders with packaging still out
  balance: number; // units still out, every holder and kind
  unmatchedReturns: number;
  unreadable: number; // movements that cannot be read, counted apart
  movements: number; // movements read into the balances
}

const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

/** Why a movement cannot be recorded as it stands, for the screen; empty when it can. */
export function packagingErrors(m: { kind?: unknown; qty?: unknown; holder?: unknown; direction?: unknown }): string[] {
  const e: string[] = [];
  if (!clean(m.kind, 40)) e.push('Say what kind of packaging moved.');
  if (!clean(m.holder, 80)) e.push('Say who holds it.');
  if (typeof m.qty !== 'number' || !Number.isInteger(m.qty) || m.qty < 1 || m.qty > 100000) e.push('How many must be a whole number from 1 to 100,000.');
  if (m.direction !== 'out' && m.direction !== 'returned') e.push('Say whether it went out or came back.');
  return e;
}

interface Lot {
  at: number;
  left: number;
}

/** Balances by holder and kind from the recorded movements, oldest outstanding first. */
export function packagingBalances(events: Iterable<{ type: string } & Record<string, unknown>>, now: number): PackagingBalance {
  const groups = new Map<string, { holder: string; holderName?: string; kind: string; out: number; returned: number; unmatched: number; lots: Lot[]; lastAt: number }>();
  const moves: { at: number; id: string; kind: string; qty: number; holder: string; holderName?: string; direction: PackagingDirection }[] = [];
  let unreadable = 0;
  for (const e of events) {
    if (e.type !== 'PACKAGING_MOVED') continue;
    const kind = clean(e.kind, 40).toLowerCase();
    const holder = clean(e.holder, 80);
    const at = typeof e.recordedAt === 'number' ? e.recordedAt : Number.NaN;
    if (!kind || !holder || !Number.isFinite(at) || packagingErrors({ kind, holder, qty: e.qty, direction: e.direction }).length) {
      unreadable++;
      continue;
    }
    moves.push({
      at,
      id: typeof e.id === 'string' ? e.id : '',
      kind,
      qty: e.qty as number,
      holder,
      holderName: clean(e.holderName, 80) || undefined,
      direction: e.direction as PackagingDirection,
    });
  }
  // In the order they were recorded, so a return is matched against what was
  // already out when it came back, not against packaging sent later.
  moves.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  for (const m of moves) {
    const key = `${m.holder}|${m.kind}`;
    let g = groups.get(key);
    if (!g) {
      g = { holder: m.holder, kind: m.kind, out: 0, returned: 0, unmatched: 0, lots: [], lastAt: m.at };
      groups.set(key, g);
    }
    if (m.holderName) g.holderName = m.holderName;
    g.lastAt = Math.max(g.lastAt, m.at);
    if (m.direction === 'out') {
      g.out += m.qty;
      g.lots.push({ at: m.at, left: m.qty });
    } else {
      g.returned += m.qty;
      let left = m.qty;
      for (const lot of g.lots) {
        if (left <= 0) break;
        const take = Math.min(lot.left, left);
        lot.left -= take;
        left -= take;
      }
      g.unmatched += left; // returned beyond what went out: counted apart, never a negative balance
    }
  }
  const rows: PackagingRow[] = [...groups.values()].map((g) => {
    const open = g.lots.filter((l) => l.left > 0);
    const balance = open.reduce((a, l) => a + l.left, 0);
    const oldestOutAt = open.length ? Math.min(...open.map((l) => l.at)) : null;
    return {
      key: `${g.holder}|${g.kind}`,
      holder: g.holder,
      holderName: g.holderName,
      kind: g.kind,
      out: g.out,
      returned: g.returned,
      balance,
      unmatchedReturns: g.unmatched,
      oldestOutAt,
      ageD: oldestOutAt == null || !Number.isFinite(now) ? null : Math.max(0, Math.floor((now - oldestOutAt) / D)),
      lastAt: g.lastAt,
    };
  });
  rows.sort(
    (a, b) =>
      (b.balance > 0 ? 1 : 0) - (a.balance > 0 ? 1 : 0) ||
      (b.ageD ?? -1) - (a.ageD ?? -1) ||
      b.balance - a.balance ||
      a.key.localeCompare(b.key),
  );
  return {
    rows,
    holders: new Set(rows.filter((r) => r.balance > 0).map((r) => r.holder)).size,
    balance: rows.reduce((a, r) => a + r.balance, 0),
    unmatchedReturns: rows.reduce((a, r) => a + r.unmatchedReturns, 0),
    unreadable,
    movements: moves.length,
  };
}
