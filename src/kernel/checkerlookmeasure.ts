// Measuring Claude's look (#1448) without live calls: stand-in replies are scored exactly as a live round would be —
// rules alone, look alone, both together, false alarms on in-order cases, each with a 95% Wilson range. The reply is
// read through readLook, so an unreadable or unshown reply counts the same way it would in the app. Nothing here calls
// a model; a live round supplies real replies, cost and time from the owner/key session.
import { readLook } from './checker';

export interface LookCase { kind: string; planted: boolean; rulesCaught: boolean; reply: unknown; facts: string; costUsd?: number; ms?: number }
export interface Rate { caught: number; of: number; pct: number; lo: number; hi: number }
export interface LookScore {
  kinds: { kind: string; planted: number; rules: Rate; look: Rate; both: Rate }[];
  planted: { rules: Rate; look: Rate; both: Rate };
  inOrder: { kind: string; cases: number; rules: Rate; look: Rate; both: Rate }[];
  falseAlarms: { rules: Rate; look: Rate; both: Rate };
  /** What the look adds over the rules alone: planted caught only by the look, and in-order cases alarmed only
   *  by the look. This is the gain a live round has to justify against its cost and false alarms. */
  addedByLook: { planted: Rate; falseAlarms: Rate };
  unreadable: number;
  cost: { totalUsd: number; perCaseUsd: number; timed: number; meanMs: number; slowestMs: number };
}
const rate = (caught: number, of: number): Rate => {
  if (!of) return { caught, of, pct: 0, lo: 0, hi: 0 };
  const p = caught / of, z = 1.96, d = 1 + (z * z) / of;
  const mid = (p + (z * z) / (2 * of)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / of + (z * z) / (4 * of * of))) / d;
  const pc = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1000) / 10;
  return { caught, of, pct: pc(p), lo: pc(mid - half), hi: pc(mid + half) };
};
export function scoreLookReplies(cases: readonly LookCase[]): LookScore {
  const scored = cases.map((c) => {
    const faults = readLook(c.reply, c.facts);
    return { ...c, lookCaught: (faults?.length ?? 0) > 0, unreadable: faults === null };
  });
  const tally = (rows: typeof scored) => ({
    rules: rate(rows.filter((r) => r.rulesCaught).length, rows.length),
    look: rate(rows.filter((r) => r.lookCaught).length, rows.length),
    both: rate(rows.filter((r) => r.rulesCaught || r.lookCaught).length, rows.length),
  });
  const planted = scored.filter((c) => c.planted);
  const kinds = [...new Set(planted.map((c) => c.kind))].sort().map((kind) => {
    const rows = planted.filter((c) => c.kind === kind);
    return { kind, planted: rows.length, ...tally(rows) };
  });
  const priced = scored.filter((c) => typeof c.costUsd === 'number' && Number.isFinite(c.costUsd) && c.costUsd >= 0);
  const timed = scored.filter((c) => typeof c.ms === 'number' && Number.isFinite(c.ms) && c.ms >= 0);
  const totalUsd = priced.reduce((a, c) => a + (c.costUsd ?? 0), 0);
  const cost = {
    totalUsd: Math.round(totalUsd * 1e6) / 1e6,
    perCaseUsd: priced.length ? Math.round((totalUsd / priced.length) * 1e6) / 1e6 : 0,
    timed: timed.length,
    meanMs: timed.length ? Math.round(timed.reduce((a, c) => a + (c.ms ?? 0), 0) / timed.length) : 0,
    slowestMs: timed.length ? Math.max(...timed.map((c) => c.ms ?? 0)) : 0,
  };
  const fine = scored.filter((c) => !c.planted);
  const inOrder = [...new Set(fine.map((c) => c.kind))].sort().map((kind) => {
    const rows = fine.filter((c) => c.kind === kind);
    return { kind, cases: rows.length, ...tally(rows) };
  });
  const added = (rows: typeof scored) => rate(rows.filter((r) => r.lookCaught && !r.rulesCaught).length, rows.length);
  return { kinds, planted: tally(planted), inOrder, falseAlarms: tally(fine), addedByLook: { planted: added(planted), falseAlarms: added(fine) }, unreadable: scored.filter((c) => c.unreadable).length, cost };
}

/** The round as a table to post or file. The source must be declared: a stand-in score read as a live one would be a
 *  wrong number with a confident face, so the report says which it is in its first line, on every score line (an
 *  excerpt must not lose the label), and never defaults. */
export function lookScoreReport(score: LookScore, source: 'stand-in' | 'live'): string {
  const tag = source === 'live' ? '(live)' : '(stand-in)';
  const r = (x: Rate) => (x.of ? `${x.caught}/${x.of} (${x.pct}%, 95% ${x.lo}–${x.hi})` : 'none');
  const row = (name: string, t: { rules: Rate; look: Rate; both: Rate }) => `| ${name} ${tag} | ${r(t.rules)} | ${r(t.look)} | ${r(t.both)} |`;
  const cost = score.cost.timed || score.cost.totalUsd
    ? `Cost ${tag} $${score.cost.totalUsd} in all, $${score.cost.perCaseUsd} a case; time mean ${score.cost.meanMs} ms, slowest ${score.cost.slowestMs} ms over ${score.cost.timed} timed replies.`
    : `Cost and time ${tag} were not supplied, so none is shown.`;
  return [
    source === 'live' ? 'Claude look, live replies.' : 'Claude look, stand-in replies only: this measures the scoring, not Claude.',
    '',
    `| Planted kind ${tag} | Rules alone | Look alone | Both |`,
    '|---|---|---|---|',
    ...score.kinds.map((k) => row(k.kind, k)),
    row('**All planted**', score.planted),
    '',
    `| In-order kind ${tag} | Rules alone | Look alone | Both |`,
    '|---|---|---|---|',
    ...score.inOrder.map((k) => row(k.kind, k)),
    row('**All in-order**', score.falseAlarms),
    '',
    `False alarms on in-order cases ${tag}: rules ${r(score.falseAlarms.rules)}, look ${r(score.falseAlarms.look)}, both ${r(score.falseAlarms.both)}.`,
    `What the look adds over the rules ${tag}: ${r(score.addedByLook.planted)} planted caught only by the look; ${r(score.addedByLook.falseAlarms)} in-order alarmed only by the look.`,
    `Unreadable replies ${tag}: ${score.unreadable}.`,
    cost,
  ].join('\n');
}
