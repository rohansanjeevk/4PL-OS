import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ModuleState } from '@/kernel/evolve';
import { scoreShadow, shadowKey, SHADOW_MIN, DRIFT_MIN, DRIFT_EVERY } from '@/kernel/evoshadow';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { cx } from './bits';
import { Def } from './Explore';
import { rel } from './format';

const VERDICT = { better: 'Closer than the live version', worse: 'Further off than the live version', unclear: 'No clear difference', few: '' };

/** How a waiting version does on shipments in flight, asked before the outcome was known (#843). */
export function EvoShadow({ m }: { m: ModuleState }) {
  const k = useKernel();
  const liveId = k.evo.active.eta?.id ?? '';
  const book = k.evo.shadow.get(shadowKey(m.id, liveId));
  const s = useMemo(() => scoreShadow(book?.values() ?? [], (id) => (k.shipments.get(id) ?? k.archived.get(id))?.actualDelivery, k.now), [book, k.shipments, k.archived, Math.floor(k.now / 300_000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const def = OTHER_DEFINITIONS.evoShadow;
  return (
    <div className="rounded-[5px] border border-line bg-panel px-3 py-2 text-[12.5px]" data-testid="shadow">
      <div className="font-medium">
        Shadow run
        <Def name={def.name} text={def.definition} />
      </div>
      {!s.asked ? (
        <p>Not started. It begins with the next shipments under way, while someone has the app open.</p>
      ) : s.verdict === 'few' ? (
        <p>
          Predicted {s.asked.toLocaleString('en-IN')} arrivals without being used. {s.due < SHADOW_MIN ? `${s.due} of the ${SHADOW_MIN} needed are due` : `${s.delivered} of the ${s.due} due have arrived`}. A shipment is due a week after its planned arrival.
        </p>
      ) : (
        <p>
          <span className={cx('font-medium', s.verdict === 'better' ? 'text-ok' : s.verdict === 'worse' ? 'text-red' : '')}>{VERDICT[s.verdict]}.</span> Off by {s.mine.toFixed(1)} h on average against {s.live.toFixed(1)} h, on {s.delivered.toLocaleString('en-IN')} deliveries. Gain {s.gain!.mean.toFixed(1)} h, 99% range {s.gain!.lo.toFixed(1)} to {s.gain!.hi.toFixed(1)} h.
        </p>
      )}
      {k.workspace === 'sandbox' && <p className="text-muted">Practice shipments.</p>}
    </div>
  );
}

/** The live version's checks since it went live. They do not end. */
export function LiveChecks({ m }: { m: ModuleState }) {
  const k = useKernel();
  const last = m.checks?.at(-1);
  const def = OTHER_DEFINITIONS.evoLiveCheck;
  return (
    <p className="mt-1" data-testid="live-checks">
      {last ? `Still ${last.verdict === 'worse' ? 'checked, and found worse' : 'holding'}: ${last.lift >= 0 ? '+' : '−'}${Math.abs(last.lift * 100).toFixed(1)}% against the version before it on the latest ${last.n} deliveries, checked ${rel(last.at, Date.now())}.` : `Checked again from ${DRIFT_MIN} deliveries, then every ${DRIFT_EVERY}.`}
      {last?.verdict === 'worse' && k.workspace === 'sandbox' && ' On practice shipments, so it stays until a person rolls it back.'}
      <Def name={def.name} text={def.definition} />
    </p>
  );
}
