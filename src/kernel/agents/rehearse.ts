// Rehearsals (#1188): the Twin analyst's everyday work. Before a proposal that changes a move, a booking or a plan, its plan
// is run in the network twin (twin.ts) beside doing nothing. There is no second simulator here: this file only says what to
// run, reads the noise and gives a verdict in words.
//
//   trial       plain data a desk returns: the shipments as its plan would have them, how they stand if nothing is done, and
//               when each counts as late. docs/AGENTS.md, "Try it in the twin first", says how a desk attaches one
//   noise       BATCHES runs of the pair, each on a history redrawn from the log, so the range covers luck and thin history.
//               It cannot cover a change in conditions the log has not seen
//   verdict     better only when the whole range is. Anything else says so and may not be done alone (`rehearsalWaits`)
//   no number   a plan the twin cannot try, such as posting a document, gets a sentence instead (`notTried`)
import type { ShipmentState } from '../types';
import type { LeverKind } from '../mitigate';
import type { Incident } from '../radar';
import { runTwin, type StepModel } from '../twin';
import { shipSla } from '../sla';
import { H, hash, rng } from '../ids';

export interface Trial {
  /** a fingerprint of the plan, without anything that moves by itself */
  key: string;
  /** the shipments as they would run if the plan went ahead */
  ships: ShipmentState[];
  /** moves the plan pays for, by shipment id. With these, `instead` is 'same' */
  levers?: Record<string, { kind: LeverKind; legSeq: number }[]>;
  /** if nothing is done: 'same' is these shipments without the levers; 'stays' is that they do not move at all */
  instead: ShipmentState[] | 'same' | 'stays';
  /** by shipment id, when it counts as late. `dueOf` gives the client's own allowance; a worker does not hold those */
  due: Record<string, number>;
  /** what doing nothing means here, as a sentence */
  nothing: string;
  /** another plan to set beside this one, such as the next carrier on a shortlist. Shown; it decides nothing */
  other?: { label: string; ships: ShipmentState[] };
}
export const dueOf = (s: ShipmentState) => s.plannedEta + shipSla(s).etaDriftH * H;

/** The mean, and where 9 in 10 of the batches fell. */
export interface Band {
  mid: number;
  lo: number;
  hi: number;
}
export type Verdict = 'better' | 'unclear' | 'worse' | 'cannot';
export interface Rehearsal {
  verdict: Verdict;
  /** the result in words, with its range */
  why: string;
  key: string;
  /** when it was run */
  at: number;
  runs: number;
  nothing?: string;
  /** chance of arriving in time with the plan, and without it (null when nothing would move) */
  onTime?: Band;
  without?: Band | null;
  /** change in the average hours late a shipment, plan less nothing: below zero is better */
  hoursLate?: Band;
  /** on-time chance of the plan less the other one's */
  other?: { label: string; change: Band };
}
export const BATCHES = 40;
export const RUNS = 100;
/** Fewer past steps of a kind than this and the twin has nothing to draw from. */
export const MIN_SEEN = 8;
/** A gain smaller than this, in hours a shipment, is not worth calling one. */
export const WORTH_H = 1;
/** A rehearsal older than this is run again before anything is done alone. */
export const FRESH_MS = 3600_000;

