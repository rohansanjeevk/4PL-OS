// The client portal (#12): the page a client user sees after signing in, in place of the app. It reads only
// the client-safe copy of the live event log for their own client (`client_events`, kernel/portal.ts), so it
// holds no costs, carriers' rates, margins, other clients or practice data. Its only writes are a client's own
// quote requests and answers (#188), forecast comments (#1043), and warehouse notices and dispatch requests (#516),
// each through a database function that forces the client to their own.
import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { KernelEvent } from '@/kernel/types';
import { answerPortalQuote, clientEvents, proposePortalForecast, createTrackingLink, listTrackingLinks, portalReference, requestPortalDispatch, requestPortalQuote, revokeTrackingLink, sendPortalNotice, trackingLinkFor, type ClientMembership } from '@/kernel/providers/supabase';
import { PortalAsk } from './PortalAsk';
import { PortalCustody } from './PortalCustody';
import { TrackingLink, type TrackingApi } from './TrackingLink';
import { bandsFor } from '@/kernel/tracklink';
import type { Calibration } from '@/kernel/conformal';
import { applyPortalReference, portalQuotes, readPortalReference, type PortalQuote } from '@/kernel/portalquote';
import { laneName } from '@/kernel/quote';
import { sharedStatements } from '@/kernel/recovery';
import { scorecardLines, sharedPacks, sharedReports } from '@/kernel/clientreport';
import { QuoteRequestForm } from './QuoteRequestForm';
import { PortalWarehouse, storesHere, type OnDispatch, type OnNotice } from './PortalWarehouse';
import { PortalForecastPanel, type OnPropose } from './PortalForecast';
import { portalForecast } from '@/kernel/demand';
import { portalCalibration, portalCsv, portalSheet, portalView, withRange, type PortalView } from '@/kernel/portal';
import { ExportXlsx } from './xlsx';
import { fmtKg, partsText } from '@/kernel/carbon';
import { CLIENT, MODE_LABEL } from '@/kernel/ref';
import { MEASURE } from '@/kernel/metrics';
import { nextStepTimeNote, type TrackRow } from '@/kernel/client';
import { Btn, cx, Empty, ModeIcon, Stat, Waiting } from './bits';
import { abs, day, signedH } from './format';

const PICK_KEY = 'fourpl.portal';
const DAYS = 90;
type Show = 'open' | 'delivered' | 'all';
type Tab = 'shipments' | 'updates' | 'quotes' | 'statements' | 'reports' | 'forecast' | 'warehouse';
type Load = { s: 'loading' } | { s: 'error'; message: string } | { s: 'ready'; events: KernelEvent[]; at: number; lanesError?: string };

const keyOf = (m: ClientMembership) => `${m.teamId}|${m.clientId}`;
const nameOf = (m: ClientMembership) => CLIENT[m.clientId]?.name ?? m.clientId;

