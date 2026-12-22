// What the Evolution screen opens with (#839): is it getting better, by how much, and what waits for a person. Pure.
import { gated, type GatedKind, goesBackTo, provenReal, SEED, type EvolveState, type ModuleState } from './evolve';
import { pairedGain } from './evoimpact';
import type { KernelEvent } from './types';

type Waiting = Pick<EvolveState, 'modules' | 'workspace' | 'finalSets'>;
const passing = (evo: Waiting) => [...evo.modules.values()].filter((m) => m.status === 'proposed' && m.passed && m.final?.passed !== false).sort((a, b) => b.proposedAt - a.proposedAt);
/** Versions a person can still say yes to: passed the held-out test and not refused by the final check. In Live, only
 *  those that passed both on real deliveries (#908). */
export const awaiting = (evo: Waiting): ModuleState[] => passing(evo).filter((m) => evo.workspace !== 'live' || provenReal(m, evo.finalSets));
/** In Live: versions that passed somewhere and still have to pass on real deliveries before anyone can approve them (#908). */
export const needReal = (evo: Waiting): ModuleState[] => (evo.workspace === 'live' ? passing(evo).filter((m) => gated(m.kind) && !provenReal(m, evo.finalSets) && m.real?.final?.passed !== false) : []);

export const PROGRESS_MIN = 30;
export interface Progress {
  n: number;
  /** mean arrival error in hours: the live version's, and that of the version the OS came with */
  live: number;
  first: number;
  /** hours closer than the first version, with its 99% range */
  gain: { mean: number; lo: number; hi: number };
  verdict: 'first' | 'better' | 'worse' | 'unclear';
}
/** The live version against the one the OS came with, on the same deliveries. Null when there are too few. */
export function progress(liveId: string, live: number[], first: number[]): Progress | null {
  const n = Math.min(live.length, first.length);
  if (n < PROGRESS_MIN) return null;
  const avg = (x: number[]) => x.reduce((s, v) => s + v, 0) / n;
  const gain = pairedGain(first.map((v, i) => v - live[i]));
  return { n, live: avg(live), first: avg(first), gain, verdict: liveId === SEED.eta.id ? 'first' : gain.lo > 0 ? 'better' : gain.hi < 0 ? 'worse' : 'unclear' };
}
/** The one sentence at the top of the screen. */
export function headline(p: Progress | null): string {
  if (!p) return 'Too few deliveries to say whether predictions are getting better';
  const off = `Arrival predictions are off by ${p.live.toFixed(1)} h on average`;
  if (p.verdict === 'better') return `${off}, ${p.gain.mean.toFixed(1)} h closer than the version it came with`;
  if (p.verdict === 'worse') return `${off}, ${(-p.gain.mean).toFixed(1)} h further off than the version it came with`;
  if (p.verdict === 'unclear') return `${off}, no clear difference from the version it came with`;
  return `${off}, with the version it came with`;
}

/** Late shipments the live rule warned about, and how many of its warnings came true, as counts. */
export function warned(late: boolean[], fired: (number | null)[]) {
  const w = late.map((l, i) => [l, fired[i] != null]);
  const caught = w.filter(([l, f]) => l && f).length;
  return { caught, late: w.filter(([l]) => l).length, warnings: w.filter(([, f]) => f).length };
}

export interface Step {
  key: string;
  at: number;
  kind: GatedKind;
  moduleId: string;
  title: string;
  /** who approved it, or null when it shipped alone */
  by: string | null;
  replaced: string;
  /** better than the version before it, by the held-out test and by the latest look at live deliveries */
  promised: number | null;
  delivered: { lift: number; n: number } | null;
  /** its score came from an earlier test, so the promise means nothing */
  outdated: boolean;
  /** that promise was made on a simulated world */
  simulated: boolean;
  end: null | { at: number; how: 'replaced' | 'rolled back'; reason?: string };
}
/** Which version replaced which, newest first. A version that went live twice has two steps. */
export function descent(evo: Pick<EvolveState, 'modules' | 'log' | 'workspace'>): Step[] {
  const steps: Step[] = [];
  const now: Record<GatedKind, Step | undefined> = { eta: undefined, rule: undefined, customs: undefined };
  const live: Record<GatedKind, string> = { eta: SEED.eta.title, rule: SEED.rule.title, customs: SEED.customs.title };
  for (const e of evo.log as (KernelEvent & Record<string, any>)[]) {
    if (e.type !== 'MODULE_PROMOTED' && e.type !== 'MODULE_ROLLED_BACK' && e.type !== 'WATCH_CLOSED' && e.type !== 'LIVE_CHECKED') continue;
    const m = evo.modules.get(e.moduleId as string);
    if (!m || !gated(m.kind)) continue;
    const cur = now[m.kind];
    if (e.type === 'MODULE_PROMOTED') {
      if (cur && !cur.end) cur.end = { at: e.recordedAt, how: 'replaced' };
      const s: Step = { key: e.id, at: e.recordedAt, kind: m.kind, moduleId: m.id, title: m.title, by: e.auto ? null : e.actor, replaced: live[m.kind], promised: m.metrics && m.baseline && !m.outdated ? (e.expectedLift as number) : null, delivered: null, outdated: !!m.outdated, simulated: evo.workspace !== 'live' && /^Simulated/.test(String(m.metrics?.detail.Bench ?? '')), end: null };
      steps.push(s);
      now[m.kind] = s;
      live[m.kind] = m.title;
    } else if (!cur || cur.end || cur.moduleId !== m.id) continue;
    else if (e.type === 'MODULE_ROLLED_BACK') {
      cur.end = { at: e.recordedAt, how: 'rolled back', reason: e.reason as string };
      // what it went back to: the version it was built on, or the first
      live[m.kind] = goesBackTo(evo.modules, m)?.title ?? SEED[m.kind].title;
    } else cur.delivered = { lift: (e.type === 'WATCH_CLOSED' ? e.realizedLift : e.lift) as number, n: e.n as number };
  }
  return steps.reverse();
}
