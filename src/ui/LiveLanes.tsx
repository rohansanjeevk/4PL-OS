// The live map's lanes by a measure, and its look ahead (#849). The measures, their ranges and who may see them are
// the globe's (kernel/laneheat.ts, kernel/metrics.ts): one definition per figure.
import { AHEAD_MAX_D, type HeatLane } from '@/kernel/livemap';
import { MIN_LANE_N, type HeatScale } from '@/kernel/laneheat';
import { MEASURE, type Cell } from '@/kernel/metrics';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { cx } from './bits';

/** The period the measure covers. */
export const LANE_DAYS = 90;
/** The theme's blue scale, light to dark: the light map needs the opposite of the globe's ramp. */
export const LANE_RAMP = ['--q1', '--q2', '--q3', '--q4', '--q5'] as const;
const name = (id: string) => LOC[id]?.name ?? id;
const value = (id: string, c: Cell | null) => (c?.value == null ? 'no value' : `${MEASURE[id].format(c.value)}${c.lo != null && c.hi != null ? ` (${MEASURE[id].format(c.lo)} to ${MEASURE[id].format(c.hi)})` : ''}`);
const swatch = (step: number | null) => (step == null ? 'var(--muted)' : `var(${LANE_RAMP[step]})`);

/** The lanes on the map, worst first. */
export function LaneList({ measure, lanes, simulated, onPick }: { measure: string; lanes: HeatLane[]; simulated: boolean; onPick: (key: string) => void }) {
  const m = MEASURE[measure];
  return (
    <section aria-label="Lanes on the map" className="border-b border-line" data-testid="livemap-lanes">
      <h2 className="px-4 pt-2.5 text-[15px] font-semibold leading-snug">Lanes by {m.name.toLowerCase()}, worst first</h2>
      <p className="px-4 text-[12px] text-muted">
        {m.internal && 'Internal. '}
        {m.estimate && 'An estimate. '}
        {simulated && 'Simulated. '}Shipments delivered in the last {LANE_DAYS} days.
      </p>
      <ul className="pb-1 pt-1">
        {lanes.slice(0, 8).map((l) => (
          <li key={l.key}>
            <button className="flex w-full items-start gap-2 px-4 py-1.5 text-left hover:bg-hover" onClick={() => onPick(l.key)}>
              <i className="mt-[7px] inline-block h-1 w-4 shrink-0 rounded" style={{ background: swatch(l.step) }} />
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] leading-snug">
                  {name(l.from)} → {name(l.to)}
                </span>
                <span className="tnum block text-[12px] text-muted">
                  {MODE_LABEL[l.mode]} · {l.step == null ? `too few to say (${l.done} delivered)` : `${value(measure, l.cell)}, ${l.done} delivered`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {lanes.length > 8 && <p className="px-4 pb-2.5 text-[12px] text-muted">and {lanes.length - 8} more on the map</p>}
      {!lanes.length && <p className="px-4 pb-2.5 text-[12px] text-muted">No shipment is moving on a lane.</p>}
    </section>
  );
}

/** What the lane colours mean, in the strip under the map. */
export function LaneScale({ measure, scale }: { measure: string; scale: HeatScale | null }) {
  const f = MEASURE[measure].format;
  if (!scale) return <span>No lane has {MIN_LANE_N} delivered shipments yet, so none is coloured</span>;
  return (
    <span className="tnum flex flex-wrap items-center gap-1" data-testid="livemap-scale">
      {f(scale.worseHigh ? scale.lo : scale.hi)}, better
      <span className="flex">
        {LANE_RAMP.map((c) => (
          <i key={c} className="inline-block h-[5px] w-4" style={{ background: `var(${c})` }} />
        ))}
      </span>
      worse, {f(scale.worseHigh ? scale.hi : scale.lo)}
      <i className="ml-2 inline-block h-[3px] w-3.5 rounded" style={{ background: 'var(--muted)' }} /> fewer than {MIN_LANE_N} delivered
    </span>
  );
}

/** Moves the map up to a week ahead. */
export function AheadControl({ days, label, onChange }: { days: number; label: string; onChange: (d: number) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line bg-panel px-3 py-1.5 text-[12.5px]" data-testid="livemap-ahead">
      <label className="flex items-center gap-2">
        <span className="text-muted">Look ahead</span>
        <input type="range" min={0} max={AHEAD_MAX_D} step={1} value={days} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={label} className="w-[150px]" style={{ accentColor: 'var(--ink)' }} />
      </label>
      <span className={cx('tnum', days ? 'font-medium' : 'text-muted')}>{label}</span>
      {days > 0 && (
        <button className="text-ai underline" onClick={() => onChange(0)}>
          Back to now
        </button>
      )}
    </div>
  );
}
