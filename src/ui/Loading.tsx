// Orders → Loading (#128): how the goods on a load, or on a group that could travel together, sit in the
// container or truck. Reads the packing plan from kernel/loading.ts; writes nothing. Planning and
// tendering a load stay where they were, with a person deciding.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { BOX_LABEL, chooseBox, type BoxChoice } from '@/kernel/boxchoice';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { findConsolidations, type Candidate } from '@/kernel/consolidate';
import { combineFit, fillOf, planPacking, type FitCheck, type PackingPlan, type Spread, type UnitPlan } from '@/kernel/loading';
import type { LoadState, OrderState } from '@/kernel/orders';
import { Def } from './Explore';
import { cx, Empty } from './bits';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const kgs = (v: number) => `${Math.round(v).toLocaleString('en-IN')} kg`;
const ORDER_FILL = ['var(--ai)', 'var(--ok)', 'var(--amber)', 'var(--ink)', 'var(--red)'];

type Pick = { kind: 'load'; id: string } | { kind: 'group'; key: string };

export function LoadingView() {
  const k = useKernel();
  const loads = useMemo(() => [...k.loads.values()].filter((l) => l.status === 'Planning' || l.status === 'Tendering' || l.status === 'Covered').sort((a, b) => a.startAt - b.startAt), [k.loads]);
  const groups = useMemo(() => findConsolidations(k.orders.values(), k.cards, Date.now()), [k.orders, k.cards]);
  const [pick, setPick] = useState<Pick | null>(null);
  const chosen: Pick | null = pick ?? (groups[0] ? { kind: 'group', key: groups[0].key } : loads[0] ? { kind: 'load', id: loads[0].id } : null);

  const banner = k.canSimulate
    ? 'Sandbox: these orders are simulated, and package sizes and axle allowances are sample figures. The plans show how the goods would sit, not a measured load.'
    : 'Package sizes for the demo SKUs and the axle allowances are sample figures; a SKU with no package on file is taken as a standard pallet. The plans show how the goods would sit, not a measured load.';

  if (!loads.length && !groups.length)
    return (
      <Empty title="Nothing to pack yet">
        <p>A packing plan appears here for each load being planned or tendered, and for each group of open orders that could travel together.</p>
      </Empty>
    );

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <aside className="scroll-y shrink-0 border-b border-line bg-panel md:w-[300px] md:border-b-0 md:border-r" aria-label="Loads to pack">
        {groups.length > 0 && <h3 className="px-3 pb-1 pt-3 text-[11.5px] font-medium text-muted">Could travel together</h3>}
        {groups.map((g) => (
          <PickRow key={g.key} active={chosen?.kind === 'group' && chosen.key === g.key} onClick={() => setPick({ kind: 'group', key: g.key })} title={`${CLIENT[g.clientId]?.short ?? g.clientId} · ${g.members.length} orders`} sub={`${LOC[g.origin]?.name} → ${LOC[g.destination]?.name} · ${g.together.label}`} />
        ))}
        {loads.length > 0 && <h3 className="px-3 pb-1 pt-3 text-[11.5px] font-medium text-muted">Loads being planned</h3>}
        {loads.map((l) => (
          <PickRow key={l.id} active={chosen?.kind === 'load' && chosen.id === l.id} onClick={() => setPick({ kind: 'load', id: l.id })} title={`${l.ref} · ${l.status}`} sub={`${CLIENT[l.clientId]?.short ?? l.clientId} · ${l.equipment.label}`} />
        ))}
      </aside>
      <div className="scroll-y min-h-0 flex-1 p-3">
        <p className="mb-3 max-w-[120ch] rounded-[4px] border border-line bg-amberbg px-2.5 py-1.5 text-[12px]">{banner}</p>
        {chosen?.kind === 'group' && (() => {
          const g = groups.find((x) => x.key === chosen.key);
          return g ? <GroupPlan g={g} /> : null;
        })()}
        {chosen?.kind === 'load' && (() => {
          const l = loads.find((x) => x.id === chosen.id);
          return l ? <LoadPlanView l={l} orders={l.orderIds.map((id) => k.orders.get(id)).filter((o): o is OrderState => !!o)} /> : null;
        })()}
      </div>
    </div>
  );
}

