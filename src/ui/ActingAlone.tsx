// The ops room's limit for acting alone, shown on every screen (#247): an indicator in the header while the room may
// order moves with no person approving, linked to the list of those moves (the banner after a change is in
// ActingAloneBanner.tsx), and a quiet "Every move waits for a person" while it is off.
import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { actsAlone, projectLimits } from '@/kernel/ops';
import { actingAlone } from '@/kernel/agents/actingalone';
import { DUTIES } from '@/kernel/agents/registry';
import { sharedLimit, sharedOn } from '@/kernel/sharedlimit';
import { openTab } from './paths';
import { cx } from './bits';
import { compactInr } from './numberwords';

export const inr = compactInr;

/** scroll the ops room to a section once it has drawn */
export const reveal = (id: string, tries = 20) => {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: 'start' });
    else if (tries > 0) reveal(id, tries - 1); // its part of the screen is still loading
  }, 60);
};

/** The most all agents may spend alone in 24 hours (#1459); zero until an admin sets it. */
export function useSharedLimit(): number {
  const k = useKernel();
  const on = sharedOn(k.workspace, k.sharedGuarded);
  return useMemo(() => (on ? sharedLimit(k.events).perDayInr : 0), [k.events, on]);
}
export function ActingAloneChip({ go }: { go: (r: 'ops') => void }) {
  const k = useKernel();
  const lim = useMemo(() => projectLimits(k.events), [k.events]);
  const shared = useSharedLimit();
  const on = actsAlone(lim) && shared > 0;
  // agents' everyday jobs that may act alone (#1181), beside the room's own limit
  const jobs = actingAlone(k.agentBook, shared);
  if (jobs.length)
    return (
      <button
        onClick={() => {
          openTab('ops', 'agents');
          go('ops');
        }}
        aria-label="Acting alone"
        title={`May act with no person approving, inside an admin’s limits: ${[...(on ? ['Ops room'] : []), ...jobs.map((d) => DUTIES[d].name)].join(', ')}. Open the agents to see or stop them.`}
        className="flex h-7 items-center gap-1.5 rounded-[4px] bg-amberbg px-2 text-[12px] font-medium text-amber hover:opacity-90"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-amber" />
        {jobs.length + Number(on)} acting alone
      </button>
    );
  return (
    <button
      onClick={() => {
        openTab('ops', 'room');
        go('ops');
        reveal(on ? 'acted-alone' : 'autonomy');
      }}
      aria-label="Acting alone"
      title={on ? `The ops room may order moves of earned kinds with no person approving, up to ${inr(lim.perActionInr)} a move, ${inr(lim.perIncidentInr)} a plan and ${inr(lim.perDayInr)} in any 24 hours, inside the ${inr(shared)} all agents share. Open the list of moves that acted alone.` : 'The ops room orders nothing by itself: every move waits for a person.'}
      className={cx('flex h-7 items-center gap-1.5 rounded-[4px] px-2 text-[12px]', on ? 'bg-amberbg font-medium text-amber hover:opacity-90' : 'text-muted hover:text-ink max-xl:hidden')}
    >
      {on && <span className="h-1.5 w-1.5 rounded-full bg-amber" />}
      {on ? `Acting alone up to ${inr(lim.perActionInr)} a move` : 'Every move waits for a person'}
    </button>
  );
}
