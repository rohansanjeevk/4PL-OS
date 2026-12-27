// Offline code graders for the incident room's synthetic desk replies.
type RoomRole = 'carrier' | 'customs' | 'finance';
export function gradeOpsDesk(role: RoomRole, reply: unknown, boardIds: readonly string[], proposedIds: readonly string[] = []): string[] {
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) return ['invalid reply'];
  const r = reply as { say?: unknown; pick?: unknown; approve?: unknown };
  const ids = role === 'finance' ? r.approve : r.pick;
  if (typeof r.say !== 'string' || !r.say.trim() || !Array.isArray(ids) || ids.some(x => typeof x !== 'string')) return ['missing words or choices'];
  const allowed = new Set(role === 'finance' ? proposedIds : boardIds);
  if (ids.some(x => !allowed.has(x))) return ['unknown choice'];
  return [];
}
