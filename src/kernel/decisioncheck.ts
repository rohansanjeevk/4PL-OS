// The twin already prices the move with its normal variability. The separate
// question here is whether a prerequisite outside that model still holds.
type Move = { id: string; avoidedInr: number; costInr: number };

export const CHECK_DEFINITION = {
  name: 'Value of checking a recovery move',
  definition: 'A move costs C even if a prerequisite fails. It avoids estimated loss B only if the prerequisite holds (chance p). The better immediate choice is worth max(0, pB − C). A reliable answer before paying is worth p × max(0, B − C) before the cost of checking and waiting. Their difference peaks at p = C/B when B exceeds C. For imperfect replies, weight the best choice after each reply by its probability using the assumed true and false confirmation rates. Multiply the gain from a reply by the chance of hearing back before the stop time. Silence leaves the immediate choice available. Checking costs apply either way. Break-even response probability is overhead divided by the gain from a reply. Sensitivity groups adjacent whole percentages with the same choice, holding other inputs fixed. Each move is assessed alone. These are scenarios, not measured savings.',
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

/** Which moves worth checking are shown, by the lever each move pulls. The three kind queues partition the list. */
export type CheckQueue = 'PRIORITY_CUSTOMS' | 'HOT_BOX' | 'EXPRESS_ROAD' | 'all';
export function filterCheckRows<T extends { move: { kind: string } }>(rows: readonly T[], q: CheckQueue): T[] {
  if (q === 'all') return [...rows];
  return rows.filter((r) => r.move.kind === q);
}

export interface CheckInputs {
  response?: number;
  hit?: number;
  falseAlarm?: number;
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
  const { hit = 100, falseAlarm = 0, response = 100 } = inputs;
  if (![hit, falseAlarm, response].every((x) => Number.isFinite(x) && x >= 0 && x <= 100)) return null;
  const slack = cutoffMinutes - replyMinutes;
  if (slack <= 0) return { status: 'late' as const, slack };
  const p = chance / 100;
  const immediate = p * benefit - cost;
  const now = Math.max(0, immediate);
  // Work in joint probabilities so impossible replies never require division.
  const branch = (whenTrue: number, whenFalse: number) => {
    const success = p * (whenTrue / 100);
    const failure = (1 - p) * (whenFalse / 100);
    const gain = success * (benefit - cost) - failure * cost;
    const choice = success + failure === 0 ? 'impossible' : gain > 0 ? 'commit' : 'skip';
    return { choice, value: Math.max(0, gain) };
  };
  const yes = branch(hit, falseAlarm);
  const no = branch(100 - hit, 100 - falseAlarm);
  const informed = yes.choice === no.choice ? now : yes.value + no.value;
  const answerGain = Math.max(0, informed - now);
  const gross = answerGain * (response / 100);
  const breakEvenResponse = answerGain > 0 ? (overhead / answerGain) * 100 : null;
  const fallback = immediate > 0 ? 'commit' : immediate < 0 ? 'skip' : 'either';
  const net = gross - overhead;
  return { status: 'ready' as const, slack, fallback, breakEvenResponse, yes: yes.choice, no: no.choice, immediate, now, gross, net, afterCheck: now + net,
    worthChecking: Math.round(net * 100) > 0 };
}

/** Sample the same decision rule without rounding the operator's own estimate. */
export function decisionBands(move: Move, inputs: CheckInputs) {
  const bands: { from: number; to: number; choice: string }[] = [];
  if (valueOfCheck(move, inputs)?.status !== 'ready') return bands;
  for (let chance = 0; chance <= 100; chance++) {
    const r = valueOfCheck(move, { ...inputs, chance });
    if (r?.status !== 'ready') return [];
    const choice = r.worthChecking ? 'Check first' : r.fallback === 'either' ? 'Skip or commit' :
      r.fallback === 'commit' ? 'Commit now' : 'Skip';
    const last = bands[bands.length - 1];
    if (last?.choice === choice) last.to = chance;
    else bands.push({ from: chance, to: chance, choice });
  }
  return bands;
}
