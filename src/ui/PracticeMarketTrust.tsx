import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { practiceTrustCheck, practiceTrustLinkableShipments, projectPracticeTrust } from '@/kernel/markettrust';
import * as clock from '@/kernel/clock';
import { viewNow } from '@/kernel/timemachine';
import { Btn, cx, Intro } from './bits';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';

/** Sandbox example only: no identity verification, real listing changes or data shared between teams. */
export function PracticeMarketTrust() {
  const k = useKernel(), [award, setAward] = useState(''), [shipment, setShipment] = useState(''), [message, setMessage] = useState('');
  // The rendered clock ticks every 20 seconds. Re-read the view time when events change so a new check is visible
  // immediately, while a past view still stays anchored at its selected moment.
  const trust = useMemo(() => projectPracticeTrust(k.events, k.shipments, viewNow()), [k.events, k.shipments, k.now]);
  const complete = practiceTrustLinkableShipments(k.shipments.values(), trust.ratings, viewNow(), k.workspace === 'sandbox' && k.canSimulate);
  const check = async (provider: string) => { if (!k.canSimulate || !k.canWrite) return; try { const at = clock.now(); await k.record(practiceTrustCheck(provider, at), 'market', `trust:${provider}:${at}`); } catch (e) { setMessage((e as Error).message); } };
  const link = async () => { if (!k.canSimulate || !k.canWrite) return; const at = clock.now(); const current = projectPracticeTrust(k.events, k.shipments, at); if (!current.awards.has(award) || !practiceTrustLinkableShipments(k.shipments.values(), current.ratings, at, k.workspace === 'sandbox').some(s => s.id === shipment)) { setMessage('That practice award or shipment is no longer eligible. Choose again.'); return; } try { await k.record({ type: 'PRACTICE_AWARD_SHIPMENT_LINKED', awardId: award, shipmentId: shipment }, 'market', `trust-link:${award}:${shipment}`); setMessage('Practice link recorded.'); } catch (e) { setMessage((e as Error).message); } };
  if (!k.canSimulate) return null;
  return (
    <section className="mt-6" aria-label="Practice provider trust">
      <h2 className="text-section font-semibold">Practice provider trust (simulated)</h2>
      <Intro className="mt-0.5 text-muted" more="Ratings count only completed simulated shipments explicitly linked to a practice award; claims and invoice accuracy are not available here.">
        These are invented checks, not GSTIN, insurance or licence verification. No live listing or provider is checked or changed.
      </Intro>
      <div className="mt-2 rounded-[4px] border border-line">
        {!trust.listings.length && <p className="px-3 pt-2 text-muted">Add practice quotes to see simulated providers.</p>}
        {!trust.listings.some((l) => l.verified) && <p className="px-3 py-2 text-muted">No current verified practice listings.</p>}
        {trust.listings
          .filter((l) => l.verified)
          .map((l) => {
            const r = trust.ratings.find((x) => x.provider === l.provider)!;
            return (
              <article key={l.provider} className="border-b border-line px-3 py-2">
                <strong>{l.provider}</strong> <span className="text-muted">· practice check current (simulated)</span>
                <p className="text-muted">{r.count ? `On time: ${r.onTime} of ${r.count}; 95% range ${Math.round(r.lo * 100)}–${Math.round(r.hi * 100)}%.` : 'No awarded, completed practice shipments to rate.'}</p>
              </article>
            );
          })}
        {k.teamKind === '4pl' && (
          <details className="px-3 py-2">
            <summary className="cursor-pointer font-medium">Practice verification controls</summary>
            <p className="mt-1 text-muted">Simulate a GST check and two documents valid for 30 days; this does not verify real documents.</p>
            {trust.listings.map((l) => (
              <div key={l.provider} className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span>
                  {l.provider} <span className="text-muted">· {l.verified ? 'practice check current' : 'not verified in practice'}</span>
                </span>
                {k.canWrite && (
                  <Btn kind="line" onClick={() => void check(l.provider)}>
                    Simulate 30-day check
                  </Btn>
                )}
              </div>
            ))}
          </details>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-3 py-2">
          <label className="flex max-w-full flex-wrap items-center gap-x-2">
            Practice award
            <select className={cx(input, 'max-w-full sm:max-w-[320px]')} aria-label="Practice trust award" value={award} onChange={(e) => setAward(e.target.value)}>
              <option value="">Choose</option>
              {[...trust.awards].map(([id, a]) => (
                <option key={id} value={id}>
                  {a.provider} · {id}
                </option>
              ))}
            </select>
          </label>
          <label className="flex max-w-full flex-wrap items-center gap-x-2">
            Completed practice shipment
            <select className={cx(input, 'max-w-full')} aria-label="Practice trust shipment" value={shipment} onChange={(e) => setShipment(e.target.value)}>
              <option value="">Choose</option>
              {complete.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.plan.ref || s.id}
                </option>
              ))}
            </select>
          </label>
          <Btn kind="line" disabled={!k.canWrite || !trust.awards.has(award) || !complete.some(s => s.id === shipment)} onClick={() => void link()}>
            Link practice shipment
          </Btn>
        </div>
        {!trust.awards.size && <p className="px-3 pb-2 text-small text-muted">No practice award available. Award a simulated marketplace quote first.</p>}
        {message && (
          <p className="px-3 pb-2" role="status">
            {message}
          </p>
        )}
      </div>
    </section>
  );
}