function PickRow({ active, onClick, title, sub }: { active: boolean; onClick: () => void; title: string; sub: string }) {
  return (
    <button onClick={onClick} aria-pressed={active} className={cx('block w-full border-b border-line2 px-3 py-2 text-left', active ? 'bg-sel' : 'hover:bg-hover')}>
      <div className="text-[12.5px] font-medium">{title}</div>
      <div className="text-[12px] text-muted">{sub}</div>
    </button>
  );
}

function GroupPlan({ g }: { g: Candidate }) {
  const fit = useMemo(() => combineFit(g), [g]);
  const p = fit.together;
  return (
    <section aria-label="Packing plan" data-testid="loading-plan">
      <h2 className="text-[14px] font-semibold">
        {CLIENT[g.clientId]?.short ?? g.clientId}: {g.members.length} orders together, {LOC[g.origin]?.name} → {LOC[g.destination]?.name}
      </h2>
      <p className="mt-0.5 text-[12.5px] text-muted">
        {g.members.map((m) => m.order.ref).join(', ')} · {kgs(g.weightKg)} · {g.volumeCbm.toFixed(1)} cbm · {p.pieces.toLocaleString('en-IN')} packages
      </p>
      <BeforeAfter fit={fit} />
      <BoxChoicePanel orders={g.members.map((m) => m.order)} laneId={g.laneId} />
      <PlanBody p={p} />
    </section>
  );
}

function LoadPlanView({ l, orders }: { l: LoadState; orders: OrderState[] }) {
  const p = useMemo(() => planPacking(orders, l.equipment), [orders, l.equipment]);
  return (
    <section aria-label="Packing plan" data-testid="loading-plan">
      <h2 className="text-[14px] font-semibold">
        {l.ref}: {l.equipment.label}
      </h2>
      <p className="mt-0.5 text-[12.5px] text-muted">
        {orders.map((o) => o.ref).join(', ')} · {kgs(l.weightKg)} · {l.volumeCbm.toFixed(1)} cbm · {p.pieces.toLocaleString('en-IN')} packages
      </p>
      {l.equipmentSet && (
        <p className="mt-0.5 text-[12px] text-muted">
          Equipment set to {l.equipment.label} by {l.equipmentSet.by}, was {l.equipmentSet.was}.
        </p>
      )}
      <BoxChoicePanel orders={orders} laneId={l.laneId} load={l} />
      <PlanBody p={p} />
    </section>
  );
}

