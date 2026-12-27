// Disruptions and weather on the live map (#848): what the radar measures and what the weather warnings forecast, each
// said as what it is and never added together. Picking one lists our shipments heading in. The full working is on the
// Radar screen; this is the way there from the map.
import { markPath } from './markshape';
import type { ReactNode } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { LiveAlert, LiveShip } from '@/kernel/livemap';
import { Btn, cx } from './bits';
import { useUi } from './Shell';
import { WeatherCredit } from './WeatherFeed';
import { rel } from './format';

/** The ring on the map, in the list and in the legend: a triangle for the radar, a circle for the weather. */
export function AlertMark({ kind }: { kind: LiveAlert['kind'] }) {
  return (
    <svg width="12" height="12" viewBox="-6 -6 12 12" aria-hidden className="inline-block shrink-0 overflow-visible" data-shape={kind === 'radar' ? 'triangle' : 'circle'}>
      {kind === 'radar' ? <path d={markPath('triangle', 4.4)} transform="translate(0 1)" fill="none" stroke="var(--red)" strokeWidth="2" strokeLinejoin="round" /> : <circle r="5" fill="none" stroke="var(--amber)" strokeWidth="2" />}
    </svg>
  );
}
/** A carrier has no place to head for: its shipments are on its legs. */
const onLegs = (a: LiveAlert) => a.kind === 'radar' && !a.sites.length;
const heading = (n: number, a: LiveAlert) => `${n ? `${n.toLocaleString('en')} shipment${n === 1 ? '' : 's'}` : 'no shipments shown'} ${onLegs(a) ? 'on its legs' : 'heading in'}`;

/** The list above the shipments: every alert, or a plain line when there is none. */
export function AlertList({ alerts, idle, ready, countOf, onPick }: { alerts: LiveAlert[]; idle: number; ready: boolean; countOf: (a: LiveAlert) => number; onPick: (id: string) => void }) {
  const none = !alerts.length;
  return (
    <section aria-label="Disruptions and weather" className="border-b border-line" data-testid="livemap-alerts">
      <h2 className={cx('px-4 pt-2.5 text-section font-semibold leading-snug', none && 'pb-0.5')}>Disruptions and weather</h2>
      {none ? (
        <p className="px-4 pb-2.5 text-small text-muted">{ready ? 'The radar flags nothing, and no weather warning touches our lanes.' : 'Checking the radar…'}</p>
      ) : (
        <ul className="pb-1 pt-1">
          {alerts.map((a) => (
            <li key={a.id}>
              <button className="flex w-full items-start gap-2 px-4 py-1.5 text-left hover:bg-hover" onClick={() => onPick(a.id)}>
                <span className="mt-[3px]">
                  <AlertMark kind={a.kind} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-medium leading-snug">{a.title}</span>
                  <span className="block text-small text-muted">
                    {a.detail} · {heading(countOf(a), a)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {idle > 0 && (
        <p className="px-4 pb-2.5 text-small text-muted">
          {idle} more weather warning{idle === 1 ? '' : 's'} touch{idle === 1 ? 'es' : ''} none of our lanes or shipments.
        </p>
      )}
      {alerts.some((a) => a.feed) && (
        <p className="px-4 pb-2.5 text-small text-muted">
          <WeatherCredit />
        </p>
      )}
    </section>
  );
}

/** One alert picked: what it is, and the shipments heading in, soonest first. */
export function AlertPanel({ a, due, onBack, row }: { a: LiveAlert; due: { x: LiveShip; at: number }[]; onBack: () => void; row: (x: LiveShip, right?: string) => ReactNode }) {
  const k = useKernel();
  const ui = useUi();
  const radar = a.kind === 'radar';
  return (
    <div data-testid="livemap-alert">
      <div className="space-y-2 px-4 py-3">
        <button className="text-body text-ai underline" onClick={onBack}>
          ← Back to the list
        </button>
        <div className="flex items-start gap-2">
          <span className="mt-[4px]">
            <AlertMark kind={a.kind} />
          </span>
          <div className="min-w-0">
            <h2 className="text-section font-semibold leading-snug">{a.title}</h2>
            <div className="text-small text-muted">{a.detail}</div>
          </div>
        </div>
        <p className="text-small text-muted">
          {radar
            ? `Measured by the radar from what has already happened${k.canSimulate ? ', on the simulated network' : ''}.`
            : a.feed
              ? 'Worked out from a forecast, not an official warning. It is not measured delay.'
              : `Issued by: ${a.source}. A warning of what is coming, not measured delay.`}
          {onLegs(a) && ' It is about a carrier, so no place is ringed on the map.'}
        </p>
        {a.feed && (
          <p className="text-small text-muted">
            <WeatherCredit />
          </p>
        )}
        <Btn
          kind="line"
          onClick={() => {
            if (radar) ui.setRadarSel(a.id);
            ui.go('radar');
          }}
        >
          Open on the radar
        </Btn>
      </div>
      <section aria-label="Shipments affected">
        <h3 className="border-y border-line bg-panel px-4 py-1.5 text-small font-medium text-muted">
          {onLegs(a) ? 'On its legs' : 'Heading in'}
          {due.length > 0 && (onLegs(a) ? ', and when each reaches that leg' : ', and when each is expected there')}
        </h3>
        {due.length ? <ul>{due.slice(0, 40).map((d) => row(d.x, rel(d.at, k.now)))}</ul> : <p className="px-4 py-2.5 text-body text-muted">None of the shipments shown is affected.</p>}
        {due.length > 40 && <div className="px-4 py-2 text-small text-muted">and {due.length - 40} more</div>}
      </section>
    </div>
  );
}
