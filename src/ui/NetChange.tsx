import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import { laneVolumes } from '@/kernel/rfq';
import { compareChange, optionStats, type Monthly, type Option, type OptionStats } from '@/kernel/netchange';
import { FALLBACK } from '@/kernel/lateness';
import { fmtKg } from '@/kernel/carbon';
import { cx, Empty, PageHead } from './bits';
import { FirstData } from './FirstData';

const D = 864e5;
const place = (id: string) => LOC[id]?.name ?? id;
const inr = (v: number | null) => (v == null ? '—' : Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const d1 = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} d`);
const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink';
const optKey = (o: Option) => `${o.mode}|${o.from}|${o.to}|${o.partyId ?? ''}`;
const fromKey = (k: string): Option => {
  const [mode, from, to, p] = k.split('|');
  return { mode: mode as Option['mode'], from, to, ...(p ? { partyId: p } : {}) };
};
const label = (o: Option) => `${MODE_LABEL[o.mode]} ${place(o.from)} → ${place(o.to)}${o.partyId ? `, ${PARTY[o.partyId]?.name ?? o.partyId}` : ', any carrier'}`;

/** What-if network changes (#102): move a share of a lane's volume to another route or carrier, from delivered history. */
export function NetChange() {
  const k = useKernel();
  const now = Date.now();
  const [days, setDays] = useState(180);
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const lanes = useMemo(() => laneVolumes(ships, now - days * D, now), [ships, days]); // eslint-disable-line react-hooks/exhaustive-deps
  // every option with history: each lane with any carrier, and with each carrier that ran it
  const options = useMemo(() => lanes.flatMap((l) => [{ mode: l.mode, from: l.from, to: l.to } as Option, ...l.carriers.map((p) => ({ mode: l.mode, from: l.from, to: l.to, partyId: p }) as Option)]), [lanes]);
  const [baseK, setBaseK] = useState('');
  const [altK, setAltK] = useState('');
  const [share, setShare] = useState(30);
  const [lateDay, setLateDay] = useState(FALLBACK.standard);
  const base = baseK ? fromKey(baseK) : options[0];
  const lane = lanes.find((l) => base && l.mode === base.mode && l.from === base.from && l.to === base.to);
  const alts = options.filter((o) => base && optKey(o) !== optKey(base));
  const alt = altK && alts.some((o) => optKey(o) === altK) ? fromKey(altK) : alts[0];
  const [volume, setVolume] = useState<number | null>(null);
  const vol = volume ?? Math.max(1, Math.round(lane?.perMonth ?? 1));
  const weight = lane?.avgWeightKg ?? 0;
  const res = useMemo(() => {
    if (!base || !alt) return null;
    const since = now - days * D;
    const b = optionStats(ships, base, since, k.rateCards, k.loads, weight);
    const a = optionStats(ships, alt, since, k.rateCards, k.loads, weight);
    return compareChange(b, a, vol, share / 100, lateDay);
  }, [base && optKey(base), alt && optKey(alt), ships, days, k.rateCards, k.loads, weight, vol, share, lateDay]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!options.length) return <Empty title="No delivered legs in this window">What-if changes are worked out from delivered history. <FirstData practice="Widen the window, or let the simulator run." widen="Widen the window" /></Empty>;
  return (
    <div className="text-body" aria-label="Network change">
      <PageHead
        title="Network change"
        sub={
          <>
            <div>What moving part of a lane to another route or carrier would cost and save. Nothing changes until a person books differently.</div>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the history behind these figures is simulated.</div>}
          </>
        }
      />
      <div className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Move</span>
        <input type="number" min={0} max={100} step={5} aria-label="Share to move" className={cx(sel, 'w-[60px] text-right')} value={share} onChange={(e) => setShare(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
        <span className="text-muted">% of</span>
        <input type="number" min={1} aria-label="Shipments a month" className={cx(sel, 'w-[64px] text-right')} value={vol} onChange={(e) => setVolume(Math.max(1, Number(e.target.value) || 1))} />
        <span className="text-muted">shipments a month from</span>
        <select className={cx(sel, 'max-w-[360px]')} aria-label="Current option" value={base ? optKey(base) : ''} onChange={(e) => (setBaseK(e.target.value), setVolume(null))}>
          {options.map((o) => (
            <option key={optKey(o)} value={optKey(o)}>
              {label(o)}
            </option>
          ))}
        </select>
        <span className="text-muted">to</span>
        <select className={cx(sel, 'max-w-[360px]')} aria-label="Alternative option" value={alt ? optKey(alt) : ''} onChange={(e) => setAltK(e.target.value)}>
          {alts.map((o) => (
            <option key={optKey(o)} value={optKey(o)}>
              {label(o)}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-muted">
        <label className="flex items-center gap-1.5">
          History
          <select className={sel} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="History window">
            {[90, 180, 365].map((d) => (
              <option key={d} value={d}>
                last {d} days
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Cost of a day late ₹
          <input type="number" min={0} step={1000} aria-label="Cost of a day late" className={cx(sel, 'w-[96px]')} value={lateDay} onChange={(e) => setLateDay(Number(e.target.value) || 0)} />
          {lateDay === FALLBACK.standard && <span>(standard fallback, an assumption)</span>}
        </label>
      </div>
      {res && (
        <>
          <table className="w-full max-w-[1000px]" aria-label="The two options">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Option</th>
                <th className="text-right font-normal">Delivered legs</th>
                <th className="text-right font-normal">Transit, median (10th–90th)</th>
                <th className="text-right font-normal">Late legs</th>
                <th className="text-right font-normal">Days late when late</th>
                <th className="text-right font-normal">Contract cost a leg</th>
                <th className="text-right font-normal">CO2e a shipment (estimate)</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Now', res.base],
                ['Alternative', res.alt],
              ].map(([n, o]) => (
                <OptRow key={n as string} name={n as string} o={o as OptionStats} />
              ))}
            </tbody>
          </table>
          <table className="w-full max-w-[1000px]" aria-label="A month, before and after">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">A month</th>
                <th className="text-right font-normal">Contract cost (measured)</th>
                <th className="text-right font-normal">Late shipments expected</th>
                <th className="text-right font-normal">Lateness cost (estimate)</th>
                <th className="text-right font-normal">CO2e (estimate)</th>
              </tr>
            </thead>
            <tbody>
              <MonthRow name="As now" m={res.before} />
              <MonthRow name={`Moving ${Math.round(res.share * 100)}%`} m={res.after} />
              <tr className="tnum font-medium">
                <td className="py-1.5">Change</td>
                <Diff a={res.before.costInr} b={res.after.costInr} f={inr} />
                <Diff a={res.before.lateShipments} b={res.after.lateShipments} f={(v) => v.toFixed(1)} />
                <Diff a={res.before.lateInr} b={res.after.lateInr} f={inr} />
                <Diff a={res.before.co2Kg} b={res.after.co2Kg} f={fmtKg} />
              </tr>
            </tbody>
          </table>
          {res.missing.length > 0 && <div className="text-amber">{res.missing.join(' ')}</div>}
          <p className="max-w-[1000px] text-[12px] text-muted">
            Worked out from delivered legs, not from a model: each option’s late share, days late and transit come from its own history in the window, cost from the rate cards freight audit uses, emissions from distance and a typical shipment of {weight ? `${weight.toLocaleString('en-IN')} kg` : 'unknown weight'} on the lane. Legs before or after this one are assumed unchanged. Contract cost, lateness cost and emissions are shown apart and never added together. Nothing changes until a person books differently.
          </p>
        </>
      )}
      </div>
    </div>
  );
}
function OptRow({ name, o }: { name: string; o: OptionStats }) {
  return (
    <tr className="tnum border-b border-line2">
      <td className="py-1.5">
        <span className="text-muted">{name}:</span> {label(o.option)}
      </td>
      <td className="text-right">{o.legs}</td>
      <td className="text-right">
        {d1(o.transitP50)} <span className="text-[11px] text-muted">({d1(o.transitP10)}–{d1(o.transitP90)})</span>
      </td>
      <td className="text-right">
        {pct(o.lateShare)} <span className="text-[11px] text-muted">({pct(o.lateLo)}–{pct(o.lateHi)})</span>
      </td>
      <td className="text-right">{d1(o.daysWhenLate)}</td>
      <td className="text-right">
        {inr(o.costInr)} {o.legs > 0 && <span className="text-[11px] text-muted">({o.priced} priced)</span>}
      </td>
      <td className="text-right">{o.co2Kg == null ? '—' : fmtKg(o.co2Kg)}</td>
    </tr>
  );
}
function MonthRow({ name, m }: { name: string; m: Monthly }) {
  return (
    <tr className="tnum border-b border-line2">
      <td className="py-1.5">{name}</td>
      <td className="text-right">{inr(m.costInr)}</td>
      <td className="text-right">
        {m.lateShipments == null ? '—' : m.lateShipments.toFixed(1)} {m.lateLo != null && m.lateHi != null && <span className="text-[11px] text-muted">({m.lateLo.toFixed(1)}–{m.lateHi.toFixed(1)})</span>}
      </td>
      <td className="text-right">{inr(m.lateInr)}</td>
      <td className="text-right">{m.co2Kg == null ? '—' : fmtKg(m.co2Kg)}</td>
    </tr>
  );
}
function Diff({ a, b, f }: { a: number | null; b: number | null; f: (v: number) => string }) {
  if (a == null || b == null) return <td className="text-right text-muted">—</td>;
  const d = b - a;
  return <td className={cx('text-right', Math.abs(d) < 1e-9 ? 'text-muted' : d < 0 ? 'text-ok' : 'text-red')}>{Math.abs(d) < 1e-9 ? 'none' : `${d > 0 ? '+' : '−'}${f(Math.abs(d))}`}</td>;
}