// Container choice (#180): each option's cost from the contract rate cards, the cheapest that fits, and for a
// load still being planned, a button that sets its equipment. A person chooses; nothing is set from here otherwise.
function BoxChoicePanel({ orders, laneId, load }: { orders: OrderState[]; laneId: string; load?: LoadState }) {
  const k = useKernel();
  const c: BoxChoice = useMemo(() => chooseBox(orders, laneId, k.rateCards.values(), Date.now()), [orders, laneId, k.rateCards]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  if (!c.leg) return null;
  const cd = OTHER_DEFINITIONS.boxCost;
  const ld = OTHER_DEFINITIONS.boxLeftover;
  const canSet = !!load && load.status === 'Planning' && load.legs.every((g) => g.tenders.length === 0) && k.canWrite;
  const current = (t: string, n: number) => !!load && load.equipment.type === t && (t === 'LCL' || load.equipment.count === n);
  const money = (v: number | null) => (v == null ? '—' : inr(v));
  return (
    <div className="mt-3 rounded-[5px] border border-line bg-raise p-3 text-[12.5px]" data-testid="box-choice">
      <div className="mb-1.5 flex items-center gap-1.5 font-medium">
        Container choice, {LOC[c.leg.from]?.name ?? c.leg.from} → {LOC[c.leg.to]?.name ?? c.leg.to} <Def name={cd.name} text={cd.definition} />
      </div>
      <div className="overflow-x-auto">
        <table className="border-collapse" aria-label="Container options">
          <thead>
            <tr className="text-[11.5px] text-muted">
              <th className="pr-5 text-left font-medium">Option</th>
              <th className="pr-5 text-left font-medium">Boxes</th>
              <th className="pr-5 text-right font-medium">Cost</th>
              <th className="pr-5 text-right font-medium">Per package</th>
              <th className="pr-5 text-right font-medium">Per cbm</th>
              <th className="pr-5 text-right font-medium">
                <span className="inline-flex items-center gap-1">
                  Space left over <Def name={ld.name} text={ld.definition} />
                </span>
              </th>
              <th className="pr-5 text-left font-medium">Rate from</th>
              {load && <th />}
            </tr>
          </thead>
          <tbody>
            {c.options.map((o) => (
              <tr key={o.type} className={cx(o.type === c.cheapest && 'font-medium')} data-testid={`box-${o.type}`}>
                <td className="pr-5">
                  {BOX_LABEL[o.type]}
                  {o.type === c.cheapest && <span className="ml-1.5 rounded-[3px] bg-okbg px-1 text-[11px] text-ok">cheapest that fits</span>}
                </td>
                <td className="tnum pr-5">{o.type === 'LCL' ? o.label.replace('LCL · ', '') : o.count}</td>
                <td className="tnum pr-5 text-right" title={o.basis || o.why}>
                  {o.fits ? money(o.costInr) : 'does not fit'}
                </td>
                <td className="tnum pr-5 text-right">{o.fits ? money(o.perPieceInr) : '—'}</td>
                <td className="tnum pr-5 text-right">{o.fits ? money(o.perCbmInr) : '—'}</td>
                <td className="tnum pr-5 text-right">{o.fits && o.leftoverInr != null ? `${inr(o.leftoverInr)} (${pct(1 - Math.min(1, o.used))})` : '—'}</td>
                <td className="pr-5 text-muted">{o.card ? `${PARTY[o.card.partyId]?.name ?? o.card.partyId}, card v${o.card.version}` : (o.why ?? '')}</td>
                {load && (
                  <td>
                    {current(o.type, o.count) ? (
                      <span className="text-[12px] text-muted">current</span>
                    ) : canSet && o.fits && o.costInr != null ? (
                      <button
                        className="text-[12px] text-ink underline disabled:opacity-40"
                        disabled={busy !== null}
                        onClick={async () => {
                          setBusy(o.type);
                          setErr('');
                          try {
                            await k.setLoadEquipment(load.id, o.equipment);
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : String(e));
                          } finally {
                            setBusy(null);
                          }
                        }}
                      >
                        Use {o.label}
                      </button>
                    ) : null}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[12px] text-muted">
        {c.note} Costs are contract rates in rupees; the box counts come from the packing plan, an estimate. LCL is charged by the revenue tonne and has no box to plan.{' '}
        {load ? (canSet ? 'Choosing an option sets the load’s equipment before it is tendered.' : load.status === 'Planning' && !k.canWrite ? 'Viewers cannot change a load.' : 'Tenders are out, so the equipment stays as priced.') : 'Nothing is planned from here: plan the group under Orders, then choose its container here.'}
      </p>
      {err && <p className="mt-1 text-[12px] text-red">{err}</p>}
    </div>
  );
}

function BeforeAfter({ fit }: { fit: FitCheck }) {
  const d = OTHER_DEFINITIONS.loadCostPerPiece;
  return (
    <div className="mt-3 rounded-[5px] border border-line bg-raise p-3 text-[12.5px]">
      <div className="mb-1.5 flex items-center gap-1.5 font-medium">
        Before and after <Def name={d.name} text={d.definition} />
      </div>
      <table className="border-collapse" aria-label="Separately and together">
        <thead>
          <tr className="text-[11.5px] text-muted">
            <th className="pr-6 text-left font-medium" />
            <th className="pr-6 text-right font-medium">Units</th>
            <th className="pr-6 text-right font-medium">Per package</th>
            <th className="text-right font-medium">Per cbm</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="pr-6">Separately</td>
            <td className="tnum pr-6 text-right">{fit.unitsSeparately}</td>
            <td className="tnum pr-6 text-right">{inr(fit.perPieceSeparately)}</td>
            <td className="tnum text-right">{inr(fit.perCbmSeparately)}</td>
          </tr>
          <tr>
            <td className="pr-6">Together</td>
            <td className="tnum pr-6 text-right">{fit.unitsTogether}</td>
            <td className="tnum pr-6 text-right">{inr(fit.perPieceTogether)}</td>
            <td className="tnum text-right">{inr(fit.perCbmTogether)}</td>
          </tr>
        </tbody>
      </table>
      <p className={cx('mt-1.5 text-[12px]', fit.fitsAsPriced ? 'text-muted' : 'text-amber')} data-testid="fit-verdict">
        {fit.together.mode === 'air'
          ? 'Air cargo is charged by weight, so travelling together changes the rate, not the units.'
          : fit.fitsAsPriced
            ? `The group fits in the ${fit.together.planned} × ${fit.together.type} the saving was priced on.`
            : `The group needs ${fit.together.units.length} × ${fit.together.type}, not the ${fit.together.planned} the saving was priced on, so the together cost is too low.`}{' '}
        Nothing is planned from here: plan the group under Orders.
      </p>
    </div>
  );
}

function PlanBody({ p }: { p: PackingPlan }) {
  const f = fillOf(p);
  const fd = OTHER_DEFINITIONS.loadFill;
  const bd = OTHER_DEFINITIONS.loadBalance;
  const orderIds = useMemo(() => [...new Set(p.units.flatMap((u) => u.stacks.map((s) => s.orderId)))], [p]);
  return (
    <div className="mt-3 space-y-3">
      {f && (
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[12.5px]" data-testid="loading-fill">
          <span className="flex items-center gap-1.5 text-muted">
            Fill <Def name={fd.name} text={fd.definition} />
          </span>
          <FillStat label="Volume used" s={f.vol} n={p.units.length} />
          <FillStat label="Weight used" s={f.wt} n={p.units.length} />
          <FillStat label="Floor used" s={f.floor} n={p.units.length} />
          {p.arrangement && <span className="text-muted">Rows ordered {p.arrangement}</span>}
        </div>
      )}
      <ul className="space-y-0.5 text-[12.5px]" aria-label="Checks">
        {p.checks.map((c, i) => (
          <li key={i} className={cx(c.level === 'stop' ? 'text-red' : c.level === 'warn' ? 'text-amber' : 'text-muted')}>
            {c.level === 'ok' ? '✓' : c.level === 'warn' ? '!' : '✕'} {c.text}
          </li>
        ))}
      </ul>
      {p.units.map((u) => (
        <UnitCard key={u.index} u={u} orderIds={orderIds} def={<Def name={bd.name} text={bd.definition} />} />
      ))}
      {orderIds.length > 1 && (
        <div className="flex flex-wrap gap-3 text-[12px] text-muted">
          {orderIds.map((id, i) => (
            <span key={id} className="flex items-center gap-1">
              <svg width="10" height="10" aria-hidden>
                <rect width="10" height="10" fill={ORDER_FILL[i % ORDER_FILL.length]} fillOpacity={0.45} />
              </svg>
              {p.units.flatMap((u) => u.stacks).find((s) => s.orderId === id)?.ref}
            </span>
          ))}
        </div>
      )}
      {p.unplaced.length > 0 && (
        <p className="text-[12.5px] text-red">
          Not placed: {p.unplaced.map((u) => `${u.n} × ${u.group.description} (${u.group.ref}), ${u.why}`).join('; ')}.
        </p>
      )}
    </div>
  );
}

function FillStat({ label, s, n }: { label: string; s: Spread; n: number }) {
  return (
    <span>
      {label} <span className="tnum font-medium">{pct(s.mean)}</span>
      {n > 1 && <span className="tnum text-muted"> ({pct(s.low)} to {pct(s.high)} by unit)</span>}
    </span>
  );
}

function UnitCard({ u, orderIds, def }: { u: UnitPlan; orderIds: string[]; def: React.ReactNode }) {
  const s = u.spec;
  const W = 560;
  const scale = W / s.l;
  const H = s.w * scale;
  return (
    <div className="rounded-[5px] border border-line bg-raise p-3">
      <div className="mb-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[12.5px]">
        <span className="font-medium">
          {s.type} {u.index}
        </span>
        <span className="tnum text-muted">
          {u.pieces.toLocaleString('en-IN')} packages · {kgs(u.kg)} · {u.cbm.toFixed(1)} cbm · volume {pct(u.fillVol)} · weight {pct(u.fillWt)} · floor {u.floorM.toFixed(1)} of {s.l} m
        </span>
      </div>
      <svg viewBox={`-12 -14 ${W + 24} ${H + 30}`} className="w-full max-w-[640px]" role="img" aria-label={`Floor plan of ${s.type} ${u.index}, front on the left`}>
        <text x={0} y={-4} fontSize={10} fill="var(--muted)">
          Front
        </text>
        <text x={W} y={-4} fontSize={10} fill="var(--muted)" textAnchor="end">
          {s.mode === 'ocean' ? 'Doors' : 'Tail'}
        </text>
        <rect x={0} y={0} width={W} height={H} fill="none" stroke="var(--line)" strokeWidth={1.5} />
        {u.stacks.map((st, i) => {
          const oi = Math.max(0, orderIds.indexOf(st.orderId));
          return (
            <g key={i}>
              <rect x={st.x * scale} y={st.y * scale} width={st.l * scale} height={st.w * scale} fill={ORDER_FILL[oi % ORDER_FILL.length]} fillOpacity={0.15 + 0.4 * (st.h / s.h)} stroke="var(--line)" strokeWidth={0.5}>
                <title>{`${st.ref} · ${st.sku} · ${st.layers} high · ${kgs(st.kg)}`}</title>
              </rect>
              {st.l * scale > 14 && st.w * scale > 10 && (
                <text x={st.x * scale + (st.l * scale) / 2} y={st.y * scale + (st.w * scale) / 2 + 3} fontSize={8} textAnchor="middle" fill="var(--ink)">
                  {st.layers}
                </text>
              )}
            </g>
          );
        })}
        {s.axles && s.axles.rear < s.l && <line x1={s.axles.rear * scale} x2={s.axles.rear * scale} y1={H + 2} y2={H + 10} stroke="var(--muted)" strokeWidth={2} />}
        {s.axles && s.axles.kind === 'semi' && <line x1={s.axles.front * scale} x2={s.axles.front * scale} y1={H + 2} y2={H + 10} stroke="var(--muted)" strokeWidth={2} />}
        <circle cx={u.cogX * scale} cy={u.cogY * scale} r={4} fill="none" stroke="var(--red)" strokeWidth={1.5}>
          <title>Centre of gravity</title>
        </circle>
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12px] text-muted">
        <span className="flex items-center gap-1">Balance {def}</span>
        {u.checks.map((c, i) => (
          <span key={i} className={cx(c.level === 'stop' ? 'text-red' : c.level === 'warn' ? 'text-amber' : '')}>
            {c.text}
          </span>
        ))}
      </div>
      <p className="mt-1 text-[11.5px] text-faint">Numbers are layers per column; darker columns stand taller. The circle is the centre of gravity{s.axles ? (s.axles.kind === 'semi' ? '; ticks under the plan mark the kingpin and the trailer axles' : '; the tick under the plan marks the rear axle') : ''}.</p>
    </div>
  );
}
