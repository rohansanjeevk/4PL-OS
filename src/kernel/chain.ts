// Tamper-evident event log: each shipment's history chained by SHA-256, and sealed.
//
// The shared store has several writers and the last writer wins, so there is no one global order to chain.
// Each shipment's events are put in a fixed order (time recorded, then id) and chained: every link's hash
// covers the event and the link before it, so changing, removing, reordering or back-dating any event
// changes every link after it. A seal (CHAIN_SEALED, itself an event) records the links as they stood, and
// the seal before it, so later verification names the first link that no longer matches. Events recorded
// after the last seal are reported as not yet covered. When a backend can anchor seals (#8), the latest
// seal stops being the weak point: on the shared store, removing the newest seal cannot be detected.
//
// Personal data (#392). From chain version 2 a link covers each personal field (PERSONAL_FIELDS) through a salted
// commitment, SHA-256 of the event's nonce (its id when it has none), a colon and the field's canonical JSON, in
// place of the value. Purging a field replaces the value with that commitment, {"$purged": <hex>}, so the links,
// and the seals over them, stay the same after a purge. Seals made before version 2 (no `v`) are checked as they
// were made, over the whole event; the worker seals again at version 2 before it purges anything they cover.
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
/** The fields that hold personal data, by event type, with the kind of data each is (kernel/privacy.ts). */
export const PERSONAL_FIELDS: Record<string, { field: string; kind: string }[]> = {
  TENDER_RESPONSE: [{ field: 'driverPhone', kind: 'driverPhone' }],
  POD_CAPTURED: [
    { field: 'signedBy', kind: 'signature' },
    { field: 'signature', kind: 'signature' },
    { field: 'photo', kind: 'photo' },
    { field: 'geo', kind: 'location' },
  ],
  SENSOR_READINGS: [{ field: 'readings', kind: 'sensorReadings' }],
};
export const CHAIN_VERSION = 2;
export const isPurged = (v: unknown): v is { $purged: string } => !!v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { $purged?: unknown }).$purged === 'string' && Object.keys(v).length === 1;
/** The commitment a link covers for one personal field: what a purge leaves in its place. */
export async function commitment(e: { id: string; nonce?: unknown }, value: unknown): Promise<string> {
  if (isPurged(value)) return value.$purged;
  return sha256(`${typeof e.nonce === 'string' && e.nonce ? e.nonce : e.id}:${canon(value)}`);
}
/** The text a link covers: the whole event (version 1), or with each personal field as its commitment (version 2). */
export async function linkText(e: KernelEvent, v = CHAIN_VERSION): Promise<string> {
  const fields = v >= 2 ? PERSONAL_FIELDS[e.type] : undefined;
  if (!fields) return canon(e);
  const o = { ...(e as unknown as Record<string, unknown>) };
  for (const { field } of fields) if (o[field] !== undefined) o[field] = { $purged: await commitment(e, o[field]) };
  return canon(o);
}
/** The personal fields of an event that have been purged. */
export const purgedFields = (e: KernelEvent): string[] => (PERSONAL_FIELDS[e.type] ?? []).filter(({ field }) => isPurged((e as unknown as Record<string, unknown>)[field])).map((f) => f.field);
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
export async function chainOf(events: KernelEvent[], start = 'genesis', v = CHAIN_VERSION): Promise<Link[]> {
  const out: Link[] = [];
  let prev = await sha256(start);
  for (const e of chainOrder(events)) {
    prev = await sha256(prev + (await linkText(e, v)));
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
  /** the chain version the links were made with; absent means 1 */
  v?: number;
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
  if (!links.length || (prev && (prev.v ?? 1) === CHAIN_VERSION && prev.head === links[links.length - 1].hash && prev.count === links.length)) return null; // nothing new to seal
  return { shipmentId, at, count: links.length, head: links[links.length - 1].hash, links: links.map((l) => l.hash.slice(0, LINK)), ids: links.map((l) => l.id), prevSeal: prev?.head ?? null, v: CHAIN_VERSION };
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

/** The queues the History integrity results can be filtered to (#1940): needs
 *  attention is a broken or never-sealed history, or an intact one with events
 *  recorded since its seal and not yet covered. Filtering changes only what is
 *  shown; sealing and verification are unchanged. */
export type VerdictQueue = 'attention' | 'broken' | 'unsealed' | 'since' | 'covered' | 'all';
export function filterVerdicts<T extends Pick<Verdict, 'since' | 'status'>>(rows: readonly T[], queue: VerdictQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.status !== 'intact' || x.since > 0);
  if (queue === 'since') return rows.filter((x) => x.status === 'intact' && x.since > 0);
  if (queue === 'covered') return rows.filter((x) => x.status === 'intact' && x.since === 0);
  return rows.filter((x) => x.status === queue);
}

/** Check a shipment's history against its seals. */
export async function verify(shipmentId: string, events: KernelEvent[]): Promise<Verdict> {
  const seals = events
    .filter(isSeal)
    .map((e) => (e as unknown as ChainEvent).seal)
    .filter((s) => s?.shipmentId === shipmentId)
    .sort((a, b) => a.at - b.at || a.count - b.count);
  const links = await chainOf(events, 'genesis', seals.length ? (seals[seals.length - 1].v ?? 1) : CHAIN_VERSION);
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
        : `Event ${i + 1} (${l.id}, ${l.type}) has been changed since it was sealed.${(last.v ?? 1) < 2 && purgedFields(chainOrder(events)[i]).length ? ' Personal data in it was purged under a seal made before purging was possible.' : ''}`;
    return { shipmentId, status: 'broken', sealedAt: last.at, covered: n, since: Math.max(0, links.length - n), seals: seals.length, firstBreak: { index: i, id: l.id, what } };
  }
  return { shipmentId, status: 'intact', sealedAt: last.at, covered: n, since: Math.max(0, links.length - n), seals: seals.length };
}

