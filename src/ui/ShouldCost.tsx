// Should-cost estimate per lane and truck (#407): beside the contracted rate on road rate cards, beside the bids on
// road lanes in tenders, and the Should-cost tab in Freight audit where an admin sets the inputs, the tolls and a
// place's own diesel price. The estimate is internal and is never added to a contracted or measured figure.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import { conv, money, type RateCard } from '@/kernel/audit';
import { LOC, LOCATIONS } from '@/kernel/ref';
import { allLanes } from '@/kernel/lanes';
import { weekLabel, weekStart } from '@/kernel/surcharges';
import { DEFAULT_INPUTS, DEFAULT_TRUCK, INPUT_LABEL, TRUCK_LABEL, TRUCKS, filterTolls, gapToRate, inputErrors, isTruck, shouldCost, tollErrors, type CostLeg, type Estimate, type ShouldCostInputs, type TollEntry, type TollQueue, type TruckInputs } from '@/kernel/shouldcost';
import { Btn, cx, Intro, PageHead } from './bits';
import { NumberBox } from './NumberBox';
import { abs } from './format';
import { Later, SheetImport } from './screens';

const inr = (v: number) => money(Math.round(v), 'INR');
const pct = (v: number) => `${Math.round(v * 100)}%`;
const field = 'mt-0.5 block h-8 rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[13px]';
const num = 'h-6 w-20 rounded-[3px] border border-line bg-raise px-1 text-right text-[12px]';
const placeName = (id: string) => LOC[id]?.name ?? id;

function useCostInputs() {
  const k = useKernel();
  return sources.costInputs.read(k.events);
}

