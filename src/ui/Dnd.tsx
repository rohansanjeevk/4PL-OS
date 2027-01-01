import { describe } from '@/kernel/freetime';
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { filterDndBoxes, WARN_DAYS, type Box, type Clock, type DndQueue } from '@/kernel/dnd';
import { useUi } from './Shell';
import { Btn, cx, Empty, PageHead, Stat } from './bits';
import { DOT_SHAPE } from './markshape';
import { day } from './format';

const head = 'border-b border-line px-3 py-1.5 first:pl-5 last:pr-5 text-left text-[11.5px] font-medium text-muted';
const cell = 'border-b border-line2 px-3 py-1.5 align-top first:pl-5 last:pr-5';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const PHASE: Record<Box['phase'], string> = { 'not discharged': 'Not discharged yet', 'in terminal': 'In the terminal', 'out, not returned': 'Out, empty not back', returned: 'Empty returned', collected: 'Collected' };

function ClockBar({ c, now, label }: { c: Clock; now: number; label: string }) {
  const left = (c.freeUntil - now) / 864e5;
  const state = !c.running ? 'done' : left <= 0 ? 'charging' : left <= WARN_DAYS ? 'soon' : 'free';
  const span = Math.max(c.freeDays * 2, c.days + 1);
  const tone = state === 'charging' ? 'bg-red' : state === 'soon' ? 'bg-amber' : state === 'done' ? 'bg-[#8b8f96]' : 'bg-ok';
  return (
    <div className="min-w-[190px]">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="flex items-center gap-1.5 font-medium"><i aria-hidden data-shape={state === 'charging' ? 'triangle' : 'circle'} className={cx('inline-block h-2 w-2 shrink-0 rounded-full', tone, state === 'charging' && DOT_SHAPE.triangle)} />{label}</span>
        <span className={cx('tnum', state === 'charging' ? 'font-medium text-red' : state === 'soon' ? 'font-medium text-amber' : 'text-muted')}>
          {state === 'done' ? `${c.days} d, ${c.chargeableDays} charged` : state === 'charging' ? `day ${c.days}, ${c.chargeableDays} charged` : left < 1 ? `${Math.max(1, Math.round(left * 24))} h free left` : `${left.toFixed(1)} d free left`}
        </span>
      </div>
      <div className="relative mt-1 h-[6px] rounded-full bg-hover" title={`${c.freeDays} free days from ${day(c.start)}; free until ${day(c.freeUntil)}`}>
        <div className={cx('absolute inset-y-0 left-0 rounded-full', tone)} style={{ width: `${Math.min(100, (Math.max(c.days, 0.3) / span) * 100)}%` }} />
        <div className="absolute inset-y-[-2px] w-px bg-ink" style={{ left: `${(c.freeDays / span) * 100}%` }} />
      </div>
    </div>
  );
}

