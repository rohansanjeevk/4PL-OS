import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { OTHER_DEFINITIONS, buildRows } from '@/kernel/metrics';
import { OUTCOMES, effectWords, factLines, filterRankedFactors, fitFactors, rangeWords, summarize, type FactorResult, type OutcomeId, type RankedFactorQueue } from '@/kernel/factors';
import { AiError } from '@/kernel/ai';
import { factorSummary } from '@/kernel/aitasks';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';

const BAR = '#257de0';
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

/** What explains a measure (#202): which factors explain on time, transit or cost once the others are held fixed. */
export function FactorsView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const [oid, setOid] = useState<OutcomeId>('onTime');
  const [queue, setQueue] = useState<RankedFactorQueue>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [ai, setAi] = useState<{ for: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const rows = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads), [f, ships, k.exceptions, k.contractFor, k.orders, k.loads]);
  const outcome = OUTCOMES.find((o) => o.id === oid)!;
  const fit = useMemo(() => fitFactors(rows, outcome), [rows, outcome]);
  const rules = useMemo(() => (fit ? summarize(fit) : ''), [fit]);
  const sandbox = k.workspace === 'sandbox';
  // Claude's wording stays while the figures it was written from stay the same: the range's end moves with the clock, so it is not part of the key (#6)
  const facts = useMemo(() => (fit ? factLines(fit, sandbox).join('\n') : ''), [fit, sandbox]);
  const key = `${oid}|${f.client ?? ''}|${f.mode ?? ''}|${facts}`;

  const picker = (
    <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Outcome">
      {OUTCOMES.map((o) => (
        <button key={o.id} onClick={() => setOid(o.id)} className={cx('h-7 px-2.5', oid === o.id ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
          {o.name}
        </button>
      ))}
    </div>
  );
  if (!rows.length)
    return (
      <Empty title="Nothing delivered in this range yet">
        The factors are fitted over delivered shipments. Widen the date range, or clear the client and mode filters above.
      </Empty>
    );
  const maxShare = Math.max(0.0001, ...(fit?.factors.map((x) => x.share) ?? [0]));
  const shownFactors = fit ? filterRankedFactors(fit.factors, queue) : [];
  return (
    <div className="scroll-y h-full text-body" aria-label="What explains it">
      <PageHead
        title={<>What explains it <Def name={OTHER_DEFINITIONS.factors.name} text={OTHER_DEFINITIONS.factors.definition} /></>}
        sub={
          <>
            <Intro className="" more="A measure moving is not the same as knowing why. This fits one outcome per delivered shipment on carrier, lane, ports, pick-up weekday, mode, order size and booking lead time at once.">
              Which of carrier, lane, weekday, size and the rest goes with a figure, holding the others fixed. Effects are estimates from a model, with 95% ranges; they show association, not proof of cause.
            </Intro>
            {outcome.internal && <div className="text-small">Internal: never shown to a client</div>}
            {sandbox && <div className="text-small text-amber">Practice data: shipments here are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">{picker}</div>
      {!fit ? (
        <p className="mt-3 text-muted" data-testid="factors-none">
          Too few shipments with a value for {outcome.name.toLowerCase()} in this range to fit the model. Widen the date range.
        </p>
      ) : (
        <>
          <div className="mt-3 max-w-[980px] rounded-[4px] border border-line bg-panel p-3">
            <p data-testid="factors-summary">{ai?.for === key ? ai.text : rules}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted">
              <span>{ai?.for === key ? 'Written by Claude from the figures below.' : 'Written by rules from the figures below.'}</span>
              <Btn busy={!!busy}
                kind="ai"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setMsg(null);
                  try {
                    setAi({ for: key, text: await factorSummary(facts) });
                  } catch (e) {
                    setMsg(e instanceof AiError ? `${e.message} The summary written by rules stays.` : 'Claude could not write the summary. The summary written by rules stays.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? 'Claude is writing…' : 'Write with Claude'}
              </Btn>
              {ai?.for === key && (
                <button className="underline" onClick={() => setAi(null)}>
                  Show the rules summary
                </button>
              )}
              {msg && <span className="text-red">{msg}</span>}
            </div>
          </div>
          <p className="mt-2 text-muted" data-testid="factors-basis">
            {fit.n.toLocaleString('en-IN')} delivered shipments fitted{fit.missing ? `, ${fit.missing.toLocaleString('en-IN')} left out (${outcome.missing})` : ''}. The model explains {pct(fit.r2)} of the variation between shipments.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: ranked factors needing a look'],
                ['clear', 'Clear effect', 'Queue: ranked factors with a clear effect'],
                ['unclear', 'Not clear', 'Queue: ranked factors whose clearest effect is not clear'],
                ['apart', 'Cannot be told apart', 'Queue: ranked factors that cannot be told apart from another factor'],
                ['nocomparison', 'No comparison', 'Queue: ranked factors with no comparison possible'],
                ['all', 'All factors', 'Queue: every ranked factor'],
              ] as const
            ).map(([val, label, aria]) => (
              <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="factors-queue-count">
              {shownFactors.length} of {fit.factors.length} shown
            </span>
          </div>
          {!shownFactors.length && <p className="mt-2 text-muted">No factors in this queue.</p>}
          <div className="overflow-x-auto">
          <table className="mt-2 w-full max-w-[1100px]" aria-label="Factors ranked">
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 pr-3 font-normal">Factor</th>
                <th className="w-[220px] py-1 pr-3 font-normal">Share of the variation</th>
                <th className="py-1 pr-3 font-normal">Clearest effect, holding the others fixed</th>
                <th className="py-1 font-normal">95% range</th>
              </tr>
            </thead>
            <tbody>
              {shownFactors.map((x) => (
                <FactorRow key={x.id} x={x} open={open === x.id} onToggle={() => setOpen(open === x.id ? null : x.id)} maxShare={maxShare} oid={oid} />
              ))}
            </tbody>
          </table>
          </div>
          {fit.leftOut.length > 0 && (
            <div className="mt-3 max-w-[980px]" data-testid="factors-left-out">
              <div className="font-medium">Left out or pooled</div>
              <ul className="mt-1 list-disc pl-5 text-muted">
                {fit.leftOut.map((l) => (
                  <li key={l.name + l.reason}>
                    {l.name}: {l.reason}.
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      </div>
    </div>
  );

}

function FactorRow({ x, open, onToggle, maxShare, oid }: { x: FactorResult; open: boolean; onToggle: () => void; maxShare: number; oid: OutcomeId }) {
  const o = OUTCOMES.find((q) => q.id === oid)!;
  const s = x.strongest;
  return (
    <>
      <tr className="border-b border-line align-top hover:bg-hover">
        <td className="py-1.5 pr-3">
          <button className="text-left font-medium underline-offset-2 hover:underline" onClick={onToggle} aria-expanded={open}>
            {x.name}
          </button>
        </td>
        <td className="py-1.5 pr-3">
          <div className="flex items-center gap-2" title={`${x.name}: ${pct(x.share)} of the variation between shipments is lost when it is taken out`}>
            <div className="h-2 w-[140px] rounded-[2px] bg-hover">
              <div className="h-2 rounded-[2px]" style={{ width: `${(x.share / maxShare) * 100}%`, background: BAR }} />
            </div>
            <span className="tabular-nums">{pct(x.share)}</span>
          </div>
        </td>
        <td className="py-1.5 pr-3">{x.apartFrom ? <span className="text-muted">Cannot be told apart from {x.apartFrom.toLowerCase()}</span> : s ? <span className={s.clear ? '' : 'text-muted'}>{s.label}: {effectWords(o, s)}{s.clear ? '' : ' (not clear)'}</span> : <span className="text-muted">No comparison possible</span>}</td>
        <td className="py-1.5 tabular-nums text-muted">{s && !x.apartFrom ? rangeWords(o, s) : ''}</td>
      </tr>
      {open && (
        <tr className="border-b border-line bg-panel">
          <td colSpan={4} className="px-3 py-2">
            <table className="w-full" aria-label={`${x.name} values`}>
              <thead className="text-left text-[11.5px] text-muted">
                <tr>
                  <th className="pr-3 font-normal">Value</th>
                  <th className="pr-3 font-normal">Shipments</th>
                  <th className="pr-3 font-normal">Effect, holding the others fixed</th>
                  <th className="font-normal">95% range</th>
                </tr>
              </thead>
              <tbody>
                {x.levels.map((l) => (
                  <tr key={l.key}>
                    <td className="pr-3">{l.label}</td>
                    <td className="pr-3 tabular-nums">{l.n.toLocaleString('en-IN')}</td>
                    <td className={cx('pr-3', l.clear ? '' : 'text-muted')}>{l.reference ? 'Most common: the others are compared with it where they can be' : `${effectWords(o, l)}${l.effect != null && !l.clear ? ' (not clear)' : ''}`}</td>
                    <td className="tabular-nums text-muted">{rangeWords(o, l)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
}