const band = (xs: number[]): Band => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.round(p * (s.length - 1))];
  return { mid: xs.reduce((a, x) => a + x, 0) / xs.length, lo: q(0.05), hi: q(0.95) };
};
/** The learned history drawn again with replacement, list by list as it is read, so thin history gives a wide range. */
function redraw(M: StepModel, seed: number): StepModel {
  const again = (m: Map<string, Float32Array>) => {
    const got = new Map<string, Float32Array>();
    const get = (k: string) => {
      const a = m.get(k);
      if (!a || got.has(k)) return got.get(k);
      const r = rng(parseInt(hash(`${seed}|${k}`).slice(0, 8), 36) >>> 0);
      const b = a.map(() => a[Math.floor(r() * a.length)]);
      got.set(k, b);
      return b;
    };
    return { get } as Map<string, Float32Array>;
  };
  return { ...M, added: again(M.added), miss: again(M.miss) };
}
/** A step still to come that the log has too little of: the twin would read it as certain. */
function unseen(M: StepModel, s: ShipmentState): string | null {
  for (const [li, l] of s.legs.entries())
    for (const [mi, m] of l.milestones.entries()) {
      if (m.act != null || m.est != null) continue;
      const k = `${l.mode}|${m.code}`;
      if ((M.added.get(li > 0 && mi === 0 ? `${k}|handover` : k)?.length ?? 0) < MIN_SEEN) return l.mode;
    }
  return null;
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
/** A share of the runs in words: never a flat 100% or 0%, which would read as a promise. */
const share = (b: Band) => (b.lo > 0.995 ? 'more than 99% of runs' : b.hi < 0.005 ? 'fewer than 1% of runs' : `${pct(b.mid)} of runs (range ${pct(b.lo)} to ${pct(b.hi)})`);
const hrs = (v: number) => `${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))} h`;
const change = (b: Band) => (b.lo <= 0 && b.hi >= 0 ? `between ${hrs(b.lo)} less and ${hrs(b.hi)} more` : `${hrs(b.mid)} ${b.mid < 0 ? 'less' : 'more'} (range ${hrs(b.mid < 0 ? b.hi : b.lo)} to ${hrs(b.mid < 0 ? b.lo : b.hi)})`);

export const cannot = (why: string, key = '', at = 0): Rehearsal => ({ verdict: 'cannot', why, key, at, runs: 0 });

/** Runs one trial. Pure: the same model, trial and time give the same answer in a page, a worker or on a server. */
export function rehearse(M: StepModel | null, trial: Trial, now: number, incidents: Incident[] = []): Rehearsal {
  const no = (why: string) => cannot(why, trial.key, now);
  const sets = [trial.ships, ...(Array.isArray(trial.instead) ? [trial.instead] : []), ...(trial.other ? [trial.other.ships] : [])];
  if (!trial.ships.length || sets.some((x) => x.some((s) => s.actualDelivery || !Number.isFinite(trial.due[s.id])))) return no('Not tried in the twin: nothing in it is still to come.');
  const thin = M ? sets.flat().map((s) => unseen(M, s)).find(Boolean) : null;
  if (!M || thin) return no(`Not tried in the twin: too little ${thin ? `${thin} ` : ''}history to learn from yet.`);
  const run = (m: StepModel, ships: ShipmentState[], b: number) => {
    const allow = Object.fromEntries(ships.map((s) => [s.id, (trial.due[s.id] - s.plannedEta) / H]));
    // the same shipment gets the same luck in every plan of a batch, so a difference is the plan
    const seeds = Object.fromEntries(ships.map((s) => [s.id, trial.ships.findIndex((x) => x.id === s.id) + 1 + b * 997]));
    const mods = trial.levers ? new Map(Object.entries(trial.levers)) : undefined;
    const r = runTwin(m, ships, now, null, incidents, RUNS, undefined, mods, undefined, seeds, allow).ships;
    const mean = (f: (x: (typeof r)[number]) => number) => r.reduce((a, x) => a + f(x), 0) / Math.max(1, r.length);
    return { plan: { on: 1 - mean((x) => x.scen.pLate), late: mean((x) => x.lateDays.scen) * 24 }, bare: { on: 1 - mean((x) => x.base.pLate), late: mean((x) => x.lateDays.base) * 24 } };
  };
  const on: number[] = [], off: number[] = [], late: number[] = [], versus: number[] = [];
  for (let b = 0; b < BATCHES; b++) {
    const m = redraw(M, b);
    const p = run(m, trial.ships, b);
    on.push(p.plan.on);
    if (trial.instead !== 'stays') {
      const w = trial.instead === 'same' ? p.bare : run(m, trial.instead, b).plan;
      off.push(w.on);
      late.push(p.plan.late - w.late);
    }
    if (trial.other) versus.push(p.plan.on - run(m, trial.other.ships, b).plan.on);
  }
  const onTime = band(on);
  const out = { key: trial.key, at: now, runs: BATCHES * RUNS, nothing: trial.nothing, onTime, ...(trial.other ? { other: { label: trial.other.label, change: band(versus) } } : {}) };
  if (trial.instead === 'stays') {
    // anything beats standing still, so the test is whether it would more often than not be in time
    const good = onTime.lo > 0.5;
    return { ...out, without: null, verdict: good ? 'better' : 'unclear', why: `In the twin it arrives in time in ${share(onTime)}. ${good ? trial.nothing : 'That is not clearly more often than not, so it is not shown to be worth doing.'}` };
  }
  const h = band(late);
  const verdict: Verdict = h.hi < 0 && h.mid <= -WORTH_H ? 'better' : h.lo > 0 && h.mid >= WORTH_H ? 'worse' : 'unclear';
  const said = `The change in lateness a shipment is ${change(h)}, and it arrives in time in ${share(onTime)} against ${share(band(off))}.`;
  return { ...out, without: band(off), hoursLate: h, verdict, why: `${verdict === 'better' ? 'In the twin it beats doing nothing.' : verdict === 'worse' ? 'In the twin it is worse than doing nothing.' : 'The twin does not show it beating doing nothing beyond the noise.'} ${said}` };
}
/** Several trials on one model, for one trip to a background worker or one small batch on a server. */
export const rehearseAll = (M: StepModel | null, trials: Trial[], now: number, incidents: Incident[] = []) => trials.map((t) => rehearse(M, t, now, incidents));

/** How a rehearsed plan compares with the other one it was set beside; empty when there was none. */
export function besideOther(r: Rehearsal): string {
  if (!r.other) return '';
  const { label, change: c } = r.other;
  const pts = (v: number) => Math.round(Math.abs(v) * 100);
  const [near, far] = c.mid > 0 ? [c.lo, c.hi] : [c.hi, c.lo];
  return (c.lo <= 0 && c.hi >= 0) || !pts(c.mid) ? `No clear difference in arriving in time from ${label}.` : `${pts(c.mid)} points ${c.mid > 0 ? 'more' : 'less'} likely to arrive in time than ${label} (range ${pts(near)} to ${pts(far)}).`;
}
/** Why a plan that must be tried first may not go ahead alone; empty when the twin shows it better. */
export function rehearsalWaits(r: Rehearsal | undefined, now: number): string[] {
  if (!r || now - r.at > FRESH_MS) return ['It has not been tried in the twin.'];
  return r.verdict === 'better' ? [] : [r.why];
}
