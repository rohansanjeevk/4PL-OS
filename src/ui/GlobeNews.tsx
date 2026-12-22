// World news on the Globe (#534): the places with GDELT matches in the last 7 days, their stories and sources, and
// news tone per carrier. The worker writes the matches (server/gdelt); this only reads them. Internal: the client
// portal never shows it. In the sandbox the news is real and the places are the simulator's sample places.
import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import { mb, newsByPlace, partyTone, projectNews, type PlaceNews } from '@/kernel/worldnews';
import { cx } from './bits';
import { rel } from './format';

/** The feature's name, in one place so it is easy to change. */
export const NEWS_NAME = 'World pulse';

export function useWorldNews() {
  const k = useKernel();
  const st = useMemo(() => projectNews(k.events), [k.events]);
  const places = useMemo(() => newsByPlace(st, k.now), [st, k.now]);
  const tone = useMemo(() => partyTone(st.attention, k.now, 30).slice(0, 5), [st, k.now]);
  return { st, places, tone };
}

const toneWords = (t: number) => (t <= -4 ? 'very negative' : t <= -1.5 ? 'mostly negative' : t < 1.5 ? 'mixed' : 'mostly positive');

export function GlobeNews({ on, setOn, sel, pick }: { on: boolean; setOn: (v: boolean) => void; sel: string | null; pick: (p: PlaceNews | null) => void }) {
  const k = useKernel();
  const { st, places, tone } = useWorldNews();
  const last = st.scans.filter((s) => !s.failed).at(-1);
  const cur = places.find((p) => p.placeId === sel) ?? null;
  const sandbox = k.workspace === 'sandbox';
  return (
    <section className="border-t border-line" aria-label={NEWS_NAME} data-testid="world-pulse">
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="relative inline-flex h-2.5 w-2.5">
          {on && places.length > 0 && <i className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#c9f4ff] opacity-60 motion-reduce:animate-none" />}
          <i className="relative inline-flex h-2.5 w-2.5 rounded-full bg-[#c9f4ff]" />
        </span>
        <span className="text-[13px] font-semibold tracking-wide">{NEWS_NAME}</span>
        <span className="text-[11.5px] text-muted">{places.length ? `${places.length} place${places.length === 1 ? '' : 's'} in the news` : 'quiet'}</span>
        <button
          role="switch"
          aria-checked={on}
          aria-label={`Show ${NEWS_NAME} on the globe`}
          onClick={() => setOn(!on)}
          className={cx('relative ml-auto h-[18px] w-[32px] shrink-0 rounded-full border transition-colors', on ? 'border-[#c9f4ff] bg-[#c9f4ff]/25' : 'border-line bg-transparent')}
        >
          <i className={cx('absolute top-[2px] h-3 w-3 rounded-full transition-all', on ? 'left-[16px] bg-[#c9f4ff] shadow-[0_0_8px_#c9f4ff]' : 'left-[2px] bg-muted')} />
        </button>
      </div>
      <div className="px-3 pb-1 text-[11.5px] leading-snug text-muted">
        {sandbox ? 'Real news from GDELT near the simulator’s sample places: the places are practice data, the news is real.' : 'Real news from GDELT near your places and carriers.'} Internal: never shown to clients.
        {last ? ` Last read ${rel(last.to, k.now)}, ${mb(last.bytesBilled)}.` : ''}
      </div>
      {!st.scans.length && <div className="px-3 py-2 text-[12.5px] text-muted">No scan yet. The scheduled worker reads GDELT every 6 hours once it has places to watch.</div>}
      {st.scans.length > 0 && !places.length && <div className="px-3 py-2 text-[12.5px] text-muted">Nothing near your places in the last 7 days.</div>}
      {on &&
        places.slice(0, 12).map((p) => (
          <button key={p.placeId} onClick={() => pick(sel === p.placeId ? null : p)} className={cx('flex w-full items-center gap-2 border-b border-line2 px-3 py-1.5 text-left text-[12.5px] hover:bg-hover', sel === p.placeId && 'bg-sel')}>
            <span className="min-w-0 flex-1 truncate">{LOC[p.placeId]?.name ?? p.placeId}</span>
            {p.spike && (
              <span className="rounded-[3px] border border-[#c9f4ff]/60 px-1 text-[11px] text-[#c9f4ff]" title={`${(p.spike.share * 100).toFixed(2)}% of all coverage on ${p.spike.day} (range ${(p.spike.lo * 100).toFixed(2)} to ${(p.spike.hi * 100).toFixed(2)}%), usually ${(p.spike.baseline * 100).toFixed(2)}% over ${p.spike.baseDays} days`}>
                {p.spike.ratio.toFixed(1)}× usual coverage
              </span>
            )}
            <span className="tnum text-muted">{p.stories.length} {p.stories.length === 1 ? 'story' : 'stories'}</span>
          </button>
        ))}
      {on && cur && (
        <div className="border-b border-line px-3 py-2" data-testid="world-pulse-stories">
          <div className="mb-1 text-[11.5px] text-muted">Near {LOC[cur.placeId]?.name ?? cur.placeId}, last 7 days. Grouped by shared headline words; leads to check, not confirmed disruptions.</div>
          {cur.stories.slice(0, 8).map((s) => (
            <div key={s.id} className="py-1">
              <a href={s.signals[0].url} target="_blank" rel="noopener noreferrer" className="block text-[12.5px] leading-snug hover:underline">
                {s.title || s.signals[0].what || s.signals[0].domain}
              </a>
              <div className="text-[11.5px] text-muted">
                {s.signals.length} source{s.signals.length === 1 ? '' : 's'} · {s.domains.slice(0, 2).join(', ')}
                {s.signals[0].what ? ` · ${s.signals[0].what}` : ''} · tone {toneWords(s.tone)} · {rel(s.last, k.now)}
              </div>
            </div>
          ))}
        </div>
      )}
      {on && tone.length > 0 && (
        <div className="px-3 py-2">
          <div className="mb-1 text-[11.5px] text-muted">News tone on carriers, last 30 days (tone of coverage, not performance)</div>
          {tone.map((t) => (
            <div key={t.partyId} className="flex items-center gap-2 text-[12.5px]">
              <span className="min-w-0 flex-1 truncate">{PARTY[t.partyId]?.name ?? t.partyId}</span>
              <span className="tnum text-muted">{t.n} articles</span>
              <span className={cx('w-[104px] text-right', t.tone <= -1.5 ? 'text-amber' : 'text-muted')}>{toneWords(t.tone)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
