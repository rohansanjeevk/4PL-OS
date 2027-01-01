// A staged item the Intake desk's proposal has posted (#1184). The log says so (AGENT_DONE), and the item is shown as
// posted from there: the desk writes no second record, so the two cannot disagree. Small, as the kernel loads it at once.
import type { KernelEvent } from '../types';
import type { StagingItem } from '../intake';

type Read = { count: number; tail: KernelEvent | undefined; item: Map<string, string>; done: Map<string, { at: number; by: string; ids: string[] }> };
// What a log array has been read for, and how far (#1543): the practice year appends to one array, and reading all of it
// again at every step grew with the square of the year. A log that only grew since, with the same event where the last
// read stopped, is read from there; anything else is read in full.
const reads = new WeakMap<readonly KernelEvent[], Read>();
function readLog(events: readonly KernelEvent[]): Read {
  let r = reads.get(events);
  if (!r || events.length < r.count || events[r.count - 1] !== r.tail) r = { count: 0, tail: undefined, item: new Map(), done: new Map() };
  const { item, done } = r;
  for (let i = r.count; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'AGENT_PROPOSED' && e.duty === 'intake.post') {
      for (const p of e.proposals ?? []) if (p.action === 'post' && !e.shadow) item.set(p.id, p.target.id);
    } else if (e.type === 'AGENT_DONE' && e.duty === 'intake.post') {
      const id = item.get(e.proposalId);
      if (id && !done.has(id)) done.set(id, { at: e.recordedAt, by: e.actor, ids: e.effects });
    }
  }
  r.count = events.length;
  r.tail = events[events.length - 1];
  reads.set(events, r);
  return r;
}

export function settledStaging(staging: StagingItem[], events: readonly KernelEvent[]): StagingItem[] {
  const { done } = readLog(events);
  if (!done.size) return staging;
  return staging.map((s) => {
    const d = s.status === 'pending' ? done.get(s.id) : undefined;
    if (!d) return s;
    // the same posted item for the same item and record: the agents' gate knows staging by its objects, and a new copy
    // at every step made it ask the Intake, lead and customs desks for everything again (#1543, #2128)
    const held = posted.get(s);
    if (held && held.d === d) return held.out;
    const out: StagingItem = { ...s, status: 'posted', postedAt: d.at, postedBy: d.by, postedEventIds: d.ids };
    posted.set(s, { d, out });
    return out;
  });
}
const posted = new WeakMap<StagingItem, { d: object; out: StagingItem }>();
