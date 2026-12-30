// The team’s document reader choice (#1368), kept light so securitypack.ts and the settings screen do not
// drag the document reader itself into startup. The seam is kernel/readers.ts.
import type { FamilyId } from './eventfamily';
import type { KernelEvent } from './types';

export type ReaderId = 'private' | 'claude';
export const READER_LABEL: Record<ReaderId, string> = { private: 'Private', claude: 'With Claude' };

export type DocReaderEvent = { type: 'DOC_READER_SET'; reader: ReaderId };
export const DOC_READER_EVENT_FAMILY: Record<DocReaderEvent['type'], FamilyId> = { DOC_READER_SET: 'people' };

export function docReaderErrors(e: Partial<DocReaderEvent>): string[] {
  return e.reader === 'private' || e.reader === 'claude' ? [] : ['Choose Private or With Claude.'];
}

/** The team’s choice; Private unless an admin has chosen With Claude. Latest valid setting wins. */
export function projectReaderChoice(events: readonly KernelEvent[]): ReaderId {
  let choice: ReaderId = 'private';
  // only DOC_READER_SET is read below; filtering first keeps its order
  // (same-millisecond ties keep log order) and avoids sorting the whole log (#1472)
  for (const e of events.filter((x) => x.type === 'DOC_READER_SET').sort((a, b) => a.recordedAt - b.recordedAt))
    if (!docReaderErrors(e).length) choice = e.reader;
  return choice;
}
