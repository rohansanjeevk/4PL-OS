// The Executive home's pulse (#835): the headline measures as compact range bands, and process health as a radial
// view. This file only places figures that kernel/exechome.ts already read from kernel/metrics.ts and the Processes
// hub; it works out no figure of its own. A change is marked real only where change() called it so.
import type { Cell } from './metrics';
import type { HeadlineFigure } from './exechome';
import type { ProcessDef } from './processes';
import type { Health, ProcessStatus } from './processstatus';

const fin = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

export interface Band {
  /** positions on the strip, from 0 (left) to 1 (right) */
  value: number | null;
  lo: number | null;
  hi: number | null;
}
export interface PulseRow {
  id: string;
  name: string;
  now: Band;
  /** the window before, where the measure has one */
  before: Band | null;
  /** the ends of the strip, in the measure's own unit */
  min: number;
  max: number;
  mark: ChangeMark;
}

export interface ChangeMark {
  /** true only where change() called the change real */
  real: boolean;
  dir: 'up' | 'down' | 'none';
  tone: 'better' | 'worse' | 'neutral';
  /** the words for a screen reader and the hover */
  text: string;
}

/** The marker for a change: an arrow only for a change called real; otherwise a plain dot. */
export function changeMark(ch: HeadlineFigure['change']): ChangeMark {
  if (!ch) return { real: false, dir: 'none', tone: 'neutral', text: 'No change is tested for this figure.' };
  const real = ch.verdict === 'better' || ch.verdict === 'worse' || ch.verdict === 'changed';
  const d = ch.delta;
  const dir: ChangeMark['dir'] = real && fin(d) && d !== 0 ? (d > 0 ? 'up' : 'down') : 'none';
  const tone: ChangeMark['tone'] = ch.verdict === 'better' ? 'better' : ch.verdict === 'worse' ? 'worse' : 'neutral';
  return { real, dir, tone, text: ch.text };
}

/** One headline figure placed on a strip wide enough for both windows' values and ranges. Null with nothing to show. */
export function pulseRow(h: HeadlineFigure): PulseRow | null {
  const n = h.num;
  if (!n || !fin(n.now.value)) return null;
  const cells: Cell[] = [n.now, ...(n.before && fin(n.before.value) ? [n.before] : [])];
  const pts = cells.flatMap((c) => [c.value, c.lo, c.hi]).filter(fin);
  let min = Math.min(...pts);
  let max = Math.max(...pts);
  if (max === min) {
    const pad = Math.abs(max) * 0.1 || 1;
    min -= pad;
    max += pad;
  } else {
    const pad = (max - min) * 0.08;
    min -= pad;
    max += pad;
  }
  // a rate or a count does not go below nothing
  if (pts.every((p) => p >= 0)) min = Math.max(0, min);
  const at = (v: number | null | undefined) => (fin(v) ? (v - min) / (max - min) : null);
  const band = (c: Cell): Band => ({ value: at(c.value), lo: at(c.lo), hi: at(c.hi) });
  return {
    id: h.id,
    name: h.name,
    now: band(n.now),
    before: n.before && fin(n.before.value) ? band(n.before) : null,
    min,
    max,
    mark: changeMark(h.change),
  };
}

/** Which pulse measures a queue shows, by the change mark each row states. A real change that is
 * neither better nor worse sits with no better or worse, so the three queues partition the measures. */
export type PulseQueue = 'attention' | 'improved' | 'steady' | 'all';
export function filterPulseRows<T extends { mark: ChangeMark }>(list: readonly T[], queue: PulseQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((x) => x.mark.real && x.mark.tone === 'worse');
  if (queue === 'improved') return list.filter((x) => x.mark.real && x.mark.tone === 'better');
  return list.filter((x) => !(x.mark.real && x.mark.tone !== 'neutral'));
}

export interface HealthWedge {
  id: string;
  title: string;
  health: Health;
  overdue: number;
  waiting: number;
  line: string;
  /** angles in radians, clockwise from the top */
  a0: number;
  a1: number;
  /** how far the wedge reaches, 0.35 (nothing waiting) to 1 (the most items needing a person in any process) */
  reach: number;
}

/** Items needing a person, stage by stage: an overdue item is often also waiting, so the larger of the two, never the sum. */
const needOf = (st: ProcessStatus) => st.stages.reduce((n, s) => n + Math.max(s.overdue, s.waiting), 0);

/** One wedge per live process, the same size each; its reach grows with what needs a person. */
export function healthRadial(defs: readonly ProcessDef[], status: ReadonlyMap<string, ProcessStatus>): HealthWedge[] {
  const live = defs.filter((d) => d.status === 'live' && status.has(d.id));
  const most = Math.max(1, ...live.map((d) => needOf(status.get(d.id)!)));
  const step = (Math.PI * 2) / Math.max(1, live.length);
  const gap = live.length > 1 ? Math.min(0.04, step * 0.12) : 0;
  return live.map((d, i) => {
    const st = status.get(d.id)!;
    const need = needOf(st);
    return {
      id: d.id,
      title: d.title,
      health: st.health,
      overdue: st.overdue,
      waiting: st.waiting,
      line: st.line,
      a0: i * step + gap / 2,
      a1: (i + 1) * step - gap / 2,
      reach: need > 0 ? 0.35 + 0.65 * Math.sqrt(need / most) : 0.35,
    };
  });
}

/** An SVG path for a wedge between two radii. */
export function wedgePath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const p = (r: number, a: number) => `${(cx + r * Math.sin(a)).toFixed(2)} ${(cy - r * Math.cos(a)).toFixed(2)}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M ${p(r0, a0)} L ${p(r1, a0)} A ${r1} ${r1} 0 ${large} 1 ${p(r1, a1)} L ${p(r0, a1)} A ${r0} ${r0} 0 ${large} 0 ${p(r0, a0)} Z`;
}