/** Every ocean container's demurrage and detention clock, ranked by what can still be avoided. */
export function Dnd() {
  const k = useKernel();
  const ui = useUi();
  const [show, setShow] = useState<'running' | 'closed'>('running');
  const [queue, setQueue] = useState<DndQueue>('all');
  const [busy, setBusy] = useState('');
  const all = k.dnd;
  const [error, setError] = useState('');
  const incomplete = all.filter(b => !b.terms.demurrage || !b.terms.detention);
  const releaseDue = all.filter(b => b.exporting && b.terms.detention && b.terms.origin?.release == null);
  const running = useMemo(() => all.filter((b) => b.demurrage?.running || b.detention?.running), [all]);
  const closed = useMemo(() => all.filter((b) => !b.demurrage?.running && !b.detention?.running && b.accruedInr > 0).sort((a, b) => b.accruedInr - a.accruedInr), [all]);
  if (!all.length)
    return (
      <Empty title="No ocean containers yet">
        Clocks start when an ocean leg is discharged. Free days and daily charges come from the carrier’s rate card for the leg.
      </Empty>
    );
  const sum = (f: (b: Box) => number) => running.reduce((a, b) => a + f(b), 0);
  const soon = filterDndBoxes(running, 'soon').length;
  const charging = filterDndBoxes(running, 'charging').length;
  const defaults = running.filter((b) => b.terms.source === 'default').length;
  const rows = show === 'running' ? filterDndBoxes(running, queue) : closed;
  const next7 = sum((b) => b.next7Inr);
  return (
    <div className="h-full overflow-y-auto">
      <PageHead title={!running.length ? 'No container is on a clock' : next7 > 0 ? `${inr(next7)} more in the next 7 days if nothing moves` : `${running.length} shipment${running.length === 1 ? '' : 's'} on a clock, none about to cost`} sub="Demurrage and detention on ocean containers, most avoidable first." />
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Containers on a clock" value={String(sum((b) => b.units))} sub={`${running.length} shipment${running.length === 1 ? '' : 's'}, in a terminal or out`} />
        <Stat label="Charged so far" value={inr(sum((b) => b.accruedInr))} sub="on clocks still running" tone={sum((b) => b.accruedInr) > 0 ? 'red' : undefined} />
        <Stat label="Next 7 days if nothing moves" value={inr(next7)} sub={`${inr(sum((b) => b.perDayNowInr))} a day right now`} />
        <Stat label={`Free time ends within ${WARN_DAYS} days`} value={String(soon)} sub="still avoidable" tone={soon ? 'amber' : undefined} />
        <Stat label="Already charging" value={String(charging)} sub="subject to calendar exclusions" tone={charging ? 'red' : undefined} />
      </div>
      {k.workspace === 'sandbox' && <p className="border-b border-line bg-amberbg px-5 py-1.5 text-[12px] text-amber">Sandbox: discharge and pick-up times are simulated, and empty returns are stand-ins set some hours after delivery.</p>}
      <div className="flex flex-wrap items-center gap-3 px-5 pb-1.5 pt-3">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line text-[12px]" role="group" aria-label="Which clocks">
          {(
            [
              ['running', `Running (${running.length})`],
              ['closed', `Closed with charges (${closed.length})`],
            ] as const
          ).map(([v, l]) => (
            <button key={v} onClick={() => setShow(v)} className={cx('h-[26px] px-2.5', show === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
        <span className="text-[12px] text-muted">{show === 'running' ? 'Most avoidable cost first. Days are counted whole and rounded up, the way carriers bill them.' : 'Finished clocks that ended in a charge, largest first.'}</span>
      </div>
      {show === 'running' && running.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 px-5 pb-1.5">
          {(
            [
              ['charging', 'Already charging'],
              ['soon', `Free time ends within ${WARN_DAYS} days`],
              ['free', 'Still free'],
              ['all', 'All running'],
            ] as const
          ).map(([v, label]) => (
            <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="dnd-queue-count">
            {Math.min(rows.length, 200)} of {running.length} shown
          </span>
        </div>
      )}
      {incomplete.length > 0 && <details className="px-5 py-2 text-[12px] text-amber">
        <summary>Missing free time terms on {incomplete.length} routes. Unpriced charges are excluded.</summary>
        {incomplete.map(b => <div key={b.shipmentId + b.legSeq + b.port}>{b.ref} · {b.carrier} · {b.port} · {b.exporting ? 'export' : 'import'} · No {[!b.terms.demurrage && 'demurrage', !b.terms.detention && 'detention'].filter(Boolean).join(' or ')} terms on file.</div>)}
      </details>}
      {releaseDue.map(b => <form key={b.shipmentId + ':' + b.legSeq} className="flex flex-wrap items-center gap-2 px-5 py-2 text-[12px]"
        onSubmit={async e => {
          e.preventDefault();
          const at = Date.parse(String(new FormData(e.currentTarget).get('released')));
          if (!Number.isFinite(at) || at > Date.now() || (b.received != null && at > b.received)) {
            setError('Enter the actual release time before receipt at the terminal.');
            return;
          }
          setError('');
          setBusy(b.shipmentId);
          try { await k.recordEmptyRelease(b.shipmentId, b.legSeq, at); }
          catch (err) { setError(String(err)); }
          finally { setBusy(''); }
        }}>
        <label>{b.ref} · {b.port} · Empty release for export detention (your local time)
          <input required type="datetime-local" name="released" className="mx-2 rounded border border-line bg-raise" />
        </label>
        <button className="underline" disabled={!k.canWrite || !!busy}>Record release</button>
      </form>)}
      {error && <p className="px-5 text-red" role="alert">{error}</p>}
      {rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr>
                <th className={head}>Shipment</th>
                <th className={head}>Port and carrier</th>
                <th className={cx(head, 'text-right')}>Boxes</th>
                <th className={head}>Where it is</th>
                <th className={head}>Clock</th>
                <th className={cx(head, 'text-right')}>Charged so far</th>
                {show === 'running' && <th className={cx(head, 'text-right')}>One more day</th>}
                {show === 'running' && <th className={cx(head, 'text-right')}>Next 7 days</th>}
                {show === 'running' && <th className={head}>If it leaves when expected</th>}
                <th className={cx(head, 'w-px')} />
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 200).map((b) => {
                return (
                  <tr key={`${b.shipmentId}:${b.legSeq}:${b.exporting}`} className="hover:bg-raise">
                    <td className={cell}>
                      <button className="mono whitespace-nowrap font-medium hover:underline" onClick={() => ui.select(b.shipmentId)}>
                        {b.ref}
                      </button>
                      <div className="text-[12px] text-muted">{CLIENT[b.clientId]?.short ?? b.clientId}</div>
                    </td>
                    <td className={cx(cell, 'min-w-[160px]')}>
                      {LOC[b.port]?.name ?? b.port} · {b.exporting ? 'Export' : 'Import'}
                      <div className="text-[12px] text-muted">{PARTY[b.carrier]?.name ?? b.carrier}</div>
                    </td>
                    <td className={cx(cell, 'tnum text-right')}>{b.units}</td>
                    <td className={cx(cell, 'whitespace-nowrap')}>
                      {b.exporting ? b.phase === 'collected' ? 'Loaded' : b.received == null ? 'Awaiting receipt' : 'In terminal' : PHASE[b.phase]}
                      {b.returnSimulated && <div className="text-[11.5px] text-muted">simulated return</div>}
                    </td>
                    <td className={cell}>
                      <div className="space-y-1.5">
                        {b.demurrage && <ClockBar c={b.demurrage} now={k.now} label="Demurrage" />}
                        {b.detention && <ClockBar c={b.detention} now={k.now} label="Detention" />}
                        <div className="text-[11.5px] text-muted">
                          {b.terms.name}
                          {b.demurrage && <div>{describe(b.demurrage.rate)}</div>}
                          {b.detention && <div>{describe(b.detention.rate)}</div>}
                          {b.phase === 'out, not returned' && !b.detention && ' · no detention terms on the rate card'}
                        </div>
                      </div>
                    </td>
                    <td className={cx(cell, 'tnum text-right', b.accruedInr > 0 && 'font-medium')}>{b.accruedInr > 0 ? inr(b.accruedInr) : '—'}</td>
                    {show === 'running' && <td className={cx(cell, 'tnum text-right')}>{b.perDayNowInr > 0 ? inr(b.perDayNowInr) : '—'}</td>}
                    {show === 'running' && <td className={cx(cell, 'tnum text-right font-medium')}>{b.next7Inr > 0 ? inr(b.next7Inr) : '—'}</td>}
                    {show === 'running' && (
                      <td className={cx(cell, 'whitespace-nowrap')}>
                        {b.forecastDemurrageInr == null ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <>
                            {b.forecastDemurrageInr > 0 ? <span className="font-medium">{inr(b.forecastDemurrageInr)} demurrage</span> : 'No demurrage'}
                            <div className="text-[11.5px] text-muted">{b.expectedGateOut ? (`${b.exporting ? 'loading' : 'pick-up'} expected ${day(b.expectedGateOut)}`) : ''}</div>
                          </>
                        )}
                      </td>
                    )}
                    <td className={cx(cell, 'whitespace-nowrap text-right')}>
                      {b.phase === 'out, not returned' && (
                        <Btn
                          kind="line"
                          disabled={!k.canWrite || busy === b.shipmentId}
                          title="Records the empty container as returned now, which stops the detention clock"
                          onClick={async () => {
                            setBusy(b.shipmentId);
                            try {
                              await k.recordReturn(b.shipmentId, b.legSeq, Date.now());
                            } finally {
                              setBusy('');
                            }
                          }}
                        >
                          Empty returned
                        </Btn>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-5 py-4 text-[12.5px] text-muted">{show === 'running' ? (queue === 'all' ? 'No container is on a clock right now.' : 'No running clock in this queue.') : 'No finished clock has ended in a charge.'}</p>
      )}
      {show === 'running' && defaults > 0 && (
        <p className="max-w-[110ch] px-5 py-2 text-[12px] text-muted">
          {defaults} of these {defaults === 1 ? 'uses' : 'use'} default terms (4 free days, USD 85 a day) because no rate card covers the leg. Publish the carrier’s rate card with its own terms for an accurate figure.
        </p>
      )}
    </div>
  );
}
