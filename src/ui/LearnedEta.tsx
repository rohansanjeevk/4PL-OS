import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { project } from '@/kernel/projector';
import { ETA_MISS, VERDICT_TEXT, type Cell } from '@/kernel/metrics';
import { SEED } from '@/kernel/evolve';
import { learnedEventId, LEADS_H, MIN_MODE_N, projectLearned, replay, type LeadResult } from '@/kernel/learneta';
import { runCheck } from '@/kernel/learnetacheck';
import type { KernelEvent } from '@/kernel/types';
import { Btn, cx, Intro } from './bits';

const miss = (c: Cell) => (c.value == null ? '—' : ETA_MISS.format(c.value));
const range = (c: Cell) => (c.lo == null || c.hi == null ? 'too few to say' : `${ETA_MISS.format(c.lo)} to ${ETA_MISS.format(c.hi)}`);
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const ahead = (h: number) => (h === 72 ? '3 days ahead' : '1 day ahead');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** The learned arrival-time model (#315) beside the built-in prediction, on the prediction quality board. */
export function LearnedEta() {
  const k = useKernel();
  const st = useMemo(() => projectLearned(k.events), [k.events]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const last = st.last;
  // a self-written arrival module from Evolution, when one is active, takes precedence over the learned model (kernel.tsx)
  const evolved = k.evo.active.eta && k.evo.active.eta.id !== SEED.eta.id ? k.evo.active.eta : undefined;
  const write = (e: Record<string, unknown>, key: string) => {
    const t = Date.now();
    return k.writeRaw({ ...e, id: learnedEventId(String(e.type), key), aggregateId: 'learned-eta', shipmentId: '_learned_eta', occurredAt: t, recordedAt: t, source: 'manual', actor: k.me } as unknown as KernelEvent);
  };
  const check = () => {
    setBusy(true);
    setNote(null);
    setTimeout(async () => {
      try {
        const all = new Map([...k.archived, ...k.shipments]);
        const delivered = [...all.values()].filter((s) => s.actualDelivery != null);
        const items = replay(delivered, all.values(), (evs, asOf) => [...project(evs, k.now, asOf).values()][0], 1500);
        const r = runCheck(items, all, st.lastUntil);
        if (!r.check) return setNote(r.why ?? 'Nothing to check.');
        const c = r.check;
        await write({ type: 'LEARNED_ETA_CHECKED', key: c.key, after: c.after, until: c.until, model: c.model, leads: c.leads, better: c.better }, c.key);
      } catch (e) {
        setNote(e instanceof Error ? e.message : 'The check failed.');
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  return (
    <section className="border-b border-line bg-bg p-5" aria-label="Learned arrival-time model">
      <h3 className="text-[13px] font-semibold">A learned arrival-time model</h3>
      <Intro className="mt-0.5 max-w-[900px] text-[12px] text-muted" more={<>Trained on this page from the event log: a ridge regression on the facts known about each shipment at the time (its delays so far, carrier estimates, lane and carrier history, what the network saw on the steps ahead), learning a correction to the built-in prediction. It predicts only for a mode with {MIN_MODE_N} or more delivered shipments to learn from; elsewhere the built-in prediction stands, and the share it predicts for is its coverage. The newest deliveries are set aside before training and looked at once, so the result is not one the model has seen. It replaces the built-in prediction only if the change in typical miss 3 days ahead is a real improvement, and 1 day ahead is not a real decline.</>}>
        A correction to the built-in arrival time, learned from the event log and used only where it is measurably better. {k.workspace === 'sandbox' ? ' Practice data.' : ''}
      </Intro>
      {last ? (
        <>
          <table className="mt-2 w-full max-w-[860px] text-[12.5px]" aria-label="Learned model against the built-in prediction">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Predictor</th>
                <th className="text-right font-normal">Coverage</th>
                <th className="text-right font-normal">{ETA_MISS.short}</th>
                <th className="text-right font-normal">Likely range</th>
                <th className="pl-3 font-normal">Learned against built-in</th>
              </tr>
            </thead>
            <tbody>
              {LEADS_H.map((h) => {
                const l = last.leads.find((x) => x.leadH === h) as LeadResult | undefined;
                if (!l) return null;
                return [
                  <tr key={`b${h}`} className="tnum border-b border-line">
                    <td className="py-1">Built-in, {ahead(h)}</td>
                    <td className="text-right">
                      {l.scored} of {l.scored}
                    </td>
                    <td className="text-right">{miss(l.builtin)}</td>
                    <td className="text-right">{range(l.builtin)}</td>
                    <td />
                  </tr>,
                  <tr key={`l${h}`} className="tnum border-b border-line font-medium">
                    <td className="py-1">Learned, {ahead(h)}</td>
                    <td className="text-right">
                      {l.covered} of {l.scored} ({l.scored ? Math.round((l.covered / l.scored) * 100) : 0}%)
                    </td>
                    <td className="text-right">{miss(l.learned)}</td>
                    <td className="text-right">{range(l.learned)}</td>
                    <td className={cx('pl-3 font-normal', l.change.verdict === 'better' ? 'text-ok' : l.change.verdict === 'worse' ? 'text-red' : 'text-muted')} data-testid={`verdict-${h}`}>
                      {cap(VERDICT_TEXT[l.change.verdict])}
                      {l.change.p != null ? ` (p ${l.change.p < 0.001 ? '< 0.001' : l.change.p.toFixed(3)})` : ''}
                    </td>
                  </tr>,
                ];
              })}
            </tbody>
          </table>
          <p className="mt-1.5 text-[11.5px] text-muted">
            Final set: deliveries {day(last.after)} to {day(last.until)}, looked at once on {day(last.at)}. Trained on {last.model.trainedN} earlier replayed predictions ({last.model.modes.join(', ')}). Typical miss is the middle delivery’s miss in hours either way, compared on the deliveries the learned model covers; the built-in prediction covers all of them.
          </p>
          <p className="mt-1.5 text-[12.5px]" data-testid="learned-state">
            {st.active && evolved
              ? `Adopted on ${day(st.active.adoptedAt)}, but not in use: the self-written arrival module “${evolved.title}” from Evolution is active and takes precedence.`
              : st.active
              ? `In use for shipments in transit since ${day(st.active.adoptedAt)}, for the modes it learned (${st.active.model.modes.join(', ')}); the built-in prediction covers the rest.`
              : last.better
                ? 'This check shows a real improvement, so the learned model may replace the built-in prediction.'
                : 'The built-in prediction stays: this check does not show a real improvement.'}
          </p>
        </>
      ) : (
        <p className="mt-2 text-[12.5px] text-muted">Not trained yet. The built-in prediction is in use.</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn busy={!!busy} kind="line" disabled={busy || !k.canWrite} onClick={check}>
          {busy ? 'Replaying and training…' : last ? 'Train again and check on newer deliveries' : 'Train and check'}
        </Btn>
        {last?.better && !st.active && (
          <Btn kind="solid" disabled={!k.can('LEARNED_ETA_ADOPTED')} title={k.can('LEARNED_ETA_ADOPTED') ? undefined : 'Only an admin can change how arrivals are predicted'} onClick={() => void write({ type: 'LEARNED_ETA_ADOPTED', key: last.key }, `${last.key}:${Date.now()}`)}>
            Use the learned model for shipments in transit
          </Btn>
        )}
        {st.active && (
          <Btn kind="line" disabled={!k.canWrite} onClick={() => void write({ type: 'LEARNED_ETA_RETIRED', key: st.active!.key, reason: 'Back to the built-in prediction' }, `${st.active!.key}:${Date.now()}`)}>
            Go back to the built-in prediction
          </Btn>
        )}
      </div>
      {note && <p className="mt-1.5 text-[12.5px] text-amber">{note}</p>}
    </section>
  );
}
