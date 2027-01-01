import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { electricDefaults, filterElectricLanes, validPlan, type ElectricLaneQueue, type ElectricModel, type ElectricPlan } from '@/kernel/electric';
import { TRUCKS, isTruck, type CostInputState } from '@/kernel/shouldcost';
import { weekLabel } from '@/kernel/surcharges';
import { LOC } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Btn, cx } from './bits';
import { Def } from './Explore';

const fields: [Exclude<keyof ElectricPlan, 'truck' | 'chargers'>, string][] = [
  ['rangeKm', 'Usable range (km)'], ['kwhKm', 'Energy (kWh/km)'], ['tariff', 'Electricity (₹/kWh)'],
  ['gridKg', 'Grid (kg CO₂e/kWh)'], ['dieselKg', 'Diesel (kg CO₂e/L)'],
  ['electricInr', 'Electric truck (₹)'], ['dieselInr', 'Diesel truck (₹)'], ['lifeKm', 'Vehicle life (km)'],
  ['runningKm', 'Electric upkeep (₹/km)'],
];
const input = 'rounded border border-line bg-raise px-2 py-1 text-ink';
const name = (id: string) => LOC[id]?.name ?? id;
const fmt = (n: number | null) => n == null ? '—' : n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function ElectricPlanner({ clientId, model, cost, preview, changed, saved }: {
  clientId: string;
  model: ElectricModel;
  cost: CostInputState;
  preview: (plan: ElectricPlan | null) => void;
  changed: boolean;
  saved: boolean;
}) {
  const k = useKernel();
  const { plan, rows } = model;
  const [route, setRoute] = useState('');
  const [site, setSite] = useState('');
  const [km, setKm] = useState('');
  const [kw, setKw] = useState('');
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState('');
  const [editing, setEditing] = useState<{ field: string; value: string } | null>(null);
  const [queue, setQueue] = useState<ElectricLaneQueue>('all');
  const shown = filterElectricLanes(rows, queue);
  const row = rows.find(r => r.from + '|' + r.to === route);
  const add = () => {
    if (!row || !row.km || !site.trim() || !(Number(km) > 0 && Number(km) < row.km) || !(Number(kw) > 0 && Number.isFinite(Number(kw)))) {
      setError('Choose a road leg, name the stop and enter a positive power and a distance between the endpoints.');
      return;
    }
    const charger = { from: row.from, to: row.to, name: site.trim(), km: Number(km), kw: Number(kw) };
    const next = { ...plan, chargers: [...plan.chargers, charger] };
    if (!validPlan(next)) return setError('Use at most 200 stops with names up to 80 characters.');
    preview(next);
    setSite(''); setKm(''); setKw(''); setError('');
  };
  const save = async () => {
    try {
      await k.record({ type: 'ELECTRIC_PLAN_SET', clientId, plan }, 'electric', clientId + ':' + Date.now());
      preview(null);
      setError('');
    } catch {
      setError('Could not save the scenario. The preview is still here.');
    }
  };
  const t = cost.inputs.trucks[plan.truck];
  const def = OTHER_DEFINITIONS.electricTruck;
  return (
    <details className="mb-3 rounded border border-line bg-panel p-3 text-[12.5px]" data-testid="electric-planner">
      <summary className="cursor-pointer font-medium">Electric truck planner · {plan.truck} · {changed ? 'unsaved preview' : saved ? 'saved assumptions' : 'example assumptions'}</summary>
      <p className="my-2 text-muted">
        Estimates only · internal costs. {k.workspace === 'sandbox' && 'Simulated workspace. '}
        Compare road legs for this client. Each leg starts full. Route length is the road km routed on main roads from OpenStreetMap where the road network covers both places, otherwise the straight-line distance × {cost.inputs.roadFactor}.
        Charging uses the fewest stops at entered power, with no queues, detours or charging losses. Verify sites and range before dispatch.
        <Def name={def.name} text={def.definition} />
      </p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <label className="grid gap-1">Truck type
          <select className={input} value={plan.truck} onChange={e => {
            const truck = e.target.value;
            if (isTruck(truck)) {
              preview({ ...electricDefaults(truck), chargers: plan.chargers, tariff: plan.tariff, gridKg: plan.gridKg, dieselKg: plan.dieselKg });
              setInvalid('');
            }
          }}>{TRUCKS.map(v => <option key={v}>{v}</option>)}</select>
        </label>
        {fields.map(([key, label]) => (
          <label key={key} className="grid gap-1">{label}
            <input className={input + ' w-full'} type="number" step="any" min="0" value={editing?.field === key ? editing.value : plan[key]} onBlur={() => setEditing(null)} onChange={e => {
              setEditing({ field: key, value: e.target.value });
              const next = { ...plan, [key]: e.target.valueAsNumber };
              if (!validPlan(next)) return setInvalid('Use positive range, energy use, vehicle life and diesel emissions. All other inputs must be zero or more.');
              setInvalid('');
              preview(next);
            }} />
          </label>
        ))}
      </div>
      {invalid && <p className="mt-1 text-amber" role="alert">{invalid}</p>}
      <p className="my-2 text-muted">Changing truck type resets vehicle assumptions. Diesel uses {t.kmPerL} km/L, maintenance ₹{t.maintPerKm}/km and tyres ₹{t.tyresPerKm}/km from Should-cost. Both spread vehicle cost over its life. Wages, tolls, financing and residual value excluded. Diesel prices older than the {cost.inputs.dieselMaxAgeDays}-day weekly window are excluded.</p>
      <div className="flex flex-wrap items-center gap-2">
        <select className={input + ' max-w-full'} aria-label="Charging lane" value={route} onChange={e => setRoute(e.target.value)}>
          <option value="">Choose a road leg</option>
          {rows.map(r => <option key={r.from + '|' + r.to} value={r.from + '|' + r.to}>{name(r.from)} → {name(r.to)} · {fmt(r.km)} km</option>)}
        </select>
        <input className={input} aria-label="Charging location" placeholder="Charging location" maxLength={80} value={site} onChange={e => setSite(e.target.value)} />
        <input className={input + ' w-36'} aria-label="Km from origin" type="number" placeholder="Km from origin" value={km} onChange={e => setKm(e.target.value)} />
        <input className={input + ' w-28'} aria-label="Power in kW" type="number" placeholder="Power, kW" value={kw} onChange={e => setKw(e.target.value)} />
        <Btn kind="line" onClick={add}>Add stop</Btn>
      </div>
      {plan.chargers.map((c, i) => (
        <div className="mt-1" key={i}>
          {name(c.from)} → {name(c.to)} · {c.name} · {c.km} km · {c.kw} kW
          <button className="ml-2 underline" onClick={() => preview({ ...plan, chargers: plan.chargers.filter((_, n) => n !== i) })}>Remove</button>
        </div>
      ))}
      <div className="my-3 flex flex-wrap items-center gap-2">
        <Btn kind="solid" disabled={!changed || !!invalid || !k.can('ELECTRIC_PLAN_SET')} onClick={save}>Save for this client</Btn>
        <Btn kind="line" disabled={!changed} onClick={() => { preview(null); setInvalid(''); setError(''); }}>Discard preview</Btn>
        <span className="text-muted">Edits update the pathway below. Only admins can save. Client reports use saved or example assumptions and omit prices.</span>
      </div>
      {error && <p role="alert" className="text-red">{error}</p>}
      {!rows.length ? <p>No road legs for this client.</p> : (
        <>
        <div className="mb-1 flex flex-wrap items-center gap-1" role="group" aria-label="Electric road legs queue">
          {(
            [
              ['attention', 'Needs attention', 'Queue: electric road legs needing attention'],
              ['feasible', 'Feasible', 'Queue: electric road legs that can be driven'],
              ['savesMoney', 'Saves money', 'Queue: electric road legs that save money'],
              ['savesCarbon', 'Saves carbon', 'Queue: electric road legs that save carbon'],
              ['all', 'All legs', 'Queue: every electric road leg'],
            ] as [ElectricLaneQueue, string, string][]
          ).map(([val, label, aria]) => (
            <button key={val} type="button" aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-small sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-small text-muted" data-testid="electric-queue-count">
            {shown.length} of {rows.length} shown
          </span>
        </div>
        {shown.length === 0 && <p className="mb-1 text-muted">Nothing in this queue.</p>}
        <div className="overflow-auto">
          <table className="tnum w-full text-right text-[12px]" aria-label="Electric road legs by feasibility and carbon saving">
            <thead><tr>{['Road leg', 'Km', 'Charging plan', 'Extra min', 'Diesel ₹/L', 'Diesel ₹/km', 'Electric ₹/km', '₹ saved/trip', 'kg CO₂e saved/trip'].map((h, i) => <th key={h} className={'p-1 font-medium ' + (i === 0 || i === 2 ? 'text-left' : '')}>{h}</th>)}</tr></thead>
            <tbody>{shown.map(r => (
              <tr key={r.from + '|' + r.to} className="border-t border-line">
                <td className="py-2 text-left">{name(r.from)} → {name(r.to)}</td>
                <td>{fmt(r.km)}</td>
                <td className="px-2 text-left">
                  {!r.km ? 'Distance unavailable' : !r.feasible ? <span className="text-amber">Not feasible · no onward charge from km {fmt(r.reachedKm)}</span>
                    : r.stops.length ? <>{r.stops.length} {r.stops.length === 1 ? 'stop' : 'stops'}{r.stops.map(s => <div key={s.km}>{s.name} at km {fmt(s.km)} · {s.kw} kW · {fmt(s.minutes)} min</div>)}</> : 'Direct · 0 stops'}
                </td>
                <td>{fmt(r.minutes)}</td>
                <td>{r.diesel ? <>{fmt(r.diesel.inrPerL)}<div className="text-muted">{r.diesel.place ? name(r.diesel.place) : 'Weekly'} · {weekLabel(r.diesel.weekStart)}</div></> : 'No price'}</td>
                <td>{fmt(r.dieselKm)}</td><td>{fmt(r.electricKm)}</td><td>{fmt(r.savedInr)}</td><td>{fmt(r.savedKg)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        </>
      )}
    </details>
  );
}
