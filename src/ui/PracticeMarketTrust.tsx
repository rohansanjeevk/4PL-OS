import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectPracticeTrust } from '@/kernel/markettrust';
import { Btn } from './bits';

/** Sandbox example only: no identity verification, real listing changes or data shared between teams. */
export function PracticeMarketTrust() {
  const k = useKernel(), [award, setAward] = useState(''), [shipment, setShipment] = useState(''), [message, setMessage] = useState('');
  const trust = useMemo(() => projectPracticeTrust(k.events, k.shipments, Math.max(k.now, Date.now())), [k.events, k.shipments, k.now]);
  const complete = [...k.shipments.values()].filter(s => !!s.plan.sim && s.actualDelivery != null && s.events.every(e => e.ws !== 'live'));
  const check = async (provider: string) => { if (!k.canSimulate || !k.canWrite) return; try { const until = Date.now() + 30 * 864e5; await k.record({ type: 'PRACTICE_LISTING_CHECKED', provider, gstSample: true, insuranceUntil: until, licenceUntil: until }, 'market', `trust:${provider}:${Date.now()}`); } catch (e) { setMessage((e as Error).message); } };
  const link = async () => { if (!k.canSimulate || !k.canWrite || !trust.awards.has(award) || !complete.some(s => s.id === shipment)) return; try { await k.record({ type: 'PRACTICE_AWARD_SHIPMENT_LINKED', awardId: award, shipmentId: shipment }, 'market', `trust-link:${award}:${shipment}`); setMessage('Practice link recorded.'); } catch (e) { setMessage((e as Error).message); } };
  if (!k.canSimulate) return null;
  return <section className="mt-4 rounded border border-line p-3" aria-label="Practice provider trust"><h3 className="font-semibold">Practice provider trust (simulated)</h3><p>These are invented checks, not GSTIN, insurance or licence verification. No live listing or provider is checked or changed. Ratings count only completed simulated shipments explicitly linked to a practice award; claims and invoice accuracy are not available here.</p>
    {!trust.listings.length && <p>Add practice quotes to see simulated providers.</p>}
    {k.teamKind === '4pl' && <details><summary>Practice verification controls</summary><p>Simulate a GST check and two documents valid for 30 days; this does not verify real documents.</p>{trust.listings.map(l => <p key={l.provider}>{l.provider} · {l.verified ? 'practice check current' : 'not verified in practice'} {k.canWrite && <Btn kind="line" onClick={() => void check(l.provider)}>Simulate 30-day check</Btn>}</p>)}</details>}
    {!trust.listings.some(l => l.verified) && <p>No current verified practice listings.</p>}
    {trust.listings.filter(l => l.verified).map(l => { const r = trust.ratings.find(x => x.provider === l.provider)!; return <article key={l.provider} className="mt-2 border-t border-line pt-2"><strong>{l.provider}</strong> · practice check current (simulated)<p>{r.count ? `On time: ${r.onTime} of ${r.count}; 95% range ${Math.round(r.lo * 100)}–${Math.round(r.hi * 100)}%.` : 'No awarded, completed practice shipments to rate.'}</p></article>; })}
    <div className="mt-2 flex flex-wrap gap-2"><label>Practice award <select aria-label="Practice trust award" value={award} onChange={e => setAward(e.target.value)}><option value="">Choose</option>{[...trust.awards].map(([id, a]) => <option key={id} value={id}>{a.provider} · {id}</option>)}</select></label><label>Completed practice shipment <select aria-label="Practice trust shipment" value={shipment} onChange={e => setShipment(e.target.value)}><option value="">Choose</option>{complete.map(s => <option key={s.id} value={s.id}>{s.plan.ref || s.id}</option>)}</select></label><Btn kind="line" disabled={!k.canWrite || !award || !shipment} onClick={() => void link()}>Link practice shipment</Btn></div>
    {!trust.awards.size && <p>No practice award available. Award a simulated marketplace quote first.</p>}{message && <p role="status">{message}</p>}
  </section>;
}
