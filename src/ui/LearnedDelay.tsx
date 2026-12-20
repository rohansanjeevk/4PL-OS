// A disruption delay learned from history beside the fixed assumption (#464), with the admin adoption that
// puts it in use. The figure, its range, its counts and which of the two a scenario uses are all worked out
// in kernel/learndisruption.ts and defined in kernel/metrics.ts; this only shows the line and writes the event.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { adoptionEvent, disruptionDelayEventId, legDelayHistory, projectAdoptedDelays, type LearnedDelay } from '@/kernel/learndisruption';
import type { KernelEvent } from '@/kernel/types';
import { Btn } from './bits';

/** Completed-leg history and adopted learned delays, from the whole log including archived shipments. */
export function useDisruptionHistory() {
  const k = useKernel();
  const history = useMemo(() => legDelayHistory(new Map([...k.archived, ...k.shipments]).values()), [k.archived, k.shipments]);
  const adopted = useMemo(() => projectAdoptedDelays(k.events), [k.events]);
  return { history, adopted };
}

export function LearnedDelayLine({ l }: { l: LearnedDelay }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const write = async (e: Record<string, unknown>) => {
    const t = Date.now();
    setBusy(true);
    setErr(null);
    try {
      await k.writeRaw({ ...e, id: disruptionDelayEventId(String(e.type), l.key, t), aggregateId: 'disruption-delay', shipmentId: '_disruption_delay', occurredAt: t, recordedAt: t, source: 'manual', actor: k.me } as unknown as KernelEvent);
    } catch (x) {
      setErr(x instanceof Error ? x.message : String(x));
    } finally {
      setBusy(false);
    }
  };
  const adopt = adoptionEvent(l);
  return (
    <div className="flex flex-wrap items-start gap-2" data-testid={`learned-delay-${l.key}`}>
      <p className="min-w-0 flex-1 text-[12.5px]" title={OTHER_DEFINITIONS.disruptionDelay.definition}>
        {l.text}
      </p>
      {adopt && (
        <Btn
          kind="line"
          disabled={busy || !k.can('DISRUPTION_DELAY_ADOPTED')}
          title={k.can('DISRUPTION_DELAY_ADOPTED') ? 'Scenarios for this kind, place and month then use the learned delay instead of the assumption' : 'Only an admin can adopt a learned delay'}
          onClick={() => void write(adopt as unknown as Record<string, unknown>)}
        >
          Adopt the learned delay
        </Btn>
      )}
      {l.adopted && (
        <Btn kind="line" disabled={busy || !k.canWrite} title="Scenarios go back to the fixed assumption" onClick={() => void write({ type: 'DISRUPTION_DELAY_RETIRED', key: l.key, reason: 'Back to the assumption' })}>
          Go back to the assumption
        </Btn>
      )}
      {err && <span className="w-full text-[12px] text-red">{err}</span>}
    </div>
  );
}
