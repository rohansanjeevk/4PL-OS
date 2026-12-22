// Writing to a store where the last writer wins (#918, after #906): batches that fit a document, and compaction that
// cannot drop an event someone else wrote meanwhile.
//
// The artifact's shared database replaces a whole document on `set` and refuses one over 256 KB. The kernel's own
// batches stay far below that, but a long shipment's batch or a big import could pass it, and a refused batch is lost
// work. `fitDoc` splits an event batch into parts that fit, at paths derived from the original, so a repeat writes the
// same parts. Compaction folds a finished shipment's event documents into `archive/<shipment id>` (that id is what the
// Supabase rules look for, so it stays) and then removes them. Done from one browser's snapshot, that could lose
// events three ways; `compactionSteps` closes each:
//   1. an existing archive document was replaced, not added to: the new archive now keeps every event already there
//      (from any workspace, as both share the path);
//   2. a document holding several shipments' events (a scale-test chunk, say) was deleted whole, taking the other
//      shipments' events with it: such a document is now rewritten without the archived shipment's events;
//   3. an event written for the shipment after the snapshot, in a document of its own, stayed in the log without its
//      shipment's earlier events, so no screen showed it and nothing compacted it: the next compaction finds such
//      events for an archived shipment and adds them to its archive.
// Still open, and rare: two admins compacting the same shipment at the same moment, one from a snapshot that predates
// an event the other has just archived and removed. The store offers no read-then-write, so the older archive can
// replace the newer; the next compaction cannot bring that event back.
import type { RawDoc } from './store';
import type { KernelEvent, ShipmentState, StoredDoc } from './types';
import { eventKey, inWorkspace, type Workspace } from './work';

/** Below the store's 256 KB, with room for how the store itself counts a document. */
export const DOC_CAP = 250 * 1024;
const enc = new TextEncoder();
export const docBytes = (v: unknown) => enc.encode(JSON.stringify(v)).length;

/** One document to write, or an event batch split into parts that each fit under `cap`. A batch that fits keeps its
 * path; a split one is written as `<path>_p1`, `<path>_p2` and so on, the same parts for the same events. Anything
 * that is not an event batch is returned as it is (the store decides about a single oversized event). */
export function fitDoc(path: string, data: Record<string, unknown>, cap = DOC_CAP): { path: string; data: Record<string, unknown> }[] {
  const d = data as Partial<Extract<StoredDoc, { kind: 'batch' }>>;
  if (!path.startsWith('events/') || d.kind !== 'batch' || !Array.isArray(d.events) || docBytes(data) <= cap) return [{ path, data }];
  const base = docBytes({ ...data, events: [] });
  const parts: KernelEvent[][] = [];
  let cur: KernelEvent[] = [];
  let size = base;
  for (const e of d.events) {
    const b = docBytes(e) + (cur.length ? 1 : 0); // the comma before it
    if (cur.length && size + b > cap) {
      parts.push(cur);
      cur = [];
      size = base;
    }
    cur.push(e);
    size += docBytes(e) + (cur.length > 1 ? 1 : 0);
  }
  if (cur.length) parts.push(cur);
  return parts.map((events, i) => ({ path: `${path}_p${i + 1}`, data: { ...data, events } }));
}

export interface CompactionInput {
  /** this workspace's projected shipments */
  shipments: Map<string, ShipmentState>;
  /** the `events` collection as the store gave it (both workspaces) */
  docs: RawDoc[];
  /** the `archive` collection as the store gave it */
  archiveDocs: RawDoc[];
  /** shipments with an open or acknowledged exception: not archived yet */
  open: Set<string>;
  ws: Workspace;
  now: number;
  /** how long after delivery a shipment may be archived */
  afterMs: number;
}

