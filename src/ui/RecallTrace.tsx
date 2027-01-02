// Recall trace (#2339): search one recorded SKU and lot and see where it went, with
// same-SKU lines whose lot was not recorded shown just as clearly as the confirmed
// ones. Read-only advice for a person: nothing is held, recalled or contacted, and
// the export is an internal file, never a client document.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { recallTrace, recallTraceCsv, recordedLots, type RecallRow, type RecallTrace as Trace } from '@/kernel/recalltrace';
import { useUi } from './Shell';
import { Def } from './Explore';
import { Btn } from './bits';

const place = (id: string) => LOC[id]?.name ?? id;
const qty = (n: number) => n.toLocaleString('en-IN');

function Rows({ title, rows, total, empty, onShip }: { title: string; rows: RecallRow[]; total: number; empty: string; onShip: (id: string) => void }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="px-5 pb-1 pt-2 text-[13px] font-semibold">
        {title} <span className="font-normal text-muted">({rows.length} line{rows.length === 1 ? '' : 's'}, {qty(total)} units)</span>
      </h3>
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-[12.5px]">
            <thead>
              <tr className="text-[11.5px] text-muted">
                <th className="border-y border-line px-5 py-1.5 text-left font-medium">Order or shipment</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">Client</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">From → to</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">State</th>
                <th className="border-y border-line px-3 py-1.5 text-left font-medium">Lot</th>
                <th className="border-y border-line px-5 py-1.5 text-right font-medium">Units</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 12).map((r) => (
                <tr key={r.key}>
                  <td className="border-b border-line px-5 py-1.5">
                    {r.shipmentId ? (
                      <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShip(r.shipmentId!)}>
                        {r.orderRef ?? r.shipmentRef ?? r.shipmentId}
                      </button>
                    ) : (
                      <span className="font-medium">{r.orderRef ?? r.shipmentRef ?? '—'}</span>
                    )}
                  </td>
                  <td className="border-b border-line px-3 py-1.5">{CLIENT[r.clientId]?.name ?? r.clientId}</td>
                  <td className="border-b border-line px-3 py-1.5">{place(r.origin)} → {place(r.destination)}</td>
                  <td className="border-b border-line px-3 py-1.5">{r.state}</td>
                  <td className="border-b border-line px-3 py-1.5">{r.lotId ?? 'not recorded'}</td>
                  <td className="border-b border-line px-5 py-1.5 text-right">{qty(r.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 pb-2 text-[12.5px] text-muted">{empty}</p>
      )}
      {rows.length > 12 && <p className="px-5 py-1.5 text-[12px] text-muted">First 12 of {rows.length} lines shown; the internal export carries every line.</p>}
    </div>
  );
}

