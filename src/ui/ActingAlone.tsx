// The ops room's limit for acting alone, shown on every screen (#247): an indicator in the header while the room may
// order moves with no person approving, linked to the list of those moves; a banner naming who turned it on,
// changed it or turned it off; and a quiet "Every move waits for a person" while it is off.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { actsAlone, limitChanges, projectLimits, type LimitChange } from '@/kernel/ops';
import { actingAlone } from '@/kernel/agents/figures';
import { DUTIES } from '@/kernel/agents/registry';
import { SHARED_ON_LIVE, sharedChanges, sharedLimit } from '@/kernel/sharedlimit';
import { openTab } from './paths';
import { cx } from './bits';
import { rel } from './format';

const inr = (v: number) => (Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const BANNER_DAYS = 7;
const SEEN_KEY = 'fourpl.limitBannerSeen';

/** scroll the ops room to a section once it has drawn */
const reveal = (id: string, tries = 20) => {
  setTimeout(() => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ block: 'start' });
    else if (tries > 0) reveal(id, tries - 1); // its part of the screen is still loading
  }, 60);
};

/** The most all agents may spend alone in 24 hours (#1459); zero until an admin sets it. */
export function useSharedLimit(): number {
  const k = useKernel();
  return useMemo(() => sharedLimit(k.events).perDayInr, [k.events]);
}
/** Beside an agent's own limits, where they let nothing through because the shared one is unset. */
export function SharedUnset({ what }: { what: string }) {
  const k = useKernel();
  if (useSharedLimit() > 0) return null;
  return (
    <p role="note" aria-label="Limit all agents share" className="max-w-[90ch] text-small text-muted">
      {k.workspace === 'live' && !SHARED_ON_LIVE
        ? `The limit all agents share cannot be set in the live workspace yet, so ${what}.`
        : `The limit all agents share is not set, so ${what}. An admin sets it in Ops room, under Everyday work.`}
    </p>
  );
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

export const changeText = (c: LimitChange, name: (id: string) => string) => {
  const to = `up to ${inr(c.to.perActionInr)} a move, ${inr(c.to.perIncidentInr)} a plan and ${inr(c.to.perDayInr)} in any 24 hours`;
  if (c.what === 'on') return `${name(c.by)} turned on acting alone in the ops room: moves of earned kinds, ${to}, with no person approving.`;
  if (c.what === 'off') return `${name(c.by)} turned off acting alone in the ops room. Every move now waits for a person.`;
  return `${name(c.by)} changed the limit for acting alone in the ops room to ${to}, from ${inr(c.from.perActionInr)} a move and ${inr(c.from.perDayInr)} in 24 hours.`;
};

export function ActingAloneBanner({ go }: { go: (r: 'ops') => void }) {
  const k = useKernel();
  const last = useMemo(() => limitChanges(k.events).filter((c) => c.what !== 'set').at(-1), [k.events]);
  const both = useMemo(() => sharedChanges(k.events).at(-1), [k.events]);
  const [seen, setSeen] = useState<number>(() => Number(globalThis.localStorage?.getItem(SEEN_KEY) ?? 0) || 0);
  // whichever an admin changed last: the room's own limits, or the one all agents share (#1459)
  const wide = both && !(last && last.at >= both.at) ? both : undefined;
  const at = wide?.at ?? last?.at;
  if (!at || at <= seen || Date.now() - at > BANNER_DAYS * 864e5) return null;
  const off = wide ? !(wide.perDayInr > 0) : last!.what === 'off';
  const text = wide
    ? off
      ? `${k.nameOf(wide.by)} set the limit all agents share to zero. Whatever spends money now waits for a person.`
      : `${k.nameOf(wide.by)} set the most all agents may spend alone in any 24 hours to ${inr(wide.perDayInr)}, on top of each one’s own limits.`
    : `${changeText(last!, k.nameOf)}${!off && !both?.perDayInr ? ' Nothing is ordered alone until the limit all agents share is set.' : ''}`;
  return (
    <div role="status" aria-label="Limit for acting alone changed" className={cx('flex items-center gap-3 border-b border-line px-3 py-1.5 text-[12.5px]', off ? 'bg-raise text-ink' : 'bg-amberbg text-amber')}>
      <span className="min-w-0 flex-1">
        {text} <span className="text-muted">{rel(at, Date.now())}.</span>
      </span>
      {!wide && (
        <button
          className="shrink-0 underline"
          onClick={() => {
            go('ops');
            reveal('autonomy');
          }}
        >
          See the limits
        </button>
      )}
      <button
        className="shrink-0 underline"
        onClick={() => {
          openTab('ops', 'agents');
          go('ops');
          reveal('worst-day');
        }}
      >
        The most in a day
      </button>
      <button
        className="shrink-0 text-muted hover:text-ink"
        onClick={() => {
          try {
            localStorage.setItem(SEEN_KEY, String(at));
          } catch {
            /* ignore */
          }
          setSeen(at);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
