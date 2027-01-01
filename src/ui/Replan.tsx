// Orders → Re-planning (#696): proposals to change approved truck trips when the facts behind them change, each beside
// the plan as approved with the differences. The check runs in the background (kernel.tsx, kernel/replan.ts); a person
// approves or turns down here. Approving records the new trips through the existing commands; turning one down stops it
// coming back until the facts change.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { lanesFor } from '@/kernel/lanes';
import { projectWeather } from '@/kernel/weather';
import { roadTimeSettings } from '@/kernel/roadtime';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import type { OrderState } from '@/kernel/orders';
import { approvalSteps, DEFAULT_REPLAN_THRESHOLDS, filterDecided, planGroups, projectReplan, thresholdErrors, tripApproved, truckSet, type DecidedQueue, type PlanGroup, type PlanTotals, type ProposalState, type ProposedTrip, type ReplanThresholds } from '@/kernel/replan';
import { Btn, cx, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';
import { abs } from './format';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const place = (id: string) => LOC[id]?.name ?? id;
const roadOk = (o: OrderState) => lanesFor(o.origin, o.destination, o.clientId).some((l) => l.legs.every((g) => g.mode === 'road'));
/** a datetime-local value in India time */
const localValue = (t: number) => new Date(t + 5.5 * 36e5).toISOString().slice(0, 16);
const fromLocal = (v: string) => Date.parse(`${v}:00+05:30`);

export function ReplanView() {
  const k = useKernel();
  const live = k.workspace === 'live';
  const st = useMemo(() => projectReplan(k.events), [k.events]);
  const road = roadTimeSettings(k.events, live);
  const warnings = useMemo(() => [...projectWeather(k.events).values()], [k.events]);
  const groups = useMemo(() => planGroups({ loads: k.loads, orders: k.orders, road, warnings, now: Date.now(), roadOk }), [k.loads, k.orders, road, warnings]);
  const fp = new Map(groups.map((g) => [g.key, g.fingerprint]));
  const open = st.proposals.filter((p) => p.status === 'open');
  const decided = st.proposals.filter((p) => p.status !== 'open');
  const [queue, setQueue] = useState<DecidedQueue>('all');
  const queueOptions: readonly QueueOption<DecidedQueue>[] = [
    ['approved', 'Approved', 'Queue: decided proposals approved', filterDecided(decided, 'approved').length],
    ['turned down', 'Turned down', 'Queue: decided proposals turned down', filterDecided(decided, 'turned down').length],
    ['all', 'All decided', 'Queue: every decided proposal', decided.length],
  ];
  const inQueue = queueShown(decided, filterDecided(decided, queue), queueOptions.map((o) => o[3]));
  const shownDecided = inQueue.slice(0, 30);
  return (
    <div className="scroll-y h-full text-body" aria-label="Re-planning">
      <PageHead
        title={open.length ? `${open.length} trip change${open.length === 1 ? '' : 's'} to decide` : 'No trip change to decide'}
        sub={
          <>
            <Intro className="" more={<>When the facts behind an approved truck trip change (a pickup moves, an order is cancelled or added, road speeds or a city's no-entry hours change, or a weather warning covers one of its places), the trip planner runs again on the new facts. A change is proposed only when it clears the thresholds below. Trips already out to tender are not re-planned here, because changing them means talking to the carrier.</>}>
              When the facts behind an approved truck trip change, the trip planner runs again and proposes a better one. Nothing changes until a person approves; a proposal turned down is not raised again until the facts change.
            </Intro>
            {!live && <div className="text-small text-amber">Practice data: these orders and trips are simulated.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      <section className="mt-3" aria-label="Proposals waiting">
        <h2 className="text-section font-semibold">Proposals waiting ({open.length})</h2>
        {!open.length && <p className="mt-1 text-muted">None. The trips below hold on the facts as they stand, or their check is still running.</p>}
        {open.map((p) => (
          <ProposalCard key={p.id} p={p} stale={fp.get(p.groupKey) !== p.fingerprint} groups={groups} />
        ))}
      </section>
      <Watched groups={groups} openKeys={new Set(open.filter((p) => fp.get(p.groupKey) === p.fingerprint).map((p) => p.groupKey))} />
      <Thresholds th={st.thresholds} set={st.thresholdsSet} />
      {decided.length > 0 && (
        <section className="mt-4" aria-label="Decided proposals">
          <h2 className="text-section font-semibold">Decided</h2>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={decided.length} shown={inQueue.length} groupLabel="Decided proposal queue" countTestId="replan-decided-queue-count" />
          {inQueue.length > shownDecided.length && <p className="mt-1 text-[12px] text-muted">Showing the first {shownDecided.length}.</p>}
          {!inQueue.length && <p className="mt-2 text-muted">No decided proposals in this queue.</p>}
          <div className="overflow-x-auto">
          <table className="mt-1 text-[12.5px]">
            <thead className="text-left text-[11.5px] text-muted">
              <tr>
                <th className="py-1 pr-3 font-normal">Raised</th>
                <th className="pr-3 font-normal">Trips</th>
                <th className="pr-3 font-normal">Gain</th>
                <th className="pr-3 font-normal">Decision</th>
              </tr>
            </thead>
            <tbody>
              {shownDecided.map((p) => (
                <tr key={p.id} className="border-t border-line2" data-testid="replan-decided">
                  <td className="py-1 pr-3">{abs(p.raisedAt)}</td>
                  <td className="pr-3">
                    {place(p.origin)}, {CLIENT[p.clientId]?.short ?? p.clientId}, leaving {abs(p.departAt)}
                  </td>
                  <td className="pr-3">{p.gain}</td>
                  <td className="pr-3">
                    {p.status === 'approved' ? 'Approved' : 'Turned down'} by {k.nameOf(p.decidedBy)} {p.decidedAt ? abs(p.decidedAt) : ''}
                    {p.reason ? `: ${p.reason}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}
      <p className="mt-4 text-small text-muted">
        A gain compares one plan with another: an estimate, not a measurement. <Def name={OTHER_DEFINITIONS.replanGain.name} text={OTHER_DEFINITIONS.replanGain.definition} />
      </p>
      </div>
    </div>
  );
}

const ROWS: [keyof PlanTotals, string, (v: number) => string][] = [
  ['lateStops', 'Late stops', (v) => String(v)],
  ['trucks', 'Trucks', (v) => String(v)],
  ['km', 'Road km', (v) => `${v.toLocaleString('en-IN')} km`],
  ['costInr', 'Cost (estimate, internal)', inr],
];
const diff = (a: number, b: number, f: (v: number) => string) => (b === a ? 'same' : `${b < a ? '−' : '+'}${f(Math.abs(b - a))}`);

function TripList({ trips, title, orders, current }: { trips: ProposedTrip[]; title: string; orders: Map<string, OrderState>; current?: boolean }) {
  const k = useKernel();
  return (
    <div className="min-w-[min(320px,100%)] flex-1" aria-label={title}>
      <div className="font-medium">{title}</div>
      {trips.map((t, i) => (
        <div key={i} className="mt-1 rounded-[4px] border border-line2 px-2 py-1" data-testid="replan-trip">
          <div className="text-muted">
            {current ? (t.loadId ? `${k.loads.get(t.loadId)?.ref ?? 'Load'}: ` : 'Not on a load yet, a truck of its own: ') : ''}
            {t.truck} · {t.km.toLocaleString('en-IN')} km · {inr(t.costInr)} · leaves {abs(t.leaveAt)}
          </div>
          <ol className="ml-4 list-decimal">
            {t.stops.map((s, j) => (
              <li key={j} className="tnum">
                {place(s.destination)} ({s.orderIds.map((id) => orders.get(id)?.ref ?? id).join(', ')}): arrives {abs(s.arriveAt)}, needed by {abs(s.dueAt)}
                {s.late && <span className="text-red"> (late)</span>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );
}

function ProposalCard({ p, stale, groups }: { p: ProposalState; stale: boolean; groups: PlanGroup[] }) {
  const k = useKernel();
  const [busy, setBusy] = useState('');
  const [reason, setReason] = useState('');
  const can = k.canWrite && !stale;
  const approve = async () => {
    setBusy('Approving…');
    try {
      const g = groups.find((x) => x.key === p.groupKey);
      if (!g || g.fingerprint !== p.fingerprint) throw new Error('The facts changed since this was proposed; a fresh check runs on its own.');
      const { steps, error } = approvalSteps(p, k.loads, k.orders, Date.now());
      if (error) throw new Error(error);
      // every new load needs a road lane to its last stop: check them all before writing anything
      const laneOf = new Map<ProposedTrip, string>();
      for (const s of steps)
        if (s.kind === 'new') {
          const last = s.trip.stops[s.trip.stops.length - 1].destination;
          const lane = lanesFor(p.origin, last, p.clientId).find((l) => l.legs.every((x) => x.mode === 'road'));
          if (!lane) throw new Error(`No road lane from ${place(p.origin)} to ${place(last)} in the lane book: add one in Network → Master data → Lanes, then approve.`);
          laneOf.set(s.trip, lane.id);
        }
      const loadIds: string[] = [];
      for (const s of steps) {
        if (s.kind === 'reorder') {
          const l = k.loads.get(s.loadId)!;
          if (s.truckChanged) await k.record(truckSet(s.loadId, s.trip, l.equipment.label), 'orders', `${s.loadId}:replan-eq:${p.id}`);
          await k.record(tripApproved(p, s.loadId, s.trip), 'orders', `${s.loadId}:replan:${p.id}`);
          loadIds.push(s.loadId);
        } else if (s.kind === 'new') {
          const id = await k.planLoad(s.trip.stops.flatMap((x) => x.orderIds), laneOf.get(s.trip)!, { simulated: k.workspace === 'sandbox', autopilot: false });
          await k.record(truckSet(id, s.trip, 'trip plan'), 'orders', `${id}:trip-eq`);
          await k.record(tripApproved(p, id, s.trip), 'orders', `${id}:trip`);
          loadIds.push(id);
        } else {
          const l = k.loads.get(s.loadId);
          if (l) await k.cancelLoad(l);
        }
      }
      await k.record({ type: 'REPLAN_APPROVED', proposalId: p.id, groupKey: p.groupKey, fingerprint: p.fingerprint, loadIds }, 'replan', `${p.id}:approved`);
      setBusy('');
    } catch (e) {
      setBusy(String((e as Error)?.message ?? e));
    }
  };
  const turnDown = async () => {
    setBusy('Saving…');
    try {
      await k.record({ type: 'REPLAN_TURNED_DOWN', proposalId: p.id, groupKey: p.groupKey, fingerprint: p.fingerprint, ...(reason.trim() ? { reason: reason.trim().slice(0, 300) } : {}) }, 'replan', `${p.id}:down`);
      setBusy('');
    } catch (e) {
      setBusy(String((e as Error)?.message ?? e));
    }
  };
  return (
    <div className="mt-2 max-w-[1200px] rounded-[5px] border border-line" data-testid="replan-proposal">
      <div className="flex flex-wrap items-baseline gap-x-3 border-b border-line2 px-3 py-1.5">
        <span className="font-semibold">
          {place(p.origin)} · {CLIENT[p.clientId]?.short ?? p.clientId} · leaving {abs(p.departAt)}
        </span>
        <span>Proposed: {p.gain}</span>
        <span className="text-muted">raised {abs(p.raisedAt)}</span>
        {stale && <span className="text-amber">Out of date: the facts changed since; a fresh check runs on its own.</span>}
      </div>
      <div className="px-3 py-2">
        <div className="text-muted">Why it was raised:</div>
        <ul className="ml-4 list-disc" data-testid="replan-why">
          {p.why.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
        <table className="mt-2 text-[12.5px]" aria-label="Differences">
          <thead className="text-left text-[11.5px] text-muted">
            <tr>
              <th className="py-1 pr-4 font-normal" />
              <th className="pr-4 text-right font-normal">As approved, on today's facts</th>
              <th className="pr-4 text-right font-normal">Proposed</th>
              <th className="text-right font-normal">Difference</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([key, label, f]) => (
              <tr key={key} className="tnum border-t border-line2">
                <td className="py-1 pr-4">{label}</td>
                <td className="pr-4 text-right">{f(p.current[key])}</td>
                <td className="pr-4 text-right">{f(p.proposed[key])}</td>
                <td className={cx('text-right', p.proposed[key] < p.current[key] ? 'text-ok' : p.proposed[key] > p.current[key] ? 'text-red' : 'text-muted')}>{diff(p.current[key], p.proposed[key], f)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 flex flex-wrap gap-3">
          <TripList trips={p.current.trips} title="As approved, on today's facts" orders={k.orders} current />
          <TripList trips={p.proposed.trips} title="Proposed" orders={k.orders} />
        </div>
        <ul className="mt-2 text-[12px] text-muted">
          {p.notes.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={!can || !!busy} onClick={() => void approve()}>
            Approve the new plan
          </Btn>
          <input className={cx(input, 'w-64')} aria-label="Reason for turning down" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Btn kind="line" disabled={!k.canWrite || !!busy} onClick={() => void turnDown()}>
            Turn down
          </Btn>
          <span className="text-[12px] text-muted">Approving changes loads still being planned; no carrier is contacted and nothing is booked. Tender them in Loads & tenders.</span>
          {busy && <span className={busy.endsWith('…') ? 'text-muted' : 'text-red'}>{busy}</span>}
        </div>
      </div>
    </div>
  );
}

/** The open trips re-planning watches, and recording a pickup that moved. */
function Watched({ groups, openKeys }: { groups: PlanGroup[]; openKeys: Set<string> }) {
  const k = useKernel();
  return (
    <section className="mt-4" aria-label="Trips watched">
      <h2 className="text-section font-semibold">Trips watched ({groups.length})</h2>
      {!groups.length ? (
        <p className="mt-1 text-muted">No approved trip is waiting to leave with no tender out. Approve trips in Orders → Trips.</p>
      ) : (
        groups.map((g) => <WatchedRow key={g.key} g={g} waiting={openKeys.has(g.key)} />)
      )}
      {!k.canWrite && <p className="text-muted">Viewers see the trips; recording a moved pickup needs a contributor.</p>}
    </section>
  );
}

function WatchedRow({ g, waiting }: { g: PlanGroup; waiting: boolean }) {
  const k = useKernel();
  const ids = g.orders.map((o) => o.id);
  const [orderId, setOrderId] = useState('');
  const sel = orderId && ids.includes(orderId) ? orderId : (ids[0] ?? '');
  const o = k.orders.get(sel);
  const [at, setAt] = useState('');
  const [msg, setMsg] = useState('');
  const value = at || (o ? localValue(o.readyAt) : '');
  const t = fromLocal(value);
  const save = async () => {
    if (!o || !Number.isFinite(t)) return;
    try {
      await k.record({ type: 'ORDER_PICKUP_MOVED', orderId: o.id, readyAt: t, was: o.readyAt }, 'orders', `${o.id}:pickup:${t}`);
      setMsg(`Pickup of ${o.ref} recorded for ${abs(t)}. The plan is checked again in a few seconds.`);
      setAt('');
    } catch (e) {
      setMsg(String((e as Error)?.message ?? e));
    }
  };
  return (
    <div className="mt-1 max-w-[1200px] rounded-[4px] border border-line2 px-3 py-1.5" data-testid="replan-watched">
      <div className="flex flex-wrap gap-x-3">
        <span className="font-medium">
          {place(g.origin)} · {CLIENT[g.clientId]?.short ?? g.clientId} · leaving {abs(g.departAt)}
        </span>
        <span className="text-muted">
          {g.loads.map((l) => `${l.ref} (${l.stops.map((s) => place(s.destination)).join(' → ')})`).join('; ')}
        </span>
        <span className={waiting ? 'text-amber' : 'text-muted'}>{waiting ? 'A proposal is waiting' : 'No proposal on the current facts'}</span>
      </div>
      <form
        className="mt-1 flex flex-wrap items-end gap-2 text-[12px]"
        aria-label="Record a moved pickup"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="flex flex-col text-muted">
          Order
          <select className={input} aria-label="Order whose pickup moved" value={sel} onChange={(e) => (setOrderId(e.target.value), setAt(''))}>
            {g.orders.map((x) => (
              <option key={x.id} value={x.id}>
                {x.ref} to {place(x.destination)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-muted">
          Goods ready at (India time)
          <input type="datetime-local" className={input} aria-label="New ready time" value={value} onChange={(e) => setAt(e.target.value)} />
        </label>
        <Btn kind="line" type="submit" disabled={!k.canWrite || !o || !Number.isFinite(t) || t === o?.readyAt}>
          Record the moved pickup
        </Btn>
        {msg && <span role="status">{msg}</span>}
      </form>
    </div>
  );
}

function Thresholds({ th, set }: { th: ReplanThresholds; set?: { by: string; at: number } }) {
  const k = useKernel();
  const can = k.canWrite && k.can('REPLAN_THRESHOLDS_SET');
  const [d, setD] = useState<Record<keyof ReplanThresholds, string> | null>(null);
  const cur = d ?? { lateStops: String(th.lateStops), trucks: String(th.trucks), km: String(th.km), costInr: String(th.costInr) };
  const next: ReplanThresholds = { lateStops: Number(cur.lateStops), trucks: Number(cur.trucks), km: Number(cur.km), costInr: Number(cur.costInr) };
  const errs = d ? thresholdErrors(next) : [];
  const [msg, setMsg] = useState('');
  const save = async (x: ReplanThresholds) => {
    try {
      await k.record({ type: 'REPLAN_THRESHOLDS_SET', thresholds: x }, 'replan', `thresholds:${Date.now()}`);
      setD(null);
      setMsg('Thresholds saved. Open trips are checked against them again.');
    } catch (e) {
      setMsg(String((e as Error)?.message ?? e));
    }
  };
  const field = (key: keyof ReplanThresholds, label: string) => (
    <label key={key} className="flex flex-col text-muted">
      {label}
      <input className={cx(input, 'tnum w-24')} aria-label={label} inputMode="numeric" value={cur[key]} disabled={!can} onChange={(e) => setD({ ...cur, [key]: e.target.value })} />
    </label>
  );
  return (
    <details className="mt-4 max-w-[1100px] rounded-[5px] border border-line" data-testid="replan-thresholds">
      <summary className="cursor-pointer px-3 py-1.5 font-medium">Thresholds for proposing a change</summary>
      <div className="space-y-2 border-t border-line2 px-3 py-2">
        <p className="text-muted">
          A change is proposed when the late stops fall by at least the first figure, or, with no more late stops and no higher cost, when trucks, km or cost fall by at least theirs.{' '}
          {set ? `Set by ${k.nameOf(set.by)} ${abs(set.at)}.` : `These are the starting figures (${DEFAULT_REPLAN_THRESHOLDS.lateStops} late stop, ${DEFAULT_REPLAN_THRESHOLDS.trucks} truck, ${DEFAULT_REPLAN_THRESHOLDS.km} km, ${inr(DEFAULT_REPLAN_THRESHOLDS.costInr)}): assumptions until an admin sets them.`} Only an admin changes them.
        </p>
        <div className="flex flex-wrap items-end gap-2 text-[12px]">
          {field('lateStops', 'Fewer late stops')}
          {field('trucks', 'Fewer trucks')}
          {field('km', 'Fewer km')}
          {field('costInr', 'Lower cost, ₹')}
          <Btn kind="solid" disabled={!can || !d || errs.length > 0} onClick={() => void save(next)}>
            Save thresholds
          </Btn>
        </div>
        {errs.length > 0 && <p className="text-red">{errs.join('; ')}</p>}
        {msg && (
          <p className="text-ok" role="status">
            {msg}
          </p>
        )}
      </div>
    </details>
  );
}
