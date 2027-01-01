import { useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useEvolution } from '@/kernel/evolutioncontext';
import type { GatedKind } from '@/kernel/evolve';
import { AIM_WORDS_MAX, type Spot } from '@/kernel/evoweak';
import { laneById } from '@/kernel/lanes';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { LOC, PARTY } from '@/kernel/ref';
import { Btn, cx } from './bits';
import { Def } from './Explore';

const STAGE: Record<string, string> = { early: 'Early in the journey', middle: 'Middle of the journey', late: 'Late in the journey' };
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const KINDS: [GatedKind, string][] = [['eta', 'Arrival times'], ['rule', 'Early warnings'], ['customs', 'Customs clearance']];
const name = (s: Spot) => (s.by === 'place' ? (LOC[s.key]?.name ?? s.key) : s.by === 'lane' ? (laneById(s.key)?.label ?? s.key) : s.by === 'carrier' ? (PARTY[s.key]?.name ?? s.key) : s.by === 'stage' ? STAGE[s.key] : cap(s.key));

/** Where the live version goes wrong, and a round aimed at one of those places or at a person's own words (#841). */
export function EvoWeak() {
  const k = useKernel();
  const ev = useEvolution();
  const [kind, setKind] = useState<GatedKind>('eta');
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [words, setWords] = useState('');
  const liveId = k.evo.active[kind]?.id;
  const sets = k.evo.finalSets.size; // a new final set moves the line between learning and held-out
  useEffect(() => {
    let dead = false;
    setSpots(null);
    ev.weakSpots(kind).then((s) => !dead && setSpots(s), () => !dead && setSpots([]));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, liveId, ev.dataset, sets]);
  const busy = !!ev.job && !ev.job.label.endsWith('done');
  const hours = kind !== 'rule';
  const things = kind === 'customs' ? 'clearances' : 'deliveries';
  const top = spots?.[0];
  const def = OTHER_DEFINITIONS.evoWeakSpots;
  const th = 'py-1.5 pr-3 text-right font-medium';
  const aim = (spot?: Spot) => ev.improve(kind, false, 'claude', { spot: spot && { by: spot.by, key: spot.key, name: name(spot) }, words });
  return (
    <section className="space-y-2.5 border-b border-line bg-bg px-5 py-4" aria-label="Where it goes wrong" data-testid="weak">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-[15px] font-semibold">
          Where it goes wrong
          <Def name={def.name} text={def.definition} />
        </h3>
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[6px] border border-line" role="group" aria-label="Which module">
          {KINDS.map(([x, label]) => (
            <button key={x} aria-pressed={kind === x} onClick={() => setKind(x)} className={cx('min-h-[26px] px-2.5 text-[12px]', kind === x ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-[13px]" aria-live="polite">
        {!spots ? 'Working it out…' : !top ? 'No group is clearly worse than the rest.' : `Biggest loss: ${name(top)}, ${Math.round(top.share * 100)}% of all ${hours ? 'hours of error' : 'wrong calls'}, ${top.times.toFixed(1)} times the average per ${kind === 'customs' ? 'clearance' : 'delivery'}.`}
      </p>
      {top && (
        <div className="overflow-x-auto">
          <table className="w-full max-w-[960px] text-[13px]" aria-label="Weak spots">
            <thead className="text-[12px] text-muted">
              <tr>
                <th className="py-1.5 pr-3 text-left font-medium">Group</th>
                <th className={th}>{hours ? 'Mean error' : 'Judged wrong'} (99% range)</th>
                <th className={cx(th, 'hidden sm:table-cell')}>Share of all</th>
                <th className="py-1.5" />
              </tr>
            </thead>
            <tbody>
              {spots!.slice(0, 6).map((s) => (
                <tr key={`${s.by}|${s.key}`} className="border-t border-line2">
                  <td className="min-w-[110px] py-1.5 pr-3">
                    {name(s)}
                    <div className="tnum text-[12px] text-muted">
                      {s.by === 'stage' ? '' : `${cap(s.by)}, `}
                      {s.n.toLocaleString('en-IN')} {things}
                    </div>
                  </td>
                  <td className="tnum whitespace-nowrap py-1.5 pr-3 text-right">
                    {hours ? `${s.each.toFixed(1)} h` : `${Math.round(s.each * 100)}%`}
                    <div className="text-[12px] text-muted">{hours ? `${s.lo.toFixed(1)}–${s.hi.toFixed(1)} h` : `${Math.round(s.lo * 100)}–${Math.round(s.hi * 100)}%`}</div>
                  </td>
                  <td className="tnum hidden py-1.5 pr-3 text-right sm:table-cell">{Math.round(s.share * 100)}%</td>
                  <td className="py-1.5 text-right">
                    <Btn kind="ai" disabled={busy || !k.canWrite} onClick={() => aim(s)} title={`Claude writes versions aimed at ${name(s)}`} className="whitespace-nowrap">
                      Work on this
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form
        className="flex max-w-[960px] flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (words.trim()) aim();
        }}
      >
        <input className="h-8 min-w-[180px] flex-1 rounded-[6px] border border-line bg-raise px-2.5 text-[16px] sm:text-[13px]" aria-label="What should get better?" placeholder="Or say what should get better, e.g. ocean arrivals in the monsoon" value={words} maxLength={AIM_WORDS_MAX} onChange={(e) => setWords(e.target.value)} />
        <Btn kind="ai" type="submit" disabled={busy || !k.canWrite || !words.trim()}>
          Ask Claude
        </Btn>
      </form>
      <p className="text-[12px] text-muted">
        From the learning share of: {ev.dataset?.label}. An aimed version is still tested on every shipment.
      </p>
    </section>
  );
}