export function RecallTracePanel() {
  const k = useKernel();
  const ui = useUi();
  const [sku, setSku] = useState('');
  const [lot, setLot] = useState('');
  const [asked, setAsked] = useState<{ sku: string; lot: string } | null>(null);
  const lots = useMemo(() => recordedLots(k.orders.values(), k.shipments.values()), [k.orders, k.shipments]);
  const skus = useMemo(() => [...new Set(lots.map((l) => l.sku))], [lots]);
  const lotIds = useMemo(() => [...new Set(lots.filter((l) => !sku.trim() || l.sku === sku.trim()).map((l) => l.lotId))], [lots, sku]);
  const trace: Trace | null = useMemo(
    () => (asked ? recallTrace(k.orders.values(), k.shipments.values(), asked.sku, asked.lot) : null),
    [asked, k.orders, k.shipments],
  );
  const download = () => {
    if (!trace?.queryValid) return;
    const url = URL.createObjectURL(new Blob([recallTraceCsv(trace, k.workspace === 'sandbox')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `internal-recall-trace-${trace.sku.replace(/\W+/g, '-')}-${trace.lotId.replace(/\W+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const input = 'rounded-label border border-line bg-bg px-2 py-1 text-[12.5px]';
  return (
    <section className="border-b border-line bg-bg" aria-label="Recall trace">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-2 pt-4">
        <h2 className="text-[14px] font-semibold">
          Recall trace
          <Def name={OTHER_DEFINITIONS.recallTrace.name} text={OTHER_DEFINITIONS.recallTrace.definition} />
        </h2>
        <span className="text-[12.5px] text-muted">
          Where one recorded SKU lot went. Read-only: nothing is held, recalled or contacted; what to do is a person’s decision.
          {k.workspace === 'sandbox' && ' Sandbox figures are simulated.'}
        </span>
      </div>
      <form
        className="flex flex-wrap items-end gap-2 px-5 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked({ sku, lot });
        }}
      >
        <label className="flex flex-col gap-0.5 text-[12px] text-muted">
          Recall SKU
          <input aria-label="Recall SKU" className={input} value={sku} onChange={(e) => setSku(e.target.value)} list="recall-skus" placeholder="SKU as recorded" />
        </label>
        <datalist id="recall-skus">
          {skus.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <label className="flex flex-col gap-0.5 text-[12px] text-muted">
          Recall lot
          <input aria-label="Recall lot" className={input} value={lot} onChange={(e) => setLot(e.target.value)} list="recall-lots" placeholder="Lot as recorded" />
        </label>
        <datalist id="recall-lots">
          {lotIds.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
        <Btn kind="line" onClick={() => setAsked({ sku, lot })}>
          Trace this lot
        </Btn>
        {trace?.queryValid && (
          <Btn onClick={download}>Download internal trace CSV</Btn>
        )}
      </form>
      <p className="px-5 pb-1.5 text-[12px] text-muted">
        {lots.length
          ? `${lots.length} SKU lot${lots.length === 1 ? '' : 's'} on record to pick from. A lot is never guessed from dates or SKUs: a line with no lot recorded cannot be ruled out.`
          : 'No SKU lot is on record yet, so there is nothing to trace. A lot is never guessed from dates or SKUs.'}
      </p>
      {trace && !trace.queryValid && (
        <p className="px-5 pb-2 text-[12.5px] text-amber">Enter a SKU and a lot exactly as recorded; an unreadable lot traces nothing.</p>
      )}
      {trace?.queryValid && (
        <>
          <p className="px-5 pb-1 text-[12.5px]">
            <span className="font-medium">{trace.sku} · lot {trace.lotId}</span>: {qty(trace.confirmedQty)} units confirmed
            {' '}(waiting {qty(trace.byState.waiting)}, in transit {qty(trace.byState['in transit'])}, delivered {qty(trace.byState.delivered)}, cancelled {qty(trace.byState.cancelled)})
            {' '}for {trace.clients} client{trace.clients === 1 ? '' : 's'} at {trace.destinations} destination{trace.destinations === 1 ? '' : 's'};
            {' '}{qty(trace.cannotRuleOutQty)} more units cannot be ruled out.
            {trace.otherLotLines > 0 && ` ${trace.otherLotLines} line${trace.otherLotLines === 1 ? '' : 's'} (${qty(trace.otherLotQty)} units) carry a different recorded lot.`}
            {trace.unreadableLines > 0 && ` ${trace.unreadableLines} line${trace.unreadableLines === 1 ? '' : 's'} have a quantity that cannot be read and are not counted.`}
            {' '}The export is internal only, never a client document.
          </p>
          <div className="flex flex-wrap items-start pb-2">
            <Rows title="Confirmed" rows={trace.confirmed} total={trace.confirmedQty} empty="No line is recorded with this SKU and lot." onShip={(id) => ui.select(id)} />
            <Rows
              title="Cannot rule out"
              rows={trace.cannotRuleOut}
              total={trace.cannotRuleOutQty}
              empty="Every line for this SKU carries a recorded lot, so nothing is left unknown."
              onShip={(id) => ui.select(id)}
            />
          </div>
        </>
      )}
    </section>
  );
}
