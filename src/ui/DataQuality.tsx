import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import { CLIENT, PARTY } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { CHECKS, CHECK_LABEL, POOR, dataQuality, filterScores, type Score, type ScoreQueue } from '@/kernel/dataquality';
import { cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';

const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
const SOURCE_WORD: Record<string, string> = { edi: 'EDI files', sim: 'Simulator', manual: 'Typed in', csv: 'Spreadsheet upload', email: 'Email', document: 'Documents read', system: 'The OS', driver: 'Driver link' };

/** Analytics → Data quality (#203): how far the figures can be trusted, per carrier, source and client. */
export function DataQualityView({ ships }: { ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const dq = useMemo(() => dataQuality(ships.values(), k.now), [ships, k.now]);
  const [by, setBy] = useState<'carrier' | 'source' | 'client'>('carrier');
  const [queue, setQueue] = useState<ScoreQueue>('all');
  const [open, setOpen] = useState<string | null>(null);
  const all = dq[by];
  const rows = filterScores(all, queue);
  const name = (key: string) => (by === 'carrier' ? (PARTY[key]?.name ?? key) : by === 'client' ? (CLIENT[key]?.short ?? key) : (SOURCE_WORD[key] ?? key));
  const poor = filterScores(dq.carrier, 'poor');
  const sim = k.workspace === 'sandbox';
  const row = (x: Score) => (
    <Fragment key={x.key}>
      <tr className={cx('tnum border-b border-line2', x.score != null && x.score < POOR && 'bg-amber/10')}>
        <td className="py-1.5">
          <button className="hover:underline" onClick={() => setOpen(open === x.key ? null : x.key)} aria-expanded={open === x.key}>
            {name(x.key)}
          </button>
        </td>
        <td className={cx('text-right font-medium', x.score != null && x.score < POOR && 'text-amber')}>{x.score ?? '—'}</td>
        <td className="pl-3 text-muted">{x.weeks.map((w) => (w == null ? '·' : w)).join(' → ')}</td>
        {CHECKS.map((c) => (
          <td key={c} className={cx('text-right', (x.parts[c].problems ?? 0) > 0 && 'text-amber')}>
            {x.parts[c].chances ? `${x.parts[c].problems} of ${x.parts[c].chances}` : '—'}
          </td>
        ))}
        <td className="text-right">{x.shipments}</td>
      </tr>
      {open === x.key && (
        <tr>
          <td colSpan={9} className="border-b border-line2 bg-raise px-3 py-2">
            <ul className="space-y-0.5">
              {CHECKS.filter((c) => x.parts[c].chances).map((c) => (
                <li key={c}>
                  {CHECK_LABEL[c]}: {pct(x.parts[c].rate!)} ({pct(x.parts[c].lo)} to {pct(x.parts[c].hi)}), {x.parts[c].problems} of {x.parts[c].chances}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </Fragment>
  );
  return (
    <div className="scroll-y h-full text-body" aria-label="Data quality">
      <PageHead
        title={
          <>
            {!dq.carrier.length ? 'Data quality' : poor.length ? `${poor.length} of ${dq.carrier.length} carriers send${poor.length === 1 ? 's' : ''} poor data` : 'No carrier’s data is poor'} <Def name={OTHER_DEFINITIONS.dataQuality.name} text={OTHER_DEFINITIONS.dataQuality.definition} />
          </>
        }
        sub={
          <>
            <Intro className="" more="Each problem is counted against the chances it had, so a busy carrier is not marked down for being busy.">
              How far the figures can be trusted, from every step and status message of the last 28 days. Under {POOR} is poor, and figures resting mostly on poor sources say so.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: the messages are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="tnum flex flex-wrap gap-x-6" data-testid="dq-summary">
        <span className={cx(poor.length > 0 && 'text-amber')}>
          <b>{poor.length}</b> of {dq.carrier.length} carriers under {POOR}
        </span>
        <span className="text-muted">
          {dq.source.length} source{dq.source.length === 1 ? '' : 's'}, {dq.client.length} client{dq.client.length === 1 ? '' : 's'} checked
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1" role="tablist">
        {(
          [
            ['carrier', 'By carrier'],
            ['source', 'By source'],
            ['client', 'By client'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} role="tab" aria-selected={by === v} onClick={() => setBy(v)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', by === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
      </div>
      {all.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['poor', `Poor, under ${POOR}`],
              ['ok', 'Not poor'],
              ['unscored', 'Not scored yet'],
              ['all', 'All'],
            ] as const
          ).map(([v, label]) => (
            <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12.5px] sm:min-h-[28px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="dq-queue-count">
            {rows.length} of {all.length} shown
          </span>
        </div>
      )}
      {all.length === 0 ? (
        <div className="mt-3">
          <Empty title="Nothing to check yet">No steps or status messages in the last 28 days.</Empty>
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-muted">Nothing in this queue.</p>
      ) : (
        <div className="overflow-x-auto">
        <table className="mt-2 w-full min-w-[720px] max-w-[1200px]" aria-label="Scores">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">{by === 'carrier' ? 'Carrier' : by === 'source' ? 'Source' : 'Client'}</th>
              <th className="text-right font-medium">Score</th>
              <th className="pl-3 font-medium">Last 4 weeks</th>
              {CHECKS.map((c) => (
                <th key={c} className="text-right font-medium">
                  {CHECK_LABEL[c]}
                </th>
              ))}
              <th className="text-right font-medium">Shipments</th>
            </tr>
          </thead>
          <tbody>{rows.map(row)}</tbody>
        </table>
        </div>
      )}
      <p className="mt-2 text-[12px] text-muted">Click a name for each check as a share with its range.</p>
      </div>
    </div>
  );
}
