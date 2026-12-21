import type { FamilyId } from './eventfamily';
// The marketplace's walls (#504), before any marketplace screen. If 4PLs think the platform will sell to their
// clients, they leave, so the rule is enforced on the server and every block is an event.
//
//   managed shipper   a company that is already a client of a 4PL on the platform is matched by PAN (from its GSTIN,
//                     or given) against every team's live client list, inside a database function that answers only
//                     open or blocked, never which team (…_market_walls.sql, `market_gate`). Its lane requests are not
//                     opened to other providers; it is pointed to its own 4PL's portal
//   protected client  an admin can mark a client as protected before its GSTIN is known (CLIENT_PROTECTED); it is
//                     then matched by its name as well, normalised (no "Pvt Ltd", case or punctuation)
//   every block       written by the database to both logs: MARKET_BLOCKED to the shipper's, naming no 4PL, and
//                     MARKET_BLOCK_RECORDED to each managing 4PL's, naming its own client, so the rule can be shown
//   nothing private   no table another team can read holds a team's rates, clients, volumes or notes (tested in
//                     tests/backend/marketwalls.test.ts). Shared benchmarks (#507) will use only opted-in prices, from
//                     at least MIN_BENCHMARK_TEAMS teams per figure

export const MIN_BENCHMARK_TEAMS = 5;
export type MarketWallEvent =
  | { type: 'CLIENT_PROTECTED'; clientId: string; protected: boolean; pan?: string }
  | { type: 'MARKET_BLOCKED'; reason: 'managed'; note: string }
  | { type: 'MARKET_BLOCK_RECORDED'; clientId: string; match: 'pan' | 'name' };

/** Security-pack family of each MarketWallEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const MARKET_WALL_EVENT_FAMILY: Record<MarketWallEvent['type'], FamilyId> = {
  CLIENT_PROTECTED: 'reference',
  MARKET_BLOCKED: 'quotes',
  MARKET_BLOCK_RECORDED: 'quotes',
};

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}\d{4}[A-Z]$/;
/** The PAN inside a GSTIN (characters 3 to 12), or a PAN itself; null for anything else. Same as `public.pan_of`. */
export function panOf(t: string | null | undefined): string | null {
  const s = (t ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (GSTIN.test(s)) return s.slice(2, 12);
  return PAN.test(s) ? s : null;
}
const SUFFIX = new Set(['private', 'pvt', 'limited', 'ltd', 'llp', 'inc', 'co', 'company', 'corporation', 'corp', 'the', 'india', 'and']);
/** A company name for matching: lower case, letters and digits only, without legal suffixes. Same as `public.name_key`. */
export function nameKey(t: string | null | undefined): string {
  return (t ?? '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w && !SUFFIX.has(w))
    .join('');
}
export const BLOCK_NOTE = 'Your company is already a client of a logistics provider on 4PL OS, so your requests go to them, through their client portal, and are not opened to other providers.';

type Ev = { type: string; recordedAt: number };
/** Which clients this team has marked as protected (the latest word per client). */
export function protectedClients(events: readonly Ev[]): Map<string, { protected: boolean; pan?: string; at: number }> {
  const m = new Map<string, { protected: boolean; pan?: string; at: number }>();
  for (const e0 of events) {
    const e = e0 as Ev & Partial<Extract<MarketWallEvent, { type: 'CLIENT_PROTECTED' }>>;
    if (e.type === 'CLIENT_PROTECTED' && e.clientId) m.set(e.clientId, { protected: !!e.protected, ...(e.pan ? { pan: e.pan } : {}), at: e.recordedAt });
  }
  return m;
}
/** The blocks the database recorded in this team's log: its own clients kept from other providers. */
export function blocksRecorded(events: readonly Ev[]) {
  return events
    .filter((e) => e.type === 'MARKET_BLOCK_RECORDED')
    .map((e) => e as Ev & Extract<MarketWallEvent, { type: 'MARKET_BLOCK_RECORDED' }>)
    .sort((a, b) => b.recordedAt - a.recordedAt);
}
export function protectEvent(clientId: string, on: boolean, pan: string, isAdmin: boolean): Extract<MarketWallEvent, { type: 'CLIENT_PROTECTED' }> {
  if (!isAdmin) throw new Error('Only an admin can protect a client from the marketplace.');
  const p = pan.trim() ? panOf(pan) : null;
  if (pan.trim() && !p) throw new Error('That is not a PAN or a GSTIN.');
  return { type: 'CLIENT_PROTECTED', clientId, protected: on, ...(p ? { pan: p } : {}) };
}
