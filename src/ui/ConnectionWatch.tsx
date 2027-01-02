// Connection watch (#2343): hand-overs between two legs of a shipment still to
// come, tightest first, above the shipments in flight. Each time is labelled
// actual, estimate or plan — the same times the shipment screen shows — and
// planned slack stands beside current slack as context. Advice only for a
// person: nothing is rebooked, tendered, booked or contacted.
import { useMemo } from 'react';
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
    <tr>
      <td className="border-b border-line px-5 py-1.5">
        <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShip(r.shipmentId)}>
          {r.shipmentRef}
        </button>
      </td>
      <td className="border-b border-line px-3 py-1.5">{CLIENT[r.clientId]?.name ?? r.clientId}</td>
      <td className="border-b border-line px-3 py-1.5">
        {place(r.place)} · {r.inboundMode} → {r.outboundMode}
      </td>
      <td className="tnum border-b border-line px-3 py-1.5">
        {abs(r.inboundAt)} <span className="text-muted">({r.inboundBasis})</span>
      </td>
      <td className="tnum border-b border-line px-3 py-1.5">
        {abs(r.outboundAt)} <span className="text-muted">({r.outboundBasis})</span>
      </td>
      <td className={`tnum border-b border-line px-3 py-1.5 text-right font-medium ${r.state === 'missed as planned' ? 'text-red' : r.state === 'tight' ? 'text-amber' : ''}`}>
        {hours(r.slackH)}
      </td>
      <td className="tnum border-b border-line px-3 py-1.5 text-right text-muted">{hours(r.plannedSlackH)}</td>
      <td className="border-b border-line px-5 py-1.5">{r.state}</td>
    </tr>
  );
}

export function ConnectionWatchPanel() {
  const k = useKernel();
  const ui = useUi();
  const watch = useMemo(() => connectionWatch(k.shipments.values(), k.now), [k.shipments, k.now]);
  if (!watch.rows.length && !watch.differentPlace && !watch.unreadable) return null;
  return (
    <section className="border-b border-line bg-bg" aria-label="Connection watch">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-2 pt-4">
        <h2 className="text-[14px] font-semibold">
          Connection watch
          <Def name={OTHER_DEFINITIONS.connectionWatch.name} text={OTHER_DEFINITIONS.connectionWatch.definition} />
        </h2>
        <span className="text-[12.5px] text-muted">
          Hand-overs between legs still to come, tightest first. Advice only: nothing is rebooked or contacted; whether to rebook the next leg or expedite the inbound one is a person’s decision.
          {k.workspace === 'sandbox' && ' Sandbox figures are simulated.'}
        </span>
      </div>
      <p className="px-5 pb-1.5 text-[12.5px]">
        {watch.missed} missed as planned, {watch.tight} tight, {watch.ok} with room to spare. Under {watch.tightH} hours is called tight — that {watch.tightH}-hour line is an assumption, not a
        carrier’s minimum connect time, which is not in the log. Slack is a subtraction of the recorded times, not a promise.
        {watch.differentPlace > 0 &&
          ` ${watch.differentPlace} hand-over${watch.differentPlace === 1 ? '' : 's'} ${watch.differentPlace === 1 ? 'meets' : 'meet'} at different places and ${watch.differentPlace === 1 ? 'is' : 'are'} not judged: the transfer between them is not recorded.`}
        {watch.unreadable > 0 && ` ${watch.unreadable} hand-over${watch.unreadable === 1 ? '' : 's'} have a time that cannot be read and are counted apart.`}
      </p>
      {watch.rows.length > 0 && (
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[860px] border-collapse text-[12.5px]">
            <thead>
              <tr className="text-[11.5px] text-muted">
                <th className="border-y border-line px-5 py-1.5 text-left font-medium">Shipment</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">Client</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">Hand-over at</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">Inbound arrives</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">Outbound leaves</th>
                <th className="border-y border-line px-3 py-1.5 text-right font-medium">Slack</th>
                <th className="border-y border-line px-3 py-1.5 text-right font-medium">Planned slack</th>
                <th className="border-y border-line px-5 py-1.5 text-left font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {watch.rows.slice(0, 6).map((r) => (
                <Row key={r.key} r={r} onShip={(id) => ui.select(id)} />
              ))}
            </tbody>
          </table>
          {watch.rows.length > 6 && <p className="px-5 py-1.5 text-[12px] text-muted">Tightest 6 of {watch.rows.length} hand-overs shown.</p>}
        </div>
      )}
    </section>
  );
}
