import { useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import { linesOf, ordersByShipment } from '@/kernel/stock';
import { custodyOf, type CustodyBundle } from '@/kernel/custody';
import { Btn } from './bits';

const time = (at?: number) => at == null ? 'Unknown' : new Date(at).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
const ref = (link: { number: number; sealed: boolean } | null) => !link ? 'no link' : '#' + link.number + (link.sealed ? '' : ' (unsealed)');

function download(file: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// Only the allowlisted record goes into the print document. Never include surrounding team UI.
function printRecord(node: HTMLElement) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:1px;height:1px;bottom:0;right:0;border:0';
  frame.title = 'Print item custody';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  const style = doc.createElement('style');
  style.textContent = '@page{size:A4;margin:15mm}body{font:10pt/1.4 sans-serif;color:#111;overflow-wrap:anywhere}h2,h3{break-after:avoid}h3{border-top:1px solid #888;padding-top:8pt}table{border-collapse:collapse;width:100%}th,td{text-align:left;border-bottom:1px solid #ccc;padding:4pt}tr{break-inside:avoid}code{font-size:8pt}';
  doc.head.appendChild(style);
  doc.body.appendChild(node.cloneNode(true));
  frame.contentWindow!.onafterprint = () => frame.remove();
  frame.contentWindow!.print();
  setTimeout(() => frame.remove(), 120_000);
}

function RecordBody({ client }: { client: CustodyBundle['client'] }) {
  const { record: r, digest } = client;
  const { limits, history } = r;
  return (
    <>
      <h2 className="font-semibold">Item custody · {r.shipmentReference} · Line {r.item.line}</h2>
      <p>{r.simulated ? 'Simulated data' : 'Live workspace'} · Snapshot at {time(r.asOf)}</p>
      <p>{r.item.sku ?? 'SKU withheld'} · {r.item.quantity} units · Order {r.item.purchaseOrder || 'not recorded'} · {r.item.source}</p>
      <p>{r.mapping}</p>
      <p>Shipment log · {history.covered} links sealed, {history.unsealed} unsealed · {history.sealedAt == null ? 'No seal' : 'Checked against seal of ' + time(history.sealedAt)}</p>
      <p>Source links · {history.sources.map(x => x.type + ' ' + ref(x.link)).join(', ') || 'None'}</p>
      <p>Record digest · <code className="break-all">{digest}</code></p>
      <p className="text-muted">Only the referenced shipment events are covered by seals. Compare this digest with the audited JSON. Carrier assignments and milestone times do not prove physical transfer.</p>
      <p>Limits · {limits.source === 'none' ? 'None recorded' : limits.source + ' settings'} · Minimum {limits.tempMinC ?? '—'} °C · Maximum {limits.tempMaxC ?? '—'} °C · Shock up to {limits.shockMaxG ?? '—'} g</p>
      <p>Samples use the shipment journey window and the last leg started. Outside means a single reading crossed a limit, before any grace period.</p>
      <p>{r.method}</p>
      {r.legs.map(l => (
        <section key={l.sequence} className="space-y-1 border-t border-line py-2">
          <h3 className="font-semibold">Leg {l.sequence} · {l.origin ?? 'Unknown'} → {l.destination ?? 'Unknown'} · {l.mode}</h3>
          <p>Assigned carrier ID · {l.assignedCarrier || 'Unknown'}</p>
          <p>Actual start · {time(l.from)} · Actual end · {time(l.until)}</p>
          {l.milestones.map(m => <p key={m.code}>{m.code.replaceAll('_', ' ')} · {time(m.at)} · {ref(m.link)}</p>)}
          {l.handovers.map(h => <p key={h.link.number}>{h.kind} · {time(h.at)} · {ref(h.link)}</p>)}
          {l.co2eKg && <p>Estimated shipment emissions · {l.co2eKg.kg.toFixed(1)} kg CO₂e ({l.co2eKg.lo.toFixed(1)}–{l.co2eKg.hi.toFixed(1)} kg) · {l.co2eMeasuredKg ? 'Hub handling' : l.factorMethod}</p>}
          {l.co2eMeasuredKg && <p>Measured shipment emissions, not added to the estimate · {l.co2eMeasuredKg.kg.toFixed(1)} kg CO₂e ({l.co2eMeasuredKg.lo.toFixed(1)}–{l.co2eMeasuredKg.hi.toFixed(1)} kg) · {l.factorMethod}</p>}
          {!!l.gaps.length && <p className="text-amber">Gaps · {l.gaps.join(' · ')}</p>}
          {!!l.samples.length && (
            <table className="w-full text-left text-[11.5px]">
              <thead><tr><th>Time</th><th>°C</th><th>Shock (g)</th><th>Link</th></tr></thead>
              <tbody>{l.samples.map((x, i) => (
                <tr key={i}><td>{time(x.at)}</td><td>{x.tempC} {x.temperature}</td><td>{x.shockG} {x.shock}</td><td>{ref(x.link)}</td></tr>
              ))}</tbody>
            </table>
          )}
        </section>
      ))}
    </>
  );
}

export default function ItemCustody({ shipment }: { shipment: ShipmentState }) {
  const k = useKernel();
  const lines = linesOf(shipment, shipment.plan.lines?.length ? undefined : ordersByShipment(k.orders));
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<CustodyBundle>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const build = async () => {
    setBusy(true);
    setResult(undefined);
    setError('');
    try {
      setResult(await custodyOf(shipment, lines, index, k.now, k.workspace === 'sandbox'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not verify the shipment log.');
    } finally {
      setBusy(false);
    }
  };
  const file = 'custody-' + (result?.client.record.shipmentReference ?? 'record').replace(/[^a-z0-9_-]/gi, '_') + '-' + (index + 1);
  return (
    <section className="space-y-2 border-t border-line px-4 py-3 text-[12.5px]" aria-label="Item custody">
      <h3 className="font-semibold">Item custody</h3>
      {!lines.length ? <p>No order lines recorded on this shipment.</p> : (
        <div className="flex flex-wrap gap-2">
          <select className="max-w-full rounded border border-line bg-raise" aria-label="Custody order line" disabled={busy} value={index} onChange={e => { setIndex(Number(e.target.value)); setResult(undefined); setError(''); }}>
            {lines.map((l, i) => <option key={i} value={i}>{i + 1} · {l.sku} · {l.po || 'No order reference'}</option>)}
          </select>
          <Btn kind="line" disabled={busy} onClick={build}>{busy ? 'Checking history…' : 'Build record'}</Btn>
        </div>
      )}
      {error && <p role="alert" className="text-red">{error}</p>}
      {result && (
        <>
          <div className="flex flex-wrap gap-2">
            <Btn kind="line" onClick={() => download(file + '.json', result.client)}>Client JSON</Btn>
            <Btn kind="line" onClick={() => body.current && printRecord(body.current)}>Print or save PDF</Btn>
          </div>
          <div ref={body} className="max-h-[460px] space-y-2 overflow-auto break-words rounded border border-line p-2"><RecordBody client={result.client} /></div>
          {k.role === 'admin' && (
            <details>
              <summary className="cursor-pointer">Internal audit bundle</summary>
              <p>Includes all shipment events and internal data. Never send this file to a client. Send the auditor this digest separately.</p>
              <code className="block break-all">{result.audit.digest}</code>
              <Btn kind="line" onClick={() => download(file + '-audit.json', result.audit)}>Auditor JSON</Btn>
              <p>Check with Node 18 or later and <code>node tools/verify-log.mjs {file}-audit.json {file}.json</code>.</p>
            </details>
          )}
        </>
      )}
    </section>
  );
}
