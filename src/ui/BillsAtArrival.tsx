// Audit → Bills at arrival (#1035): which ocean containers at, or close to, their discharge port still have a bill of
// lading out, because the port usually will not release a container without it and the port's clock keeps running. Read from our own
// record of the bill, not from the carrier. Practice only for now.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { ARRIVAL_LABEL, arrivalBills, filterArrivalBills, FORM_LABEL, NOT_TITLE, projectBills, type ArrivalQueue, type ArrivalState } from '@/kernel/etrade';
import { CLIENT, LOC } from '@/kernel/ref';
import { useUi } from './Shell';
import { cx, Empty, PageHead, Stat } from './bits';
import { day } from './format';

const head = 'border-b border-line px-3 py-1.5 text-left text-small font-medium text-muted first:pl-5 last:pr-5';
const cell = 'border-b border-line2 px-3 py-1.5 align-top first:pl-5 last:pr-5';
const TONE: Record<ArrivalState, string> = { held: 'text-red', none: 'text-amber', surrendered: 'text-ok', waybill: 'text-ok' };

export function BillsAtArrival() {
  const k = useKernel();
  const ui = useUi();
  const [queue, setQueue] = useState<ArrivalQueue>('all');
  const bills = useMemo(() => projectBills(k.events), [k.events]);
  const rows = arrivalBills(k.list, bills, k.dnd, k.now);
  if (!k.canSimulate) return <Empty title="Practice only for now">The bill of lading record is tried out in the sandbox first. Nothing is recorded for live shipments.</Empty>;
  const held = filterArrivalBills(rows, 'held').length;
  const none = filterArrivalBills(rows, 'none').length;
  const shown = filterArrivalBills(rows, queue);
  return (
    <div className="scroll-y h-full text-body" aria-label="Bills at arrival">
      <PageHead title={held ? `${held} arrival${held === 1 ? '' : 's'} with the bill not surrendered` : none ? `${none} arrival${none === 1 ? '' : 's'} with no bill recorded` : 'No arrival is waiting for a bill'} sub={`Containers at their discharge port, or due within 14 days, and not collected. Practice data. ${NOT_TITLE}`} />
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Not surrendered" value={String(held)} sub="somebody still holds the bill" tone={held ? 'red' : undefined} />
        <Stat label="No bill recorded" value={String(none)} sub="not known; record it on the shipment" tone={none ? 'amber' : undefined} />
        <Stat label="Clear" value={String(filterArrivalBills(rows, 'clear').length)} sub="surrendered, or on a sea waybill" />
      </div>
      {rows.length ? (
        <>
          <div className="flex flex-wrap items-center gap-1 px-5 pt-2">
            {(
              [
                ['waiting', 'Waiting for a bill'],
                ['held', 'Not surrendered'],
                ['none', 'No bill recorded'],
                ['clear', 'Clear'],
                ['all', 'All arrivals'],
              ] as const
            ).map(([v, label]) => (
              <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="bills-arrival-queue-count">
              {shown.length} of {rows.length} shown
            </span>
          </div>
          {!shown.length && <p className="px-5 pt-2 text-muted">No arrivals in this queue.</p>}
          <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={head}>Shipment</th>
                <th className={head}>Bill</th>
                <th className={head}>Arrival</th>
                <th className={head}>Free time at the port</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const c = r.box?.demurrage;
                return (
                  <tr key={r.shipmentId} className="hover:bg-raise">
                    <td className={cell}>
                      <button className="mono whitespace-nowrap font-medium hover:underline" onClick={() => ui.select(r.shipmentId)}>
                        {r.ref}
                      </button>
                      <div className="text-small text-muted">{CLIENT[r.clientId]?.short ?? r.clientId}</div>
                    </td>
                    <td className={cell}>
                      <span className={cx('font-medium', TONE[r.state])}>{ARRIVAL_LABEL[r.state]}</span>
                      {r.bill && (
                        <div className="text-small text-muted">
                          {r.bill.holder ? `Held by ${r.bill.holder}. ` : ''}
                          {FORM_LABEL[r.bill.form]} <span className="mono">{r.bill.number}</span>
                        </div>
                      )}
                    </td>
                    <td className={cell}>
                      {LOC[r.port]?.name ?? r.port}
                      <div className="whitespace-nowrap text-small text-muted">
                        {r.arrived ? 'Arrived' : 'Expected'} {day(r.arrival)}
                      </div>
                    </td>
                    <td className={cell}>
                      {!c ? (
                        <span className="text-muted">{r.arrived ? 'No clock running' : 'Starts when it is discharged'}</span>
                      ) : c.freeUntil > k.now ? (
                        <>Free until {day(c.freeUntil)}</>
                      ) : (
                        <span className="text-red">₹{Math.round(c.costInr).toLocaleString('en-IN')} of demurrage so far</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </>
      ) : (
        <Empty title="No ocean arrivals">Ocean shipments appear here from 14 days before they reach their discharge port until they are collected.</Empty>
      )}
    </div>
  );
}
