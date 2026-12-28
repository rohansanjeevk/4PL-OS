// File-wide date order: a carrier’s column can settle a date; otherwise a person chooses.
import { candidateWhen, type Candidate } from './intake';
import { LOC } from './ref';
import { dateStyle, isAmbiguous, type DateStyle } from './sheetclean';

export function fileCandidates(candidates: Candidate[], chosen?: DateStyle): Candidate[] {
  const column = dateStyle(candidates.map((c) => ({ row: c.row, v: c.rawAt ?? '' })));
  const order = chosen ?? (column.state === 'known' ? column.style : undefined);
  return candidates.map((candidate) => {
    const c: Candidate = { ...candidate, errors: [...candidate.errors], warnings: [...candidate.warnings], fileDateOrder: order ?? 'ask' };
    if (c.rawAt && isAmbiguous(c.rawAt) && !order) {
      c.at = undefined;
      c.errors.push(`Date "${c.rawAt}" could be day first or month first. Choose the date order.`);
    } else if (!c.rawLocation || c.location) {
      c.at = candidateWhen(c, c.location ? LOC[c.location].tz : 'Asia/Kolkata');
    }
    return c;
  });
}
