import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sampleOndcStatusBatch, type OndcBatchPreview } from '@/kernel/ondcstatusbatchpractice';
import { Btn } from './bits';
import { PRACTICE_ONDC_BATCH_DEFINITION, practiceOndcBatchCounts } from '@/kernel/metrics';

export function PracticeOndcBatch() {
  const k = useKernel();
  const [result, setResult] = useState<OndcBatchPreview | null>(null);
  const [error, setError] = useState('');
  const counts = result && practiceOndcBatchCounts(result);
  const allowed = k.workspace === 'sandbox' && k.canSimulate;
  return <section className="mt-4 border-t border-line pt-3 text-[12.5px]" aria-label="ONDC status batch practice" data-testid="ondc-practice-batch">
    <h3 className="font-semibold">ONDC status batch (simulated)</h3>
    <p className="text-muted">Preview made-up callbacks against a practice shipment. Nothing is sent or posted.</p>
    <Btn kind="line" disabled={!allowed} onClick={() => { setError(''); void sampleOndcStatusBatch('sandbox').then(setResult).catch(() => setError('Could not preview the practice batch.')); }}>Preview practice batch</Btn>
    {allowed && error && <p role="alert">{error}</p>}
    {allowed && result && counts && <div className="mt-2">
      <p title={PRACTICE_ONDC_BATCH_DEFINITION}>{counts.unique} unique simulated {counts.unique === 1 ? 'candidate' : 'candidates'}; {counts.duplicates} repeated {counts.duplicates === 1 ? 'candidate' : 'candidates'} omitted.</p>
      {counts.conflicts > 0 && <div role="status"><p>{counts.conflicts} simulated milestone {counts.conflicts === 1 ? 'conflict needs' : 'conflicts need'} review. No alternative is selected or posted.</p><ul>{result.conflicts.map((c) => <li key={`${c.shipmentId}-${c.legSeq}-${c.code}-${c.classifier}`}>{c.code} for {c.shipmentId}, leg {c.legSeq}: {c.alternatives.map((e) => `${new Date(e.at).toISOString()} at ${e.locationId}`).join(' or ')}</li>)}</ul></div>}
      <ul>{result.candidates.map((e) => <li key={e.id}>{e.code} for {e.shipmentId}, leg {e.legSeq} at {new Date(e.at).toISOString()} (simulated, not posted)</li>)}</ul>
      {result.refused.length ? <ul>{result.refused.map((r, i) => <li key={`${r.callback}-${i}`}>Callback {r.callback}: {r.reason}</li>)}</ul> : <p>No practice callbacks refused.</p>}
    </div>}
  </section>;
}
