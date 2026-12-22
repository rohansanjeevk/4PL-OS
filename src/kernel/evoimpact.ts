// What a self-written version would change, worked out before a person approves it (#840). Pure: the outputs of the
// live version and of the candidate go in, both already run in the sandbox, and nothing is written.
// Two questions: what moves on the freight in flight now, and which groups of past deliveries gain or lose. This
// informs the approver; the gate (evolve.ts) decides on its own and is not touched.
import type { EtaItem, RuleItem } from './evolve';
import type { Features } from './features';
import { rng } from './ids';

/** a move smaller than this is not worth a person's time */
export const MOVE_H = 6;
/** fewer deliveries than this in a group, and nothing is said about it */
export const GROUP_MIN = 30;

// ---------- freight in flight now ----------
export interface EtaMove {
  sid: string;
  ref: string;
  nowH: number; // predicted delay with the live version, hours
  thenH: number; // with the candidate
  moveH: number;
  crosses: 'late' | 'on time' | null; // the candidate changes which side of the late line it is on
}
export interface EtaImpact {
  n: number;
  moved: EtaMove[]; // by MOVE_H or more, biggest first
  turnLate: number;
  turnOnTime: number;
}
export function etaImpact(ships: { id: string; f: Features }[], live: (number | null)[], cand: (number | null)[]): EtaImpact {
  const out: EtaImpact = { n: 0, moved: [], turnLate: 0, turnOnTime: 0 };
  ships.forEach((s, i) => {
    const a = live[i],
      b = cand[i];
    if (a == null || b == null) return;
    out.n++;
    const was = a > s.f.lateThresholdH,
      will = b > s.f.lateThresholdH;
    if (!was && will) out.turnLate++;
    if (was && !will) out.turnOnTime++;
    if (Math.abs(b - a) >= MOVE_H) out.moved.push({ sid: s.id, ref: s.f.ref, nowH: a, thenH: b, moveH: b - a, crosses: was === will ? null : will ? 'late' : 'on time' });
  });
  out.moved.sort((x, y) => Math.abs(y.moveH) - Math.abs(x.moveH));
  return out;
}

export interface WarnImpact {
  n: number;
  both: number;
  added: { sid: string; ref: string; title: string }[];
  dropped: { sid: string; ref: string; title: string }[];
}
export function warnImpact(ships: { id: string; f: Features }[], live: (string | null)[], cand: (string | null)[]): WarnImpact {
  const out: WarnImpact = { n: ships.length, both: 0, added: [], dropped: [] };
  ships.forEach((s, i) => {
    const a = live[i],
      b = cand[i];
    if (a != null && b != null) out.both++;
    else if (b != null) out.added.push({ sid: s.id, ref: s.f.ref, title: b });
    else if (a != null) out.dropped.push({ sid: s.id, ref: s.f.ref, title: a });
  });
  return out;
}

// ---------- groups of past deliveries ----------
export type GroupBy = 'mode' | 'lane' | 'client tier';
export interface Group {
  by: GroupBy;
  key: string;
  n: number;
  live: number; // mean error in hours, or share judged right
  cand: number;
  gain: number; // above zero, the candidate is better
  lo?: number; // 99% range of the gain
  hi?: number;
  verdict: 'gains' | 'loses' | 'unclear' | 'few';
}
/** Mean paired gain with a 99% bootstrap range, seeded. 99% and not 95%, because many groups are looked at together. */
export function pairedGain(d: number[], resamples = 1000): { mean: number; lo: number; hi: number } {
  const n = d.length;
  const mean = d.reduce((a, b) => a + b, 0) / Math.max(1, n);
  const r = rng(n * 7919 + 17);
  const means = Array.from({ length: resamples }, () => {
    let s = 0;
    for (let i = 0; i < n; i++) s += d[Math.floor(r() * n)];
    return s / n;
  }).sort((a, b) => a - b);
  return { mean, lo: means[Math.floor(resamples * 0.005)], hi: means[Math.ceil(resamples * 0.995) - 1] };
}
function groups(rows: { f: Features; live: number; cand: number }[], lowerIsBetter: boolean): Group[] {
  const by = new Map<string, { by: GroupBy; key: string; rows: typeof rows }>();
  for (const r of rows)
    for (const [g, key] of [['mode', r.f.mode], ['lane', r.f.lane], ['client tier', r.f.clientTier]] as [GroupBy, string][]) {
      const id = `${g}|${key}`;
      if (!by.has(id)) by.set(id, { by: g, key, rows: [] });
      by.get(id)!.rows.push(r);
    }
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const order = { loses: 0, gains: 1, unclear: 2, few: 3 };
  return [...by.values()]
    .map(({ by: g, key, rows: rs }): Group => {
      const base = { by: g, key, n: rs.length, live: avg(rs.map((r) => r.live)), cand: avg(rs.map((r) => r.cand)) };
      const gain = lowerIsBetter ? base.live - base.cand : base.cand - base.live;
      if (rs.length < GROUP_MIN) return { ...base, gain, verdict: 'few' };
      const { lo, hi } = pairedGain(rs.map((r) => (lowerIsBetter ? r.live - r.cand : r.cand - r.live)));
      return { ...base, gain, lo, hi, verdict: lo > 0 ? 'gains' : hi < 0 ? 'loses' : 'unclear' };
    })
    .sort((a, b) => order[a.verdict] - order[b.verdict] || b.n - a.n);
}
/** Arrival predictor: mean error in hours per group, on the same deliveries for both versions. */
export const etaGroups = (items: EtaItem[], liveErr: number[], candErr: number[]) => groups(items.map((it, i) => ({ f: it.f, live: liveErr[i], cand: candErr[i] })), true);
/** Warning rule: share judged right per group: late and warned, or on time and not warned. */
export const warnGroups = (items: RuleItem[], live: (number | null)[], cand: (number | null)[]) =>
  groups(items.map((it, i) => ({ f: it.snaps[0].f, live: (live[i] != null) === it.late ? 1 : 0, cand: (cand[i] != null) === it.late ? 1 : 0 })), false);
