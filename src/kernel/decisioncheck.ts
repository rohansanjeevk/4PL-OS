// The twin already prices the move with its normal variability. The separate
// question here is whether a prerequisite outside that model still holds.
type Move = { id: string; avoidedInr: number; costInr: number };

export const CHECK_DEFINITION = {
  name: 'Value of checking a recovery move',
  definition: 'A move costs C even if a prerequisite fails. It avoids estimated loss B only if the prerequisite holds (chance p). The better immediate choice is worth max(0, pB − C). A reliable answer before paying is worth p × max(0, B − C) before the cost of checking and waiting. Their difference peaks at p = C/B when B exceeds C. Each move is assessed alone. These are scenarios, not measured savings.',
};

/** Rank by the largest possible value of a perfect answer, without guessing p. */
export function rankChecks<T extends Move>(moves: readonly T[]) {
  return moves.flatMap((move) => {
    const { costInr: cost, avoidedInr: benefit } = move;
    if (!Number.isFinite(cost) || !Number.isFinite(benefit) || cost <= 0 || benefit <= cost) return [];
    const threshold = cost / benefit;
    return [{ move, threshold, ceiling: cost * (1 - threshold) }];
  }).sort((a, b) => b.ceiling - a.ceiling || a.move.id.localeCompare(b.move.id));
}

export interface CheckInputs {
  chance: number; // percent, supplied by the operator
  overhead: number; // cost of checking plus expected loss from waiting, INR
  replyMinutes: number;
  cutoffMinutes: number;
}

export function valueOfCheck(move: Move, inputs: CheckInputs) {
  const { chance, overhead, replyMinutes, cutoffMinutes } = inputs;
  const { costInr: cost, avoidedInr: benefit } = move;
  if (![chance, overhead, replyMinutes, cutoffMinutes, cost, benefit].every(Number.isFinite)
    || chance < 0 || chance > 100 || overhead < 0 || replyMinutes < 0 || cutoffMinutes < 0
    || cost <= 0 || benefit <= cost) return null;
  const slack = cutoffMinutes - replyMinutes;
  if (slack <= 0) return { status: 'late' as const, slack };
  const p = chance / 100;
  const immediate = p * benefit - cost;
  const now = Math.max(0, immediate);
  const informed = p * (benefit - cost);
  const gross = Math.max(0, informed - now);
  const net = gross - overhead;
  return { status: 'ready' as const, slack, immediate, now, gross, net, afterCheck: informed - overhead,
    worthChecking: Math.round(net * 100) > 0 };
}
