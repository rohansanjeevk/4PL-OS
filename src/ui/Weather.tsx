// Weather warned ahead (#418), on the radar screen and kept apart from its measured disruptions: warnings typed in or
// imported from a sheet, each matched to the lanes and the shipments due through it (kernel/weather.ts). The twin's
// stress test runs each one as a scenario with its delay assumption stated. A feed would come in through
// sources.weather, which is off.
import { DOT_SHAPE } from './markshape';
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import { CREDIT, fromFeed } from '@/kernel/openmeteo';
import { FeedSettings, WeatherCredit } from './WeatherFeed';
import { CLIENT, LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS, weatherSummary } from '@/kernel/metrics';
import { filterWarnings, headline, practiceWarning, warningErrors, warningId, weatherView, windowText, WEATHER_KINDS, WEATHER_KIND_LABEL, WEATHER_LEVELS, WEATHER_LEVEL_LABEL, WEATHER_PORT_H, WEATHER_ROAD_SHARE, type WarningQueue, type WarningView, type WeatherKind, type WeatherLevel, type WeatherWarning } from '@/kernel/weather';
import { learnedForEffect } from '@/kernel/learndisruption';
import { LearnedDelayLine, useDisruptionHistory } from './LearnedDelay';
import { useUi } from './Shell';
import { Btn, cx, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';
import { Later, SheetImport } from './screens';

const field = 'mt-0.5 block h-8 rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[13px]';
const DOT: Record<WeatherLevel, string> = { yellow: 'bg-amber/60', orange: 'bg-amber', red: `bg-red ${DOT_SHAPE.triangle}` };
const ahead = (v: WarningView) => (v.started ? 'under way' : v.daysAhead <= 1 ? 'from tomorrow' : `in ${v.daysAhead} days`);
const istDate = (s: string, endOfDay = false) => (s ? Date.parse(`${s}T${endOfDay ? '23:59:59' : '00:00:00'}+05:30`) + (endOfDay ? 1000 : 0) : NaN);

export function WeatherAhead() {
  const k = useKernel();
  const ui = useUi();
  const now = Date.now();
  const views = useMemo(() => weatherView(k.weatherWarnings, sources.lanes.all(), k.shipments.values(), now), [k.weatherWarnings, k.shipments, Math.floor(now / 6e4)]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const can = k.canWrite && k.can('WEATHER_WARNING_SET');
  const [queue, setQueue] = useState<WarningQueue>('all');
  const queueOptions: readonly QueueOption<WarningQueue>[] = [
    ['lanes', 'On our lanes', 'Queue: warnings on our lanes', filterWarnings(views, 'lanes').length],
    ['due', 'Shipments due', 'Queue: warnings with shipments due', filterWarnings(views, 'due').length],
    ['idle', 'Touches none', 'Queue: warnings touching none of ours', filterWarnings(views, 'idle').length],
    ['started', 'Under way', 'Queue: warnings under way', filterWarnings(views, 'started').length],
    ['tocome', 'To come', 'Queue: warnings to come', filterWarnings(views, 'tocome').length],
    ['all', 'All warnings', 'Queue: every warning', views.length],
  ];
  const shownViews = queueShown(views, filterWarnings(views, queue), queueOptions.map((o) => o[3]));
  const v = shownViews.find((x) => x.w.id === sel) ?? shownViews.find((x) => !x.idle) ?? shownViews[0] ?? null;
  const summary = weatherSummary(views);
  return (
    <section className="border-b border-line" aria-label="Weather warned ahead">
      <div className="flex flex-wrap items-baseline gap-2 border-b border-line bg-panel px-4 py-2">
        <h2 className="text-[13.5px] font-semibold">Weather warned ahead</h2>
        <span className="text-[12px] text-muted" title={OTHER_DEFINITIONS.weatherDue.definition}>
          From warnings entered by the team, not measured delay, and kept apart from the disruptions above. {summary.onLanes} warning{summary.onLanes === 1 ? '' : 's'} on our lanes · {summary.dueShipments} shipment{summary.dueShipments === 1 ? '' : 's'} due through them.
        </span>
        <span className="ml-auto flex flex-wrap gap-1.5">
          {can && (
            <>
              <Btn kind="line" onClick={() => (setAdding((x) => !x), setImporting(false))}>
                {adding ? 'Close' : 'Add a warning'}
              </Btn>
              <Btn kind="line" onClick={() => (setImporting((x) => !x), setAdding(false))}>
                {importing ? 'Close the import' : 'Import from a sheet'}
              </Btn>
              {k.canSimulate && (
                <Btn
                  kind="line"
                  title="Practice workspace: a made-up heavy rain warning on Pune from tomorrow"
                  onClick={async () => {
                    const w = practiceWarning(Date.now());
                    await k.setWeatherWarnings([w], 'Practice');
                    setSel(w.id);
                    setMsg({ ok: true, t: 'Practice warning added: made up, for trying the screen.' });
                  }}
                >
                  Add a practice warning
                </Btn>
              )}
            </>
          )}
        </span>
      </div>
      <p className="px-4 pt-1.5 text-[12.5px] text-muted" data-testid="weather-summary" title={OTHER_DEFINITIONS.weatherSummary.definition}>
        Summary{k.workspace === 'sandbox' ? ' (simulated)' : ''}: {summary.total} warning{summary.total === 1 ? '' : 's'} · {summary.red} red, {summary.orange} orange, {summary.yellow} yellow · {summary.started} under way, {summary.toCome} to come · {summary.onLanes} on our lanes, {summary.idle} touching none · {summary.dueShipments} shipment{summary.dueShipments === 1 ? '' : 's'} due through them.
      </p>
      <div className="px-4 pt-1.5 text-[12px] text-muted">Warnings are typed in or imported from a sheet (IMD bulletins, port notices, carriers), and come from the forecast source below.</div>
      <FeedSettings />
      {msg && <div className={cx('px-4 pb-1.5 text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')} role="status">{msg.t}</div>}
      {adding && can && <WarningForm onDone={(w, t) => (setMsg({ ok: true, t }), setSel(w.id), setAdding(false))} />}
      {importing && can && (
        <div className="mx-4 mb-3 rounded-[6px] border border-line">
          <Later>
            <SheetImport kinds={['weather']} initial="weather" />
          </Later>
        </div>
      )}
      {!views.length ? (
        <p className="px-4 pb-3 text-[12.5px] text-muted">No weather warnings in force or to come.{!can && ' Entering one needs a contributor or an admin.'}</p>
      ) : (
        <>
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={views.length} shown={shownViews.length} groupLabel="Warning queue" countTestId="weather-queue-count" className="bg-bg px-4 py-2" />
        {!shownViews.length && <p className="bg-bg px-4 pb-3 text-[12.5px] text-muted">No warnings in this queue.</p>}
        <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
          <ul className="bg-bg" aria-label="Weather warnings">
            {shownViews.map((x) => (
              <li key={x.w.id}>
                <button onClick={() => setSel(x.w.id)} className={cx('block w-full border-b border-line2 px-4 py-2.5 text-left', v?.w.id === x.w.id ? 'bg-sel' : 'hover:bg-hover')}>
                  <div className="flex items-start gap-2.5">
                    <i className={cx('mt-[5px] inline-block h-2 w-2 shrink-0 rounded-full', DOT[x.w.level])} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium leading-snug">
                        {WEATHER_KIND_LABEL[x.w.kind]} ({x.w.level}) on {x.w.region}
                      </div>
                      <div className="mt-0.5 text-[12px] text-muted">
                        {windowText(x.w.from, x.w.to)} · {ahead(x)} · {x.idle ? 'touches none of our lanes or shipments' : `${x.due.length} due through it · ${x.lanes.length} lane${x.lanes.length === 1 ? '' : 's'}`}
                      </div>
                      {fromFeed(x.w) && <div className="text-[11.5px] text-muted">Forecast, not an official warning · {CREDIT.text}</div>}
                    </div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <div className="bg-bg">{v && <WarningDetail key={v.w.id} v={v} can={can} onTwin={() => ui.go('twin')} />}</div>
        </div>
        </>
      )}
    </section>
  );
}

function WarningDetail({ v, can, onTwin }: { v: WarningView; can: boolean; onTwin: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const { w } = v;
  const { history, adopted } = useDisruptionHistory();
  // the delay behind this warning: learned from past legs beside the fixed assumption, per port and road lane (#464)
  const learned = useMemo(() => {
    const ports = v.covered.filter((p) => LOC[p]?.kind === 'port' && WEATHER_PORT_H[w.kind][w.level] > 0);
    const roadLegs = [...new Set(v.lanes.flatMap((l) => l.legs.filter((g) => g.how === 'road').map((g) => g.key)))];
    return [
      ...ports.flatMap((loc) => learnedForEffect(history, adopted, { kind: 'port', loc, start: w.from, end: w.to, hours: WEATHER_PORT_H[w.kind][w.level] }, 'WEATHER')),
      ...(roadLegs.length && WEATHER_ROAD_SHARE[w.kind][w.level] ? learnedForEffect(history, adopted, { kind: 'roadlegs', legs: roadLegs, start: w.from, end: w.to, factor: WEATHER_ROAD_SHARE[w.kind][w.level] }, 'WEATHER') : []),
    ];
  }, [history, adopted, v, w]);
  return (
    <div className="space-y-3 p-4">
      <div>
        <div className="text-[12px] text-muted">
          {WEATHER_LEVEL_LABEL[w.level]} · issued by {w.source} {abs(w.issuedAt)} · entered by {k.nameOf(w.by)} ({w.via})
        </div>
        <h3 className="mt-1 text-[16px] font-semibold leading-snug">{v.idle ? `${WEATHER_KIND_LABEL[w.kind]} warning (${w.level}) on ${w.region}` : headline(v)}</h3>
        <p className="mt-1 text-[12.5px] text-muted">
          Covers {v.covered.map((p) => LOC[p]?.name ?? p).join(', ') || 'no place on record'}
          {w.area ? ` and the area within ${w.area.km} km of ${w.area.lat.toFixed(2)}, ${w.area.lon.toFixed(2)}` : ''}.
        </p>
        {fromFeed(w) && (
          <p className="mt-1 text-[12px] text-muted">
            Derived from a forecast by the scheduled worker, not an official warning. <WeatherCredit />
          </p>
        )}
      </div>
      {v.idle ? (
        <p className="text-[12.5px]">It touches none of our lanes and no shipment is due through it, so there is nothing to do.</p>
      ) : (
        <>
          {v.lanes.length > 0 && (
            <div className="text-[12.5px]">
              <span className="font-medium">Lanes: </span>
              {v.lanes.map((l) => `${l.label} (${l.legs.map((g) => (g.how === 'road' ? 'road leg' : g.how === 'port' ? (g.mode === 'air' ? 'airport' : 'port') : 'site')).join(', ')})`).join('; ')}
            </div>
          )}
          {v.due.length ? (
            <table className="w-full text-[12.5px]" aria-label="Shipments due through the warning">
              <thead>
                <tr className="text-left text-[11.5px] text-muted">
                  <th className="py-1 pr-2 font-medium">Shipment</th>
                  <th className="py-1 pr-2 font-medium">Client</th>
                  <th className="py-1 pr-2 font-medium">Where</th>
                  <th className="py-1 font-medium">Expected there</th>
                </tr>
              </thead>
              <tbody>
                {v.due.slice(0, 20).map((d) => (
                  <tr key={d.sid} className="cursor-pointer border-t border-line2 hover:bg-hover" {...rowOpen(() => ui.select(d.sid))}>
                    <td className="mono py-1 pr-2">{d.ref}</td>
                    <td className="py-1 pr-2">{CLIENT[d.clientId]?.short ?? d.clientId}</td>
                    <td className="py-1 pr-2">{d.where}</td>
                    <td className="tnum py-1">{windowText(d.enters, d.leaves + 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[12.5px] text-muted">No shipment in flight is due through it yet; new bookings on these lanes would be.</p>
          )}
          {v.due.length > 20 && <div className="text-[12px] text-muted">and {v.due.length - 20} more</div>}
          <p className="text-[12px] text-muted" title={OTHER_DEFINITIONS.weatherDelay.definition}>
            How much later they would land is not measured. The twin’s stress test (Twin → Stress test) runs this warning as a scenario on its own dates, with the delay it assumes for {WEATHER_KIND_LABEL[w.kind].toLowerCase()} at {w.level} written out.
          </p>
          {learned.length > 0 && (
            <div className="space-y-1.5" aria-label="Delay learned from history, or the assumption">
              <h4 className="text-[12.5px] font-semibold">Delay: learned from history, or the assumption</h4>
              <p className="text-[12px] text-muted">
                Weather on a past leg is recorded without a warning’s kind and level, so a learned figure is for weather at that place or lane in that month, beside the assumption for {WEATHER_KIND_LABEL[w.kind].toLowerCase()} at {w.level}. The stress test uses an adopted learned delay and says so; otherwise it uses the assumption.
              </p>
              {learned.map((l) => (
                <LearnedDelayLine key={l.key} l={l} />
              ))}
            </div>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {!v.idle && (
          <Btn kind="line" onClick={onTwin}>
            Open the twin
          </Btn>
        )}
        {can && (
          <Btn onClick={() => k.withdrawWeatherWarning(w.id)} title="Takes it off the list, for a warning lifted or entered by mistake">
            Withdraw
          </Btn>
        )}
      </div>
    </div>
  );
}

function WarningForm({ onDone }: { onDone: (w: WeatherWarning, t: string) => void }) {
  const k = useKernel();
  const [region, setRegion] = useState('');
  const [places, setPlaces] = useState<string[]>([]);
  const [kind, setKind] = useState<WeatherKind>('rain');
  const [level, setLevel] = useState<WeatherLevel>('orange');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [source, setSource] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const all = useMemo(() => [...LOCATIONS].sort((a, b) => a.name.localeCompare(b.name)), []);
  return (
    <form
      aria-label="New weather warning"
      className="space-y-2 border-b border-line px-4 py-3 text-[12.5px]"
      onSubmit={async (e) => {
        e.preventDefault();
        setErr(null);
        const base = { region: region.trim(), places, kind, level, from: istDate(from), to: istDate(to, true), source: source.trim(), issuedAt: Date.now() };
        const w: WeatherWarning = { id: warningId({ ...base, region: base.region || '-', source: base.source || '-' }), ...base };
        const bad = warningErrors(w);
        if (bad.length) return setErr(bad.join(' '));
        try {
          await k.setWeatherWarnings([w], 'Typed in');
          onDone(w, `Saved: ${WEATHER_KIND_LABEL[kind].toLowerCase()} (${level}) on ${w.region}, ${windowText(w.from, w.to)}.`);
        } catch (x) {
          setErr(x instanceof Error ? x.message : String(x));
        }
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-muted">
          Region
          <input className={cx(field, 'w-48')} value={region} onChange={(e) => setRegion(e.target.value)} placeholder="Pune district" aria-label="Region" />
        </label>
        <label className="text-muted">
          What
          <select className={field} value={kind} onChange={(e) => setKind(e.target.value as WeatherKind)} aria-label="What is coming">
            {WEATHER_KINDS.map((x) => (
              <option key={x} value={x}>
                {WEATHER_KIND_LABEL[x]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-muted">
          Level
          <select className={field} value={level} onChange={(e) => setLevel(e.target.value as WeatherLevel)} aria-label="Level">
            {WEATHER_LEVELS.map((x) => (
              <option key={x} value={x}>
                {WEATHER_LEVEL_LABEL[x]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-muted">
          From
          <input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Valid from" />
        </label>
        <label className="text-muted">
          To
          <input type="date" className={field} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Valid to" />
        </label>
        <label className="text-muted">
          Issued by
          <input className={cx(field, 'w-44')} value={source} onChange={(e) => setSource(e.target.value)} placeholder="IMD Mumbai, 16 Dec bulletin" aria-label="Issued by" />
        </label>
      </div>
      <fieldset>
        <legend className="text-muted">Places it covers</legend>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {all.map((p) => (
            <label key={p.id} className="inline-flex items-center gap-1">
              <input type="checkbox" checked={places.includes(p.id)} onChange={(e) => setPlaces(e.target.checked ? [...places, p.id] : places.filter((x) => x !== p.id))} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex items-center gap-2">
        <Btn kind="solid" type="submit">
          Save the warning
        </Btn>
        <span className="text-muted">Dates are India time; the warning runs to the end of its last day.</span>
      </div>
      {err && <p className="text-red">{err}</p>}
    </form>
  );
}
