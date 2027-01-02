// Splitting a write into documents that fit the store (#918, #2123): the kernel reads `fitDoc` on
// every write, so it lives here, apart from the compaction plan in kernel/compaction.ts, which only
// an admin compacting reads and which loads on demand instead of with the first screen.
import type { KernelEvent, StoredDoc } from './types';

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

