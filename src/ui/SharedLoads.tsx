// Orders → Shared loads (#420): part-loads of different clients on the same lane and week, offered as one load.
// Reads kernel/sharedloads.ts. A person approves a pool (checked again in code) or does not; an admin chooses how
// the cost is split and which clients opted out in their contracts. What each client would see is shown beside
// the pool: its own orders, share and saving, never the other client.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC } from '@/kernel/ref';
import { fmtKg } from '@/kernel/carbon';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { profileLabel } from '@/kernel/lanes';
import { projectInstructions } from '@/kernel/instructions';
import { approvalErrors, clientShare, filterSharedPools, findSharedLoads, optedOut, projectSharedLoads, RULE_LABEL, sharedOffers, SPLIT_RULES, stepErrors, WINDOW_D, type PoolState, type SharedPool, type SharedPoolQueue, type SplitRule } from '@/kernel/sharedloads';
import { PARTY } from '@/kernel/ref';
import { Btn, cx, Empty, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';
import { useAgreed } from './useAgreed';
import { Def } from './Explore';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const hrs = (h: number) => (Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} d` : `${Math.round(h)} h`);
const co2 = (kg: number) => (kg > 0 ? `${fmtKg(kg)} less` : kg < 0 ? `${fmtKg(-kg)} more` : 'none');
const name = (c: string) => CLIENT[c]?.short ?? c;

export function SharedLoadsView() {
  const k = useKernel();
  const st = useMemo(() => projectSharedLoads(k.events), [k.events]);
  const instructions = useMemo(() => projectInstructions(k.events).active, [k.events]);
  const agreed = useAgreed();
  const ctx = useMemo(() => ({ rule: st.rule, contracts: k.clientContracts, instructions, agreed }), [st.rule, k.clientContracts, instructions, agreed]);
  const found = useMemo(() => findSharedLoads(k.orders.values(), k.cards, Date.now(), ctx), [k.orders, k.cards, ctx]);
  const approved = [...st.pools.values()].filter((p) => p.status !== 'cancelled' && p.orderIds.every((id) => k.orders.get(id)?.poolId === p.id));
  const [err, setErr] = useState<string | null>(null);
  const [queue, setQueue] = useState<SharedPoolQueue>('all');
  const queueOptions: readonly QueueOption<SharedPoolQueue>[] = (
    [
      ['attention', 'Needs action', 'Queue: approved shared loads needing action'],
      ['to-offer', 'Waiting to offer', 'Queue: approved shared loads waiting to offer'],
      ['waiting', 'Waiting on carriers', 'Queue: approved shared loads waiting on carriers'],
      ['ready', 'Ready to book', 'Queue: approved shared loads ready to book'],
      ['booked', 'Booked', 'Queue: booked approved shared loads'],
      ['all', 'All approved', 'Queue: every approved shared load'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterSharedPools(approved, v).length]);
  const shownApproved = queueShown(approved, filterSharedPools(approved, queue), queueOptions.map((o) => o[3]));
  const admin = k.can('SHARED_LOAD_RULE_SET');

  const approve = async (pool: SharedPool) => {
    setErr(null);
    // checked again in code against the orders as they are now, not as the screen last drew them
    const fresh = findSharedLoads(k.orders.values(), k.cards, Date.now(), ctx).pools;
    const errors = approvalErrors(pool, fresh, ctx);
    if (errors.length) return setErr(errors.join(' '));
    const cur = fresh.find((p) => p.id === pool.id)!;
    try {
      await k.record({ type: 'SHARED_LOAD_APPROVED', pool: cur }, 'pool', cur.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const cancel = async (p: PoolState) => {
    setErr(null);
    try {
      await k.record({ type: 'SHARED_LOAD_CANCELLED', poolId: p.id, reason: 'Cancelled by a person' }, 'pool', `${p.id}:cancel:${Date.now()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const offer = async (p: PoolState) => {
    setErr(null);
    const errors = stepErrors(p, ctx);
    if (errors.length) return setErr(errors.join(' '));
    const offers = sharedOffers(p, k.cards, Date.now(), agreed);
    if (!offers.length) return setErr('No carrier has an agreed rate for every client on this load now, so there is no price to offer it at.');
    try {
      await k.record({ type: 'SHARED_LOAD_OFFERED', poolId: p.id, offers }, 'pool', `${p.id}:offer:${Date.now()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const respond = async (p: PoolState, legSeq: number) => {
    setErr(null);
    const errors = stepErrors(p, ctx);
    if (errors.length) return setErr(errors.join(' '));
    try {
      await k.record({ type: 'SHARED_LOAD_RESPONSE', poolId: p.id, legSeq, response: 'accepted' }, 'pool', `${p.id}:response:${legSeq}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const book = async (p: PoolState) => {
    setErr(null);
    try {
      await k.bookSharedLoad(p.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const setRule = async (rule: SplitRule) => {
    setErr(null);
    try {
      await k.record({ type: 'SHARED_LOAD_RULE_SET', rule }, 'pool', `rule:${Date.now()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const setOptOut = async (clientId: string, out: boolean) => {
    setErr(null);
    const c = k.clientContracts.get(clientId);
    const terms = { ...(c?.terms ?? {}), sharedLoads: !out };
    try {
      await k.record({ type: 'CLIENT_CONTRACT_SET', clientId, terms, ...(c && Object.keys(c.evidence).length ? { evidence: c.evidence } : {}) }, 'clientcontract', `${clientId}:${Date.now()}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const total = found.pools.reduce((a, p) => a + p.savingInr, 0);
  return (
    <div className="scroll-y h-full" data-testid="shared-loads">
      <PageHead
        title={found.pools.length ? `${found.pools.length} load${found.pools.length === 1 ? '' : 's'} clients could share` : 'No load for clients to share'}
        sub={
          <>
            <div>Costs and savings in rupees are internal. A client is shown only its own share and its saving as a percentage and in CO2e, never another client’s name, goods or figures.</div>
            <div className="text-small text-amber">{k.canSimulate ? 'Sandbox: these orders are simulated and the rates are sample figures.' : 'Rates are your agreed rates, not booked prices. A load with a leg nobody has an agreed rate for is not shown.'}</div>
          </>
        }
      />
      <div className="space-y-5 px-5 pb-6 pt-4">
      {err && (
        <p role="alert" className="rounded-[4px] border border-red/40 px-2.5 py-1.5 text-[12.5px] text-red">
          {err}
        </p>
      )}

      <section className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]" aria-label="Split rule">
        <span className="font-medium">Split the cost</span>
        {SPLIT_RULES.map((r) => (
          <label key={r} className="flex items-center gap-1.5">
            <input type="radio" name="split-rule" checked={st.rule === r} disabled={!admin} onChange={() => void setRule(r)} />
            {RULE_LABEL[r]}
          </label>
        ))}
        <span className="text-muted">{admin ? 'Admins choose the rule; it applies to pools not yet approved.' : 'Only an admin can change the rule.'}</span>
        <Def name={OTHER_DEFINITIONS.sharedLoadSaving.name} text={OTHER_DEFINITIONS.sharedLoadSaving.definition} />
      </section>

      <section aria-label="Could share a load">
        <h2 className="text-section font-semibold">Could share a load</h2>
        {found.pools.length ? (
          <p className="mt-0.5 text-[12.5px] text-muted">
            {found.pools.length} pool{found.pools.length === 1 ? '' : 's'} of different clients’ open orders, about {inr(total)} cheaper in all than each client moving its own. Orders on the same route, ready within {WINDOW_D} days, on a lane that serves every client in the pool. Nothing is merged until a person approves it.
          </p>
        ) : (
          <Empty title="No shared loads to offer">
            <p>A pool appears when open orders of two or more clients share a route and a week, their goods can travel together, and every client saves.</p>
          </Empty>
        )}
        <div className="mt-2 space-y-2">
          {found.pools.slice(0, 8).map((p) => (
            <Pool key={p.id} p={p} onApprove={() => void approve(p)} canApprove={k.canWrite && k.can('SHARED_LOAD_APPROVED')} />
          ))}
          {found.pools.length > 8 && <p className="text-[12px] text-muted">The 8 largest savings of {found.pools.length}.</p>}
        </div>
      </section>

      {approved.length > 0 && (
        <section aria-label="Approved shared loads">
          <h2 className="text-section font-semibold">Approved shared loads</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">{k.canSimulate ? 'Sandbox: offer the one load to carriers, record each carrier agreeing, then a person books it. Each client gets its own shipment on the same booking and is invoiced its share of the one carrier bill.' : 'Booking a shared load is sandbox only for now; in the live workspace an approved load stays here.'}</p>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={approved.length} shown={shownApproved.length} groupLabel="Filter approved shared loads by queue" countTestId="shared-queue-count" />
          {!shownApproved.length && <p className="mt-2 text-[12.5px] text-muted">No approved shared loads in this queue.</p>}
          <div className="mt-2 space-y-2">
            {shownApproved.map((p) => (
              <Pool key={p.id} p={p} approved={p} onCancel={() => void cancel(p)} canApprove={k.canWrite} sandbox={k.canSimulate} onOffer={() => void offer(p)} onRespond={(legSeq) => void respond(p, legSeq)} onBook={() => void book(p)} />
            ))}
          </div>
        </section>
      )}

      {(found.refused.length > 0 || found.excluded.length > 0) && (
        <section aria-label="Not pooled">
          <h2 className="text-section font-semibold">Not pooled, and why</h2>
          <ul className="mt-1 space-y-1 text-[12.5px]">
            {found.refused.map((r) => (
              <li key={r.key} data-testid="pool-refused">
                <span className="font-medium">
                  {r.a.ref} ({name(r.a.clientId)}) and {r.b.ref} ({name(r.b.clientId)})
                </span>
                : {r.reason}
              </li>
            ))}
            {found.excluded.map((x) => (
              <li key={`${x.clientId}:${x.orderId ?? ''}`} data-testid="pool-excluded">
                <span className="font-medium">{x.ref ? `${x.ref} (${name(x.clientId)})` : CLIENT[x.clientId]?.name ?? x.clientId}</span>: {x.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Contract opt-outs">
        <h2 className="text-section font-semibold">Clients who opted out</h2>
        <p className="mt-0.5 text-[12.5px] text-muted">Held in each client’s contract. An opted-out client is never pooled.</p>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
          {CLIENTS.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5">
              <input type="checkbox" checked={optedOut(k.clientContracts.get(c.id)?.terms)} disabled={!k.can('CLIENT_CONTRACT_SET')} onChange={(e) => void setOptOut(c.id, e.target.checked)} />
              {c.name}
            </label>
          ))}
        </div>
      </section>
      </div>
    </div>
  );
}

function Pool({ p, approved, canApprove, sandbox, onApprove, onCancel, onOffer, onRespond, onBook }: { p: SharedPool; approved?: PoolState; canApprove: boolean; sandbox?: boolean; onApprove?: () => void; onCancel?: () => void; onOffer?: () => void; onRespond?: (legSeq: number) => void; onBook?: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <div className="rounded-[5px] border border-line bg-raise p-3" data-testid="shared-pool">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold">{p.shares.map((s) => name(s.clientId)).join(' + ')}</span>
        <span className="text-muted">
          {LOC[p.origin]?.name ?? p.origin} → {LOC[p.destination]?.name ?? p.destination} · {profileLabel(p.laneId)} · {p.members.length} orders · {Math.round(p.weightKg).toLocaleString('en-IN')} kg · {p.volumeCbm.toFixed(1)} cbm
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="tnum font-semibold text-ok">saves {inr(p.savingInr)}</span>
          {p.co2SavedKg > 0 && <span className="tnum text-[12.5px] text-muted">{fmtKg(p.co2SavedKg)} CO2e</span>}
          {approved ? (
            <>
              {sandbox && approved.status === 'approved' && <Btn kind="solid" disabled={!canApprove} onClick={onOffer}>Offer to carriers</Btn>}
              {sandbox && approved.status === 'covered' && <Btn kind="solid" disabled={!canApprove} onClick={onBook}>Book shared load</Btn>}
              {approved.status !== 'booked' && (
                <Btn disabled={!canApprove} onClick={onCancel}>
                  Cancel
                </Btn>
              )}
            </>
          ) : (
            <Btn kind="solid" disabled={!canApprove} onClick={onApprove}>
              Approve as one load
            </Btn>
          )}
        </span>
      </div>
      <div className="mt-1 text-[12px] text-muted">
        {p.equipment.label} · {inr(p.costTogether)} as one load, {inr(p.costSeparately)} with each client moving alone · split {RULE_LABEL[p.rule].toLowerCase()} · pickup {abs(p.startAt)} · delivery {abs(p.delivery)}
        {approved && ` · approved by ${approved.approvedBy} ${abs(approved.approvedAt)}`}
      </div>
      {approved && approved.status !== 'approved' && (
        <div className="mt-1 text-[12px] text-muted" data-testid="shared-booking">
          {approved.booking
            ? `Booked ${approved.booking.bookingRef} · carrier bill ${inr(approved.booking.billInr)} once · ${approved.booking.shipments.map((x) => `${name(x.clientId)} share ${inr(x.shareInr)}`).join(' · ')}`
            : (approved.offers ?? []).map((o) => (
                <span key={o.legSeq} className="mr-3">
                  Leg {o.legSeq}: {PARTY[o.partyId]?.name ?? o.partyId} {inr(o.rateInr)} {o.response ? `(${o.response})` : sandbox ? <button className="underline" disabled={!canApprove} onClick={() => onRespond?.(o.legSeq)}>Carrier agreed</button> : '(waiting)'}
                </span>
              ))}
        </div>
      )}
      <table className="mt-2 w-full text-[12.5px]">
        <thead className="text-left text-[11.5px] text-muted">
          <tr>
            <th className="py-1 font-medium">Client</th>
            <th className="font-medium">Orders</th>
            <th className="text-right font-medium">Share</th>
            <th className="text-right font-medium">Its cost</th>
            <th className="text-right font-medium">Alone</th>
            <th className="text-right font-medium">Saving</th>
            <th className="text-right font-medium">CO2e (estimate)</th>
          </tr>
        </thead>
        <tbody>
          {p.shares.map((s) => (
            <tr key={s.clientId} className="border-t border-line2">
              <td className="py-1">{CLIENT[s.clientId]?.name ?? s.clientId}</td>
              <td>
                {p.members
                  .filter((m) => m.clientId === s.clientId)
                  .map((m) => (
                    <span key={m.orderId} className={cx('mr-2', m.waitH > 0 && 'underline decoration-dotted')} title={`Waits ${hrs(m.waitH)}; ${hrs(m.spareH)} to spare against its required date`}>
                      {m.ref}
                    </span>
                  ))}
              </td>
              <td className="tnum text-right">{pct(s.share)}</td>
              <td className="tnum text-right">{inr(s.costInr)}</td>
              <td className="tnum text-right">{inr(s.aloneInr)}</td>
              <td className="tnum text-right text-ok">{inr(s.savingInr)}</td>
              <td className="tnum text-right">{co2(s.co2SavedKg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-1 text-[12px] text-muted">
        Wait for the pool: {p.members.map((m) => `${m.ref} ${hrs(m.waitH)} (${hrs(m.spareH)} to spare)`).join(' · ')}
      </div>
      <button className="mt-1.5 text-[12px] underline" onClick={() => setShow((v) => !v)} aria-expanded={show}>
        {show ? 'Hide' : 'Show'} what each client sees
      </button>
      {show && (
        <ul className="mt-1 space-y-1 text-[12.5px]" data-testid="client-share">
          {p.shares.map((s) => (
            <li key={s.clientId}>
              <span className="font-medium">{CLIENT[s.clientId]?.name ?? s.clientId} sees:</span> {clientShare(p, s.clientId)?.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
