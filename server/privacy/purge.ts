// The scheduled purge of personal data (#392), run by the worker for each team. It reads the team's stored
// documents (events and archive, both workspaces), finds personal fields older than the team's retention periods
// (kernel/privacy.ts), and:
//   1. for each shipment whose latest seal was made before purging was possible (chain version 1), checks that
//      history and, when it is intact, seals it again at version 2, so the seal still holds after the purge;
//   2. deletes the photo and signature files that are due from the private "pod" bucket;
//   3. rewrites each document holding a due field with the field replaced by its commitment (a file's field only
//      once its file is gone), so the chain links are unchanged;
//   4. records PERSONAL_DATA_PURGED: the kinds and how many, never the data.
// A run that finds nothing due writes nothing. A history that was already broken stays broken: it is purged all the
// same (the data still has to go) but never sealed over.
import { chainOrder, isSeal, makeSeal, verify, type ChainEvent, type Seal } from '../../src/kernel/chain';
import { evtId } from '../../src/kernel/ids';
import { eventKey } from '../../src/kernel/work';
import { KINDS, MAX_EVENTS_PER_RUN, fieldsDue, projectRetention, redact, type Kind } from '../../src/kernel/privacy';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, StoredDoc } from '../../src/kernel/types';

export interface PurgeStore {
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
  /** replace the data of existing documents */
  updateDocs(teamId: string, collection: 'events' | 'archive', docs: RawDoc[]): Promise<void>;
  /** delete files from the private "pod" bucket; a file already gone counts as deleted */
  removeFiles?(paths: string[]): Promise<void>;
}
export interface PurgeResult {
  events: number;
  files: number;
  resealed: number;
  broken: number;
  counts: Partial<Record<Kind, number>>;
}

const FILE_FIELDS = new Set(['photo', 'signature']);
const eventsOf = (d: RawDoc): KernelEvent[] => {
  const doc = d.data as unknown as StoredDoc;
  return doc?.kind === 'event' && doc.event ? [doc.event] : Array.isArray((doc as { events?: unknown }).events) ? ((doc as { events: KernelEvent[] }).events ?? []) : [];
};

export async function purgePass(store: PurgeStore, teamId: string, collections: { events: RawDoc[]; archive: RawDoc[] }, now: number): Promise<PurgeResult> {
  const res: PurgeResult = { events: 0, files: 0, resealed: 0, broken: 0, counts: {} };
  // an archived event can still sit in an event document too: one copy of each for the history, every copy rewritten
  const all = [...new Map([...collections.events, ...collections.archive].flatMap(eventsOf).map((e) => [eventKey(e), e])).values()];
  // the team's own periods are set in the live workspace; practice settings in the sandbox never shorten them
  const retention = projectRetention(all.filter((e) => e.type === 'RETENTION_SET' && e.ws === 'live').sort((a, b) => a.recordedAt - b.recordedAt));

  // what is due, document by document
  type Due = { e: KernelEvent; fields: { field: string; kind: Kind }[] };
  const plan: { coll: 'events' | 'archive'; doc: RawDoc; due: Due[] }[] = [];
  let n = 0;
  for (const coll of ['events', 'archive'] as const)
    for (const doc of collections[coll]) {
      if (n >= MAX_EVENTS_PER_RUN) break;
      const due = eventsOf(doc)
        .map((e) => ({ e, fields: fieldsDue(e, retention, now) }))
        .filter((d) => d.fields.length);
      if (!due.length) continue;
      n += due.length;
      plan.push({ coll, doc, due });
    }
  if (!plan.length) return res;

  // 1. seal again at version 2 where the latest seal is older, so it still holds once the fields are replaced
  const byShip = new Map<string, KernelEvent[]>();
  for (const e of all) {
    let a = byShip.get(e.shipmentId);
    if (!a) byShip.set(e.shipmentId, (a = []));
    a.push(e);
  }
  const ships = new Set(plan.flatMap((p) => p.due.map((d) => d.e.shipmentId)));
  const seals: KernelEvent[] = [];
  for (const sid of ships) {
    const evs = byShip.get(sid) ?? [];
    const latest = evs.filter(isSeal).map((e) => (e as unknown as ChainEvent).seal).filter((s): s is Seal => s?.shipmentId === sid).sort((a, b) => a.at - b.at || a.count - b.count).pop();
    if (!latest || (latest.v ?? 1) >= 2) continue;
    if ((await verify(sid, evs)).status === 'broken') {
      res.broken++;
      continue;
    }
    const seal = await makeSeal(sid, evs, latest, now);
    if (!seal) continue;
    const ws = chainOrder(evs).find((e) => e.ws === 'live') ? 'live' : undefined;
    seals.push({ id: evtId('purge-seal', sid, seal.head), aggregateId: `chain:${sid}`, shipmentId: sid, type: 'CHAIN_SEALED', seal, occurredAt: now, recordedAt: now, source: 'system', actor: 'system', ...(ws ? { ws } : {}) } as KernelEvent);
  }
  if (seals.length) {
    await store.insertEvents(teamId, seals);
    res.resealed = seals.length;
  }

  // 2. the files first: a file's field is replaced only once the file is gone
  const paths = [...new Set(plan.flatMap((p) => p.due.flatMap((d) => d.fields.filter((f) => FILE_FIELDS.has(f.field)).map((f) => (d.e as unknown as Record<string, { path?: string }>)[f.field]?.path).filter((x): x is string => !!x))))];
  let filesGone = false;
  if (paths.length && store.removeFiles) {
    await store.removeFiles(paths);
    filesGone = true;
    res.files = paths.length;
  }

  // 3. replace the fields, one document at a time
  const changed: Record<'events' | 'archive', RawDoc[]> = { events: [], archive: [] };
  const counted = new Set<string>();
  for (const p of plan) {
    const byId = new Map<string, KernelEvent>();
    for (const d of p.due) {
      const fields = d.fields.filter((f) => filesGone || !FILE_FIELDS.has(f.field));
      if (!fields.length) continue;
      byId.set(d.e.id, await redact(d.e, fields.map((f) => f.field)));
      if (counted.has(eventKey(d.e))) continue;
      counted.add(eventKey(d.e));
      res.events++;
      for (const f of fields) res.counts[f.kind] = (res.counts[f.kind] ?? 0) + 1;
    }
    if (!byId.size) continue;
    const data = p.doc.data as unknown as StoredDoc;
    const next =
      data.kind === 'event'
        ? { ...data, event: byId.get(data.event.id) ?? data.event }
        : { ...(data as object), events: ((data as { events: KernelEvent[] }).events ?? []).map((e) => byId.get(e.id) ?? e) };
    changed[p.coll].push({ id: p.doc.id, data: next as unknown as Record<string, unknown> });
  }
  for (const coll of ['events', 'archive'] as const) if (changed[coll].length) await store.updateDocs(teamId, coll, changed[coll]);

  // 4. what was removed, never the data
  if (res.events)
    await store.insertEvents(teamId, [
      {
        id: evtId('purged', teamId, now),
        aggregateId: '_privacy',
        shipmentId: '_privacy',
        type: 'PERSONAL_DATA_PURGED',
        counts: res.counts,
        events: res.events,
        files: res.files,
        olderThan: Object.fromEntries(KINDS.map((k) => [k, retention.days[k]])),
        occurredAt: now,
        recordedAt: now,
        source: 'system',
        actor: 'system',
        ws: 'live',
      } as unknown as KernelEvent,
    ]);
  return res;
}
