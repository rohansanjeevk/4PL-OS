// Offline grader for the Carrier desk's advice. It checks the shortlist and figures, not the truth of prose.
import { readAdvice, type BookingProposal } from './bookingagent';

export function gradeBookingAdvice(reply: unknown, proposal: BookingProposal): string[] {
  const problems: string[] = [];
  if (!reply || typeof reply !== 'object' || Array.isArray(reply)) return ['reply must be an object'];
  const r = reply as { pick?: unknown; why?: unknown };
  if (!Array.isArray(r.pick) || r.pick.some(x => typeof x !== 'string')) return ['pick must be an array of option IDs'];
  const valid = new Map(proposal.legs.flatMap(leg => leg.options.map((_, i) => [`L${leg.legSeq}${'abc'[i] ?? i}`, leg.legSeq] as const)));
  const selected = r.pick.map(id => valid.get(id));
  if (selected.some(x => x === undefined)) problems.push('unknown option');
  if (selected.length !== proposal.legs.length || new Set(selected).size !== proposal.legs.length || proposal.legs.some(l => !selected.includes(l.legSeq))) problems.push('choose one option per leg');
  if (typeof r.why !== 'string' || !r.why.trim()) problems.push('explanation missing');
  else {
    const original = r.why.replace(/\s+/g, ' ').trim();
    if (original.split(/\s+/).length > 60 || original.length > 500) problems.push('explanation too long');
    if (readAdvice(reply, proposal).why !== original) problems.push('unsupported figure');
  }
  return problems;
}
