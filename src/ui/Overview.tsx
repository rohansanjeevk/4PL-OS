import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { Btn, cx, Empty, ModeIcon, Sev, SlaClock, Stat } from './bits';
import { CLIENTS, CLIENT, LOC } from '@/kernel/ref';
import { Briefing, Later, LiveSetup, Loading, SlaBudgetPanel, StockPanel } from './screens';
import { isBreached } from '@/kernel/rules';
import { isLate } from '@/kernel/sla';
import type { Mode, ShipmentState } from '@/kernel/types';
import { day, rel, signedH } from './format';
import { openControlRoom } from './controlroomOpen';

// "Since you were last here": one viewer's convenience, kept in this browser only.
const LAST_KEY = 'fourpl.lastSeen';
let prevSeen: number | null = null;
try {
  const v = localStorage.getItem(LAST_KEY);
  prevSeen = v ? Number(v) : null;
  const save = () => {
    try {
      localStorage.setItem(LAST_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
  };
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  window.addEventListener('pagehide', save);
} catch {
  /* storage unavailable */
}

export function Overview() {
  const k = useKernel();
  const ui = useUi();
  const [gen, setGen] = useState<number | null>(null);
  const active = k.list.filter((s) => !s.actualDelivery);
  const live = k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged');
  const breached = live.filter((x) => isBreached(x, k.now));
  const late = active.filter(isLate);
  const delivered7 = k.list.filter((s) => s.actualDelivery && k.now - s.actualDelivery < 7 * 864e5);
  const onTimeDel = delivered7.filter((s) => !isLate(s));

  const since = useMemo(() => {
    if (!prevSeen) return null;
    const p = prevSeen;
    return {
      opened: live.filter((x) => x.openedAt > p).length,
      breached: breached.filter((x) => x.state === 'open' ? x.ackDueAt > p : x.resolveDueAt > p).length,
      delivered: k.list.filter((s) => s.actualDelivery && s.actualDelivery > p).length,
      eta: k.events.filter((e) => e.type === 'MILESTONE' && e.classifier === 'EST' && e.recordedAt > p).length,
      at: p,
    };
  }, [live, breached, k.list, k.events]);

  if (k.workspace === 'live' && !k.list.length) return (<Loading><LiveSetup /></Loading>);
  if (!k.list.length)
    return (
      <Empty title="No shipments in the network yet">
        <p className="mb-3">
          The OS starts empty. Load the simulator to get about a hundred realistic multimodal shipments: ocean, air, road and warehouse legs across India, the Gulf, Europe and the US, with delays, customs holds and data gaps built in.
        </p>
        {k.canWrite ? (
          <Btn
            kind="solid"
            disabled={gen !== null}
            onClick={async () => {
              setGen(0);
              await k.simGenerate(100, (d) => setGen(d));
              setGen(null);
            }}
          >
            {gen !== null ? `Creating shipments… ${gen}/100` : 'Generate 100 simulated shipments'}
          </Btn>
        ) : (
          <p>Ask the owner for Contributor access to load data.</p>
        )}
        <p className="mt-3 text-[12px]">Real data comes in through Intake: files, documents and carrier emails.</p>
      </Empty>
    );

  // arrivals next 4 days
  const days = [0, 1, 2, 3].map((i) => {
    const d0 = new Date(k.now);
    d0.setHours(0, 0, 0, 0);
    const a = d0.getTime() + i * 864e5;
    const inDay = active.filter((s) => s.predictedEta >= a && s.predictedEta < a + 864e5);
    return { label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : day(a), total: inDay.length, late: inDay.filter(isLate).length };
  });
  const maxDay = Math.max(1, ...days.map((d) => d.total));

  const byClient = CLIENTS.map((c) => {
    const a = active.filter((s) => s.plan.clientId === c.id);
    return { c, n: a.length, late: a.filter(isLate).length, exc: live.filter((x) => k.shipments.get(x.shipmentId)?.plan.clientId === c.id).length };
  });
  const maxC = Math.max(1, ...byClient.map((b) => b.n));
  const modes: Mode[] = ['ocean', 'air', 'road', 'warehouse'];
  const byMode = modes.map((m) => {
    const a = active.filter((s) => s.legs.find((l) => l.seq === s.currentLeg)?.mode === m);
    return { m, n: a.length, late: a.filter(isLate).length };
  });

  return (
    <div className="scroll-y h-full">
      <div className="border-b border-line bg-panel px-5 pb-3 pt-4">
        <h1 className="text-[22px] font-semibold leading-tight tracking-tight">
          {breached.length
            ? `${breached.length} exception${breached.length > 1 ? 's' : ''} past SLA, ${late.length} shipment${late.length === 1 ? '' : 's'} running late`
            : live.length
              ? `${live.length} open exception${live.length > 1 ? 's' : ''}, none past SLA`
              : 'Network is on plan'}
        </h1>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 text-muted">
          <span>
          {active.length} active shipment{active.length === 1 ? '' : 's'} across {CLIENTS.length} client{CLIENTS.length === 1 ? '' : 's'} · updated {rel(Math.max(...k.list.map((s) => s.lastEventAt)), k.now)}
          </span>
          {/* the control room (#835): this view as a full-screen wall display for a team screen */}
          <button type="button" onClick={openControlRoom} className="text-[12.5px] text-ai hover:underline" title="The globe, exceptions, radar warnings and decisions waiting, full screen. Esc returns.">
            Open the control room
          </button>
        </div>
      </div>
      <Later><Briefing /></Later>
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Active shipments" value={active.length} sub={`${k.list.length - active.length} delivered in view`} />
        <Stat label="Running late" value={late.length} tone={late.length ? 'amber' : undefined} sub={`${Math.round((1 - late.length / Math.max(1, active.length)) * 100)}% predicted on time`} />
        <Stat label="Open exceptions" value={live.length} sub={`${live.filter((x) => x.severity === 'critical' || x.severity === 'high').length} high or critical`} />
        <Stat label="Past SLA" value={breached.length} tone={breached.length ? 'red' : 'ok'} sub="ack or resolve clock" />
        <Stat label="Delivered, 7 days" value={delivered7.length} sub={delivered7.length ? `${Math.round((onTimeDel.length / delivered7.length) * 100)}% on time` : '—'} />
      </div>

      {since && (since.opened || since.breached || since.delivered) ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line bg-aibg px-5 py-2 text-[12.5px] text-ai">
          <span className="font-semibold">Since you were last here ({rel(since.at, k.now)})</span>
          <span>{since.opened} new exceptions</span>
          <span>{since.breached} SLA breaches</span>
          <span>{since.delivered} deliveries</span>
          <span>{since.eta} revised ETAs</span>
        </div>
      ) : null}

      <Later><StockPanel /></Later>
      <Later><SlaBudgetPanel /></Later>

      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className="bg-bg">
          <div className="flex items-center justify-between px-5 pb-2 pt-4">
            <h2 className="text-[14px] font-semibold">Due next</h2>
            <button className="text-[12px] text-muted hover:text-ink" onClick={() => ui.go('exceptions')}>
              All exceptions →
            </button>
          </div>
          <ul>
            {live.slice(0, 9).map((x) => {
              const s = k.shipments.get(x.shipmentId)!;
              return (
                <li key={x.id}>
                  <button
                    className="grid w-full grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-3 border-t border-line2 px-5 py-2 text-left hover:bg-hover"
                    onClick={() => {
                      ui.setExcSel(x.id);
                      ui.go('exceptions');
                      ui.select(x.shipmentId);
                    }}
                  >
                    <Sev s={x.severity} />
                    <span className="truncate">
                      <span className="font-medium">{x.title}</span>
                      <span className="text-muted"> · {s.plan.ref} · {CLIENT[s.plan.clientId]?.short}</span>
                    </span>
                    <span className="text-right text-[12px]">
                      <SlaClock x={x} now={k.now} />
                    </span>
                  </button>
                </li>
              );
            })}
            {!live.length && <li className="border-t border-line2 px-5 py-6 text-muted">Nothing open. Exceptions appear here as soon as a rule fires.</li>}
          </ul>
        </section>

        <section className="bg-bg">
          <h2 className="px-5 pb-2 pt-4 text-[14px] font-semibold">Deliveries due</h2>
          <div className="space-y-1.5 px-5">
            {days.map((d) => (
              <div key={d.label} className="grid grid-cols-[76px_minmax(0,1fr)_64px] items-center gap-3">
                <span className="text-muted">{d.label}</span>
                <div className="flex h-4 overflow-hidden rounded-[2px] bg-line2">
                  <div className="h-full bg-ink/70" style={{ width: `${((d.total - d.late) / maxDay) * 100}%` }} />
                  <div className="h-full bg-amber" style={{ width: `${(d.late / maxDay) * 100}%` }} />
                </div>
                <span className="tnum text-right">
                  {d.total}
                  {d.late ? <span className="text-amber"> · {d.late} late</span> : null}
                </span>
              </div>
            ))}
          </div>

          <h2 className="px-5 pb-2 pt-5 text-[14px] font-semibold">By client</h2>
          <div className="space-y-1.5 px-5">
            {byClient.map((b) => (
              <button
                key={b.c.id}
                className="grid w-full grid-cols-[76px_minmax(0,1fr)_92px] items-center gap-3 text-left hover:opacity-80"
                onClick={() => {
                  ui.setShipFilter({ client: b.c.id });
                  ui.go('shipments');
                }}
              >
                <span className="truncate">{b.c.short}</span>
                <div className="flex h-4 overflow-hidden rounded-[2px] bg-line2">
                  <div className="h-full bg-ink/70" style={{ width: `${((b.n - b.late) / maxC) * 100}%` }} />
                  <div className="h-full bg-amber" style={{ width: `${(b.late / maxC) * 100}%` }} />
                </div>
                <span className="tnum text-right text-[12px]">
                  {b.n} active{b.exc ? <span className="text-red"> · {b.exc} exc</span> : null}
                </span>
              </button>
            ))}
          </div>

          <h2 className="px-5 pb-2 pt-5 text-[14px] font-semibold">Where cargo is now</h2>
          <div className="grid grid-cols-2 gap-px border-y border-line bg-line sm:grid-cols-4">
            {byMode.map((b) => (
              <button
                key={b.m}
                className="bg-bg px-3 py-3 text-left hover:bg-hover"
                onClick={() => {
                  ui.setShipFilter({ mode: b.m });
                  ui.go('shipments');
                }}
              >
                <div className="flex items-center gap-1.5 text-muted">
                  <ModeIcon m={b.m} />
                  <span className="capitalize">{b.m}</span>
                </div>
                <div className="tnum mt-1 text-[20px] font-semibold">{b.n}</div>
                <div className={cx('text-[11.5px]', b.late ? 'text-amber' : 'text-faint')}>{b.late} late</div>
              </button>
            ))}
          </div>
          <LateList list={late} />
        </section>
      </div>
    </div>
  );
}

function LateList({ list }: { list: ShipmentState[] }) {
  const ui = useUi();
  const top = [...list].sort((a, b) => b.driftH - a.driftH).slice(0, 6);
  if (!top.length) return null;
  return (
    <>
      <h2 className="px-5 pb-2 pt-5 text-[14px] font-semibold">Furthest behind plan</h2>
      <ul className="pb-6">
        {top.map((s) => (
          <li key={s.id}>
            <button className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-line2 px-5 py-1.5 text-left hover:bg-hover" onClick={() => ui.select(s.id)}>
              <span className="truncate">
                <span className="mono">{s.plan.ref}</span>
                <span className="text-muted">
                  {' '}
                  · {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name}
                </span>
              </span>
              <span className="tnum font-semibold text-amber">{signedH(s.driftH)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
