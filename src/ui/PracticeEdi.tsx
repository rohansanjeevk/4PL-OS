import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectPracticeEdiRejections } from '@/kernel/edi/practice';
import { Btn } from './bits';

/** Only built-in, synthetic messages can be run here. Nothing is sent to a partner. */
export function PracticeEdi() {
  const k = useKernel();
  const [shipment, setShipment] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const rejections = useMemo(() => projectPracticeEdiRejections(k.events), [k.events]);
  if (!k.canSimulate) return null;
  const options = [...k.shipments.values()].filter(s => !!s.plan.sim && s.events.every(e => e.ws !== 'live'));
  const run = async (kind: 'x12-210' | 'invoic', broken = false) => {
    setBusy(true); setMessage('');
    try {
      const r = await k.practiceEdiInvoice(kind, shipment, broken);
      setMessage(r.status === 'ok' ? 'Simulated carrier invoice added to Freight audit for review.' : `Sample refused: ${r.reason}`);
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  };
  return <section aria-label="Practice EDI examples" className="space-y-2 border-b border-line p-5">
    <h2 className="font-semibold">Practice EDI examples (simulated)</h2>
    <p>Choose a practice shipment and run a synthetic freight invoice. Nothing is sent to a carrier; invoices wait in Freight audit for review.</p>
    <label>Practice shipment <select aria-label="Practice EDI shipment" value={shipment} onChange={e => setShipment(e.target.value)}><option value="">Choose</option>{options.map(s => <option key={s.id} value={s.id}>{s.plan.ref}</option>)}</select></label>
    <div className="flex flex-wrap gap-2">
      <Btn kind="line" disabled={!k.canWrite || !shipment || busy} onClick={() => void run('x12-210')}>Run X12 210 sample</Btn>
      <Btn kind="line" disabled={!k.canWrite || !shipment || busy} onClick={() => void run('invoic')}>Run INVOIC sample</Btn>
      <Btn kind="line" disabled={!k.canWrite || !shipment || busy} onClick={() => void run('x12-210', true)}>Try a refused sample</Btn>
    </div>
    {message && <p role="status">{message}</p>}
    <h3 className="font-medium">Refused practice messages</h3>
    {rejections.length ? <ul>{rejections.map(e => <li key={e.id}>{e.name}: {e.reason}</li>)}</ul> : <p>No practice messages refused.</p>}
  </section>;
}
