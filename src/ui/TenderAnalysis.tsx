import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { ruleTenderHighlights, tenderHighlights } from '@/kernel/aitasks';
import { PARTY } from '@/kernel/ref';
import { DEFAULT_COUNTER, validCounter, type LaneRanking, type RfqState } from '@/kernel/rfq';
import { analyseLane, checkHighlights } from '@/kernel/tenderanalysis';
import { Btn } from './bits';

export function TenderLimits({ tender }: { tender: RfqState }) {
  const k = useKernel();
  const current = tender.counterLimits ?? DEFAULT_COUNTER;
  const [step, setStep] = useState(String(current.stepPct));
  const [max, setMax] = useState(String(current.maxPct));
  const [error, setError] = useState('');
  const limits = { stepPct: Number(step), maxPct: Number(max) };
  const valid = !!step && !!max && validCounter(limits);
  const save = async () => {
    if (!valid || !k.can('RFQ_COUNTER_LIMITS_SET')) return;
    setError('');
    try {
      await k.rfqWrite({ type: 'RFQ_COUNTER_LIMITS_SET', rfqId: tender.id, limits });
    } catch {
      setError('Could not save. The previous limits still apply.');
    }
  };
  return (
    <details className="border-b border-line px-5 py-2 text-[12px]">
      <summary className="cursor-pointer">Counter-offers · ask for {current.stepPct}% off, at most {current.maxPct}% off</summary>
      <p className="my-2 text-muted">Applies to this tender. Set the request to zero to turn drafts off. Only an admin can change these limits.</p>
      {k.can('RFQ_COUNTER_LIMITS_SET') && (
        <div className="flex flex-wrap items-center gap-3">
          <label>Request (%) <input className="w-20 rounded border border-line bg-raise p-1" type="number" min="0" step="any" value={step} onChange={e => setStep(e.target.value)} /></label>
          <label>Maximum (%) <input className="w-20 rounded border border-line bg-raise p-1" type="number" min="0" step="any" value={max} onChange={e => setMax(e.target.value)} /></label>
          <Btn kind="line" disabled={!valid} onClick={save}>Save limits</Btn>
          {!valid && <span>Use a request from zero to the maximum, and a maximum below 100%.</span>}
          {error && <span role="alert">{error}</span>}
        </div>
      )}
    </details>
  );
}

export function TenderAnalysis({ ranking, tender }: { ranking: LaneRanking; tender: RfqState }) {
  const k = useKernel();
  const { facts, drafts } = analyseLane(ranking, id => PARTY[id]?.name ?? id, tender.counterLimits ?? DEFAULT_COUNTER, k.now);
  const [result, setResult] = useState<{ source: string; lines: string[]; by: 'claude' | 'rules' }>();
  const [busy, setBusy] = useState(false);
  const source = JSON.stringify(facts);
  const lines = result?.source === source ? result.lines : undefined;
  const review = async () => {
    setBusy(true);
    try {
      const reply = await tenderHighlights(facts);
      setResult({ source, lines: checkHighlights(reply, facts), by: 'claude' });
    } catch {
      setResult({ source, lines: ruleTenderHighlights(facts), by: 'rules' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="my-2 rounded border border-line bg-raise p-3 text-[12.5px]">
      <summary className="cursor-pointer font-medium">Bid analysis and counter-offers</summary>
      <div className="my-2 flex flex-wrap items-center gap-3">
        <Btn busy={!!busy} kind="line" disabled={busy} onClick={review}>{busy ? 'Reviewing…' : 'Highlight trade-offs with Claude'}</Btn>
        <span role="status" className="text-muted">{lines?.length ? (result?.by === 'rules' ? 'Rule-chosen highlights are marked below (Claude unavailable).' : 'Claude highlights are marked below.') : lines ? 'No verified highlights. Showing the ranking analysis.' : 'Based on the ranking. The award is yours to approve.'}</span>
      </div>
      <ul className="list-disc space-y-1 pl-4">
        {facts.map((line, i) => <li key={i}>{lines?.includes(line) && <strong>Highlight · </strong>}{line}</li>)}
      </ul>
      <p className="mt-2 text-muted">No market rate or cost estimate supplied. Drafts use the tender limits and round up to two decimal places. Review before sending. Nothing is sent here.</p>
      {drafts.length === 0 && <p>No counter-offer suggested under these limits.</p>}
      {drafts.map(draft => (
        <details key={draft.id} className="mt-2">
          <summary className="cursor-pointer">Draft for {draft.carrier}</summary>
          <textarea readOnly rows={3} className="mt-1 w-full rounded border border-line bg-bg p-2" aria-label={`Counter-offer for ${draft.carrier}`} value={draft.text} onFocus={e => e.currentTarget.select()} />
        </details>
      ))}
    </details>
  );
}
