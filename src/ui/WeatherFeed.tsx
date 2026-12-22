// The Open-Meteo forecast source on screen (#425): the credit its licence asks for beside every warning it gave, and
// the admin's switches and thresholds. The page never calls Open-Meteo; the scheduled worker fetches (standalone only).
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CREDIT, DEFAULT_POLICY, FEED_NAME, feedOff, projectFeed, type FeedThresholds } from '@/kernel/openmeteo';
import { Btn, cx } from './bits';
import { rel } from './format';

/** "Weather data by Open-Meteo.com", linked, as the CC BY 4.0 licence asks next to any place its data is shown. */
export function WeatherCredit({ className }: { className?: string }) {
  return (
    <a className={cx('text-[11.5px] text-muted underline', className)} href={CREDIT.href} target="_blank" rel="noopener noreferrer">
      {CREDIT.text}
    </a>
  );
}

/** What the forecast source is doing, and for an admin, its switches and rain thresholds. */
export function FeedSettings() {
  const k = useKernel();
  const st = projectFeed(k.events);
  const off = feedOff(st);
  const last = st.runs.reduce<(typeof st.runs)[number] | null>((a, r) => (!a || r.at > a.at ? r : a), null);
  const admin = k.canWrite && k.can('WEATHER_FEED_SET');
  const [edit, setEdit] = useState(false);
  const [t, setT] = useState<FeedThresholds>(st.thresholds);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (x: { on?: boolean; commercial?: boolean; thresholds?: FeedThresholds }, said: string) => {
    try {
      await k.record({ type: 'WEATHER_FEED_SET', ...x }, 'weather', `feed:${JSON.stringify(x)}:${Date.now()}`);
      setMsg(said);
    } catch (e) {
      setMsg((e as Error)?.message ?? 'Not saved.');
    }
  };
  return (
    <div className="space-y-1 px-4 py-1.5 text-[12px] text-muted">
      <div>
        <b className="font-medium text-ink">Forecast source: {FEED_NAME}.</b>{' '}
        {off
          ? off
          : `The scheduled worker fetches the forecast for our sites, ports and road legs every ${DEFAULT_POLICY.everyH} hours (standalone version only) and turns days of heavy rain into warnings, marked as forecasts, not official warnings.`}{' '}
        {last ? `Last fetched ${rel(last.at, Date.now())} for ${last.locations} locations${last.note ? `: ${last.note}` : ''}.` : !off ? 'Not fetched yet.' : ''} <WeatherCredit />
      </div>
      <div>
        Rain in a day: yellow from {st.thresholds.yellowMm} mm, orange from {st.thresholds.orangeMm} mm, red from {st.thresholds.redMm} mm. The free plan is for non-commercial use only: before any commercial use it needs a paid plan or another source.
      </div>
      {admin && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Btn kind="line" onClick={() => save({ on: !st.on }, st.on ? 'Forecast source switched off.' : 'Forecast source switched on.')}>
            {st.on ? 'Switch off' : 'Switch on'}
          </Btn>
          <Btn kind="line" onClick={() => save({ commercial: !st.commercial }, st.commercial ? 'Recorded: this team does not use 4PL OS commercially.' : 'Recorded: this team uses 4PL OS commercially. The free source has stopped.')}>
            {st.commercial ? 'We do not use it commercially' : 'This team uses 4PL OS commercially'}
          </Btn>
          <Btn kind="line" onClick={() => (setEdit((x) => !x), setT(st.thresholds))}>
            {edit ? 'Close' : 'Change the thresholds'}
          </Btn>
        </div>
      )}
      {admin && edit && (
        <form
          className="flex flex-wrap items-end gap-2 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!(t.yellowMm > 0 && t.yellowMm < t.orangeMm && t.orangeMm < t.redMm && t.redMm < 2000)) return setMsg('Each threshold must be above the one before, in millimetres a day.');
            save({ thresholds: t }, 'Thresholds saved.').then(() => setEdit(false));
          }}
        >
          {(['yellowMm', 'orangeMm', 'redMm'] as const).map((f) => (
            <label key={f} className="text-[12px]">
              {f.replace('Mm', '')} (mm a day)
              <input type="number" step="0.1" min="1" className="ml-1 w-20 rounded border border-line bg-panel px-1 py-0.5" value={t[f]} onChange={(e) => setT({ ...t, [f]: Number(e.target.value) })} />
            </label>
          ))}
          <Btn kind="line" type="submit">
            Save
          </Btn>
        </form>
      )}
      {msg && (
        <div className="text-[12px]" role="status">
          {msg}
        </div>
      )}
    </div>
  );
}
