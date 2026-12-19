import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { creditLine, optedOut, projectReviews } from '@/kernel/knowhow';
import { playbookFor, PLAYBOOKS } from '@/kernel/playbooks';
import type { ExceptionState } from '@/kernel/types';
import { day } from './format';

/** The checklist for this kind of exception; each tick is recorded with who and when. */
export function Playbook({ x }: { x: ExceptionState }) {
  const k = useKernel();
  const steps = playbookFor(x.rule);
  const done = k.playbooks.get(x.id) ?? new Map();
  const closed = x.state === 'resolved' || x.state === 'cleared';
  // steps a reviewer published from how experienced colleagues handled this kind of case (#547)
  const learned = useMemo(() => ({ p: projectReviews(k.events).published.get(x.rule), out: optedOut(k.events) }), [k.events, x.rule]);
  return (
    <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Playbook">
      <div className="flex items-baseline gap-2">
        <h3 className="text-[12.5px] font-semibold">Playbook</h3>
        <span className="text-[11.5px] text-muted">
          {done.size} of {steps.length} done{PLAYBOOKS[x.rule] ? '' : ' · general steps'}
        </span>
      </div>
      <ul className="mt-1.5 space-y-1 text-[12.5px]">
        {steps.map((t, i) => {
          const d = done.get(i);
          return (
            <li key={i}>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5" checked={!!d} disabled={!k.canWrite || closed} onChange={(e) => k.tickStep(x, i, e.target.checked)} />
                <span className={d ? 'text-muted line-through' : ''}>{t}</span>
                {d && <span className="ml-auto shrink-0 text-[11px] text-faint">{k.nameOf(d.by)}, {day(d.at)}</span>}
              </label>
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[11px] text-faint">Suggested steps for this prototype, not yet a company procedure.</p>
      {learned.p && (
        <div className="mt-2 border-t border-line pt-2" aria-label="Learned from experienced colleagues">
          <div className="flex flex-wrap items-baseline gap-2">
            <h4 className="text-[12.5px] font-semibold">How experienced colleagues handle it</h4>
            <span className="text-[11px] text-muted">
              {creditLine(learned.p, learned.out, k.nameOf)} · {learned.p.evidence.cases} cases · published by {k.nameOf(learned.p.reviewer)}, {day(learned.p.at)}
            </span>
          </div>
          {learned.p.evidence.simulated && <p className="text-[11px] text-amber">Learned from simulated practice history.</p>}
          <ol className="mt-1 ml-4 list-decimal space-y-0.5 text-[12.5px]">
            {learned.p.steps.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