/** The estimate's lines, inputs and assumptions, and what is missing. */
export function EstimateDetail({ e, rateInr, what }: { e: Estimate; rateInr?: number | null; what?: string }) {
  const gap = rateInr != null ? gapToRate(e, rateInr, what) : null;
  return (
    <div className="space-y-1.5 text-[12px]" data-testid="should-cost-detail">
      <table className="w-full max-w-[640px]" aria-label="Should-cost build-up">
        <tbody>
          {e.lines.map((l) => (
            <tr key={l.key} className="border-b border-line2 align-top">
              <td className="py-0.5 pr-3">{l.label}</td>
              <td className="tnum py-0.5 pr-3 text-right">{inr(l.inr)}</td>
              <td className="py-0.5 text-muted">{l.how}</td>
            </tr>
          ))}
          <tr className="font-medium">
            <td className="py-0.5 pr-3">{e.total != null ? 'Estimate a trip' : 'Worked out so far'}</td>
            <td className="tnum py-0.5 pr-3 text-right">{inr(e.total ?? e.partial)}</td>
            <td className="py-0.5 font-normal text-muted">{e.total != null ? 'an estimate, not a measured cost' : 'no total while an input is missing'}</td>
          </tr>
        </tbody>
      </table>
      {e.missing.length > 0 && (
        <div className="text-amber">
          Missing, not guessed: <ul className="list-disc pl-5">{e.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </div>
      )}
      {gap && <div>{gap.text}</div>}
      <ul className="list-disc pl-5 text-muted">
        {e.assumptions.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </div>
  );
}

/** One line under a road rate card's base rate: the estimate, the gap and its main driver; the build-up on a click. */
export function ShouldCostCard({ c }: { c: RateCard }) {
  const st = useCostInputs();
  const [open, setOpen] = useState<string | null>(null);
  const rows = useMemo(() => {
    if (c.mode !== 'road' || c.basis !== 'trip') return [];
    return Object.entries(c.base).map(([eq, v]) => ({ eq, rateInr: conv(v, c.ccy, 'INR'), e: shouldCost([{ from: c.from, to: c.to }], eq, Date.now(), st) }));
  }, [c, st]);
  if (!rows.length) return null;
  return (
    <div className="mt-0.5 text-[11.5px]" data-testid="should-cost">
      {rows.map(({ eq, rateInr, e }) => {
        const gap = gapToRate(e, rateInr);
        return (
          <div key={eq}>
            <button className="text-left text-ai hover:underline" onClick={() => setOpen((x) => (x === eq ? null : eq))} aria-expanded={open === eq}>
              Should-cost{rows.length > 1 || eq !== '*' ? ` (${isTruck(eq) ? eq : eq === '*' ? `any truck, as ${DEFAULT_TRUCK}` : `${eq}, as ${DEFAULT_TRUCK}`})` : ''}: {e.total != null ? `${inr(e.total)} (estimate)` : `incomplete, ${e.missing.length} input${e.missing.length === 1 ? '' : 's'} missing`}
            </button>
            {gap && <span className={cx('ml-1', Math.abs(gap.pct) < 0.1 ? 'text-muted' : gap.pct > 0 ? 'text-amber' : 'text-ok')}>{`${gap.pct >= 0 ? '+' : '−'}${pct(Math.abs(gap.pct))}`}{e.driver ? `, ${e.driver.label.toLowerCase()} ${pct(e.driver.share)}` : ''}</span>}
            {open === eq && (
              <div className="mt-1 rounded-[4px] border border-line bg-panel p-2">
                <EstimateDetail e={e} rateInr={rateInr} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Under a road lane in a tender: the estimate a trip beside the bids, and the lowest bid's gap to it. */
export function ShouldCostLane({ lane, lowestInr }: { lane: { mode: string; from: string; to: string; basis: string; equipment: string; units: number }; lowestInr: number | null }) {
  const st = useCostInputs();
  const [open, setOpen] = useState(false);
  const e = useMemo(() => (lane.mode === 'road' && lane.basis === 'trip' ? shouldCost([{ from: lane.from, to: lane.to }], lane.equipment, Date.now(), st) : null), [lane, st]);
  if (!e) return null;
  const perShipment = e.total != null ? e.total * lane.units : null;
  const gap = lowestInr != null && perShipment != null ? gapToRate({ ...e, total: perShipment }, lowestInr, 'The lowest bid') : null;
  return (
    <div className="mb-1.5 text-[12px]" data-testid="should-cost-lane">
      <button className="text-left text-ai hover:underline" onClick={() => setOpen((x) => !x)} aria-expanded={open}>
        Should-cost a shipment (estimate): {perShipment != null ? `${inr(perShipment)}${lane.units !== 1 ? ` for ${lane.units} trips` : ''}` : `incomplete, ${e.missing.length} input${e.missing.length === 1 ? '' : 's'} missing`}
      </button>
      {gap ? <span className="ml-1 text-muted">{gap.text}</span> : e.driver && <span className="ml-1 text-muted">{e.driver.label} is {pct(e.driver.share)} of the estimate.</span>}
      {open && (
        <div className="mt-1 rounded-[4px] border border-line bg-panel p-2">
          <EstimateDetail e={e} />
        </div>
      )}
    </div>
  );
}

/** The Should-cost tab: try a lane, and (admins) set the inputs, the tolls and a place's own diesel price. */
export function ShouldCostTab() {
  const k = useKernel();
  const st = useCostInputs();
  const admin = k.can('SHOULD_COST_SET') && k.canWrite;
  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Should-cost a truck trip"
        sub={
          <Intro className="" more={<>It adds up fuel, tolls, the driver, maintenance and tyres, the empty return and the transporter’s margin. It is never added to a contracted or measured cost, and it stays inside the team. Diesel uses the same weekly price as the fuel clauses (Diesel prices tab). Nothing is collected from outside: prices and tolls are typed in or imported from a sheet.</>}>
            An estimate of what one loaded trip ought to cost, as a fair-price check beside road rate cards and tender bids.
          </Intro>
        }
      />
      <div className="max-w-[900px] space-y-6 px-5 py-4">
        <TryLane />
        <Inputs admin={admin} />
        <Tolls admin={k.can('TOLLS_SET') && k.canWrite} />
        <PlaceDiesel admin={k.can('DIESEL_PRICE_SET') && k.canWrite} />
        <p className="text-[11.5px] text-faint">{st.setAt ? `Inputs set by ${k.nameOf(st.setBy!)} · ${abs(st.setAt)}.` : 'Inputs: the stated defaults.'}</p>
      </div>
    </div>
  );
}

function TryLane() {
  const st = useCostInputs();
  const roadLanes = allLanes().filter((l) => l.legs.some((g) => g.mode === 'road'));
  const [laneId, setLaneId] = useState(roadLanes[0]?.id ?? '');
  const [truck, setTruck] = useState<string>(DEFAULT_TRUCK);
  const lane = roadLanes.find((l) => l.id === laneId);
  const legs: CostLeg[] = lane ? lane.legs.filter((g) => g.mode === 'road').map((g) => ({ from: g.from, to: g.to })) : [];
  const e = useMemo(() => (lane ? shouldCost(legs, truck, Date.now(), st) : null), [lane, truck, st]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section aria-label="Try a lane" className="space-y-2">
      <h2 className="text-section font-semibold">Try a lane</h2>
      {!roadLanes.length ? (
        <p className="text-[12.5px] text-muted">No lanes with a road leg yet. Add lanes in Network → Master data.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12.5px] text-muted">
              Lane
              <select className={field} value={laneId} onChange={(ev) => setLaneId(ev.target.value)} aria-label="Lane">
                {roadLanes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12.5px] text-muted">
              Truck
              <select className={field} value={truck} onChange={(ev) => setTruck(ev.target.value)} aria-label="Truck">
                {TRUCKS.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          {lane && legs.length < lane.legs.length && <p className="text-[12px] text-muted">Only the lane’s road legs are estimated: {legs.map((g) => `${placeName(g.from)} → ${placeName(g.to)}`).join(', ')}.</p>}
          {e && <EstimateDetail e={e} />}
        </>
      )}
    </section>
  );
}

function Inputs({ admin }: { admin: boolean }) {
  const k = useKernel();
  const st = useCostInputs();
  const [draft, setDraft] = useState<ShouldCostInputs | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const cur = draft ?? st.inputs;
  const errs = draft ? inputErrors(draft) : [];
  const setTop = (key: keyof typeof INPUT_LABEL, v: number) => setDraft({ ...cur, [key]: v });
  const setTruck = (t: (typeof TRUCKS)[number], key: keyof TruckInputs, v: number) => setDraft({ ...cur, trucks: { ...cur.trucks, [t]: { ...cur.trucks[t], [key]: v } } });
  return (
    <section aria-label="Inputs" className="space-y-2">
      <h2 className="text-section font-semibold">Inputs</h2>
      <p className="text-[12.5px] text-muted">Each input has a stated default (typical Indian full-truckload figures, assumed, not measured). {admin ? 'Change one and save; the estimate everywhere uses the new figures.' : 'Only an admin can change them.'}</p>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-[12.5px]">
        {(Object.keys(INPUT_LABEL) as (keyof typeof INPUT_LABEL)[]).map((key) => (
          <label key={key} className="flex items-center gap-2">
            <span className="w-56 text-muted">{INPUT_LABEL[key]}</span>
            <NumberBox className={num} disabled={!admin} aria-label={INPUT_LABEL[key]} value={cur[key]} onValue={(v) => setTop(key, v)} />
            {cur[key] !== DEFAULT_INPUTS[key] && <span className="text-[11px] text-faint">default {DEFAULT_INPUTS[key]}</span>}
          </label>
        ))}
      </div>
      <table className="text-[12.5px]" aria-label="Inputs by truck">
        <thead>
          <tr className="text-left text-[11.5px] text-muted">
            <th className="py-1 pr-3 font-medium">Truck</th>
            {(Object.keys(TRUCK_LABEL) as (keyof TruckInputs)[]).map((key) => (
              <th key={key} className="py-1 pr-2 text-right font-medium">
                {TRUCK_LABEL[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {TRUCKS.map((t) => (
            <tr key={t} className="border-t border-line2">
              <td className="py-1 pr-3">{t}</td>
              {(Object.keys(TRUCK_LABEL) as (keyof TruckInputs)[]).map((key) => (
                <td key={key} className="py-1 pr-2 text-right">
                  <NumberBox className={num} disabled={!admin} aria-label={`${t} ${TRUCK_LABEL[key]}`} value={cur.trucks[t][key]} onValue={(v) => setTruck(t, key, v)} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {errs.length > 0 && (
        <ul className="list-disc pl-5 text-[12px] text-red">
          {errs.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {admin && (
        <div className="flex gap-2">
          <Btn
            kind="solid"
            disabled={!draft || errs.length > 0}
            onClick={async () => {
              if (!draft) return;
              try {
                await k.record({ type: 'SHOULD_COST_SET', inputs: draft }, 'shouldcost', `inputs:${Date.now()}`);
                setDraft(null);
                setMsg({ ok: true, t: 'Inputs saved.' });
              } catch (err) {
                setMsg({ ok: false, t: err instanceof Error ? err.message : String(err) });
              }
            }}
          >
            Save the inputs
          </Btn>
          <Btn kind="line" onClick={() => setDraft({ ...DEFAULT_INPUTS })}>
            Back to the defaults
          </Btn>
          {draft && <Btn onClick={() => setDraft(null)}>Discard changes</Btn>}
        </div>
      )}
      {msg && <div className={cx('text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
    </section>
  );
}

const placeOptions = () =>
  LOCATIONS.filter((l) => l.kind !== 'airport').map((l) => (
    <option key={l.id} value={l.id}>
      {l.name}
    </option>
  ));

function Tolls({ admin }: { admin: boolean }) {
  const k = useKernel();
  const st = useCostInputs();
  const [d, setD] = useState({ from: '', to: '', truck: DEFAULT_TRUCK as string, toll: '', plazas: '', checked: '' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const rows = useMemo(() => [...st.tolls.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.truck.localeCompare(b.truck)), [st.tolls]);
  const [queue, setQueue] = useState<TollQueue>('all');
  const shown = filterTolls(rows, queue, k.now);
  return (
    <section aria-label="Tolls" className="space-y-2">
      <h2 className="text-section font-semibold">Tolls</h2>
      <p className="text-[12.5px] text-muted">The total toll for one trip, per lane and truck, with the number of plazas and the day the fees were checked (from the NHAI toll information pages or a receipt). Fees are revised each year on 1 April; a toll checked before then is flagged. A lane with no toll entered has no total estimate.</p>
      {admin ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (ev) => {
            ev.preventDefault();
            const t: TollEntry = { from: d.from, to: d.to, truck: d.truck as TollEntry['truck'], inrPerTrip: d.toll.trim() === '' ? NaN : Number(d.toll), checkedAt: d.checked ? Date.parse(`${d.checked}T12:00:00+05:30`) : NaN, ...(d.plazas.trim() ? { plazas: Number(d.plazas) } : {}) };
            const errs = tollErrors(t);
            if (errs.length) return setMsg({ ok: false, t: errs.join(' ') });
            try {
              await k.record({ type: 'TOLLS_SET', tolls: [t], via: 'Typed in' }, 'shouldcost', `toll:${t.from}:${t.to}:${t.truck}:${Date.now()}`);
              setMsg({ ok: true, t: `Saved ${inr(t.inrPerTrip)} a trip for ${placeName(t.from)} to ${placeName(t.to)}, ${t.truck}.` });
              setD({ ...d, toll: '', plazas: '' });
            } catch (err) {
              setMsg({ ok: false, t: err instanceof Error ? err.message : String(err) });
            }
          }}
        >
          <label className="text-[12.5px] text-muted">
            From
            <select className={field} value={d.from} onChange={(ev) => setD({ ...d, from: ev.target.value })} aria-label="Toll from">
              <option value="">Choose</option>
              {placeOptions()}
            </select>
          </label>
          <label className="text-[12.5px] text-muted">
            To
            <select className={field} value={d.to} onChange={(ev) => setD({ ...d, to: ev.target.value })} aria-label="Toll to">
              <option value="">Choose</option>
              {placeOptions()}
            </select>
          </label>
          <label className="text-[12.5px] text-muted">
            Truck
            <select className={field} value={d.truck} onChange={(ev) => setD({ ...d, truck: ev.target.value })} aria-label="Toll truck">
              {TRUCKS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="text-[12.5px] text-muted">
            ₹ a trip
            <input className={cx(field, 'w-24')} inputMode="decimal" value={d.toll} onChange={(ev) => setD({ ...d, toll: ev.target.value })} aria-label="Toll ₹ a trip" />
          </label>
          <label className="text-[12.5px] text-muted">
            Plazas
            <input className={cx(field, 'w-16')} inputMode="numeric" value={d.plazas} onChange={(ev) => setD({ ...d, plazas: ev.target.value })} aria-label="Toll plazas" />
          </label>
          <label className="text-[12.5px] text-muted">
            Checked on
            <input type="date" className={field} value={d.checked} onChange={(ev) => setD({ ...d, checked: ev.target.value })} aria-label="Toll checked on" />
          </label>
          <Btn kind="solid" type="submit">
            Save the toll
          </Btn>
          <Btn kind="line" onClick={() => setImporting((x) => !x)}>
            {importing ? 'Close the import' : 'Import tolls from a sheet'}
          </Btn>
        </form>
      ) : (
        <p className="text-[12.5px] text-muted">Only an admin can enter tolls.</p>
      )}
      {msg && <div className={cx('text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {importing && admin && (
        <div className="rounded-[6px] border border-line">
          <Later>
            <SheetImport kinds={['tolls']} initial="tolls" />
          </Later>
        </div>
      )}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['stale', 'Checked before the revision', 'Queue: tolls checked before the revision'],
              ['fresh', 'Checked since', 'Queue: tolls checked since the revision'],
              ['noPlazas', 'Plazas not recorded', 'Queue: tolls with plazas not recorded'],
              ['all', 'All tolls', 'Queue: every toll'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {rows.length} shown
          </span>
        </div>
      )}
      {rows.length > 0 && shown.length === 0 && <p className="text-[12.5px] text-muted">No tolls in this queue.</p>}
      {shown.length > 0 ? (
        <div className="scroll-x">
        <table className="w-full text-[12.5px] max-sm:min-w-[560px]" aria-label="Tolls by lane and truck">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 font-medium">Lane</th>
              <th className="py-1 font-medium">Truck</th>
              <th className="py-1 text-right font-medium">₹ a trip</th>
              <th className="py-1 text-right font-medium">Plazas</th>
              <th className="py-1 pl-4 font-medium">Checked on</th>
              <th className="py-1 pl-4 font-medium">Entered</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={`${r.from}|${r.to}|${r.truck}`} className="border-t border-line2">
                <td className="py-1.5">
                  {placeName(r.from)} → {placeName(r.to)}
                </td>
                <td className="py-1.5">{r.truck}</td>
                <td className="tnum py-1.5 text-right">{inr(r.inrPerTrip)}</td>
                <td className="tnum py-1.5 text-right">{r.plazas ?? '—'}</td>
                <td className="py-1.5 pl-4">{new Date(r.checkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td className="py-1.5 pl-4 text-muted">
                  {r.via} · {k.nameOf(r.by)} · {abs(r.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-[12.5px] text-muted">No tolls yet.</p>
      ) : null}
    </section>
  );
}

function PlaceDiesel({ admin }: { admin: boolean }) {
  const k = useKernel();
  const st = useCostInputs();
  const [place, setPlace] = useState('');
  const [week, setWeek] = useState('');
  const [price, setPrice] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const rows = useMemo(() => [...st.placeDiesel.values()].sort((a, b) => b.weekStart - a.weekStart || a.place.localeCompare(b.place)), [st.placeDiesel]);
  return (
    <section aria-label="Diesel by place" className="space-y-2">
      <h2 className="text-section font-semibold">Diesel by place</h2>
      <p className="text-[12.5px] text-muted">Diesel prices differ by state. A price entered for a place is used for trips that start there; elsewhere the estimate uses the weekly price on the Diesel prices tab, the one the fuel clauses use. A place’s price never changes a fuel surcharge.</p>
      {admin ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={async (ev) => {
            ev.preventDefault();
            const d = week ? Date.parse(`${week}T12:00:00+05:30`) : NaN;
            const v = Number(price);
            if (!LOC[place]) return setMsg({ ok: false, t: 'Choose a place.' });
            if (!Number.isFinite(d)) return setMsg({ ok: false, t: 'Pick a date in the week.' });
            if (!(v >= 1 && v <= 1000)) return setMsg({ ok: false, t: 'Enter the price in ₹ per litre, between 1 and 1,000.' });
            try {
              await k.setDieselPrices([{ weekStart: weekStart(d), inrPerL: v, place }], 'Typed in');
              setMsg({ ok: true, t: `Saved ₹${v} per litre at ${placeName(place)} for the week of ${weekLabel(weekStart(d))}.` });
              setPrice('');
            } catch (err) {
              setMsg({ ok: false, t: err instanceof Error ? err.message : String(err) });
            }
          }}
        >
          <label className="text-[12.5px] text-muted">
            Place
            <select className={field} value={place} onChange={(ev) => setPlace(ev.target.value)} aria-label="Diesel place">
              <option value="">Choose</option>
              {placeOptions()}
            </select>
          </label>
          <label className="text-[12.5px] text-muted">
            A day in the week
            <input type="date" className={field} value={week} onChange={(ev) => setWeek(ev.target.value)} aria-label="Diesel week at the place" />
          </label>
          <label className="text-[12.5px] text-muted">
            ₹ per litre
            <input className={cx(field, 'w-28')} inputMode="decimal" value={price} onChange={(ev) => setPrice(ev.target.value)} aria-label="Diesel ₹ per litre at the place" />
          </label>
          <Btn kind="solid" type="submit">
            Save the place’s price
          </Btn>
        </form>
      ) : (
        <p className="text-[12.5px] text-muted">Only an admin can enter diesel prices.</p>
      )}
      {msg && <div className={cx('text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {rows.length > 0 && (
        <table className="w-full text-[12.5px]" aria-label="Diesel prices by place">
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.place}|${r.weekStart}`} className="border-t border-line2">
                <td className="py-1.5">{placeName(r.place)}</td>
                <td className="py-1.5">Week of {weekLabel(r.weekStart)}</td>
                <td className="tnum py-1.5 text-right">{r.inrPerL.toFixed(2)}</td>
                <td className="py-1.5 pl-4 text-muted">
                  {r.source} · {k.nameOf(r.by)} · {abs(r.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
