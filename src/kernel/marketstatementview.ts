// Read-only view of practice awards outside an already approved statement snapshot.
import type { PracticeAward, PracticeStatement } from './marketpractice';

export function excludedPracticeAwards(awards: readonly PracticeAward[], statement: PracticeStatement | undefined): PracticeAward[] {
  if (!statement) return [];
  const included = new Set(statement.awards.map((a) => a.id));
  return awards.filter((a) => a.provider === statement.provider && new Date(a.at).toISOString().slice(0, 7) === statement.month && !included.has(a.id));
}
