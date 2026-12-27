// The time machine (#1379): open every screen as it stood at an earlier moment. Loaded on demand from the top bar,
// so the first screen carries none of it. The past view only reads: the kernel refuses every write while it is open.
import { useMemo, useRef, useState } from 'react';
import { useKernelData } from '@/kernel/kernel';
import * as clock from '@/kernel/clock';
import { archivedOpenAt, backToNow, moments, openPast, step, thenAndNow, useViewAt } from '@/kernel/timemachine';
import type { ShipmentState } from '@/kernel/types';
import { cx, useDialog } from './bits';

const pad = (n: number) => String(n).padStart(2, '0');
/** A moment as the value of a `datetime-local` input, in this browser's time zone. */
const toInput = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** A moment in plain words: "Sun 20 Dec 2026, 08:00". */
const whenText = (t: number) =>
  new Date(t).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Every moment something was recorded in this workspace, as known now. */
function useStops() {
  const k = useKernelData();
  return useMemo(() => moments(k.logNow().events), [k]);
}

/** The top-bar button and its panel: pick a day and time, or step from event to event. On a phone the top bar has no
 *  room for it (the maps lost their height, #1379): there the past opens from "See it as it was" on a shipment, a
 *  proposal or a claim, and the past bar has Back to now. */
export function TimeControl() {
  const at = useViewAt();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <div className={cx('relative', at === null && !open && 'max-sm:hidden')}>
      <button
        ref={btn}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-pressed={at !== null}
        className={cx('h-7 rounded-[4px] border px-2.5 text-[12.5px] font-medium', at !== null ? 'border-transparent bg-amberbg text-amber' : 'border-line hover:bg-hover')}
        title="Open every screen as it stood on an earlier day: what the team had recorded by then. Nothing can be changed there."
      >
        {at === null ? 'Earlier day' : 'Earlier day: on'}
      </button>
      {open && <TimePanel onClose={() => setOpen(false)} />}
    </div>
  );
}

function TimePanel({ onClose }: { onClose: () => void }) {
  const at = useViewAt();
  const stops = useStops();
  const ref = useDialog<HTMLDivElement>(onClose);
  const [value, setValue] = useState(() => toInput(at ?? clock.now() - 864e5));
  const [err, setErr] = useState<string | null>(null);
  const go = (t: number | null) => {
    if (t === null) return;
    try {
      openPast(t);
      setValue(toInput(t));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const first = stops[0];
  return (
    <div ref={ref} role="dialog" aria-label="Open an earlier day" className="absolute right-0 top-8 z-50 w-[320px] rounded-[6px] border border-line bg-panel p-3 text-[12.5px] shadow-lg">
      <div className="font-medium">Open an earlier day</div>
      <p className="mt-1 text-muted">
        Every screen shows what the team had recorded by that moment. Nothing can be changed there.
        {first !== undefined && <> The log starts {whenText(first)}.</>}
      </p>
      <label className="mt-2 block">
        <span className="text-muted">Day and time</span>
        <input
          type="datetime-local"
          aria-label="Day and time"
          value={value}
          max={toInput(clock.now())}
          onChange={(e) => setValue(e.target.value)}
          className="mt-0.5 block h-7 w-full rounded-[4px] border border-line bg-raise px-1.5"
        />
      </label>
      {err && <p className="mt-1 text-red">{err}</p>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button className="h-7 rounded-[4px] bg-ink px-2.5 font-medium text-panel hover:opacity-90" onClick={() => go(new Date(value).getTime())}>
          Open that moment
        </button>
        <button className="h-7 rounded-[4px] border border-line px-2 hover:bg-hover disabled:opacity-50" disabled={!stops.length} onClick={() => go(step(stops, at ?? clock.now(), -1))}>
          Previous event
        </button>
        <button className="h-7 rounded-[4px] border border-line px-2 hover:bg-hover disabled:opacity-50" disabled={at === null} onClick={() => go(step(stops, at ?? clock.now(), 1))}>
          Next event
        </button>
      </div>
      {at !== null && (
        <button className="mt-2 underline" onClick={() => { backToNow(); onClose(); }}>
          Back to now
        </button>
      )}
    </div>
  );
}

/** The bar across the top while in the past, with one button back to now. */
export function PastBar() {
  const at = useViewAt();
  const k = useKernelData();
  const stops = useStops();
  const gone = useMemo(() => (at === null ? 0 : archivedOpenAt(k.logNow().archive, at)), [k, at]);
  if (at === null) return null;
  const next = step(stops, at, 1);
  return (
    <div role="status" aria-label="Looking at an earlier day" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-amberbg px-3 py-1.5 text-[12.5px] text-amber">
      <span className="min-w-0 flex-1">
        <b>{whenText(at)}</b>: every screen shows what had been recorded by then, evaluated at that moment. Nothing can be changed here.
        {gone > 0 && <> {gone} shipment{gone === 1 ? ' that was' : 's that were'} open then {gone === 1 ? 'has' : 'have'} since moved to the archive and show in Analytics only.</>}
        {k.workspace === 'sandbox' && <> Sandbox: the figures are simulated.</>}
      </span>
      <button className="shrink-0 underline disabled:no-underline disabled:opacity-50" onClick={() => { const p = step(stops, at, -1); if (p !== null) openPast(p); }} disabled={step(stops, at, -1) === null}>
        Previous event
      </button>
      <button className="shrink-0 underline disabled:no-underline disabled:opacity-50" onClick={() => next !== null && next < clock.now() && openPast(next)} disabled={next === null}>
        Next event
      </button>
      <button className="shrink-0 rounded-[4px] bg-panel px-2 py-0.5 font-medium text-ink" onClick={backToNow}>
        Back to now
      </button>
    </div>
  );
}

const row = (s: ShipmentState | undefined, f: (s: ShipmentState) => string) => (s ? f(s) : 'Not yet known');

/** What was known about one shipment at `at`, beside what is true now (#1379). */
export function ThenAndNow({ shipmentId, at }: { shipmentId: string; at: number }) {
  const k = useKernelData();
  const { then, now } = useMemo(() => thenAndNow(k.logNow().events, shipmentId, at), [k, shipmentId, at]);
  const lines: [string, (s: ShipmentState) => string][] = [
    ['Status', (s) => s.status],
    ['Expected arrival', (s) => whenText(s.predictedEta)],
    ['Late against plan', (s) => `${Math.round(s.driftH)} h`],
    ['Disruptions recorded', (s) => String(s.disruptions.length)],
  ];
  return (
    <table aria-label="Then and now" className="w-full text-[12.5px]">
      <thead>
        <tr className="text-left text-muted">
          <th className="py-1 font-normal" />
          <th className="py-1 font-normal">Known {whenText(at)}</th>
          <th className="py-1 font-normal">Known now</th>
        </tr>
      </thead>
      <tbody>
        {lines.map(([label, f]) => {
          const a = row(then, f);
          const b = row(now, f);
          return (
            <tr key={label} className="border-t border-line">
              <td className="py-1 text-muted">{label}</td>
              <td className="py-1">{a}</td>
              <td className={cx('py-1', a !== b && 'font-medium')}>{b}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** "See it as it was": opens every screen at `at`, the moment a record was decided or raised. */
export function SeeAsItWas({ at, label = 'See it as it was' }: { at: number; label?: string }) {
  return (
    <button className="underline" onClick={() => openPast(Math.min(at, clock.now() - 1))} title={`Open every screen as it stood ${whenText(at)}`}>
      {label}
    </button>
  );
}
