import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sampleUlipDuplicate } from '@/kernel/ulipduplicatepractice';
import { Btn } from './bits';

type Result = Awaited<ReturnType<typeof sampleUlipDuplicate>>;
const fieldLabel = (field: string) => field.replace(/^consignments\[(\d+)\]$/, (_, n: string) => `Consignment ${Number(n) + 1}`);
export function PracticeUlipDuplicate() {
  const k = useKernel();
  const allowed = k.workspace === 'sandbox' && k.canSimulate;
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  return <section className="mt-4 border-t border-line pt-3 text-[12.5px]" data-testid="ulip-duplicate-practice" aria-label="ULIP-style duplicate reference practice">
    <h3 className="font-semibold">ULIP-style duplicate reference (simulated)</h3>
    <p className="text-muted">Two made-up statuses repeat one consignment reference. This is an invented format, not a ULIP specification; nothing is posted.</p>
    <Btn kind="line" disabled={!allowed} onClick={() => { setError(''); void sampleUlipDuplicate('sandbox').then(setResult).catch(() => setError('Could not run the practice sample.')); }}>Review duplicate practice sample</Btn>
    {allowed && error && <p role="alert">{error}</p>}
    {allowed && result && <div className="mt-2">
      {result.events.length === 0 ? <p>No milestone candidates; nothing selected or posted.</p> : <p>Unexpected candidates; review the sample.</p>}
      <ul>{result.refused.map((r, i) => <li key={`${r.field}-${i}`}>{fieldLabel(r.field)}: {r.reason}</li>)}</ul>
    </div>}
  </section>;
}
