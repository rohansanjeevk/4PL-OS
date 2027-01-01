import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY, MODE_LABEL } from '@/kernel/ref';
import { MIN_CASES, casesFrom, context, filterSuggestions, precedents, type SuggestionQueue } from '@/kernel/precedent';
import { missedInstructions, projectInstructions, savedByFollowed } from '@/kernel/instructions';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Def } from './Explore';
import { VERDICT_LABEL, verdictsByShipment, type Verdict } from '@/kernel/review';
import { deriveExceptions } from '@/kernel/rules';
import type { ExceptionState, ShipmentState } from '@/kernel/types';
import { useUi } from './Shell';
import { Btn, Chevron, cx, rowOpen } from './bits';
import { day, dur } from './format';

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Beside an exception: how ones like it were closed before, and whether the delivery was saved. */
export function Precedents({ x, s }: { x: ExceptionState; s: ShipmentState }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState<string | null>(null);
  const [queue, setQueue] = useState<SuggestionQueue>('all');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const ships = useMemo(() => (k.archived.size ? new Map([...k.archived, ...k.shipments]) : k.shipments), [k.archived, k.shipments]);
  // cases on shipments still in the working list, and on archived ones (their exceptions are worked out here)
  const cases = useMemo(() => {
    const archivedExc = k.archived.size ? deriveExceptions(k.archived, k.events, k.now).filter((e) => e.state === 'resolved') : [];
    const hi = projectInstructions(k.events);
    const missed = hi.history.length ? missedInstructions(ships.values(), hi, 0, Infinity, k.now).perShipment : undefined;
    return casesFrom([...k.exceptions, ...archivedExc], ships, verdictsByShipment(k.reviews.values()), missed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.exceptions, k.archived, k.events.length, ships, k.reviews]);
  const p = useMemo(() => precedents(x, s, cases), [x, s, cases]);
  const shown = filterSuggestions(p.suggestions, queue);
  const me = context(x, s);
  const fromPractice = p.similar.some((c) => c.by === 'sim');
  const hi = useMemo(() => savedByFollowed(p.similar), [p.similar]);
  return (
    <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="What worked last time">
      <h3 className="text-[13px] font-semibold">What worked last time</h3>
      {!p.enough ? (
        <div className="mt-1 text-[12.5px] text-muted">
          <p>
            Too few similar cases to go on: {p.similar.length === 0 ? 'no' : `only ${p.similar.length}`} closed exception{p.similar.length === 1 ? '' : 's'} of this kind on other shipments, and at least {MIN_CASES} are needed before a pattern is worth showing.
          </p>
          {k.canSimulate && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Btn busy={!!busy}
                kind="line"
                disabled={busy || !k.canWrite}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const n = await k.addPracticeHistory();
                    setMsg(n ? `Recorded ${n} practice resolutions.` : 'No delivered simulated shipments had exceptions left to record.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Recording…' : 'Fill in practice history'}
              </Btn>
              <span className="text-[12px]">Sandbox: records how past exceptions on delivered simulated shipments were plausibly closed, judged from what their event log shows happened next.</span>
              {msg && <span className="text-[12px] text-ok">{msg}</span>}
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="mt-0.5 text-[12px] text-muted">
            {p.similar.length} closed exceptions of this kind on other shipments, matched on {p.matchedOn.join(' and ')} ({LOC[me.place]?.name ?? me.place}, {PARTY[me.carrier]?.name ?? 'carrier not set'}, {MODE_LABEL[me.mode]}). Saved means the shipment was then delivered on time. Ranges are wide with few cases.
          </p>
          {fromPractice && <p className="mt-1 text-[12px] text-amber">Some of these cases are practice history: simulated resolutions inferred from the event log.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Past actions queue">
            {(
              [
                ['savedMost', 'Saved most', 'Queue: past actions that saved most deliveries'],
                ['savedHalfOrFewer', 'Saved half or fewer', 'Queue: past actions that saved half or fewer deliveries'],
                ['notDelivered', 'Not yet delivered', 'Queue: past actions with no delivery yet'],
                ['all', 'All actions', 'Queue: every past action'],
              ] as [SuggestionQueue, string, string][]
            ).map(([val, label, aria]) => (
              <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="precedent-queue-count">
              {shown.length} of {p.suggestions.length} shown
            </span>
          </div>
          {shown.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No past actions in this queue.</p>}
          {shown.length > 0 && (
          <div className="overflow-x-auto">
          <table className="mt-2 w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="text-[11.5px] text-muted">
                <th className="border-b border-line px-1.5 py-1 text-left font-medium">What was done</th>
                <th className="border-b border-line px-1.5 py-1 text-right font-medium">Cases</th>
                <th className="border-b border-line px-1.5 py-1 text-right font-medium">Time to close</th>
                <th className="border-b border-line px-1.5 py-1 text-left font-medium">Delivery saved</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((g) => (
                <Fragment key={g.action}>
                  <tr className={cx('cursor-pointer hover:bg-hover', open === g.action && 'bg-sel')} {...rowOpen(() => setOpen(open === g.action ? null : g.action))} aria-expanded={open === g.action}>
                    <td className="border-b border-line2 px-1.5 py-1">
                      <Chevron open={open === g.action} className="mr-1 align-[-1px]" />
                      {g.action}
                    </td>
                    <td className="tnum border-b border-line2 px-1.5 py-1 text-right">{g.n}</td>
                    <td className="tnum border-b border-line2 px-1.5 py-1 text-right">median {dur(g.medianH * 3600_000)}</td>
                    <td className="tnum border-b border-line2 px-1.5 py-1">
                      {g.rate == null ? (
                        <span className="text-muted">not yet delivered</span>
                      ) : (
                        <span>
                          {g.saved} of {g.delivered} ({pct(g.rate)}
                          <span className="text-muted">, range {pct(g.lo)} to {pct(g.hi)}</span>)
                        </span>
                      )}
                    </td>
                  </tr>
                  {open === g.action && (
                    <tr>
                      <td colSpan={4} className="border-b border-line bg-panel px-3 py-1.5">
                        <div className="text-[11.5px] text-muted">The cases this rests on:</div>
                        <ul className="mt-0.5 space-y-0.5 text-[12px]">
                          {g.cases.slice(0, 12).map((c) => (
                            <li key={c.id} className="flex flex-wrap gap-x-2">
                              {ships.has(c.sid) && k.shipments.has(c.sid) ? (
                                <button className="mono hover:underline" onClick={() => ui.select(c.sid)}>
                                  {c.ref}
                                </button>
                              ) : (
                                <span className="mono">{c.ref}</span>
                              )}
                              <span className="text-muted">
                                {day(c.openedAt)} · {LOC[c.place]?.name ?? c.place} · {PARTY[c.carrier]?.name ?? '—'} · closed in {dur(c.hours * 3600_000)} · {c.saved == null ? 'not yet delivered' : c.saved ? 'delivered on time' : 'delivered late'}
                                {c.review ? ` · ops plan ${c.review.ref}: ${c.review.lever}, ${VERDICT_LABEL[c.review.verdict as Verdict].toLowerCase()}` : ''}
                              </span>
                            </li>
                          ))}
                          {g.cases.length > 12 && <li className="text-muted">and {g.cases.length - 12} more</li>}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          </div>
          )}
          {hi.followed.delivered > 0 && hi.missed.delivered > 0 && (
            <p className="mt-1.5 text-[12px]" data-testid="precedent-instructions">
              Handling instructions: delivered on time in {hi.followed.saved} of {hi.followed.delivered} cases where every instruction was followed ({pct(hi.followed.rate!)}, range {pct(hi.followed.lo)} to {pct(hi.followed.hi)}) and {hi.missed.saved} of {hi.missed.delivered} where one was missed ({pct(hi.missed.rate!)}, range {pct(hi.missed.lo)} to {pct(hi.missed.hi)}).
              <Def name={OTHER_DEFINITIONS.instructionsAndSaved.name} text={OTHER_DEFINITIONS.instructionsAndSaved.definition} />
            </p>
          )}
          <p className="mt-1.5 text-[11.5px] text-muted">A lookup over past cases, not a model. What was done is the resolution recorded, plus any lever pulled on the shipment while the exception was open. It shows what went with saved deliveries, not that the action caused it.</p>
        </>
      )}
    </section>
  );
}
