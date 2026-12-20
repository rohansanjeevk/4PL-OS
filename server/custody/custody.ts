// The item custody record for a client portal user (#427), built on the server because the portal's client-safe feed
// (client_events) holds no sensor readings, handover evidence, order lines or seals. The caller's sign-in decides
// whose record it may be: a client portal user, for a shipment of their own client, on the live workspace. What goes
// back is only the client-safe record of #422 (kernel/custody.ts: an allowlist with no money, notes, actors, file
// paths or raw events) and its digest; never the audit proof, another client's lines or anything else.
import { custodyOf } from '../../src/kernel/custody';
import { projectOrders } from '../../src/kernel/orders';
import { project } from '../../src/kernel/projector';
import { linesOf, type PlanLine } from '../../src/kernel/stock';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import { holdTeam, liveEvents, releaseTeam } from '../read/live';

export interface CustodyStore {
  /** the signed-in user's id from their access token; null when the token is not valid */
  user(token: string): Promise<string | null>;
  /** the client this user is a portal user for in this team; null when none */
  clientOf(teamId: string, userId: string): Promise<string | null>;
  /** the client a live shipment belongs to (shipment_clients); null when unknown */
  shipmentClient(teamId: string, shipmentId: string): Promise<string | null>;
  docs(teamId: string, collection: 'events' | 'archive'): Promise<RawDoc[]>;
}
export type CustodyReply = { status: number; body: { error: string } | { lines: { line: number; sku: string; po?: string }[] } | { record: unknown; digest: string } };

const NOT_YOURS = 'No shipment with that reference for your account.';
// one team's settings in the kernel at a time, across the awaits in building a record
let chain: Promise<unknown> = Promise.resolve();
const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
  const r = chain.then(fn, fn);
  chain = r.catch(() => undefined);
  return r;
};

/** The lines of the client's own orders on the shipment, or the shipment's own lines when it was booked with them. */
export function clientLines(s: ShipmentState, events: KernelEvent[], clientId: string, now: number): PlanLine[] {
  if (s.plan.lines?.length) return s.plan.lines;
  const { orders } = projectOrders(events, new Map([[s.id, s]]), now);
  const mine = new Map([...orders].filter(([, o]) => o.clientId === clientId && o.shipmentId === s.id));
  return linesOf(s, new Map([[s.id, [...mine.values()]]]));
}

export async function custodyFor(store: CustodyStore, token: string, q: { team?: unknown; shipment?: unknown; line?: unknown }, now: number): Promise<CustodyReply> {
  const team = typeof q.team === 'string' && /^[0-9a-f-]{36}$/i.test(q.team) ? q.team : '';
  const shipment = typeof q.shipment === 'string' && q.shipment.length <= 120 ? q.shipment : '';
  if (!team || !shipment) return { status: 400, body: { error: 'Say which team and shipment.' } };
  const user = token ? await store.user(token) : null;
  if (!user) return { status: 401, body: { error: 'Sign in again.' } };
  const client = await store.clientOf(team, user);
  if (!client) return { status: 403, body: { error: 'This download is for client portal users.' } };
  // another client's shipment and a shipment that does not exist read the same
  if ((await store.shipmentClient(team, shipment)) !== client) return { status: 404, body: { error: NOT_YOURS } };
  const [docs, archive] = await Promise.all([store.docs(team, 'events'), store.docs(team, 'archive')]);
  return exclusive(async () => {
    const events = liveEvents(docs);
    const archived = liveEvents(archive.map((d) => ({ ...d, data: { kind: 'batch', ...(d.data as object) } })));
    const all = [...new Map([...archived, ...events].map((e) => [e.id, e])).values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    holdTeam(`custody:${team}`, events);
    try {
      const s = project(all.filter((e) => e.shipmentId === shipment), now).get(shipment);
      if (!s || s.plan.clientId !== client) return { status: 404, body: { error: NOT_YOURS } };
      const lines = clientLines(s, all, client, now);
      if (q.line === undefined || q.line === null || q.line === '') return { status: 200, body: { lines: lines.map((l, i) => ({ line: i + 1, sku: l.sku, ...(l.po ? { po: l.po } : {}) })) } };
      const n = Number(q.line);
      if (!Number.isInteger(n) || n < 1 || n > lines.length) return { status: 400, body: { error: 'Choose one of the order lines on this shipment.' } };
      try {
        const { client: copy } = await custodyOf(s, lines, n - 1, now, false);
        return { status: 200, body: { record: copy.record, digest: copy.digest } };
      } catch (e) {
        // a history that no longer matches its seals is not handed out as evidence
        return { status: 409, body: { error: e instanceof Error ? e.message : 'The shipment history could not be checked.' } };
      }
    } finally {
      releaseTeam();
    }
  });
}
