// Writing to a store where the last writer wins (#918, after #906): batches that fit a document, and compaction that
// cannot drop an event someone else wrote meanwhile.
//
// The artifact's shared database replaces a whole document on `set` and refuses one over 256 KB. The kernel's own
// batches stay far below that, but a long shipment's batch or a big import could pass it, and a refused batch is lost
// work. `fitDoc` splits an event batch into parts that fit, at paths derived from the original, so a repeat writes the
// same parts. Compaction folds a finished shipment's event documents into `archive/<shipment id>` (that id is what the
// Supabase rules look for, so it stays) and then removes them. Done from one browser's snapshot, that could lose
// events three ways; `compactionPlan` closes each:
//   1. an existing archive document was replaced, not added to: the new archive keeps every event already there.
//      An archive holding the other workspace's events is left alone (its shipment is skipped), so the two
//      workspaces never share one archive document;
//   2. a document holding several shipments' events (a scale-test chunk, say) was deleted whole, taking the others'
//      events with it: a shipment is archived only when every document it appears in holds nothing but shipments
//      archived in the same run, and a document goes only once all of its shipments' archives are written. No
//      document is ever rewritten (the Supabase rules refuse updates to events, and allow a delete only when every
//      event in it is archived, which is the same rule);
//   3. an event written for the shipment after the snapshot, in a document of its own, stayed in the log without its
//      shipment's earlier events, so no screen showed it and nothing compacted it: the next compaction finds such
//      events for an archived shipment and adds them to its archive (on Supabase, where an archive cannot be
//      updated, the write is refused and the event stays in the log, not lost).
// Still open, and rare: two admins compacting the same shipment at the same moment, one from a snapshot that predates
// an event the other has just archived and removed (the store offers no read-then-write, so the older archive can
// replace the newer); and an archive document over 256 KB is refused, so that shipment stays in the log.
import type { RawDoc } from './store';
import type { KernelEvent, ShipmentState, StoredDoc } from './types';
import { eventKey, inWorkspace, type Workspace } from './work';

// `fitDoc` and its cap live in kernel/docfit.ts (#2123), which the kernel reads on every write;
// they are re-exported here so this module's tests and readers are unchanged.
export { DOC_CAP, docBytes, fitDoc } from './docfit';

export interface CompactionInput {
  /** this workspace's projected shipments */
  shipments: Map<string, ShipmentState>;
  /** the `events` collection as the store gave it (both workspaces) */
  docs: RawDoc[];
  /** the `archive` collection as the store gave it */
  archiveDocs: RawDoc[];
  /** shipments with an open or acknowledged exception: not archived yet */
  open: Set<string>;
  /** When supplied, only shipments on a current client invoice may leave active views. */
  billed?: ReadonlySet<string>;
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
  /** the `events/` documents its events are in */
  docs: string[];
}
export interface CompactionPlan {
  steps: CompactionStep[];
  /** for each document a step names, the shipments whose archives must all be written before it may go */
  shipmentsIn: Map<string, string[]>;
}

const docEvents = (data: unknown): KernelEvent[] => {
  const d = data as StoredDoc | undefined;
  return d?.kind === 'batch' && Array.isArray(d.events) ? d.events : d?.kind === 'event' && d.event ? [d.event] : [];
};

/** What one compaction writes and removes. Run the steps in order; after each archive is written, remove the step's
 * documents that `removable` allows. A refused archive leaves its documents, and any document shared with it, in place. */
export function compactionPlan(inp: CompactionInput): CompactionPlan {
  const archives = new Map(inp.archiveDocs.map((d) => [d.id, d.data as { ref?: string; events?: KernelEvent[] }] as const));
  const other = (e: KernelEvent) => !inWorkspace(e, inp.ws);
  const docsFor = new Map<string, string[]>();
  const holders = new Map<string, { ships: Set<string>; foreign: boolean }>(); // per document: its shipments, and whether it holds anything else
  for (const d of inp.docs) {
    const evs = docEvents(d.data);
    const ships = new Set<string>();
    let foreign = false;
    for (const e of evs) {
      if (!e?.shipmentId || other(e)) foreign = true;
      else ships.add(e.shipmentId);
    }
    if (!ships.size) continue;
    holders.set(d.id, { ships, foreign });
    for (const id of ships) docsFor.set(id, [...(docsFor.get(id) ?? []), d.id]);
  }
  const fresh = new Map<string, { live: boolean; ref?: string; events: KernelEvent[] }>();
  for (const s of inp.shipments.values()) {
    if (!s.actualDelivery || !s.podUploaded || inp.now - s.actualDelivery < inp.afterMs || inp.open.has(s.id) || !docsFor.has(s.id) || (inp.billed && !inp.billed.has(s.id))) continue;
    fresh.set(s.id, { live: true, ref: s.plan.ref, events: s.events });
  }
  // case 3: events in the log for a shipment that is archived in this workspace and no longer projected
  for (const id of docsFor.keys())
    if (!inp.shipments.has(id) && (archives.get(id)?.events ?? []).some((e) => e && !other(e)))
      fresh.set(id, { live: false, events: docsFor.get(id)!.flatMap((d) => docEvents(inp.docs.find((x) => x.id === d)?.data).filter((e) => e?.shipmentId === id && !other(e))) });
  // case 1: an archive document already holding the other workspace's events is not touched
  for (const id of [...fresh.keys()]) if ((archives.get(id)?.events ?? []).some((e) => e && other(e))) fresh.delete(id);
  // case 2: keep only shipments whose every document holds nothing but shipments in this run, until nothing changes
  for (let changed = true; changed; ) {
    changed = false;
    for (const id of [...fresh.keys()]) {
      const blocked = docsFor.get(id)!.some((d) => {
        const h = holders.get(d)!;
        return h.foreign || [...h.ships].some((x) => !fresh.has(x));
      });
      if (blocked) {
        fresh.delete(id);
        changed = true;
      }
    }
  }
  const steps: CompactionStep[] = [];
  const shipmentsIn = new Map<string, string[]>();
  for (const [id, c] of fresh) {
    const prior = archives.get(id);
    const merged = new Map<string, KernelEvent>();
    for (const e of prior?.events ?? []) if (e?.id) merged.set(eventKey(e), e);
    for (const e of c.events) merged.set(eventKey(e), e);
    const events = [...merged.values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    const docs = docsFor.get(id)!.map((d) => `events/${d}`);
    for (const d of docsFor.get(id)!) shipmentsIn.set(`events/${d}`, [...holders.get(d)!.ships]);
    steps.push({ shipmentId: id, live: c.live, archive: { path: `archive/${id}`, data: { shipmentId: id, ref: c.ref ?? prior?.ref ?? '', archivedAt: inp.now, events } }, docs });
  }
  return { steps, shipmentsIn };
}

/** The step's documents that may go now: every shipment in them has had its archive written in this run. */
export const removable = (plan: CompactionPlan, step: CompactionStep, written: Set<string>) =>
  step.docs.filter((d) => (plan.shipmentsIn.get(d) ?? []).every((id) => written.has(id)));
