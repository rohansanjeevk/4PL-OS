// Tamper-evident event log: each shipment's history chained by SHA-256, and sealed.
//
// The shared store has several writers and the last writer wins, so there is no one global order to chain.
// Each shipment's events are put in a fixed order (time recorded, then id) and chained: every link's hash
// covers the event and the link before it, so changing, removing, reordering or back-dating any event
// changes every link after it. A seal (CHAIN_SEALED, itself an event) records the links as they stood, and
// the seal before it, so later verification names the first link that no longer matches. Events recorded
// after the last seal are reported as not yet covered. When a backend can anchor seals (#8), the latest
// seal stops being the weak point: on the shared store, removing the newest seal cannot be detected.
import * as clock from './clock';
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';

/** The same JSON for the same event, whatever order its keys were written in. */
export function canon(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
    .join(',')}}`;
}
export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const LINK = 16; // hex characters of each link kept in a seal: 64 bits, enough to detect a change
export const isSeal = (e: { type: string }) => e.type === 'CHAIN_SEALED';
/** A shipment's events in chain order, seals left out. */
export function chainOrder(events: KernelEvent[]): KernelEvent[] {
  return events.filter((e) => !isSeal(e)).sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
export interface Link {
  id: string;
  type: string;
  recordedAt: number;
  hash: string;
}
export async function chainOf(events: KernelEvent[], start = 'genesis'): Promise<Link[]> {
  const out: Link[] = [];
  let prev = await sha256(start);
  for (const e of chainOrder(events)) {
    prev = await sha256(prev + canon(e));
    out.push({ id: e.id, type: e.type, recordedAt: e.recordedAt, hash: prev });
  }
  return out;
}

export interface Seal {
  shipmentId: string;
  at: number;
  count: number;
  head: string; // the last link, in full
  links: string[]; // every link, shortened
  ids: string[]; // the event ids in chain order, so a missing or extra event can be named
  prevSeal: string | null; // the head of the seal before this one
}
export type ChainEvent = { type: 'CHAIN_SEALED'; seal: Seal };

/** Security-pack family of each ChainEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CHAIN_EVENT_FAMILY: Record<ChainEvent['type'], FamilyId> = {
  CHAIN_SEALED: 'integrity',
};

/**
 * Events recorded in the last few minutes are left for the next seal: a feed or the simulator can deliver
 * an event a little after the time it carries, and sealing it too early would later read as back-dating.
 */
export const SEAL_GRACE_MS = 15 * 60_000;
export async function makeSeal(shipmentId: string, events: KernelEvent[], prev: Seal | null, at: number, grace = SEAL_GRACE_MS): Promise<Seal | null> {
  const links = await chainOf(events.filter((e) => e.recordedAt <= at - grace));
  if (!links.length || (prev && prev.head === links[links.length - 1].hash && prev.count === links.length)) return null; // nothing new to seal
  return { shipmentId, at, count: links.length, head: links[links.length - 1].hash, links: links.map((l) => l.hash.slice(0, LINK)), ids: links.map((l) => l.id), prevSeal: prev?.head ?? null };
}

export interface Verdict {
  shipmentId: string;
  status: 'intact' | 'broken' | 'unsealed';
  sealedAt?: number;
  covered: number; // events covered by the latest seal
  since: number; // events recorded after it, not yet covered
  /** the first link that no longer matches, in words */
  firstBreak?: { index: number; id: string; what: string };
  seals: number;
}
/** Check a shipment's history against its seals. */
export async function verify(shipmentId: string, events: KernelEvent[]): Promise<Verdict> {
  const seals = events
    .filter(isSeal)
    .map((e) => (e as unknown as ChainEvent).seal)
    .filter((s) => s?.shipmentId === shipmentId)
    .sort((a, b) => a.at - b.at || a.count - b.count);
  const links = await chainOf(events);
  if (!seals.length) return { shipmentId, status: 'unsealed', covered: 0, since: links.length, seals: 0 };
  // the seals themselves must form a chain
  for (let i = 1; i < seals.length; i++)
    if (seals[i].prevSeal !== seals[i - 1].head) return { shipmentId, status: 'broken', sealedAt: seals[seals.length - 1].at, covered: 0, since: 0, seals: seals.length, firstBreak: { index: -1, id: '', what: `Seal ${i + 1} does not follow from seal ${i}: a seal was removed or replaced.` } };
  const last = seals[seals.length - 1];
  const n = last.count;
  for (let i = 0; i < n; i++) {
    const l = links[i];
    if (!l) return { shipmentId, status: 'broken', sealedAt: last.at, covered: n, since: 0, seals: seals.length, firstBreak: { index: i, id: last.ids[i], what: `Event ${i + 1} (${last.ids[i]}) is missing: the history is shorter than when it was sealed.` } };
    if (l.hash.slice(0, LINK) === last.links[i]) continue;
    const what =
      l.id !== last.ids[i]
        ? last.ids.includes(l.id)
          ? `Event ${i + 1} is out of place: ${l.id} now comes where ${last.ids[i]} stood. Events were removed or reordered.`
          : `Event ${i + 1} (${l.id}) was not there when the history was sealed: it was added with an earlier date.`
        : `Event ${i + 1} (${l.id}, ${l.type}) has been changed since it was sealed.`;
    return { shipmentId, status: 'broken', sealedAt: last.at, covered: n, since: Math.max(0, links.length - n), seals: seals.length, firstBreak: { index: i, id: l.id, what } };
  }
  return { shipmentId, status: 'intact', sealedAt: last.at, covered: n, since: Math.max(0, links.length - n), seals: seals.length };
}

/** A shipment's events with their chain and seals, for a client or an auditor to check on their own. */
export async function proofOf(shipmentId: string, ref: string, events: KernelEvent[]) {
  const ordered = chainOrder(events);
  const links = await chainOf(events);
  return {
    kind: '4pl-os/shipment-history-proof',
    version: 1,
    shipment: { id: shipmentId, ref },
    how: 'Events are in chain order (time recorded, then id). Each link is SHA-256 of the previous link (the first starts from SHA-256 of "genesis") followed by the event as canonical JSON (keys sorted, undefined left out). Seals record the links at the time they were made; recompute the links and compare.',
    events: ordered,
    links: links.map((l) => l.hash),
    seals: events.filter(isSeal).map((e) => (e as unknown as ChainEvent).seal),
    exportedAt: clock.now(),
  };
}
/** Check a proof file on its own: recompute the links from its events and compare with its links and seals. */
export async function verifyProof(p: { shipment: { id: string }; events: KernelEvent[]; links: string[]; seals: Seal[] }): Promise<{ ok: boolean; what: string }> {
  const links = await chainOf(p.events);
  for (let i = 0; i < Math.max(links.length, p.links.length); i++)
    if (links[i]?.hash !== p.links[i]) return { ok: false, what: `Link ${i + 1} does not match its event: the file was changed after export.` };
  const seal = [...(p.seals ?? [])].sort((a, b) => a.at - b.at).pop();
  if (seal) {
    for (let i = 0; i < seal.count; i++) if (links[i]?.hash.slice(0, LINK) !== seal.links[i]) return { ok: false, what: `Event ${i + 1} does not match the seal of ${new Date(seal.at).toISOString().slice(0, 16)}.` };
    return { ok: true, what: `All ${links.length} links match; the first ${seal.count} also match the seal of ${new Date(seal.at).toISOString().slice(0, 16).replace('T', ' ')} UTC.` };
  }
  return { ok: true, what: `All ${links.length} links match. The file carries no seal, so this shows only that the file is consistent with itself.` };
}

/** The whole log for an auditor (#108): every shipment's proof in one file, and a digest of all of it. The
 *  digest is worth most when it travels separately from the file (in the email that sends it, or a ticket):
 *  a file changed later no longer matches it. tools/verify-log.mjs checks the file with no code from this app. */
export async function logExport(team: string, shipments: { id: string; ref: string; events: KernelEvent[] }[], at = clock.now()) {
  const proofs = [];
  for (const s of [...shipments].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) proofs.push({ ...(await proofOf(s.id, s.ref, s.events)), exportedAt: at });
  const body = { kind: '4pl-os/log-export', version: 1, team, exportedAt: at, how: 'Each entry is a shipment-history proof (see its "how"). The digest is SHA-256 of the canonical JSON of the entries array; compare it with the digest you were given separately.', shipments: proofs };
  return { ...body, digest: await sha256(canon(proofs)) };
}
