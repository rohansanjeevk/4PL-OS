import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, MODE_LABEL } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { conv, legContract } from '@/kernel/audit';
import { DEFAULT_ASSUMPTIONS, assumptionErrors, assumptionsFor, costLane, laneHistory, projectAssumptions, type Assumptions, type LaneCost } from '@/kernel/lanecost';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Empty, PageHead } from './bits';
import { FirstData } from './FirstData';
import { day } from './format';
import { Def } from './Explore';

const D = 864e5;
const place = (id: string) => LOC[id]?.name ?? id;
let regions: Intl.DisplayNames | null = null;
const country = (code: string) => {
  try {
    regions ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
};
const inr = (v: number | null) => (v == null ? '—' : Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const units = (v: number | null) => (v == null ? '—' : `${Math.round(v).toLocaleString('en-IN')} units`);
const d1 = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} d`);
const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px] text-ink';
const num = cx(sel, 'w-[90px] text-right');
type Form = Record<keyof Assumptions, string>;
const toForm = (a: Assumptions): Form => ({ unitValueInr: a.unitValueInr == null ? '' : String(a.unitValueInr), holdingRatePct: String(a.holdingRatePct), serviceLevelPct: String(a.serviceLevelPct), demandSdPerDay: String(a.demandSdPerDay) });
const fromForm = (f: Form): Assumptions => ({
  unitValueInr: f.unitValueInr.trim() === '' ? null : Number(f.unitValueInr),
  holdingRatePct: f.holdingRatePct.trim() === '' ? DEFAULT_ASSUMPTIONS.holdingRatePct : Number(f.holdingRatePct),
  serviceLevelPct: f.serviceLevelPct.trim() === '' ? DEFAULT_ASSUMPTIONS.serviceLevelPct : Number(f.serviceLevelPct),
  demandSdPerDay: f.demandSdPerDay.trim() === '' ? 0 : Number(f.demandSdPerDay),
});
const FROM_LABEL = { item: 'set for this item', client: 'set for the client', default: 'default' } as const;

/** Orders → Stock and transport cost (#182): per lane and mode, transport plus the cost of the stock its transit spread needs. */
export function LaneCostView() {
  const k = useKernel();
  const now = k.now;
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const clients = useMemo(() => {
    const seen = new Set(ships.filter((s) => s.actualDelivery != null).map((s) => s.plan.clientId));
    return CLIENTS.filter((c) => seen.has(c.id));
  }, [ships]);
  const [clientId, setClientId] = useState('');
  const client = clientId && clients.some((c) => c.id === clientId) ? clientId : (clients[0]?.id ?? '');
  const [sku, setSku] = useState('');
  const [days, setDays] = useState(180);
  const items = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of ships) if (s.plan.clientId === client) for (const l of s.plan.lines ?? []) m.set(l.sku, l.description);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [ships, client]);
  const item = sku && items.some(([x]) => x === sku) ? sku : '';
  const stored = useMemo(() => projectAssumptions(k.events), [k.events]);
  const applied = useMemo(() => assumptionsFor(stored, client, item || undefined), [stored, client, item]);
  const [form, setForm] = useState<{ key: string; f: Form } | null>(null);
  const formKey = `${client}|${item}`;
  const f = form && form.key === formKey ? form.f : toForm(applied.a);
  const edited = !!form && form.key === formKey;
  const a = fromForm(f);
  const [demand, setDemand] = useState<Record<string, string>>({});
  const errors = assumptionErrors(a);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const legCost = useMemo(() => (s: ShipmentState, seq: number) => {
    const lc = legContract(s, seq, k.rateCards, k.loads);
    return lc.source === 'none' ? null : lc.expected.reduce((t, x) => t + conv(x.amount, x.ccy, 'INR'), 0);
  }, [k.rateCards, k.loads]);
  const lanes = useMemo(() => (client ? laneHistory(ships, now - days * D, now, legCost, { clientId: client, sku: item || undefined }) : []), [ships, now, days, legCost, client, item]);
  const costed: { lc: LaneCost; demandErr: string[] }[] = useMemo(() => {
    if (errors.length) return [];
    return lanes.map((l) => {
      const raw = demand[l.id]?.trim();
      const entered = raw ? Number(raw) : null;
      const demandErr = assumptionErrors({}, entered);
      return { lc: costLane(l, a, demandErr.length ? null : entered), demandErr };
    });
  }, [lanes, a.unitValueInr, a.holdingRatePct, a.serviceLevelPct, a.demandSdPerDay, demand, errors.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (errors.length || !client) return;
    const t = Date.now();
    await k.record({ type: 'LANE_COST_ASSUMPTIONS_SET', clientId: client, ...(item ? { sku: item } : {}), unitValueInr: a.unitValueInr, holdingRatePct: a.holdingRatePct, serviceLevelPct: a.serviceLevelPct, demandSdPerDay: a.demandSdPerDay }, 'lanecost', `set:${client}:${item}:${t}`);
    setForm(null);
    setMsg({ ok: true, t: `Assumptions saved for ${CLIENT[client]?.name ?? client}${item ? `, item ${item}` : ''}.` });
  };
  const clear = async () => {
    const t = Date.now();
    await k.record({ type: 'LANE_COST_ASSUMPTIONS_CLEARED', clientId: client, ...(item ? { sku: item } : {}) }, 'lanecost', `clear:${client}:${item}:${t}`);
    setForm(null);
    setMsg({ ok: true, t: 'Assumptions cleared.' });
  };
  const own = stored.get(`${client}|${item}`);
  const def = OTHER_DEFINITIONS.laneTotalCost;

  if (!clients.length) return <Empty title="No delivered shipments yet">Stock and transport cost is worked out from delivered shipments. <FirstData practice="Load the demo data or let the simulator run." /></Empty>;
  const field = (key: keyof Assumptions, label: string, unit: string, step: number) => (
    <label className="flex items-center gap-1.5">
      <span className="text-muted">{label}</span>
      <input type="number" step={step} aria-label={label} className={num} value={f[key]} onChange={(e) => (setForm({ key: formKey, f: { ...f, [key]: e.target.value } }), setMsg(null))} />
      <span className="text-muted">{unit}</span>
      <span className="text-[11px] text-faint">{edited ? '' : FROM_LABEL[applied.from[key]]}</span>
    </label>
  );
  return (
    <div className="text-body" data-testid="lane-cost">
      <PageHead
        title={
          <>
            Stock and transport cost per lane <Def name={def.name} text={def.definition} />
          </>
        }
        sub={k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the deliveries behind these figures are simulated.</div>}
      >
        <select className={sel} aria-label="Client" value={client} onChange={(e) => (setClientId(e.target.value), setSku(''), setMsg(null))}>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select className={cx(sel, 'max-w-[260px]')} aria-label="Item" value={item} onChange={(e) => (setSku(e.target.value), setMsg(null))}>
          <option value="">All items</option>
          {items.map(([s, d]) => (
            <option key={s} value={s}>
              {s} – {d}
            </option>
          ))}
        </select>
        <select className={sel} aria-label="History window" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[90, 180, 365].map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
      </PageHead>
      <div className="space-y-3 px-5 pb-6 pt-4">
      <section className="space-y-2 rounded-[6px] border border-line bg-panel px-3 py-2" aria-label="Assumptions">
        <div className="text-[12px] text-muted">
          Assumptions, entered and not measured, for {CLIENT[client]?.name ?? client}
          {item ? `, item ${item}` : ', all items'}. {own ? `Last set ${day(own.at)}.` : 'Nothing entered yet: defaults shown.'}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {field('unitValueInr', 'Value of a unit', '₹', 100)}
          {field('holdingRatePct', 'Holding rate', '% a year', 1)}
          {field('serviceLevelPct', 'Service level', '%', 0.5)}
          {field('demandSdPerDay', 'Demand variability', 'units a day', 1)}
        </div>
        {errors.length > 0 && (
          <ul className="text-red">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Btn kind="solid" onClick={save} disabled={!!errors.length || !k.can('LANE_COST_ASSUMPTIONS_SET')} title={k.can('LANE_COST_ASSUMPTIONS_SET') ? undefined : 'Your role cannot change assumptions'}>
            Save assumptions
          </Btn>
          {own && (
            <Btn kind="line" onClick={clear} disabled={!k.can('LANE_COST_ASSUMPTIONS_CLEARED')}>
              Clear
            </Btn>
          )}
          {msg && <span className={msg.ok ? 'text-ok' : 'text-red'}>{msg.t}</span>}
        </div>
      </section>

      {!lanes.length && <Empty title="No delivered shipments in this window">Widen the window, or choose another client or item.</Empty>}
      {costed.map(({ lc, demandErr }) => (
        <section key={lc.lane.id} className="space-y-1.5" aria-label={`Lane ${country(lc.lane.fromCountry)} to ${place(lc.lane.to)}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">
              {country(lc.lane.fromCountry)} → {place(lc.lane.to)}
            </span>
            <span className="text-muted">
              {lc.lane.shipments} delivered · demand {lc.demand == null ? 'not known' : `${lc.demand.toFixed(1)} units a day`} {lc.demandFrom === 'measured' ? `(measured over ${days} days)` : lc.demandFrom === 'entered' ? '(entered)' : ''}
            </span>
            <label className="flex items-center gap-1.5 text-muted">
              Demand to cost at
              <input type="number" min={0} step={1} aria-label={`Demand for ${country(lc.lane.fromCountry)} to ${place(lc.lane.to)}`} placeholder="measured" className={num} value={demand[lc.lane.id] ?? ''} onChange={(e) => setDemand({ ...demand, [lc.lane.id]: e.target.value })} />
              units a day
            </label>
            {demandErr.length > 0 && <span className="text-red">{demandErr[0]}</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-[12px]">
              <thead>
                <tr className="text-left text-[11px] text-muted">
                  <th className="py-1 pr-2 font-normal">Mode</th>
                  <th className="py-1 pr-2 text-right font-normal">Delivered</th>
                  <th className="py-1 pr-2 text-right font-normal">Transit, median (10–90%)</th>
                  <th className="py-1 pr-2 text-right font-normal">Spread (std. dev.)</th>
                  <th className="py-1 pr-2 text-right font-normal">Contract cost a shipment (measured)</th>
                  <th className="py-1 pr-2 text-right font-normal">Safety stock</th>
                  <th className="py-1 pr-2 text-right font-normal">In transit</th>
                  <th className="py-1 pr-2 text-right font-normal">Transport a year (est.)</th>
                  <th className="py-1 pr-2 text-right font-normal">Holding a year (est.)</th>
                  <th className="py-1 pr-2 text-right font-normal">Total a year (est.)</th>
                  <th className="py-1 text-right font-normal">Per unit (est.)</th>
                </tr>
              </thead>
              <tbody>
                {lc.options.map((o) => {
                  const h = o.history;
                  const hold = o.safetyHoldingPerYearInr != null && o.inTransitHoldingPerYearInr != null ? o.safetyHoldingPerYearInr + o.inTransitHoldingPerYearInr : null;
                  return (
                    <tr key={h.mode} className="border-t border-line align-top" data-testid="lane-option">
                      <td className="py-1 pr-2">
                        <div className="font-medium">
                          {MODE_LABEL[h.mode]}
                          {lc.cheapest === h.mode && <span className="ml-1.5 text-ok">lowest total</span>}
                        </div>
                        <div className="text-[11px] text-muted">from {h.origins.map(place).join(', ')}</div>
                      </td>
                      <td className="py-1 pr-2 text-right">{h.shipments}</td>
                      <td className="py-1 pr-2 text-right">
                        {d1(h.transitP50)} <span className="text-muted">({d1(h.transitP10)} to {d1(h.transitP90)})</span>
                      </td>
                      <td className="py-1 pr-2 text-right">{d1(h.transitSdD)}</td>
                      <td className="py-1 pr-2 text-right">
                        {inr(h.costPerShipmentInr)}
                        {h.costPerShipmentInr != null && h.costP10 !== h.costP90 && (
                          <div className="text-[11px] text-muted">
                            {inr(h.costP10)} to {inr(h.costP90)}
                          </div>
                        )}
                        <div className="text-[11px] text-muted">
                          {h.priced} of {h.shipments} priced
                        </div>
                      </td>
                      <td className="py-1 pr-2 text-right">{units(o.safetyStockUnits)}</td>
                      <td className="py-1 pr-2 text-right">{units(o.inTransitUnits)}</td>
                      <td className="py-1 pr-2 text-right">{inr(o.transportPerYearInr)}</td>
                      <td className="py-1 pr-2 text-right">{inr(hold)}</td>
                      <td className="py-1 pr-2 text-right font-medium">{inr(o.totalPerYearInr)}</td>
                      <td className="py-1 text-right">{inr(o.totalPerUnitInr)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {lc.options.some((o) => o.missing.length) && (
            <ul className="text-[11.5px] text-muted">
              {lc.options
                .filter((o) => o.missing.length)
                .map((o) => (
                  <li key={o.history.mode}>
                    {MODE_LABEL[o.history.mode]}: {o.missing.join(' ')}
                  </li>
                ))}
            </ul>
          )}
        </section>
      ))}
      {costed.length > 0 && (
        <div className="text-[11.5px] text-muted">
          Safety stock is for a {a.serviceLevelPct}% service level (z = {costed[0].lc.z.toFixed(2)}). Holding is safety stock plus stock in transit at {a.holdingRatePct}% a year. Totals add estimated transport to estimated holding on the assumptions above; the contract cost of a shipment is measured and shown apart.
        </div>
      )}
      </div>
    </div>
  );
}
