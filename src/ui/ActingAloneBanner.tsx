// The banner after an admin changes what may happen with nobody approving (#247): the ops room's own limits, or the one all agents
// share (#1459), with who changed it. Also the note beside an agent's limits while the shared one is unset. Apart from the header's
// chip (ActingAlone.tsx) because most days there is nothing to show, and the first screen need not wait for it.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { limitChanges, type LimitChange } from '@/kernel/ops';
import { SHARED_ON_LIVE, sharedChanges } from '@/kernel/sharedlimit';
import { inr, reveal, useSharedLimit } from './ActingAlone';
import { openTab } from './paths';
import { cx } from './bits';
import { rel } from './format';

const BANNER_DAYS = 7;
const SEEN_KEY = 'fourpl.limitBannerSeen';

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
