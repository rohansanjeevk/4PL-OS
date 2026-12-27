// A staged item the Intake desk's proposal has posted (#1184). The log says so (AGENT_DONE), and the item is shown as
// posted from there: the desk writes no second record, so the two cannot disagree. Small, as the kernel loads it at once.
import type { KernelEvent } from '../types';
import type { StagingItem } from '../intake';

export function settledStaging(staging: StagingItem[], events: readonly KernelEvent[]): StagingItem[] {
  const item = new Map<string, string>(); // proposal id -> staging id
  const done = new Map<string, { at: number; by: string; ids: string[] }>();
  for (const e of events) {
    if (e.type === 'AGENT_PROPOSED' && e.duty === 'intake.post') {
      for (const p of e.proposals ?? []) if (p.action === 'post' && !e.shadow) item.set(p.id, p.target.id);
    } else if (e.type === 'AGENT_DONE' && e.duty === 'intake.post') {
      const id = item.get(e.proposalId);
      if (id && !done.has(id)) done.set(id, { at: e.recordedAt, by: e.actor, ids: e.effects });
    }
  }
  if (!done.size) return staging;
  return staging.map((s) => {
    const d = s.status === 'pending' ? done.get(s.id) : undefined;
    return d ? { ...s, status: 'posted', postedAt: d.at, postedBy: d.by, postedEventIds: d.ids } : s;
  });
}
