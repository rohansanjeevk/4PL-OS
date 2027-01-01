import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { type Day, type WhSetup } from '@/kernel/whtwin';
import { runTask } from '@/kernel/workers';
import { PAIR_SHARE, UPPER_MAX_KG, byCode, filterMoves, itemsAt, locations, movesBetween, orderBaskets, partners, pickDistanceOf, projectSlots, propose, sampleSlots, slottingErrors, walkPerOrder, type MoveQueue } from '@/kernel/slotting';
import type { Position } from '@/kernel/inventory';
import { Btn, cx, Empty } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Network → Warehouse twin → Slotting (#175): where each item should sit, and what moving them would save. */
export function SlottingView({ site, setup, positions, day }: { site: string; setup: WhSetup; positions: Position[]; day: Day }) {
  const k = useKernel();
  const st = useMemo(() => projectSlots(k.events), [k.events]);
  const locs = useMemo(() => locations(setup.layout), [setup.layout]);
  const orders = useMemo(() => [...k.orders.values()], [k.orders]);
  const items = useMemo(() => itemsAt(site, positions, orders), [site, positions, orders]);
  const baskets = useMemo(() => orderBaskets(site, orders, k.now), [site, orders, k.now]);
  const pairs = useMemo(() => partners(baskets), [baskets]);
  const recorded = st.current.get(site);
  const current = useMemo(() => recorded ?? byCode(items, locs), [recorded, items, locs]);
  const proposal = useMemo(() => propose(items, locs, pairs), [items, locs, pairs]);
  const moves = useMemo(() => movesBetween(current, proposal), [current, proposal]);
  const pending = st.pending.get(site);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [queue, setQueue] = useState<MoveQueue>('all');
  const [twin, setTwin] = useState<{ now: number; after: number; nowLate: number; afterLate: number } | null>(null);
  const walkNow = walkPerOrder(baskets, current, locs);
  const walkAfter = walkPerOrder(baskets, proposal, locs);
  const perDay = baskets.length / 90;
  const savedM = (walkNow - walkAfter) * perDay;
  const savedMin = savedM / setup.pace.walkMpm;
  const unslotted = items.filter((i) => !proposal.has(i.sku)).length;
  const pickNow = pickDistanceOf(items, current, locs);
  const pickAfter = pickDistanceOf(items, proposal, locs);
  // with no orders to judge by, the walk to an average pick decides whether the re-slot helps
  const better = baskets.length ? walkAfter < walkNow : pickAfter < pickNow;
  const errNow = recorded ? slottingErrors(recorded, locs, items) : [];
  const listed = pending?.moves ?? moves;
  const queueOptions: readonly QueueOption<MoveQueue>[] = [
    ['unslotted', 'Not slotted yet', 'Queue: moves not slotted yet', filterMoves(listed, items, pairs, 'unslotted').length],
    ['heavy', 'Heavy, floor only', 'Queue: heavy floor-only moves', filterMoves(listed, items, pairs, 'heavy').length],
    ['paired', 'Ordered most with a partner', 'Queue: moves ordered most with a partner', filterMoves(listed, items, pairs, 'paired').length],
    ['all', 'All moves', 'Queue: every slotting move', filterMoves(listed, items, pairs, 'all').length],
  ];
  const shown = queueShown(listed, filterMoves(listed, items, pairs, queue), queueOptions.map(([, , , count]) => count));
  // the two days run side by side in background workers
  const runTwin = () =>
    Promise.all([runTask('twin', setup, day, { pickM: pickDistanceOf(items, current, locs) }), runTask('twin', setup, day, { pickM: pickDistanceOf(items, proposal, locs) })]).then(([a, b]) =>
      setTwin({ now: a.busy.pick.mid, after: b.busy.pick.mid, nowLate: a.late.mid, afterLate: b.late.mid }),
    );
  if (items.length < 2)
    return (
      <div className="mt-3">
        <Empty title="No items at this site">Slotting works from the site’s stock records: what it holds and how fast each item leaves. Record stock in Orders → Stock by site{k.canSimulate ? ', or use sample stock records there' : ''}.</Empty>
      </div>
    );
  return (
    <div className="mt-3" aria-label="Slotting">
      <h3 className="text-[13px] font-semibold">
        Slotting
        <Def name={OTHER_DEFINITIONS.slotting.name} text={OTHER_DEFINITIONS.slotting.definition} />
      </h3>
      <p className="mt-1 max-w-[980px] text-muted">
        The busiest items nearest the dock, and items often ordered together side by side. {items.length} items, {locs.length} locations (floor, and upper levels for items up to {UPPER_MAX_KG} kg a unit; items whose weight is not known stay on the floor). The current slotting is {recorded ? 'as recorded' : 'not recorded, so items are assumed in item-code order from the nearest location'}.
      </p>
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {errNow.length > 0 && <div className="mt-2 text-red">The recorded slotting has problems: {errNow.slice(0, 3).join(' ')}</div>}
      <div className="tnum mt-3 grid max-w-[980px] gap-3 md:grid-cols-2" data-testid="slot-summary">
        <div className="rounded-[4px] border border-line bg-raise p-3">
          <div className="font-medium">Walking per order (estimate)</div>
          {baskets.length ? (
            <>
              <div className="mt-1">
                Now {Math.round(walkNow)} m · proposed {Math.round(walkAfter)} m
              </div>
              <div className="text-muted">
                About {Math.round(savedM).toLocaleString('en-IN')} m a day saved over {perDay.toFixed(1)} orders a day, about {Math.round(savedMin)} minutes of walking. Assumes each order is picked in one trip out to its furthest item and back, over the site’s orders of the last 90 days.
              </div>
            </>
          ) : (
            <div className="mt-1 text-muted">No orders to this site in the last 90 days, so walking per order cannot be estimated and items are not paired. The proposal is judged on the walk to an average pick instead: {Math.round(pickNow)} m now, {Math.round(pickAfter)} m after.</div>
          )}
        </div>
        <div className="rounded-[4px] border border-line bg-raise p-3">
          <div className="font-medium">Through the twin (simulated)</div>
          {twin ? (
            <div className="mt-1">
              Pickers busy {pct(twin.now)} now, {pct(twin.after)} after the re-slot · orders missing their cut-off {twin.nowLate} now, {twin.afterLate} after (middle of 30 runs)
            </div>
          ) : (
            <Btn className="mt-1" kind="line" onClick={runTwin}>
              Run the day with each slotting
            </Btn>
          )}
          <div className="mt-1 text-muted">The twin’s walk to a pick: {Math.round(pickNow)} m now, {Math.round(pickAfter)} m after.</div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold">
          {pending ? 'Re-slot approved' : `Proposed moves (${moves.length})`}
        </h3>
        {pending ? (
          <>
            <span className="text-muted">
              {pending.moves.length} moves approved by {k.nameOf(pending.by)}. Nothing moves from here: record it when the moves are done.
            </span>
            <Btn kind="solid" disabled={!k.canWrite} onClick={() => k.record({ type: 'SLOTTING_CLOSED', site, ref: pending.ref, outcome: 'done' }, 'slot', `done:${pending.ref}`)}>
              Record as done
            </Btn>
            <Btn disabled={!k.canWrite} onClick={() => k.record({ type: 'SLOTTING_CLOSED', site, ref: pending.ref, outcome: 'cancelled' }, 'slot', `cancel:${pending.ref}`)}>
              Cancel
            </Btn>
          </>
        ) : (
          <>
            {!recorded && k.canSimulate && (
              <Btn
                kind="line"
                onClick={async () => {
                  await k.record({ type: 'SLOTS_RECORDED', site, slots: Object.fromEntries(sampleSlots(items, locs)), sample: true }, 'slot', `sample:${site}:${Date.now()}`);
                  setMsg({ ok: true, t: 'A sample current slotting is recorded for practice.' });
                }}
              >
                Use a sample current slotting
              </Btn>
            )}
            {!recorded && (
              <Btn
                disabled={!k.canWrite}
                onClick={async () => {
                  await k.record({ type: 'SLOTS_RECORDED', site, slots: Object.fromEntries(current) }, 'slot', `record:${site}:${Date.now()}`);
                  setMsg({ ok: true, t: 'Recorded as the current slotting.' });
                }}
              >
                Record item-code order as current
              </Btn>
            )}
            <Btn
              kind="solid"
              disabled={!k.canWrite || !moves.length || !better}
              onClick={async () => {
                const ref = `slot:${site}:${Date.now().toString(36)}`;
                await k.record({ type: 'SLOTTING_APPROVED', site, ref, moves }, 'slot', ref);
                setMsg({ ok: true, t: `${moves.length} moves approved. Nothing moves from here: record them as done when they are.` });
              }}
            >
              Approve the re-slot
            </Btn>
          </>
        )}
      </div>
      {unslotted > 0 && <p className="mt-1 text-amber">{unslotted} items do not fit in the layout’s locations and are left as they are.</p>}
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={listed.length} shown={shown.length} groupLabel="Slotting moves queue" countTestId="slot-queue-count" className="mt-2" />
      {!!listed.length && !shown.length && <p className="mt-1 text-muted">No moves in this queue.</p>}
      <div className="overflow-x-auto">
      <table className="mt-2 w-full min-w-[720px] max-w-[1100px]" aria-label="Moves">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1 font-medium">Item</th>
            <th className="text-right font-medium">Picks a day</th>
            <th className="text-right font-medium">Kg a unit</th>
            <th className="pl-4 font-medium">From</th>
            <th className="font-medium">To</th>
            <th className="font-medium">Ordered most with</th>
          </tr>
        </thead>
        <tbody>
          {shown.slice(0, 60).map((m) => {
            const it = items.find((i) => i.sku === m.sku);
            const p = pairs.get(m.sku);
            return (
              <tr key={m.sku} className="tnum border-b border-line2">
                <td className="py-1">
                  <span className="mono">{m.sku}</span> <span className="text-muted">{it?.description}</span>
                </td>
                <td className="text-right">{it ? it.picks.toFixed(1) : '—'}</td>
                <td className={cx('text-right', it?.heavy && 'text-amber')}>{it?.unitKg != null ? it.unitKg.toFixed(1) : 'not known, floor only'}</td>
                <td className="mono pl-4">{m.from ?? 'not slotted'}</td>
                <td className="mono">{m.to}</td>
                <td className="text-muted">{p && p.share >= PAIR_SHARE ? `${p.sku}, on ${pct(p.share)} of its orders` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      {shown.length > 60 && <p className="mt-1 text-muted">Showing 60 of {shown.length}.</p>}
    </div>
  );
}
