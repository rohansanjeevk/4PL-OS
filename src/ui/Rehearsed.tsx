// What the twin showed before a proposal was made (#1188): the verdict, its range and what it was set beside, or a sentence
// where there was nothing to try. Every figure is a simulation and says so. The result comes from kernel/agents/rehearse.ts.
import { AGENT } from '@/kernel/ops';
import { besideOther, type Rehearsal, type Verdict } from '@/kernel/agents/rehearse';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { cx } from './bits';
import { Def } from './Explore';
import { abs } from './format';

const HEAD: Record<Verdict, { text: string; tone: string }> = {
  better: { text: 'Better than doing nothing', tone: 'text-ok' },
  unclear: { text: 'No clear gain over doing nothing', tone: 'text-amber' },
  worse: { text: 'Worse than doing nothing', tone: 'text-red' },
  cannot: { text: 'Not tried', tone: 'text-muted' },
};
/** `none`: what to say when there is no result. */
export function Rehearsed({ r, none, className }: { r?: Rehearsal; none: string; className?: string }) {
  if (!r) return <p className={cx('text-small text-muted', className)}>{none}</p>;
  const h = HEAD[r.verdict];
  if (r.verdict === 'cannot') return <p className={cx('text-small text-muted', className)}>{r.why}</p>;
  return (
    <div className={cx('text-small', className)} role="group" aria-label="Tried in the twin">
      <span className="text-muted">{AGENT.twin.name}, simulation </span>
      <Def name={OTHER_DEFINITIONS.rehearsal.name} text={OTHER_DEFINITIONS.rehearsal.definition} />{' '}
      <span className={cx('font-medium', h.tone)}>{h.text}.</span> <span className="tnum">{r.why}</span> <span className="tnum text-muted">{besideOther(r)} {r.runs.toLocaleString('en-IN')} runs, {abs(r.at)}.</span>
    </div>
  );
}
