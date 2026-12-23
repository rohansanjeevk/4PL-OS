import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectPracticeEdiRejections } from '@/kernel/edi/practice';
import { sources } from '@/kernel/sources';
import { PARTY } from '@/kernel/ref';
import { Btn } from './bits';

/** Only built-in, synthetic messages can be run here. Nothing is sent to a partner. */
export function PracticeEdi() {
  const k = useKernel();
  const [shipment, setShipment] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedTender, setSelectedTender] = useState('');
  const [tenderMessage, setTenderMessage] = useState('');
  const rejections = useMemo(() => projectPracticeEdiRejections(k.events), [k.events]);
  if (!k.canSimulate) return null;
  const options = [...k.shipments.values()].filter(s => !!s.plan.sim && s.events.every(e => e.ws !== 'live'));
  const tenders = [...k.loads.values()].filter(l => l.simulated && l.status === 'Tendering').flatMap(load => load.legs.flatMap(leg => leg.tenders.filter(t => t.status === 'sent' && t.expiresAt > Date.now() && PARTY[t.partyId]?.code).map(t => ({ load, tender: t, key: JSON.stringify([load.id, t.id]) }))));
  const preview990 = (response: 'accepted' | 'rejected') => {
    setTenderMessage('');
    try {
      const choice = tenders.find(t => t.key === selectedTender);
      if (!choice) throw new Error('Choose a current practice tender.');
      const file = sources.practiceEdi.sample990(k.workspace, choice.load.ref, PARTY[choice.tender.partyId].code, response);
      const result = sources.practiceEdi.read(k.workspace, file.name, file.text, k.shipments, Date.now(), [...k.loads.values()]);
      if (result.status !== 'ok' || result.tenderCandidate?.tenderId !== choice.tender.id) throw new Error(result.reason ?? 'The sample does not uniquely match this tender.');
      setTenderMessage(`Simulated X12 990: ${PARTY[choice.tender.partyId].name} ${response === 'accepted' ? 'accepts' : 'declines'} ${choice.load.ref}. Review only: no response was recorded and no load was booked.`);
    } catch (e) { setTenderMessage(`Sample refused: ${(e as Error).message}`); }
  };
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
    <h3 className="font-medium">Practice tender response (X12 990)</h3>
    <p>Choose an open practice tender to inspect a simulated carrier response. No response is recorded.</p>
    <label>Practice tender <select aria-label="Practice EDI tender" value={selectedTender} onChange={e => { setSelectedTender(e.target.value); setTenderMessage(''); }}><option value="">Choose</option>{tenders.map(({ key, load, tender }) => <option key={key} value={key}>{load.ref} · {PARTY[tender.partyId].name}</option>)}</select></label>
    {!tenders.length && <p>No open practice tender. Send a simulated tender first.</p>}
    <div className="flex flex-wrap gap-2"><Btn kind="line" disabled={!selectedTender} onClick={() => preview990('accepted')}>Preview 990 acceptance</Btn><Btn kind="line" disabled={!selectedTender} onClick={() => preview990('rejected')}>Preview 990 decline</Btn></div>
    {tenderMessage && <p role="status">{tenderMessage}</p>}
    <h3 className="font-medium">Refused practice messages</h3>
    {rejections.length ? <ul>{rejections.map(e => <li key={e.id}>{e.name}: {e.reason}</li>)}</ul> : <p>No practice messages refused.</p>}
  </section>;
}