export interface CompactionStep {
  shipmentId: string;
  /** true when the shipment is still in the live views; false for events found after it was archived (case 3) */
  live: boolean;
  archive: { path: string; data: Record<string, unknown> };
  /** documents holding only this shipment's events: removed once the archive is written */
  remove: string[];
  /** documents holding other events too: written again without this shipment's events */
  rewrite: { path: string; data: Record<string, unknown> }[];
}

const docEvents = (data: unknown): KernelEvent[] => {
  const d = data as StoredDoc | undefined;
  return d?.kind === 'batch' && Array.isArray(d.events) ? d.events : d?.kind === 'event' && d.event ? [d.event] : [];
};

/** The steps of one compaction, one shipment at a time. Send back whether each step's archive was written
 * (`gen.next(true)`): later steps are worked out from the documents as that step left them, and a step whose
 * archive was refused changes nothing, so its events stay where they are. */
export function* compactionSteps(inp: CompactionInput): Generator<CompactionStep, void, boolean | undefined> {
  const work = new Map(inp.docs.map((d) => [d.id, d.data] as const)); // the documents as earlier steps leave them
  const archives = new Map(inp.archiveDocs.map((d) => [d.id, d.data as { ref?: string; events?: KernelEvent[] }] as const));
  const mine = (e: KernelEvent | undefined, id: string) => !!e && e.shipmentId === id && inWorkspace(e, inp.ws);
  const docsFor = new Map<string, string[]>();
  for (const [id, data] of work)
    for (const e of docEvents(data))
      if (e?.shipmentId && inWorkspace(e, inp.ws)) {
        const l = docsFor.get(e.shipmentId) ?? [];
        if (!l.includes(id)) l.push(id);
        docsFor.set(e.shipmentId, l);
      }
  const candidates: { id: string; live: boolean; ref?: string; events?: KernelEvent[] }[] = [];
  for (const s of inp.shipments.values()) {
    if (!s.actualDelivery || !s.podUploaded || inp.now - s.actualDelivery < inp.afterMs || inp.open.has(s.id) || !docsFor.has(s.id)) continue;
    candidates.push({ id: s.id, live: true, ref: s.plan.ref, events: s.events });
  }
  // case 3: events in the log for a shipment that is archived and no longer projected
  // (an archive both workspaces share counts only if it holds this workspace's events)
  for (const id of docsFor.keys())
    if (!inp.shipments.has(id) && (archives.get(id)?.events ?? []).some((e) => e && inWorkspace(e, inp.ws))) candidates.push({ id, live: false });

  for (const c of candidates) {
    const ids = docsFor.get(c.id) ?? [];
    const fresh = c.events ?? ids.flatMap((d) => docEvents(work.get(d)).filter((e) => mine(e, c.id)));
    const prior = archives.get(c.id);
    const merged = new Map<string, KernelEvent>();
    for (const e of prior?.events ?? []) if (e?.id) merged.set(eventKey(e), e);
    for (const e of fresh) merged.set(eventKey(e), e);
    const events = [...merged.values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    const archive = { path: `archive/${c.id}`, data: { shipmentId: c.id, ref: c.ref ?? prior?.ref ?? '', archivedAt: inp.now, events } as Record<string, unknown> };
    const remove: string[] = [];
    const rewrite: CompactionStep['rewrite'] = [];
    for (const d of ids) {
      const data = work.get(d);
      if (data === undefined) continue;
      const rest = docEvents(data).filter((e) => !mine(e, c.id));
      if (!rest.length) remove.push(`events/${d}`);
      else if (rest.length < docEvents(data).length) rewrite.push({ path: `events/${d}`, data: { ...(data as Record<string, unknown>), events: rest } }); // only a batch can hold both
    }
    const written = yield { shipmentId: c.id, live: c.live, archive, remove, rewrite };
    if (!written) continue;
    archives.set(c.id, archive.data as { ref?: string; events?: KernelEvent[] });
    for (const p of remove) work.delete(p.slice('events/'.length));
    for (const r of rewrite) work.set(r.path.slice('events/'.length), r.data);
  }
}
