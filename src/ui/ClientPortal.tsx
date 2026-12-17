// The client portal (#12): the page a client user sees after signing in, in place of the app. It reads only
// the client-safe copy of the live event log for their own client (`client_events`, kernel/portal.ts), so it
// holds no prices, costs, carriers' rates, other clients or practice data, and it writes nothing.
import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { KernelEvent } from '@/kernel/types';
import { clientEvents, type ClientMembership } from '@/kernel/providers/supabase';
import { portalCsv, portalView, withRange, type PortalView } from '@/kernel/portal';
import { fmtKg } from '@/kernel/carbon';
import { CLIENT, MODE_LABEL } from '@/kernel/ref';
import { MEASURE } from '@/kernel/metrics';
import type { TrackRow } from '@/kernel/client';
import { Btn, cx, Empty, ModeIcon, Stat } from './bits';
import { abs, day, signedH } from './format';

const PICK_KEY = 'fourpl.portal';
const DAYS = 90;
type Show = 'open' | 'delivered' | 'all';
type Tab = 'shipments' | 'updates';
type Load = { s: 'loading' } | { s: 'error'; message: string } | { s: 'ready'; events: KernelEvent[]; at: number };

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
    clientEvents(sb, pick.teamId, pick.clientId)
      .then((events) => alive && setLoad({ s: 'ready', events, at: Date.now() }))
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
        {load.s === 'loading' && <p className="px-4 py-6 text-[13px] text-muted">Loading your shipments…</p>}
        {load.s === 'error' && <p className="px-4 py-6 text-[13px] text-red">Your shipments could not be loaded: {load.message}</p>}
        {view && load.s === 'ready' && <Portal view={view} events={load.events} now={now} loadedAt={load.at} />}
      </main>
    </div>
  );
}

function Portal({ view, events, now, loadedAt }: { view: PortalView; events: KernelEvent[]; now: number; loadedAt: number }) {
  const [tab, setTab] = useState<Tab>('shipments');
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
      <section aria-label="Summary" className="grid grid-cols-2 border-b border-line bg-raise md:grid-cols-4">
        <Stat label="In transit" value={view.open} sub={late ? `${late} expected a day or more after plan` : 'none expected a day or more late'} tone={late ? 'amber' : undefined} />
        <Stat label={`On time, last ${DAYS} days`} value={view.onTime.value == null ? '–' : MEASURE.onTime.format(view.onTime.value)} sub={view.onTime.value == null ? 'no deliveries yet' : `${withRange('onTime', view.onTime)}, ${view.delivered.value} delivered`} />
        <Stat label="Median delivery against plan" value={view.delay.value == null ? '–' : MEASURE.delay.format(view.delay.value)} sub={view.delay.value == null ? 'no deliveries yet' : withRange('delay', view.delay)} />
        <Stat label={`Emissions, last ${DAYS} days (estimate)`} value={view.co2.value == null ? '–' : MEASURE.co2.format(view.co2.value)} sub="from distance, weight and standard factors, not measured" />
      </section>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
        <div className="flex gap-1" role="tablist">
          {(
            [
              ['shipments', `Shipments (${view.rows.length})`],
              ['updates', `Updates from your team (${view.updates.length})`],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', tab === t ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[12px] text-muted">Updated {abs(loadedAt)}</span>
        <Btn kind="line" onClick={download} disabled={!view.delivered.value && !view.open}>
          Download shipments (CSV)
        </Btn>
      </div>
      {tab === 'shipments' ? <Shipments view={view} /> : <Updates view={view} />}
      <p className="px-4 pb-6 pt-2 text-[11.5px] text-muted">
        Live shipments only. Times are in your time zone; expected times of shipments in transit are forecasts. On time means within the mode&apos;s grace of the planned delivery, and the ranges say how sure each figure is with this many shipments.
        Emissions are estimates from indicative factors per mode, on the structure of ISO 14083, not figures reported by carriers.
      </p>
    </>
  );
}

function Shipments({ view }: { view: PortalView }) {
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
                <th className="pr-2 text-right font-normal">CO2e (estimate)</th>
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
                  <td className="pr-2">{r.next ? `${r.next.what}, ${r.next.where}, ${abs(r.next.at)}` : <span className="text-muted">{r.delivered ? 'delivered' : 'none planned'}</span>}</td>
                  <td className="tnum pr-2 text-right">{fmtKg(r.co2Kg)}</td>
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
