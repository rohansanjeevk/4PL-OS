// How long the team keeps personal data (#392): an admin sets a period per kind; the scheduled worker purges what is
// older (server/privacy) and records what kinds and how many. Shown on the history-integrity screen, because a purge
// leaves the history verifying: each removed value is replaced by its commitment.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { DEFAULT_DAYS, filterRetentionKinds, KINDS, KIND_LABEL, MAX_DAYS, MIN_DAYS, projectRetention, type Kind, type RetentionQueue } from '@/kernel/privacy';
import { Btn, cx } from './bits';
import { rel } from './format';

export function RetentionSettings() {
  const k = useKernel();
  const r = useMemo(() => projectRetention(k.events), [k.events]);
  const purges = useMemo(() => k.events.filter((e) => e.type === 'PERSONAL_DATA_PURGED').sort((a, b) => b.recordedAt - a.recordedAt), [k.events]);
  const [draft, setDraft] = useState<Record<Kind, string> | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [queue, setQueue] = useState<RetentionQueue>('all');
  const shownKinds = filterRetentionKinds(
    KINDS.map((kind) => ({ kind, days: r.days[kind] })),
    queue,
  ).map((x) => x.kind);
  const can = k.isAdmin && k.canWrite && k.can('RETENTION_SET');
  const d = draft ?? (Object.fromEntries(KINDS.map((x) => [x, String(r.days[x])])) as Record<Kind, string>);
  const bad = KINDS.filter((x) => !/^\d+$/.test(d[x]) || +d[x] < MIN_DAYS || +d[x] > MAX_DAYS);
  const last = purges[0] as (typeof purges)[number] & { events?: number; files?: number };
  return (
    <div className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="How long personal data is kept">
      <div className="font-medium">How long personal data is kept</div>
      <p className="max-w-[70ch] text-muted">
        The scheduled worker removes each kind once it is older than its period, counted from when it was recorded. The history still verifies: a removed value leaves only a fingerprint that cannot be read back. Photos and signatures are deleted from storage. The starting periods are this product’s defaults, not legal advice; set your team’s own.
        {k.workspace === 'sandbox' ? ' Periods set here in practice data do not apply to the live workspace.' : ''}
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1" role="group" aria-label="Personal-data kinds queue">
        {(
          [
            ['changed', 'Changed from default', 'Queue: kinds changed from their default period'],
            ['default', 'At the default', 'Queue: kinds still at their default period'],
            ['year', 'A year or more', 'Queue: kinds kept a year or more'],
            ['under-year', 'Under a year', 'Queue: kinds kept under a year'],
            ['all', 'All kinds', 'Queue: every kind of personal data'],
          ] as [RetentionQueue, string, string][]
        ).map(([val, label, aria]) => (
          <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-2 text-[12px] text-muted" data-testid="retention-queue-count">
          {shownKinds.length} of {KINDS.length} shown
        </span>
      </div>
      {shownKinds.length === 0 ? (
        <p className="mt-1.5 text-muted">No kind of personal data in this queue.</p>
      ) : (
      <table className="mt-1.5 text-[12.5px]">
        <tbody>
          {shownKinds.map((x) => (
            <tr key={x}>
              <td className="py-0.5 pr-3">{KIND_LABEL[x]}</td>
              <td className="py-0.5">
                <input className="w-20 rounded border border-line bg-panel px-1.5 py-0.5 text-right tnum" inputMode="numeric" aria-label={`${KIND_LABEL[x]}, days kept`} disabled={!can} value={d[x]} onChange={(e) => setDraft({ ...d, [x]: e.target.value.trim() })} /> days
                {r.days[x] !== DEFAULT_DAYS[x] && <span className="ml-2 text-muted">default {DEFAULT_DAYS[x]}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      )}
      {bad.length > 0 && <p className="mt-1 text-red">Each period is a whole number of days from {MIN_DAYS} to {MAX_DAYS}.</p>}
      {can ? (
        <Btn
          className="mt-1.5"
          kind="line"
          disabled={!draft || bad.length > 0}
          onClick={async () => {
            try {
              await k.record({ type: 'RETENTION_SET', days: Object.fromEntries(KINDS.map((x) => [x, +d[x]])) }, 'retention', String(Date.now()));
              setDraft(null);
              setMsg('Saved. The next worker run (within 15 minutes) removes anything older.');
            } catch (e) {
              setMsg((e as Error)?.message ?? 'Not saved.');
            }
          }}
        >
          Save the periods
        </Btn>
      ) : (
        <p className="mt-1 text-muted">Only an admin changes these.</p>
      )}
      {msg && (
        <p className="mt-1" role="status">
          {msg}
        </p>
      )}
      <p className="mt-1.5 text-muted">
        {r.setAt ? `Set by ${k.nameOf(r.setBy)} ${rel(r.setAt, k.now)}. ` : 'The defaults apply. '}
        {last ? `Last removal ${rel(last.recordedAt, k.now)}: personal data in ${last.events ?? 0} events${last.files ? `, ${last.files} files` : ''}.` : 'Nothing has been removed yet.'}
      </p>
    </div>
  );
}
