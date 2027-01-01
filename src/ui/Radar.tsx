import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { backtest, filterIncidents, KIND_LABEL, truthFor, type Backtest, type Incident, type IncidentQueue } from '@/kernel/radar';
import { sources } from '@/kernel/sources';
import { CLIENT, LOC } from '@/kernel/ref';
import { incidentBrief } from '@/kernel/aitasks';
import { ruleIncidentBrief } from '@/kernel/incidentbrief';
import { Btn, cx, PageHead, rowOpen, Sev, Stat, Waiting } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day, rel } from './format';
import { FirstData } from './FirstData';
import { incidentFacts, SimTrigger, Spark, sevDot } from './RadarBits';
import { WeatherAhead } from './Weather';
import { NewsCheck } from './NewsCheck';

const D = 864e5;
const STEP: Record<string, string> = { port: 'berthing and discharge', customs: 'customs clearance', aircap: 'air uplift', road: 'road delivery', roll: 'sailing' };

export function Radar() {
  const k = useKernel();
  const ui = useUi();
  const r = k.radar;
  const [sel, setSel] = useState<string | null>(ui.radarSel);
  // arriving from a grouped exception row (#510) opens that incident
  useEffect(() => {
    if (ui.radarSel) setSel(ui.radarSel);
  }, [ui.radarSel]);
  const incidents = r?.incidents ?? [];
  const [queue, setQueue] = useState<IncidentQueue>('all');
  const queueOptions: readonly QueueOption<IncidentQueue>[] = [
    ['attention', 'Needs attention', 'Queue: disruptions needing attention', filterIncidents(incidents, 'attention').length],
    ['critical', 'Critical', 'Queue: critical disruptions', filterIncidents(incidents, 'critical').length],
    ['unadvised', 'No carrier word yet', 'Queue: disruptions with no carrier word yet', filterIncidents(incidents, 'unadvised').length],
    ['late', 'Would go late', 'Queue: disruptions that would go late', filterIncidents(incidents, 'late').length],
    ['none', 'None of ours', 'Queue: disruptions touching none of ours', filterIncidents(incidents, 'none').length],
    ['all', 'All disruptions', 'Queue: every disruption', incidents.length],
  ];
  const shownIncidents = queueShown(incidents, filterIncidents(incidents, queue), queueOptions.map((o) => o[3]));
  const inc = shownIncidents.find((i) => i.id === sel) ?? shownIncidents[0] ?? null;
  const exposed = new Set(incidents.flatMap((i) => i.affected.map((a) => a.sid)));
  const unadvised = new Set(incidents.flatMap((i) => i.affected.filter((a) => !a.advised).map((a) => a.sid)));
  const newlyLate = new Set(incidents.flatMap((i) => i.affected.filter((a) => a.willGoLate).map((a) => a.sid)));
  const radarExc = k.exceptions.filter((x) => x.rule === 'RADAR' && (x.state === 'open' || x.state === 'acknowledged')).length;

  return (
    <div className="scroll-y h-full">
      <PageHead
        eyebrow="Radar"
        title={incidents.length ? `${incidents.length} disruption${incidents.length === 1 ? '' : 's'} found, with ${exposed.size} of our shipments heading in` : r ? (r.journeys ? 'No disruptions found' : 'Nothing on the network yet') : 'Building the network picture…'}
        sub={
          k.radarSource === 'network'
            ? `Listening to ${k.panel ? k.panel.ships.length.toLocaleString('en-IN') : '…'} simulated journeys from the wider network through the same ports, plus your own. Sensed ${r ? rel(r.at, Date.now()) : '…'}.`
            : 'Listening only to the shipments in this store. Too few to see most disruptions forming.'
        }
      >
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-control border border-line" role="group" aria-label="What the radar listens to">
          {(
            [
              ['network', 'Whole network'],
              ['tracked', 'Tracked shipments only'],
            ] as const
          ).map(([v, l]) => (
            <button key={v} disabled={!k.canSimulate && v === 'network'} title={!k.canSimulate && v === 'network' ? 'No network feed is connected in Live yet; the only one today is simulated' : undefined} onClick={() => k.setRadarSource(v)} className={cx('h-7 px-2.5 text-body', k.radarSource === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
        <Btn kind="line" onClick={() => ui.go('globe')}>
          See it on the globe
        </Btn>
      </PageHead>
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Disruptions found" value={incidents.length} tone={incidents.some((i) => i.severity === 'critical') ? 'red' : undefined} sub={r ? `${r.scanned} place and carrier series watched` : 'sensing…'} />
        <Stat label="Our shipments heading in" value={exposed.size} sub={`${unadvised.size} with no word yet from the carrier`} />
        <Stat label="Would be delivered late" value={newlyLate.size} tone={newlyLate.size ? 'amber' : undefined} sub={`${radarExc} early warning${radarExc === 1 ? '' : 's'} open in Exceptions`} />
        <Stat label="Network watched" value={(r?.journeys ?? 0).toLocaleString('en-IN')} sub={k.radarSource === 'network' ? 'journeys: tracked and simulated wider network' : 'tracked shipments only'} />
      </div>

      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,400px)_minmax(0,1fr)]">
        <section className="bg-bg">
          {!incidents.length && (
            <div className="space-y-1 px-4 py-6">
              <div className="text-[14px] font-semibold">{r ? (r.journeys ? 'Nothing unusual right now' : 'Nothing to watch yet') : <Waiting inline className="text-ink">Building the network picture…</Waiting>}</div>
              {r && !r.journeys && (
                <div className="text-muted">
                  The radar learns what is normal from journeys, and there are none here. <FirstData practice="Load the demo data to start." />
                </div>
              )}
              {!!r?.journeys && <div className="text-muted">Every port, customs point, air gateway, road corridor and carrier is within its own recent normal. {k.canSimulate && 'Trigger a disruption below to watch the radar find it, or replay the last 14 days on the globe.'}</div>}
            </div>
          )}
          {!!incidents.length && (
            <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={incidents.length} shown={shownIncidents.length} groupLabel="Disruption queue" countTestId="radar-queue-count" className="border-b border-line2 px-4 py-2" />
          )}
          {!!incidents.length && !shownIncidents.length && <p className="px-4 py-3 text-[12.5px] text-muted">No disruptions in this queue.</p>}
          {shownIncidents.map((i) => (
            <button key={i.id} onClick={() => (setSel(i.id), ui.setRadarSel(i.id))} className={cx('block w-full border-b border-line2 px-4 py-3 text-left', inc?.id === i.id ? 'bg-sel' : 'hover:bg-hover')}>
              <div className="flex items-start gap-2.5">
                <i className={cx('mt-[5px] inline-block h-2 w-2 shrink-0 rounded-full', sevDot(i.severity))} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium leading-snug">{i.title}</div>
                  <div className="mt-0.5 text-[12px] text-muted">
                    +{Math.round(i.excessH)} h {i.kind === 'carrier' ? 'behind peers over 30 days' : `over normal · since ${day(i.startedAt)}`} · {i.affected.length} of ours {i.kind === 'carrier' ? 'on its legs' : 'heading in'}
                  </div>
                </div>
                <Spark inc={i} />
              </div>
            </button>
          ))}
          <div className="p-4">
            <SimTrigger />
          </div>
        </section>
        <section className="bg-bg">{inc ? <IncidentDetail key={inc.id} inc={inc} /> : <Pulse />}</section>
      </div>
      {/* forecast warnings, apart from the measured disruptions above (#418) */}
      <div className="border-t border-line">
        <WeatherAhead />
        <NewsCheck />
      </div>
      {inc && (
        <div className="border-t border-line">
          <Pulse />
        </div>
      )}
      <AnswerKey />
    </div>
  );
}

function IncidentDetail({ inc }: { inc: Incident }) {
  const k = useKernel();
  const ui = useUi();
  const [brief, setBrief] = useState<string | null>(null);
  const [briefBy, setBriefBy] = useState<'rules' | 'claude'>('rules');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const grouped = k.exceptions.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && inc.affected.some((a) => a.sid === x.shipmentId));
  const W = sources.truth;
  const truth = W ? truthFor(W, inc) : null;
  const triggered = truth?.shock && k.overlays.some((o) => o.loc === truth.shock!.loc && Math.abs(o.start - truth.shock!.start) < 1000);
  return (
    <div className="space-y-4 p-4">
      <div>
        <div className="flex items-center gap-2">
          <Sev s={inc.severity} />
          <span className="text-[12px] text-muted">
            {KIND_LABEL[inc.kind]} · {inc.kind === 'carrier' ? '30-day comparison' : `first seen ${day(inc.startedAt)}`} · confidence z = {inc.z}
          </span>
        </div>
        <h2 className="mt-1 text-[18px] font-semibold leading-snug">{inc.title}</h2>
        <p className="mt-1 max-w-[70ch] text-[13px]">
          {inc.kind === 'carrier' ? (
            <>
              Over the last 30 days, {inc.n} of this carrier’s legs added <b className="tnum">{inc.excessH} h</b> more delay than other carriers on the same lanes in the same weeks. That rules out the ports and the weather: it is the carrier.
            </>
          ) : (
            <>
              {inc.n} shipments due there between {day(inc.windowFrom)} and {day(inc.windowTo)} are running <b className="tnum">{inc.excessH} h</b> over what is normal for this place ({inc.normalH} h), after allowing for each carrier’s usual performance.{' '}
              {inc.nEst > 0 && `${inc.nEst} of those readings are carriers’ own revised estimates. `}
              {inc.nSilent > 0 && `${inc.nSilent} are overdue with nothing reported at all.`}
            </>
          )}
        </p>
      </div>

      {inc.series.length > 1 && <Evidence inc={inc} />}

      <div>
        <div className="mb-1 flex items-baseline gap-2">
          <h3 className="text-[13px] font-semibold">Blast radius</h3>
          <span className="text-[12px] text-muted">
            {inc.affected.length} tracked shipments for {inc.clients.map((c) => CLIENT[c]?.short ?? c).join(', ') || 'no clients'} · {inc.unadvised} not yet advised · {inc.newlyLate} would go late
          </span>
        </div>
        {inc.affected.length ? (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 pr-2 font-medium">Shipment</th>
                <th className="py-1 pr-2 font-medium">Client</th>
                <th className="py-1 pr-2 font-medium">Reaches it</th>
                <th className="py-1 pr-2 font-medium">Expected extra</th>
                <th className="py-1 pr-2 font-medium">Carrier says</th>
                <th className="py-1 font-medium">Outcome</th>
              </tr>
            </thead>
            <tbody>
              {inc.affected.slice(0, 14).map((a) => (
                <tr key={a.sid} className="cursor-pointer border-t border-line2 hover:bg-hover" {...rowOpen(() => ui.select(a.sid))}>
                  <td className="mono py-1 pr-2">{a.ref}</td>
                  <td className="py-1 pr-2">
                    {CLIENT[a.clientId]?.short}
                    {a.premium && <span className="ml-1 rounded-[3px] bg-aibg px-1 text-[10.5px] text-ai">premium</span>}
                  </td>
                  <td className="tnum py-1 pr-2">{day(a.dueAt)}</td>
                  <td className="tnum py-1 pr-2">{a.advised ? '—' : `+${Math.round(a.addH)} h`}</td>
                  <td className={cx('py-1 pr-2', a.advised ? 'text-muted' : 'text-amber')}>{a.advised ? 'Revised its estimate' : 'Nothing yet'}</td>
                  <td className={cx('py-1', a.alreadyLate ? 'text-red' : a.willGoLate ? 'text-amber' : 'text-muted')}>{a.alreadyLate ? 'Already late' : a.willGoLate ? 'Would go late' : 'Still inside its window'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="text-[12.5px] text-muted">None of the tracked shipments are due through here while it lasts.</div>
        )}
        {inc.affected.length > 14 && <div className="mt-1 text-[12px] text-muted">and {inc.affected.length - 14} more</div>}
        {grouped.length > 0 && (
          <div className="mt-2 text-[12.5px] text-muted">
            {grouped.length} open exceptions on these shipments belong to this one incident.{' '}
            <button className="text-ai underline" onClick={() => ui.go('exceptions')}>
              Open the queue
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Btn busy={!!busy}
          kind="ai"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            ctl.current = new AbortController();
            try {
              setBrief(await incidentBrief(incidentFacts(inc, (c) => CLIENT[c]?.name ?? c), ctl.current.signal));
              setBriefBy('claude');
            } catch {
              if (!ctl.current.signal.aborted) {
                setBrief(ruleIncidentBrief(inc, (c) => CLIENT[c]?.name ?? c, k.canSimulate));
                setBriefBy('rules');
                setErr('AI was unavailable; a rule-based draft is shown.');
              }
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Writing…' : brief ? 'Rewrite the incident brief' : 'Write an incident brief'}
        </Btn>
        {inc.loc && (
          <Btn kind="line" onClick={() => ui.go('globe')}>
            See it on the globe
          </Btn>
        )}
        {err && <span className="text-[12.5px] text-red">{err}</span>}
      </div>
      {brief && (
        <div className="rounded-[5px] border border-line bg-aibg p-3">
          <div className="mb-1 flex items-center gap-2 text-[11.5px] text-ai">
            {briefBy === 'claude' ? 'Drafted by Claude from the evidence above.' : 'Drafted by rules from the evidence above.'} Check before sending.
            <button
              className="ml-auto underline"
              onClick={() => {
                try {
                  navigator.clipboard.writeText(brief).catch(() => {});
                } catch {
                  /* clipboard unavailable */
                }
              }}
            >
              Copy
            </button>
          </div>
          <div className="whitespace-pre-wrap text-[13px] leading-[1.5]">{brief}</div>
        </div>
      )}
      {truth && (
        <div className="rounded-[5px] border border-dashed border-line px-3 py-2 text-[12.5px] text-muted">
          <span className="font-medium text-ink">Answer key. </span>
          The radar cannot see this, but the simulator knows.{' '}
          {truth.shock ? (
            <>
              There really is a {truth.shock.kind.toLowerCase()} at {LOC[truth.shock.loc]?.name}: it began {day(truth.shock.start)} and runs to {day(truth.shock.end)}
              {triggered ? ' (the one triggered from this page)' : ''}.{' '}
            </>
          ) : null}
          For these arrivals the hidden world peaks at {truth.excessH >= 0 ? '+' : '−'}
          {Math.abs(Math.round(truth.excessH))} h against its own recent normal.
          {!truth.shock && truth.excessH < 5 && ' That is close to normal, so this is a cluster of individual delays, not a systemic event.'}
        </div>
      )}
      {inc.kind === 'carrier' && inc.party && W && (
        <div className="rounded-[5px] border border-dashed border-line px-3 py-2 text-[12.5px] text-muted">
          <span className="font-medium text-ink">Answer key. </span>
          {W.decliner() === inc.party ? 'This is the carrier the simulator is quietly degrading.' : `In the hidden world this carrier’s delay factor is ${W.carrier(inc.party, Date.now()).toFixed(2)}× (1.00 is average); it is not the one being deliberately degraded.`}
        </div>
      )}
    </div>
  );
}

/** hours over normal, daily, last 30 days, with the alert threshold */
function Evidence({ inc }: { inc: Incident }) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(640);
  const [hv, setHv] = useState<number | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(() => ref.current && setW(Math.max(280, ref.current.clientWidth)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const hgt = 170,
    p = { l: 38, r: 12, t: 10, b: 22 };
  const pts = inc.series;
  const hi = Math.max(inc.thresholdH * 1.4, ...pts.map((q) => q.h)) * 1.08;
  const lo = Math.min(0, ...pts.map((q) => q.h));
  const X = (i: number) => p.l + (i / (pts.length - 1)) * (w - p.l - p.r);
  const Y = (v: number) => p.t + (1 - (v - lo) / (hi - lo)) * (hgt - p.t - p.b);
  const ticks = [0, Math.round(hi / 2 / 5) * 5, Math.round(hi / 5) * 5].filter((v, i, a) => a.indexOf(v) === i && v <= hi);
  const col = inc.severity === 'critical' ? 'var(--red)' : 'var(--amber)';
  return (
    <div>
      <div className="flex items-baseline gap-2">
        <h3 className="text-[13px] font-semibold">Hours over normal at {inc.place}</h3>
        <span className="text-[12px] text-muted">daily, last 30 days, as the network knew it at the time</span>
      </div>
      <svg ref={ref} width="100%" height={hgt} role="img" aria-label={`Hours over normal at ${inc.place}, last 30 days`} onMouseLeave={() => setHv(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={p.l} x2={w - p.r} y1={Y(v)} y2={Y(v)} stroke="var(--grid)" />
            <text x={p.l - 6} y={Y(v) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--muted)">
              {v}
            </text>
          </g>
        ))}
        <line x1={p.l} x2={w - p.r} y1={Y(inc.thresholdH)} y2={Y(inc.thresholdH)} stroke="var(--axis)" strokeDasharray="4 3" />
        <text x={p.l + 4} y={Y(inc.thresholdH) - 4} textAnchor="start" fontSize="10.5" fill="var(--muted)">
          alert level {inc.thresholdH} h
        </text>
        {[0, 10, 20, 30].map((i) => (
          <text key={i} x={X(i)} y={hgt - 6} textAnchor={i === 0 ? 'start' : i === 30 ? 'end' : 'middle'} fontSize="10.5" fill="var(--muted)">
            {day(pts[i].t)}
          </text>
        ))}
        <polyline fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" points={pts.map((q, i) => `${X(i)},${Y(q.h)}`).join(' ')} />
        <circle cx={X(pts.length - 1)} cy={Y(pts[pts.length - 1].h)} r="4" fill={col} stroke="var(--bg)" strokeWidth="2" />
        {pts.map((_q, i) => (
          <rect key={i} x={X(i) - (w - p.l - p.r) / 60} y={p.t} width={(w - p.l - p.r) / 30} height={hgt - p.t - p.b} fill="transparent" onMouseEnter={() => setHv(i)} />
        ))}
        {hv != null && (
          <g pointerEvents="none">
            <line x1={X(hv)} x2={X(hv)} y1={p.t} y2={hgt - p.b} stroke="var(--axis)" />
            <circle cx={X(hv)} cy={Y(pts[hv].h)} r="4" fill={col} stroke="var(--bg)" strokeWidth="2" />
            <text x={Math.min(w - 110, Math.max(p.l + 4, X(hv) + 8))} y={p.t + 11} fontSize="11.5" fill="var(--ink)">
              {day(pts[hv].t)}: {pts[hv].h >= 0 ? '+' : '−'}
              {Math.abs(pts[hv].h)} h
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/** every place the network passes through: what is being added there now against its normal */
function Pulse() {
  const k = useKernel();
  const rows = useMemo(() => {
    const best = new Map<string, NonNullable<typeof k.radar>['levels'][number]>();
    for (const l of k.radar?.levels ?? []) {
      if (l.kind === 'roll') continue;
      const key = `${l.loc}|${l.kind}`;
      const cur = best.get(key);
      if (!cur || l.excessH > cur.excessH) best.set(key, l);
    }
    return [...best.values()].sort((a, b) => b.excessH - a.excessH).slice(0, 9);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.radar]);
  if (!rows.length) return <div className="p-4 text-[12.5px] text-muted">The network pulse appears once the radar has enough history for each place.</div>;
  const max = Math.max(20, ...rows.map((r) => Math.max(r.nowH, r.normalH)));
  return (
    <div className="p-4">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="text-[13px] font-semibold">Network pulse</h3>
        <span className="text-[12px] text-muted">hours of delay being added at each place now; the tick marks what is normal there</span>
      </div>
      <div className="mt-2 space-y-[5px]">
        {rows.map((r) => (
          <div key={`${r.loc}${r.kind}${r.code}`} className="grid grid-cols-[minmax(0,230px)_minmax(0,1fr)_64px] items-center gap-3 text-[12.5px]" title={`${LOC[r.loc]?.name}: ${r.nowH} h now, ${r.normalH} h normal, ${r.n} shipments`}>
            <span className="truncate">
              {LOC[r.loc]?.name} <span className="text-muted">· {STEP[r.kind]}</span>
            </span>
            <span className="relative h-[12px]">
              <span className="absolute left-0 top-0 block h-full rounded-r-[4px]" style={{ width: `${Math.max(0.5, (Math.max(0, r.nowH) / max) * 100)}%`, background: r.flagged ? 'var(--red)' : r.excessH >= 8 ? 'var(--amber)' : 'var(--s1)' }} />
              <span className="absolute top-[-3px] block h-[18px] w-[2px] bg-ink" style={{ left: `${(Math.max(0, r.normalH) / max) * 100}%` }} />
            </span>
            <span className="tnum text-right">
              {Math.round(r.nowH)} h{r.flagged ? ' ⚑' : ''}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--s1)' }} /> within normal
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-3 rounded-sm bg-amber" /> raised
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block h-2 w-3 rounded-sm bg-red" /> flagged as an incident ⚑
        </span>
      </div>
    </div>
  );
}

/** score the radar against what the simulator knows really happened */
function AnswerKey() {
  const k = useKernel();
  const [bt, setBt] = useState<Backtest | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!k.radarIndex || !sources.truth) return;
    setBusy(true);
    try {
      setBt(await backtest(k.radarIndex, sources.truth, Date.now(), 60));
    } finally {
      setBusy(false);
    }
  };
  const scored = bt?.shocks.filter((s) => s.trafficked) ?? [];
  if (!sources.truth || !k.canSimulate) return null; // real data has no answer key
  return (
    <div className="border-t border-line bg-panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">Does it work? Score it against the answer key</div>
          <div className="max-w-[90ch] text-[12.5px] text-muted">
            Because the world here is simulated, the true strikes, storms and outages are known. This replays the radar day by day over the last 60 days, seeing only what had been reported by each day, and checks it against what really happened. A real deployment has no answer key; this is how to earn trust before one.
          </div>
        </div>
        <Btn busy={!!busy} kind="line" disabled={busy || !k.radarIndex} onClick={run}>
          {busy ? 'Replaying 60 days…' : bt ? 'Score again' : 'Score the last 60 days'}
        </Btn>
      </div>
      {bt && (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
          <div className="grid grid-cols-2 gap-3 self-start">
            <div>
              <div className="text-[11.5px] text-muted">Real events caught</div>
              <div className="tnum text-[24px] font-semibold leading-tight">
                {bt.caught} of {bt.total}
              </div>
            </div>
            <div>
              <div className="text-[11.5px] text-muted">Typical time to catch</div>
              <div className="tnum text-[24px] font-semibold leading-tight">{bt.medianDelayD == null ? '—' : Math.abs(bt.medianDelayD) < 0.5 ? 'Same day' : bt.medianDelayD < 0 ? `${Math.abs(bt.medianDelayD)} d early` : `${bt.medianDelayD} d`}</div>
            </div>
            <div className="col-span-2">
              <div className="text-[11.5px] text-muted">Alarms that were real</div>
              <div className="tnum text-[24px] font-semibold leading-tight">{bt.precision == null ? '—' : `${Math.round(bt.precision * 100)}%`}</div>
              <div className="text-[11.5px] text-muted">
                {bt.trueDays} of {bt.incidentDays} incident-days had the hidden world truly elevated or an event under way. The rest were clusters of unrelated delays.
              </div>
            </div>
          </div>
          <table className="w-full self-start text-[12.5px]">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 pr-2 font-medium">What really happened</th>
                <th className="py-1 pr-2 font-medium">Started</th>
                <th className="py-1 pr-2 font-medium">Lasted</th>
                <th className="py-1 font-medium">Radar</th>
              </tr>
            </thead>
            <tbody>
              {scored.map((s, i) => (
                <tr key={i} className="border-t border-line2">
                  <td className="py-1 pr-2">
                    {s.shock.kind} at {LOC[s.shock.loc]?.name ?? s.shock.loc}
                  </td>
                  <td className="tnum py-1 pr-2">{day(s.shock.start)}</td>
                  <td className="tnum py-1 pr-2">{Math.max(1, Math.round((s.shock.end - s.shock.start) / D))} d</td>
                  <td className={cx('py-1', s.caught ? 'text-ok' : 'text-red')}>{s.caught ? (Math.abs(s.delayD!) < 0.5 ? 'Flagged the day it began' : s.delayD! < 0 ? `Flagged ${Math.abs(s.delayD!)} d before it began, from carriers’ revised schedules` : `Flagged ${s.delayD} d after it began`) : 'Missed'}</td>
                </tr>
              ))}
              {!scored.length && (
                <tr>
                  <td colSpan={4} className="py-2 text-muted">
                    No strikes, storms or outages hit a place this network uses in the last 60 days.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="text-[11.5px] text-muted lg:col-span-2">
            Not scored: {bt.shocks.length - scored.length} events at places with no arriving traffic in this network (nothing to detect them with). Carrier decline is checked separately in each carrier incident.
          </div>
        </div>
      )}
    </div>
  );
}
