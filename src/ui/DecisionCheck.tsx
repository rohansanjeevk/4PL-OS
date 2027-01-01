import { useState } from 'react';
import { decisionBands, filterCheckRows, rankChecks, valueOfCheck, type CheckQueue } from '@/kernel/decisioncheck';
import type { PlanAction } from '@/kernel/ops';
import { LEVER, type LeverKind } from '@/kernel/mitigate';
import { cx } from './bits';

const question: Record<LeverKind, string> = {
  PRIORITY_CUSTOMS: 'Can the broker still submit a priority filing with the documents available?',
  HOT_BOX: 'Can the terminal still accept a priority discharge request for this container?',
  EXPRESS_ROAD: 'Can the carrier supply a second driver in time for this leg?',
};
const money = (v: number) => '₹' + v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const fields = [
  ['chance', 'Chance the prerequisite holds (%)'],
  ['overhead', 'Cost of checking and waiting (₹)'],
  ['replyMinutes', 'Stop waiting after (min)'],
  ['cutoffMinutes', 'Time left to commit (min)'],
  ['response', 'Chance of a reply by then (%)'],
  ['hit', 'Yes replies when the prerequisite holds (%)'],
  ['falseAlarm', 'Yes replies when it fails (%)'],
] as const;

function CheckMove({ move, threshold }: { move: PlanAction; threshold: number }) {
  const [input, setInput] = useState({ chance: '', overhead: '', replyMinutes: '', cutoffMinutes: '', response: '100', hit: '100', falseAlarm: '0' });
  const complete = fields.every(([key]) => input[key].trim() !== '');
  const assumptions = {
    chance: Number(input.chance), response: Number(input.response), hit: Number(input.hit), falseAlarm: Number(input.falseAlarm), overhead: Number(input.overhead),
    replyMinutes: Number(input.replyMinutes), cutoffMinutes: Number(input.cutoffMinutes),
  };
  const result = complete ? valueOfCheck(move, assumptions) : null;
  return (
    <div className="space-y-2 border-t border-line p-3">
      <p className="font-medium">{question[move.kind]}</p>
      <p>Leg {move.legSeq} · {move.where} · Estimated loss avoided if yes {money(move.avoidedInr)} · Move cost {money(move.costInr)}</p>
      <p>Committing now breaks even at a {(threshold * 100).toFixed(1)}% chance the prerequisite holds. Use this only if the cost is committed even if the prerequisite fails, and failure removes the entire benefit.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {fields.map(([key, label]) => (
          <label key={key} className="block">{label}
            <input type="number" min="0" step="any" max={['chance', 'response', 'hit', 'falseAlarm'].includes(key) ? 100 : undefined}
              className="mt-1 block w-full rounded border border-line bg-raise px-2 py-1 text-ink"
              value={input[key]} onChange={(e) => setInput({ ...input, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      <p className="text-muted">Defaults assume a timely, accurate reply. Silence provides no new evidence and the move must remain available when you stop waiting. Include any loss from delay in the cost. Times are a snapshot, not a countdown.</p>
      <div aria-live="polite" className="rounded bg-raise p-2">
        {!complete ? 'Enter all assumptions to compare choices.' : !result ? 'Use non-negative numbers and percentages from 0 to 100%.' :
          result.status === 'late' ? 'No time to act after the reply. Decide before the cutoff using current information.' : (
            <>
              <p className="font-medium">{result.worthChecking ? 'Check first' : 'Checking adds no net value'} · {result.slack} min left when you stop waiting</p>
              <p>Best choice now: {result.fallback} ({money(result.now)} estimated net benefit).</p>
              <p>Check first: on yes → {result.yes}, on no → {result.no} ({money(result.afterCheck)} estimated net benefit).</p>
              <p>If nobody replies by {input.replyMinutes} min, stop waiting. Best choice then: {result.fallback}.</p>
              <p>{result.breakEvenResponse === null ? 'A reply cannot improve this choice.' : result.breakEvenResponse > 100 ? 'Even a guaranteed reply cannot cover the cost.' : 'Break-even chance of a reply: ' + result.breakEvenResponse.toFixed(1) + '%.'}</p>
              <details className="my-2 border-y border-line py-2">
                <summary className="cursor-pointer font-medium">When would the decision change?</summary>
                <p className="my-1 text-muted">Chance the prerequisite holds, tested at whole percentages only. All other assumptions stay fixed. At break-even, decide now.</p>
                <dl>
                  {decisionBands(move, assumptions).map(({ from, to, choice }) => (
                    <div key={from} className="flex justify-between gap-2 py-1">
                      <dt className="tnum">{from === to ? from + '%' : from + '–' + to + '%'}</dt>
                      <dd>{choice}</dd>
                    </div>
                  ))}
                </dl>
              </details>
              <p>Checking adds {money(result.net)} after costs. Break-even cost of checking and waiting: {money(result.gross)}.</p>
            </>
          )}
      </div>
    </div>
  );
}

export function DecisionCheck({ actions, sandbox }: { actions: PlanAction[]; sandbox: boolean }) {
  const rows = rankChecks(actions);
  const [queue, setQueue] = useState<CheckQueue>('all');
  const shown = filterCheckRows(rows, queue);
  if (!actions.length) return null;
  return (
    <details className="rounded-md border border-line bg-panel text-[12px]">
      <summary className="cursor-pointer p-3 font-medium">Decision intelligence · What is worth checking?</summary>
      <p className="px-3 pb-2 text-muted">{sandbox ? 'Simulated shipments. ' : ''}Ranked by the most a perfect answer could be worth, before checking costs. Each move stands alone. These estimates do not change the plan, reserve capacity or contact anyone.</p>
      {!rows.length && <p className="p-3">No paid move has an estimated benefit above its cost. A check cannot improve the financial choice under these assumptions.</p>}
      {!!rows.length && (
        <div className="flex flex-wrap items-center gap-1 px-3 pb-2">
          {(
            [
              ['PRIORITY_CUSTOMS', 'Priority customs', 'Queue: customs-clearance moves to check'],
              ['HOT_BOX', 'Priority discharge', 'Queue: discharge moves to check'],
              ['EXPRESS_ROAD', 'Express final leg', 'Queue: express-leg moves to check'],
              ['all', 'All moves', 'Queue: every move worth checking'],
            ] as const
          ).map(([val, label, aria]) => (
            <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[44px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {rows.length} shown
          </span>
        </div>
      )}
      {!!rows.length && !shown.length && <p className="px-3 pb-3 text-muted">No moves in this queue.</p>}
      {shown.map(({ move, threshold, ceiling }) => (
        <details key={move.id} className="border-t border-line">
          <summary className="cursor-pointer p-3">{move.ref} · {LEVER[move.kind].label} · Up to {money(ceiling)}</summary>
          <CheckMove move={move} threshold={threshold} />
        </details>
      ))}
    </details>
  );
}