export function ClientPortal({ sb, members, email, onSignOut }: { sb: SupabaseClient; members: ClientMembership[]; email: string; onSignOut: () => void }) {
  const [pick, setPick] = useState(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(PICK_KEY);
    } catch {
      /* storage unavailable */
    }
    return members.find((m) => keyOf(m) === saved) ?? members[0];
  });
  const [load, setLoad] = useState<Load>({ s: 'loading' });
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    // the team's lanes open to this client (#380); without them the quote form offers no routes
    const lanes = portalReference(sb, pick.teamId).then(
      (x) => (applyPortalReference(readPortalReference(x)), undefined),
      (e) => (applyPortalReference({ lanes: [], places: [] }), (e as Error)?.message ?? String(e)),
    );
    Promise.all([clientEvents(sb, pick.teamId, pick.clientId), lanes])
      .then(([events, lanesError]) => alive && setLoad({ s: 'ready', events, at: Date.now(), ...(lanesError ? { lanesError } : {}) }))
      .catch((e) => alive && setLoad({ s: 'error', message: e?.message ?? String(e) }));
    return () => {
      alive = false;
    };
  }, [sb, pick, tick]);

  // new steps arrive live; row-level security decides which ones this person receives
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ch = sb
      .channel(`portal-${pick.teamId}-${pick.clientId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'client_events', filter: `client_id=eq.${pick.clientId}` }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => setTick((t) => t + 1), 1500);
      })
      .subscribe();
    const clock = setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      clearTimeout(timer);
      clearInterval(clock);
      void sb.removeChannel(ch);
    };
  }, [sb, pick]);

  const view = useMemo(() => (load.s === 'ready' ? portalView(load.events, pick.clientId, now, DAYS) : null), [load, pick.clientId, now]);
  // tracking links for a consignee (#382), with arrival ranges from this client's own deliveries
  const cal = useMemo(() => (load.s === 'ready' ? portalCalibration(load.events, pick.clientId, Date.now()) : null), [load, pick.clientId]);
  const tracking = useMemo<TrackingApi>(
    () => ({
      create: (shipmentId, opts) => createTrackingLink(sb, pick.teamId, shipmentId, opts),
      list: (shipmentId) => listTrackingLinks(sb, pick.teamId, shipmentId),
      revoke: (id) => revokeTrackingLink(sb, id),
      url: trackingLinkFor,
    }),
    [sb, pick.teamId],
  );

  const choose = (k: string) => {
    const m = members.find((x) => keyOf(x) === k);
    if (!m) return;
    try {
      localStorage.setItem(PICK_KEY, k);
    } catch {
      /* storage unavailable */
    }
    setLoad({ s: 'loading' });
    setPick(m);
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-4 py-2">
        <div className="text-[14px] font-semibold">4PL OS</div>
        <h1 className="text-[14px]">{nameOf(pick)}: your shipments</h1>
        {members.length > 1 && (
          <select aria-label="Organisation" className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={keyOf(pick)} onChange={(e) => choose(e.target.value)}>
            {members.map((m) => (
              <option key={keyOf(m)} value={keyOf(m)}>
                {nameOf(m)}
              </option>
            ))}
          </select>
        )}
        <span className="ml-auto text-[12px] text-muted">Signed in as {pick.displayName ? `${pick.displayName} (${email})` : email}</span>
        <Btn kind="line" onClick={() => setTick((t) => t + 1)}>
          Refresh
        </Btn>
        <Btn kind="line" onClick={onSignOut}>
          Sign out
        </Btn>
      </header>
      <main className="min-h-0 flex-1">
        {load.s === 'loading' && <Waiting className="px-4 py-6 text-[13px]">Loading your shipments…</Waiting>}
        {load.s === 'error' && <p className="px-4 py-6 text-[13px] text-red">Your shipments could not be loaded: {load.message}</p>}
        {view && load.s === 'ready' && (
          <Portal
            view={view}
            events={load.events}
            now={now}
            loadedAt={load.at}
            lanesError={load.lanesError}
            tracking={cal ? { api: tracking, cal } : undefined}
            custody={{ sb, teamId: pick.teamId }}
            onRequest={async (r) => {
              const { clientId: _c, ...rest } = r;
              await requestPortalQuote(sb, pick.teamId, rest);
              setTick((t) => t + 1);
            }}
            onAnswer={async (quoteId, version, answer, reason) => {
              await answerPortalQuote(sb, pick.teamId, quoteId, version, answer, reason);
              setTick((t) => t + 1);
            }}
            onPropose={async (p) => {
              await proposePortalForecast(sb, pick.teamId, p);
              setTick((t) => t + 1);
            }}
            onNotice={async (n) => {
              await sendPortalNotice(sb, pick.teamId, n);
              setTick((t) => t + 1);
            }}
            onDispatch={async (r) => {
              await requestPortalDispatch(sb, pick.teamId, r);
              setTick((t) => t + 1);
            }}
          />
        )}
      </main>
    </div>
  );
}

type OnRequest = (r: import('@/kernel/portalquote').QuoteRequest) => Promise<void>;
type OnAnswer = (quoteId: string, version: number, answer: 'accepted' | 'declined', reason?: string) => Promise<void>;

type Tracking = { api: TrackingApi; cal: Calibration };
type Custody = { sb: SupabaseClient; teamId: string };
function Portal({ view, events, now, loadedAt, lanesError, tracking, custody, onRequest, onAnswer, onPropose, onNotice, onDispatch }: { view: PortalView; events: KernelEvent[]; now: number; loadedAt: number; lanesError?: string; tracking?: Tracking; custody?: Custody; onRequest: OnRequest; onAnswer: OnAnswer; onPropose: OnPropose; onNotice: OnNotice; onDispatch: OnDispatch }) {
  const [tab, setTab] = useState<Tab>('shipments');
  const quotes = useMemo(() => portalQuotes(events, view.clientId, now), [events, view.clientId, now]);
  const waiting = quotes.filter((q) => q.status === 'offered').length;
  const statements = useMemo(() => sharedStatements(events, view.clientId), [events, view.clientId]);
  const reports = useMemo(() => sharedReports(events, view.clientId), [events, view.clientId]);
  const packs = useMemo(() => sharedPacks(events, view.clientId), [events, view.clientId]);
  const stores = useMemo(() => storesHere(events, view.clientId), [events, view.clientId]);
  const forecast = useMemo(() => portalForecast(events, view.clientId), [events, view.clientId]);
  const download = () => {
    const blob = new Blob([portalCsv(events, view.clientId, now, DAYS)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `shipments-${new Date(view.from).toISOString().slice(0, 10)}-to-${new Date(now).toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const late = view.rows.filter((r) => !r.delivered && r.lateH >= 24).length;
  return (
    <>
      <section aria-label="Summary" className="stat-row border-b border-line bg-raise">
        <Stat label="In transit" value={view.open} sub={late ? `${late} expected a day or more after plan` : 'none expected a day or more late'} tone={late ? 'amber' : undefined} />
        <Stat label={`On time, last ${DAYS} days`} value={view.onTime.value == null ? '–' : MEASURE.onTime.format(view.onTime.value)} sub={view.onTime.value == null ? 'no deliveries yet' : `${withRange('onTime', view.onTime)}, ${view.delivered.value} delivered`} />
        <Stat label="Median delivery against plan" value={view.delay.value == null ? '–' : MEASURE.delay.format(view.delay.value)} sub={view.delay.value == null ? 'no deliveries yet' : withRange('delay', view.delay)} />
        <Stat label={`Emissions, last ${DAYS} days (estimate)`} value={view.co2.value == null ? '–' : MEASURE.co2.format(view.co2.value)} sub={view.co2Measured.value == null ? 'from distance, weight and standard factors, not measured' : `from standard factors; a further ${MEASURE.co2Measured.format(view.co2Measured.value)} is on carrier figures, not added`} />
      </section>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <div className="flex flex-wrap gap-1" role="tablist">
          {(
            [
              ['shipments', `Shipments (${view.rows.length})`],
              ['updates', `Updates from your team (${view.updates.length})`],
              ['quotes', waiting ? `Quotes (${waiting} to answer)` : `Quotes (${quotes.length})`],
              ...(stores ? ([['warehouse', 'Warehouse']] as [Tab, string][]) : []),
              ...(reports.length || packs.length ? ([['reports', `Service reports (${reports.length + packs.length})`]] as [Tab, string][]) : []),
              ...(forecast ? ([['forecast', `Demand forecast (${forecast.cycle})`]] as [Tab, string][]) : []),
              ...(statements.length ? ([['statements', `Recovery statements (${statements.length})`]] as [Tab, string][]) : []),
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('h-7 rounded-control px-2.5 text-body', tab === t ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[12px] text-muted">Updated {abs(loadedAt)}</span>
        <Btn kind="line" onClick={download} disabled={!view.delivered.value && !view.open}>
          Download shipments (CSV)
        </Btn>
        {(view.delivered.value || view.open) ? <ExportXlsx label="Download shipments (Excel)" spec={() => portalSheet(events, view.clientId, Date.now(), DAYS)} /> : null}
      </div>
      {custody && tab === 'shipments' && <PortalAsk sb={custody.sb} teamId={custody.teamId} clientId={view.clientId} />}
      {tab === 'shipments' ? <Shipments view={view} now={now} tracking={tracking} custody={custody} /> : tab === 'updates' ? <Updates view={view} /> : tab === 'warehouse' ? <PortalWarehouse events={events} clientId={view.clientId} now={now} onNotice={onNotice} onDispatch={onDispatch} /> : tab === 'statements' ? <Statements statements={statements} /> : tab === 'reports' ? <Reports reports={reports} packs={packs} /> : tab === 'forecast' && forecast ? <PortalForecastPanel forecast={forecast} onPropose={onPropose} /> : <Quotes clientId={view.clientId} quotes={quotes} now={now} lanesError={lanesError} onRequest={onRequest} onAnswer={onAnswer} />}
      <p className="px-4 pb-6 pt-2 text-[11.5px] text-muted">
        Live shipments only. Times are in your time zone; expected times of shipments in transit are forecasts. On time means within the mode&apos;s grace of the planned delivery, and the ranges say how sure each figure is with this many shipments.
        Emissions are estimates from indicative factors per mode, on the structure of ISO 14083, not figures reported by carriers.
      </p>
    </>
  );
}

function Shipments({ view, now, tracking, custody }: { view: PortalView; now: number; tracking?: Tracking; custody?: Custody }) {
  const [show, setShow] = useState<Show>('open');
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const match = (r: TrackRow) => !query || [r.ref, r.from, r.to, ...Object.values(r.refs)].some((x) => x.toLowerCase().includes(query));
  const shown = view.rows.filter((r) => (show === 'all' || (show === 'open') !== r.delivered) && match(r));
  return (
    <div className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px]">
        <div className="flex gap-1" role="group" aria-label="Which shipments">
          {(
            [
              ['open', 'In transit'],
              ['delivered', 'Delivered'],
              ['all', 'All'],
            ] as [Show, string][]
          ).map(([s, label]) => (
            <button key={s} aria-pressed={show === s} onClick={() => setShow(s)} className={cx('h-7 rounded-[4px] px-2.5', show === s ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {label}
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-1.5 text-muted">
          Find
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, PO, container or place" aria-label="Find a shipment" className="h-7 w-[min(260px,60vw)] rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[12.5px]" />
        </label>
      </div>
      {shown.length === 0 ? (
        <Empty title={query ? 'No shipment matches' : show === 'open' ? 'Nothing in transit' : 'No shipments yet'}>
          {query ? 'Try another reference.' : 'Shipments your logistics team books for you appear here as soon as they are created.'}
        </Empty>
      ) : (
        <div className="scroll-x">
          <table className="w-full text-[12.5px]" aria-label="Your shipments">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 pr-2 font-normal">Shipment</th>
                <th className="pr-2 font-normal">Route</th>
                <th className="pr-2 font-normal">Status</th>
                <th className="pr-2 font-normal">Planned delivery</th>
                <th className="pr-2 font-normal">Expected or delivered</th>
                <th className="pr-2 text-right font-normal">Against plan</th>
                <th className="pr-2 font-normal">Latest step</th>
                <th className="pr-2 font-normal">Next step</th>
                <th className="pr-2 text-right font-normal">{shown.some((r) => r.co2MeasuredKg > 0) ? 'CO2e' : 'CO2e (estimate)'}</th>
                <th className="font-normal">References</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b border-line align-top">
                  <td className="py-1.5 pr-2">
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <ModeIcon m={r.mode} />
                      <span className="mono">{r.ref}</span>
                      <span className="sr-only">{MODE_LABEL[r.mode]}</span>
                    </span>
                    {tracking && <TrackingLink api={tracking.api} shipmentId={r.id} bands={bandsFor(tracking.cal, r.mode)} deliveredAt={r.delivered ? r.expectedDelivery : undefined} now={now} />}
                    {custody && <PortalCustody sb={custody.sb} teamId={custody.teamId} shipmentId={r.id} shipmentRef={r.ref} />}
                  </td>
                  <td className="pr-2">
                    {r.from} → {r.to}
                  </td>
                  <td className="pr-2">
                    {r.status}
                    {view.pod.has(r.id) && <span className="text-muted"> · proof of delivery received</span>}
                  </td>
                  <td className="tnum pr-2">{abs(r.plannedDelivery)}</td>
                  <td className="tnum pr-2">
                    {abs(r.expectedDelivery)}
                    {!r.delivered && <span className="text-muted"> (forecast)</span>}
                  </td>
                  <td className={cx('tnum pr-2 text-right', r.lateH >= 24 && 'font-semibold text-red')}>{signedH(r.lateH)}</td>
                  <td className="pr-2">{r.last ? `${r.last.what}, ${r.last.where}, ${abs(r.last.at)}` : <span className="text-muted">none yet</span>}</td>
                  <td className="pr-2">{r.next ? `${r.next.what}, ${r.next.where}, ${abs(r.next.at)} (${nextStepTimeNote(r.next, now)})` : <span className="text-muted">{r.delivered ? 'delivered' : 'none planned'}</span>}</td>
                  <td className="tnum pr-2 text-right">{r.co2MeasuredKg > 0 ? partsText({ estimatedKg: r.co2Kg, measuredKg: r.co2MeasuredKg }) : fmtKg(r.co2Kg)}</td>
                  <td className="mono text-[11.5px] text-muted">
                    {Object.entries(r.refs)
                      .map(([key, v]) => `${key} ${v}`)
                      .join(' · ') || '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Updates({ view }: { view: PortalView }) {
  if (!view.updates.length) return <Empty title="No updates yet">Delay notices and weekly summaries your logistics team sends you appear here.</Empty>;
  return (
    <ul className="px-4 py-3" aria-label="Updates from your team">
      {view.updates.map((u) => (
        <li key={u.id} className="mb-3 rounded-[6px] border border-line bg-raise p-3">
          <div className="mb-1 flex flex-wrap items-baseline gap-2">
            <span className="text-[13px] font-semibold">{u.subject}</span>
            <span className="text-[11.5px] text-muted">
              {u.kind === 'weekly' ? 'Weekly summary' : 'Delay notice'}
              {u.shipmentRef ? ` · ${u.shipmentRef}` : ''} · {day(u.at)}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[12.5px]">{u.body}</p>
        </li>
      ))}
    </ul>
  );
}

/** The service reports the team shared (#489): each month's scorecard against the client's own contract and the value
 * report, measured and estimated lines kept apart; and the quarterly review packs, to download. */
function Reports({ reports, packs }: { reports: ReturnType<typeof sharedReports>; packs: ReturnType<typeof sharedPacks> }) {
  const save = (quarter: string, md: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    a.download = `quarterly-review-${quarter}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const unit = (amount: number, u: string) => (u === 'INR' ? rupees(amount) : u === 'hours' ? `${amount.toFixed(1)} hours` : String(Math.round(amount)));
  return (
    <div className="space-y-4 px-4 py-3" aria-label="Service reports">
      {packs.length > 0 && (
        <section className="rounded-[6px] border border-line bg-raise p-3" data-testid="portal-packs">
          <div className="mb-2 text-[13px] font-semibold">Quarterly reviews</div>
          <ul className="space-y-1 text-[12.5px]">
            {packs.map((p) => (
              <li key={p.quarter} className="flex flex-wrap items-center gap-2">
                <span>{p.quarter}</span>
                <span className="text-[11.5px] text-muted">Shared {day(p.at)}</span>
                <Btn kind="line" onClick={() => save(p.quarter, p.md)}>
                  Download (Markdown)
                </Btn>
              </li>
            ))}
          </ul>
        </section>
      )}
      {reports.map(({ month, at, report: r }) => {
        const measured = r.value.filter((l) => l.basis === 'measured');
        const estimated = r.value.filter((l) => l.basis === 'estimated');
        return (
          <section key={month} className="rounded-[6px] border border-line bg-raise p-3" data-testid="portal-scorecard">
            <div className="mb-2 flex flex-wrap items-baseline gap-2">
              <span className="text-[13px] font-semibold">Service for {month}{r.scorecard.partial ? ' (month to date when shared)' : ''}</span>
              <span className="text-[11.5px] text-muted">Shared {day(at)}</span>
            </div>
            <table className="w-full text-[12.5px]">
              <tbody>
                {scorecardLines(r.scorecard).map((l) => (
                  <tr key={l.label} className="border-t border-line2 align-top">
                    <td className="w-[40%] py-1 text-muted">{l.label}</td>
                    <td>{l.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11.5px] text-muted">{r.scorecard.lateRule}</p>
            {measured.length > 0 && (
              <>
                <div className="mt-3 text-[12.5px] font-medium">What your team delivered: measured</div>
                <table className="w-full text-[12.5px]">
                  <tbody>
                    {measured.map((l) => (
                      <tr key={l.id} className="border-t border-line2 align-top">
                        <td className="w-[40%] py-1">{l.title}</td>
                        <td className="tnum">{unit(l.amount, l.unit)}</td>
                        <td className="text-muted">{l.headline}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {estimated.length > 0 && (
              <>
                <div className="mt-3 text-[12.5px] font-medium">Estimated, not added to the measured figures</div>
                <table className="w-full text-[12.5px]">
                  <tbody>
                    {estimated.map((l) => (
                      <tr key={l.id} className="border-t border-line2 align-top">
                        <td className="w-[40%] py-1">{l.title}</td>
                        <td className="tnum">{unit(l.amount, l.unit)}</td>
                        <td className="text-muted">
                          {l.headline}
                          {l.assumption ? <div className="text-[11.5px]">Assumption: {l.assumption}</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Gainshare statements the team shared (#569): recoveries from carriers and the fee, as the team approved them. */
function Statements({ statements }: { statements: ReturnType<typeof sharedStatements> }) {
  if (!statements.length) return <Empty title="No statements yet">Monthly statements of money recovered from carriers appear here when your logistics team shares them.</Empty>;
  return (
    <div className="space-y-4 px-4 py-3" aria-label="Recovery statements">
      {statements.map(({ month, at, statement: s }) => (
        <section key={month} className="rounded-[6px] border border-line bg-raise p-3" data-testid="portal-statement">
          <div className="mb-2 flex flex-wrap items-baseline gap-2">
            <span className="text-[13px] font-semibold">Recoveries for {month}</span>
            <span className="text-[11.5px] text-muted">Shared {day(at)}</span>
          </div>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1">Recovery</th>
                <th>Carrier</th>
                <th>Came back</th>
                <th className="text-right">Recovered</th>
                <th className="text-right">Share</th>
                <th className="text-right">Fee</th>
              </tr>
            </thead>
            <tbody>
              {(s.lines ?? []).map((l, i) => (
                <tr key={i} className="border-t border-line2 align-top">
                  <td className="py-1">
                    {l.type}
                    {l.ref ? ` · ${l.ref}` : ''}
                    {l.evidence?.length ? <div className="text-[11.5px] text-muted">{l.evidence.slice(0, 2).join(' · ')}</div> : null}
                  </td>
                  <td>{l.carrier}</td>
                  <td>{[l.how, l.reference, l.realisedOn].filter(Boolean).join(', ')}</td>
                  <td className="tnum text-right">{rupees(l.recoveredInr)}</td>
                  <td className="tnum text-right">{l.sharePct}%</td>
                  <td className="tnum text-right">{rupees(l.feeInr)}</td>
                </tr>
              ))}
              {!s.lines?.length && (
                <tr>
                  <td colSpan={6} className="py-2 text-muted">
                    Nothing was recovered this month.
                  </td>
                </tr>
              )}
              <tr className="border-t border-line font-medium">
                <td className="py-1" colSpan={3}>
                  Recovered from carriers
                </td>
                <td className="tnum text-right">{rupees(s.recoveredInr)}</td>
                <td colSpan={2} />
              </tr>
              {s.prevention && (
                <tr className="border-t border-line2">
                  <td className="py-1" colSpan={3}>
                    Overbilling stopped before payment (not a recovery, not added to it)
                  </td>
                  <td className="tnum text-right">{rupees(s.prevention.inr)}</td>
                  <td className="tnum text-right">{s.prevention.charged ? `${s.prevention.sharePct}%` : 'reported'}</td>
                  <td className="tnum text-right">{s.prevention.charged ? rupees(s.prevention.feeInr) : '–'}</td>
                </tr>
              )}
              {s.capCutInr > 0 && (
                <tr className="border-t border-line2">
                  <td className="py-1" colSpan={5}>
                    Cap
                  </td>
                  <td className="tnum text-right">−{rupees(s.capCutInr)}</td>
                </tr>
              )}
              {s.minimumTopUpInr > 0 && (
                <tr className="border-t border-line2">
                  <td className="py-1" colSpan={5}>
                    Top-up to the minimum
                  </td>
                  <td className="tnum text-right">{rupees(s.minimumTopUpInr)}</td>
                </tr>
              )}
              <tr className="border-t border-line text-[13px] font-semibold">
                <td className="py-1" colSpan={5}>
                  Fee for {month}, before GST
                </td>
                <td className="tnum text-right">{rupees(s.feeInr)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

const QUOTE_STATUS: Record<PortalQuote['status'], [string, string]> = {
  waiting: ['Waiting for a price', 'text-muted'],
  offered: ['Price ready: please answer', 'text-amber'],
  accepted: ['Accepted: order placed', 'text-ok'],
  declined: ['Declined', 'text-muted'],
  expired: ['Price expired', 'text-muted'],
  withdrawn: ['Withdrawn by your team', 'text-muted'],
  closed: ['Closed', 'text-muted'],
};
const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

function Quotes({ clientId, quotes, now, lanesError, onRequest, onAnswer }: { clientId: string; quotes: PortalQuote[]; now: number; lanesError?: string; onRequest: OnRequest; onAnswer: OnAnswer }) {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  return (
    <div className="px-4 py-3">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <p className="text-[12.5px] text-muted">Ask for a price for a shipment. Your logistics team checks every price before you see it here; accept it and the order is placed with them.</p>
        {!asking && (
          <Btn kind="solid" className="ml-auto" onClick={() => (setAsking(true), setSent(false))}>
            Ask for a quote
          </Btn>
        )}
      </div>
      {lanesError && <p className="mb-3 text-[12.5px] text-red" role="alert">Your team's lanes could not be loaded, so there are no routes to ask about: {lanesError}</p>}
      {sent && <p className="mb-3 text-[12.5px] text-ok" role="status">Your request was sent. The price appears here once your team has checked it.</p>}
      {asking && (
        <div className="mb-4 rounded-[6px] border border-line bg-raise p-3">
          <QuoteRequestForm
            clientId={clientId}
            audience="client"
            submitLabel="Send the request"
            onCancel={() => setAsking(false)}
            onSubmit={async (r) => {
              await onRequest(r);
              setAsking(false);
              setSent(true);
            }}
          />
        </div>
      )}
      {quotes.length === 0 ? (
        !asking && <Empty title="No quotes yet">Requests you send and the prices your team approves appear here.</Empty>
      ) : (
        <ul aria-label="Your quotes">
          {quotes.map((q) => (
            <QuoteCard key={q.request.id} q={q} now={now} onAnswer={onAnswer} />
          ))}
        </ul>
      )}
      <p className="pt-2 text-[11.5px] text-muted">Prices are in Indian rupees, per shipment, before GST. A delay-risk surcharge, where offered, is shown on its own line.</p>
    </div>
  );
}

function QuoteCard({ q, now, onAnswer }: { q: PortalQuote; now: number; onAnswer: OnAnswer }) {
  const r = q.request;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const answer = async (a: 'accepted' | 'declined') => {
    if (!q.offer) return;
    setBusy(true);
    setErr(null);
    try {
      await onAnswer(q.offer.quoteId, q.offer.version, a, a === 'declined' ? reason : undefined);
    } catch (e) {
      setErr((e as Error)?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };
  const total = q.offer ? q.offer.lines.reduce((a, l) => a + (l.priceInr ?? 0) + (l.surchargeInr ?? 0), 0) : 0;
  return (
    <li className="mb-3 rounded-[6px] border border-line bg-raise p-3 text-[12.5px]">
      <div className="mb-1 flex flex-wrap items-baseline gap-2">
        <span className="flex items-center gap-1.5 font-semibold">
          <ModeIcon m={r.mode} /> {laneName(r)}
        </span>
        <span className={QUOTE_STATUS[q.status][1]}>{QUOTE_STATUS[q.status][0]}</span>
        <span className="text-[11.5px] text-muted">
          asked {day(q.askedAt)}
          {q.via !== 'portal' ? ` (recorded by your team from ${q.via === 'email' ? 'an email' : 'a call'})` : ''}
          {q.offer ? ` · quote ${q.offer.number}` : ''}
        </span>
      </div>
      <div className="text-muted">
        {r.description}: {r.pieces} pieces, {r.weightKg.toLocaleString('en-IN')} kg, {r.volumeCbm} cubic metres, {r.incoterm}. Ready {day(r.readyAt)}, needed by {day(r.requiredAt)}
        {r.po ? `, your reference ${r.po}` : ''}.
      </div>
      {q.offer && (
        <div className="mt-2">
          {q.offer.lines.map((l) => (
            <div key={l.laneKey} className="tnum">
              Price for this shipment: <span className="font-semibold">{l.priceInr == null ? 'to be confirmed' : rupees(l.priceInr)}</span>
              {l.surchargeInr != null && <> plus a delay-risk surcharge of {rupees(l.surchargeInr)}</>}
            </div>
          ))}
          {q.offer.lines.some((l) => l.surchargeInr != null) && <div className="tnum text-muted">In all: {rupees(total)}</div>}
          <div className="text-[11.5px] text-muted">
            {q.status === 'offered' ? `Valid until ${day(q.offer.validTo)}` : q.status === 'expired' ? `Expired ${day(q.offer.validTo)}` : ''}
            {q.offer.version > 1 ? ` · version ${q.offer.version}` : ''}
          </div>
        </div>
      )}
      {q.status === 'accepted' && q.answer && (
        <div className="mt-1 text-ok">
          Accepted {day(q.answer.at)}. Your order {q.orderRef} is with your logistics team; it appears under Shipments once it is booked.
        </div>
      )}
      {q.status === 'offered' && q.offer && now <= q.offer.validTo && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={busy} onClick={() => void answer('accepted')}>
            Accept and place the order
          </Btn>
          <input className="h-7 min-w-[220px] rounded-[4px] border border-line bg-panel px-2 text-[16px] sm:text-[12.5px]" aria-label="Reason for declining (optional)" placeholder="Reason for declining (optional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          <Btn kind="line" disabled={busy} onClick={() => void answer('declined')}>
            Decline
          </Btn>
        </div>
      )}
      {err && (
        <p className="mt-1 text-[12px] text-red" role="alert">
          {err}
        </p>
      )}
    </li>
  );
}
