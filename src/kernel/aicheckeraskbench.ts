// Code graders for synthetic offline Checker and Ask cases; they do not assess all factual claims in free prose.
import { isCheck, readLook } from './checker';
import { checkAnswer, type Match } from './ask';

export function gradeCheckerReply(reply: unknown, facts: string): string[] {
  const r = reply as { faults?: unknown } | null;
  if (!Array.isArray(r?.faults) || !r.faults.length) return ['missing fault'];
  const faults = r.faults as { check?: unknown; why?: unknown; quote?: unknown }[];
  const parsed = readLook(reply, facts);
  if (!parsed || faults.some(f => !isCheck(f?.check)) || parsed.length !== faults.length) return ['invalid fault'];
  if (parsed.some(f => f.why === 'Claude raised a doubt that it could not show in the record. A person should look.')) return ['unsupported evidence'];
  return [];
}
export function gradeAskReply(reply: unknown, matches: Match[]): string[] {
  const r = reply as { answer?: unknown; cites?: unknown } | null;
  if (typeof r?.answer !== 'string' || !r.answer.trim() || !Array.isArray(r.cites) || !r.cites.length) return ['missing answer or citations'];
  const checked = checkAnswer(reply, matches);
  return checked.struck.length || !checked.cites.length ? ['unknown reference'] : [];
}