/** A shipment's events with their chain and seals, for a client or an auditor to check on their own. */
export async function proofOf(shipmentId: string, ref: string, events: KernelEvent[]) {
  const ordered = chainOrder(events);
  const seals = events.filter(isSeal).map((e) => (e as unknown as ChainEvent).seal);
  const latest = [...seals].sort((a, b) => a.at - b.at || a.count - b.count).pop();
  const chain = latest ? (latest.v ?? 1) : CHAIN_VERSION;
  const links = await chainOf(events, 'genesis', chain);
  return {
    kind: '4pl-os/shipment-history-proof',
    version: 2,
    chain,
    shipment: { id: shipmentId, ref },
    how: `Events are in chain order (time recorded, then id). Each link is SHA-256 of the previous link (the first starts from SHA-256 of "genesis") followed by the event as canonical JSON (keys sorted, undefined left out). ${chain >= 2 ? `Chain version 2: in that JSON each personal field (${Object.entries(PERSONAL_FIELDS).map(([t, f]) => `${t} ${f.map((x) => x.field).join(', ')}`).join('; ')}) stands as {"$purged": SHA-256 of the event's nonce, or its id when it has none, a colon and the field's canonical JSON}; a purged field already holds exactly that. ` : ''}Seals record the links at the time they were made; recompute the links and compare.`,
    events: ordered,
    links: links.map((l) => l.hash),
    seals,
    /** events whose personal data was purged, and which fields: the links still cover what was there */
    purged: ordered.map((e) => ({ id: e.id, fields: purgedFields(e) })).filter((p) => p.fields.length),
    exportedAt: clock.now(),
  };
}
/** Check a proof file on its own: recompute the links from its events and compare with its links and seals. */
export async function verifyProof(p: { shipment: { id: string }; events: KernelEvent[]; links: string[]; seals: Seal[]; chain?: number }): Promise<{ ok: boolean; what: string }> {
  const links = await chainOf(p.events, 'genesis', p.chain ?? 1);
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
