// Connection watch (#2343): hand-overs between two legs of a shipment still to
// come, tightest first, above the shipments in flight. Starts collapsed behind
// a button, and its rows are a list, not a table, so the Shipments table stays
// the first table on the screen. Each time is labelled actual, estimate or
// plan — the same times the shipment screen shows — and planned slack stands
// beside current slack as context. Advice only for a person: nothing is
// rebooked, tendered, booked or contacted.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { connectionWatch, type ConnectionRow } from '@/kernel/connectionwatch';
import { useUi } from './Shell';
import { Def } from './Explore';
import { abs } from './format';

const place = (id: string) => LOC[id]?.name ?? id;
const hours = (h: number) => {
  const v = Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)}d` : `${Math.round(Math.abs(h) * 10) / 10}h`;
  return h < 0 ? `−${v}` : v;
};

function Row({ r, onShip }: { r: ConnectionRow; onShip: (id: string) => void }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b border-line px-5 py-1.5 text-[12.5px]">
      <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShip(r.shipmentId)}>
        {r.shipmentRef}
      </button>
      <span>{CLIENT[r.clientId]?.name ?? r.clientId}</span>
      <span>
        {place(r.place)} · {r.inboundMode} → {r.outboundMode}
      </span>
      <span className="tnum">
        Inbound arrives {abs(r.inboundAt)} <span className="text-muted">({r.inboundBasis})</span>
      </span>
      <span className="tnum">
        Outbound leaves {abs(r.outboundAt)} <span className="text-muted">({r.outboundBasis})</span>
      </span>
      <span className={`tnum font-medium ${r.state === 'missed as planned' ? 'text-red' : r.state === 'tight' ? 'text-amber' : ''}`}>Slack {hours(r.slackH)}</span>
      <span className="tnum text-muted">Planned slack {hours(r.plannedSlackH)}</span>
      <span>{r.state}</span>
    </li>
  );
}

export function ConnectionWatchPanel() {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState(false);
  const watch = useMemo(() => connectionWatch(k.shipments.values(), k.now), [k.shipments, k.now]);
  if (!watch.rows.length && !watch.differentPlace && !watch.unreadable) return null;
  return (
    <section className="border-b border-line bg-bg" aria-label="Connection watch">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3">
        <h2 className="text-[14px] font-semibold">
          Connection watch
          <Def name={OTHER_DEFINITIONS.connectionWatch.name} text={OTHER_DEFINITIONS.connectionWatch.definition} />
        </h2>
        <span className="text-[12.5px] text-muted">
          {watch.missed} missed as planned, {watch.tight} tight, {watch.ok} with room to spare.
          {k.workspace === 'sandbox' && ' Sandbox figures are simulated.'}
        </span>
        <button type="button" className="text-[12.5px] font-medium text-accent hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide connection watch' : 'Show connection watch'}
        </button>
      </div>
      {open && (
        <>
          <p className="px-5 pb-1.5 text-[12.5px] text-muted">
            Hand-overs between legs still to come, tightest first. Advice only: nothing is rebooked or contacted; whether to rebook the next leg or expedite the inbound one is a person’s decision.
          </p>
          <p className="px-5 pb-1.5 text-[12.5px]">
            Under {watch.tightH} hours is called tight — that {watch.tightH}-hour line is an assumption, not a carrier’s minimum connect time, which is not in the log. Slack is a subtraction of the
            recorded times, not a promise.
            {watch.differentPlace > 0 &&
              ` ${watch.differentPlace} hand-over${watch.differentPlace === 1 ? '' : 's'} ${watch.differentPlace === 1 ? 'meets' : 'meet'} at different places and ${watch.differentPlace === 1 ? 'is' : 'are'} not judged: the transfer between them is not recorded.`}
            {watch.unreadable > 0 && ` ${watch.unreadable} hand-over${watch.unreadable === 1 ? '' : 's'} have a time that cannot be read and are counted apart.`}
          </p>
          {watch.rows.length > 0 && (
            <div className="pb-2">
              <ul>
                {watch.rows.slice(0, 6).map((r) => (
                  <Row key={r.key} r={r} onShip={(id) => ui.select(id)} />
                ))}
              </ul>
              {watch.rows.length > 6 && <p className="px-5 py-1.5 text-[12px] text-muted">Tightest 6 of {watch.rows.length} hand-overs shown.</p>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
