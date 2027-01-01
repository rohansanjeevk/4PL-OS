// Data sharing (#545), under the team settings in Sim & data: an admin switches each of four uses on or off, reads
// the terms of each, and sees the anonymised rows that would leave the team before agreeing. Others read it.
// The rows go to `sources.sharing`, which is off in the artifact; signed in to the team database they go to the pooled
// store (#546, `poolSink`), which reads consent from the team's own log and checks every row again.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC } from '@/kernel/ref';
import { RULES } from '@/kernel/rules';
import { REASON_LABEL } from '@/kernel/precedent';
import { sources } from '@/kernel/sources';
import { COLUMNS, DISCOUNT, HISTORY_DAYS, NEVER_SHARED, TERMS, TERMS_DATE, TERMS_VERSION, USES, activeUses, cleanUses, handOff, previewRows, projectSharing, sharingErrors, type SharedRow, type SharingUse, type UseSwitches } from '@/kernel/datasharing';
import type { ResolutionCode } from '@/kernel/types';
import { MODE_LABEL } from '@/kernel/ref';
import { POOL_MIN_PRICES, POOL_MIN_TEAMS, poolSink, sendAll, shownBenchmarks, turnedOff, type PoolApi, type PoolStatus, type PooledBenchmark } from '@/kernel/pool';
import type { SharingBatch } from '@/kernel/datasharing';
import { Btn, cx } from './bits';
import { abs } from './format';
import { DATA_INDEX_LICENCE, DATA_INDEX_METHODOLOGY, DATA_INDEX_METHODOLOGY_VERSION, dataIndexAccess, dataIndicesCsv, dataIndicesJson, filterDataIndices, sampleDataIndices, type DataIndexQueue } from '@/kernel/dataindices';
import { saveFile } from './savefile';

const PREVIEW_ROWS = 12;
const ruleName = (id: string) => RULES.find((r) => r.id === id)?.name ?? id;
const cell = (use: SharingUse, key: string, v: string | number | undefined) => {
  if (v == null) return '—';
  if (use === 'lessons' && key === 'rule') return ruleName(String(v));
  if (use === 'lessons' && key === 'reason') return REASON_LABEL[v as ResolutionCode] ?? String(v);
  if (typeof v === 'number') return v.toLocaleString('en-IN');
  return v;
};

function PreviewTable({ use, rows, simulated }: { use: SharingUse; rows: SharedRow[]; simulated: boolean }) {
  const cols = COLUMNS[use];
  if (!rows.length) return <p className="mt-1 text-[12px] text-muted">No rows yet: no group in the last {HISTORY_DAYS} days is large enough to hide a single client.</p>;
  return (
    <div className="mt-1 overflow-x-auto">
      <table className="w-full text-[12px]" data-testid={`sharing-preview-${use}`}>
        <thead>
          <tr className="text-left text-[11.5px] text-muted">
            <th className="py-1 pr-2 font-medium">Week</th>
            <th className="py-1 pr-2 font-medium">Mode</th>
            {use !== 'lessons' && <th className="py-1 pr-2 font-medium">Lane (regions)</th>}
            {cols.map((c) => (
              <th key={c.key} className="py-1 pr-2 font-medium">
                {c.label}
              </th>
            ))}
            <th className="py-1 text-right font-medium">Records</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
            <tr key={i} className="border-t border-line2">
              <td className="tnum py-1 pr-2">{r.week}</td>
              <td className="py-1 pr-2">{MODE_LABEL[r.mode]}</td>
              {use !== 'lessons' && (
                <td className="py-1 pr-2">
                  {r.from} → {r.to}
                </td>
              )}
              {cols.map((c) => (
                <td key={c.key} className="tnum py-1 pr-2">
                  {cell(use, c.key, r.values[c.key])}
                </td>
              ))}
              <td className="tnum py-1 text-right">{r.n}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-[11.5px] text-muted">
        {rows.length > PREVIEW_ROWS ? `First ${PREVIEW_ROWS} of ${rows.length} rows. ` : `${rows.length} row${rows.length === 1 ? '' : 's'}. `}
        {simulated ? 'Simulated: these rows come from the sandbox and could never be shared.' : 'From the live workspace.'}
      </p>
    </div>
  );
}

export function DataSharing() {
  const k = useKernel();
  const agreement = useMemo(() => projectSharing(k.events), [k.events]);
  const canEdit = k.can('DATA_SHARING_SET') && k.canWrite;
  const [draft, setDraft] = useState<UseSwitches | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [open, setOpen] = useState<SharingUse | null>(null);
  const shown: UseSwitches = draft ?? (agreement.stale ? cleanUses({}) : agreement.switches);
  // consent is a real-world act: judged on the wall clock, not the sandbox's simulated clock
  const wall = Math.max(Date.now(), k.now);
  const live = activeUses(agreement, wall);
  const simulated = k.workspace !== 'live';
  const preview = useMemo(
    () => previewRows({ shipments: k.list, loads: k.loads.values(), invoices: k.invoices, exceptions: k.exceptions, place: (id) => LOC[id], now: k.now }),
    // the preview moves with the data, not with every clock tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [k.list, k.loads, k.invoices, k.exceptions, Math.floor(k.now / 36e5)],
  );
  const leaving = handOff(agreement, preview, { ws: k.workspace, now: wall });
  const sink = poolSink(k.pool, sources.sharing);
  const dirty = !!draft && USES.some((u) => draft[u] !== agreement.switches[u] || agreement.stale);

  const save = async () => {
    if (!draft) return;
    const e = { type: 'DATA_SHARING_SET' as const, uses: draft, termsVersion: TERMS_VERSION };
    const errs = sharingErrors(e);
    if (errs.length) return setMsg(errs.join(' '));
    setBusy(true);
    setMsg(null);
    try {
      await k.record(e, 'sharing', `${USES.map((u) => (draft[u] ? 1 : 0)).join('')}:${Date.now()}`);
      const off = !simulated && k.pool && turnedOff(agreement.stale ? cleanUses({}) : agreement.switches, draft);
      setDraft(null);
      let removed = '';
      if (off && k.pool) {
        try {
          const n = await k.pool.withdraw();
          removed = n ? ` The pooled store deleted ${n} row${n === 1 ? '' : 's'} it held for the uses switched off.` : '';
        } catch (x) {
          removed = ` The pooled store could not be reached to delete what it holds (${(x as { message?: string })?.message ?? String(x)}); it skips the team's rows for those uses anyway and deletes them at the next send.`;
        }
      }
      setMsg(`Saved. The change takes effect now and is in the log below.${removed}`);
    } catch (x) {
      setMsg(`That didn't work: ${(x as { message?: string })?.message ?? String(x)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-t border-line bg-bg p-5" data-testid="data-sharing">
      <h2 className="text-[14px] font-semibold">Data sharing</h2>
      <p className="mt-1 max-w-[80ch] text-muted">
        Share some of the team's data, anonymised, to build pooled benchmarks, marketplace matching, better models and lessons for every team, in return for a lower price. Each use is switched on separately. Terms version {TERMS_VERSION}, {TERMS_DATE}.
      </p>
      <p className="mt-2 max-w-[80ch] rounded-[4px] bg-raise px-3 py-2" data-testid="sharing-discount">
        <b>Your plan:</b> {DISCOUNT.text} {live.length ? `Sharing is on for ${live.length} of ${USES.length} uses.` : 'Sharing is off.'}
      </p>
      <p className="mt-2 max-w-[80ch] text-[12.5px] text-muted">
        {sink.enabled ? `Rows go to ${sink.label.toLowerCase()} only when someone sends them below.` : `Nothing is sent from this app today (${sink.label.toLowerCase()}).`}
        {simulated ? ' This is the sandbox: consent recorded here applies to the sandbox only, and its rows are simulated, so they could never be shared. Only the live workspace\u2019s agreement counts.' : leaving.length && !sink.enabled ? ` Once the pooled store is connected, ${leaving.reduce((a, b) => a + b.rows.length, 0)} rows from the live workspace would go to it under the current settings.` : ''}
      </p>
      {agreement.stale && <p className="mt-2 rounded-[4px] bg-amberbg px-3 py-2 text-amber">The terms have changed since consent was last given (version {agreement.termsVersion}). Nothing is shared until an admin agrees to version {TERMS_VERSION}.</p>}
      {!canEdit && <p className="mt-2 text-[12.5px] text-muted">Only an admin can change these settings. You can read them and the preview.</p>}

      <div className="mt-3 grid gap-3 [@container(min-width:840px)]:grid-cols-2">
        {USES.map((u) => {
          const t = TERMS[u];
          const rows = preview.rows.filter((r) => r.use === u);
          const held = preview.dropped.find((d) => d.use === u);
          return (
            <div key={u} className="rounded-[4px] border border-line p-3" data-testid={`sharing-use-${u}`}>
              <label className="flex items-center gap-2 font-semibold">
                <input type="checkbox" checked={shown[u]} disabled={!canEdit || busy} onChange={(e) => setDraft({ ...shown, [u]: e.target.checked })} className="h-4 w-4 accent-[var(--ink)]" aria-label={t.label} />
                {t.label}
                <span data-testid={`sharing-state-${u}`} className={cx('ml-auto text-[11.5px] font-normal', live.includes(u) ? 'text-ok' : 'text-muted')}>{live.includes(u) ? 'On' : 'Off'}</span>
              </label>
              <p className="mt-1 text-[12.5px]">{t.purpose}</p>
              <div className="mt-2 text-[12px]">
                <div className="font-medium">What is shared</div>
                <ul className="list-disc pl-5">
                  {t.shared.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <div className="mt-1 font-medium">How it is anonymised</div>
                <ul className="list-disc pl-5">
                  {t.how.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
              <button type="button" className="mt-2 text-[12px] underline" onClick={() => setOpen(open === u ? null : u)}>
                {open === u ? 'Hide' : 'Show'} what would be shared ({rows.length} row{rows.length === 1 ? '' : 's'})
              </button>
              {open === u && (
                <>
                  <PreviewTable use={u} rows={rows} simulated={simulated} />
                  {!!held?.groups && (
                    <p className="text-[11.5px] text-muted">
                      Held back: {held.groups} group{held.groups === 1 ? '' : 's'} ({held.records} record{held.records === 1 ? '' : 's'}) too small to hide a single client.
                    </p>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 max-w-[80ch] text-[12.5px]">
        <div className="font-medium">Never shared, whatever is switched on</div>
        <ul className="list-disc pl-5">
          {NEVER_SHARED.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-1 text-muted">Switching a use off stops sharing for it from that moment. Rows already in the pooled store are removed from future pooled figures by the store.</p>
      </div>

      {canEdit && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Btn kind="solid" disabled={!dirty || busy} onClick={save}>
            Agree to terms version {TERMS_VERSION} and save
          </Btn>
          {draft && (
            <Btn kind="line" disabled={busy} onClick={() => setDraft(null)}>
              Cancel
            </Btn>
          )}
        </div>
      )}
      {msg && <p className="mt-2 text-[12.5px]">{msg}</p>}

      {k.pool && !simulated && <PoolPanel pool={k.pool} leaving={leaving} canSend={k.canWrite} />}
      {simulated && <DataIndicesPanel now={k.now} contributor={live.includes('benchmarks')} />}

      <h3 className="mt-4 text-[13px] font-semibold">Changes</h3>
      {agreement.history.length ? (
        <table className="mt-1 w-full max-w-[80ch] text-[12px]" data-testid="sharing-history">
          <tbody>
            {[...agreement.history].reverse().map((h, i) => (
              <tr key={i} className="border-t border-line2">
                <td className="py-1 pr-2 text-muted">{abs(h.at)}</td>
                <td className="py-1 pr-2">{k.nameOf(h.by)}</td>
                <td className="py-1 pr-2">
                  {[...h.on.map((u) => `${TERMS[u].label} on`), ...h.off.map((u) => `${TERMS[u].label} off`)].join(', ') || 'Agreed again, no change'}
                </td>
                <td className="py-1 text-right text-muted">terms {h.termsVersion}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-1 text-[12px] text-muted">No consent given yet: nothing is shared.</p>
      )}
    </section>
  );
}

const day = (t?: number) => (t ? abs(t) : '—');
const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** The team's standing in the pooled store, sending the agreed rows, and the pooled benchmarks (live workspace only). */
function PoolPanel({ pool, leaving, canSend }: { pool: PoolApi; leaving: SharingBatch[]; canSend: boolean }) {
  const [status, setStatus] = useState<PoolStatus[] | null>(null);
  const [bench, setBench] = useState<PooledBenchmark[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try {
      const [s, b] = await Promise.all([pool.status(), pool.benchmarks()]);
      setStatus(s);
      setBench(shownBenchmarks(b));
    } catch (x) {
      setErr((x as { message?: string })?.message ?? String(x));
    }
  }, [pool]);
  useEffect(() => {
    void load();
  }, [load]);
  const rows = leaving.reduce((a, b) => a + b.rows.length, 0);
  const send = async () => {
    setBusy(true);
    setSent(null);
    const sink = poolSink(pool, sources.sharing);
    const out = await sendAll(sink, leaving);
    setSent(
      out.length
        ? out.map((o) => (o.error ? `${TERMS[o.use].label}: not sent (${o.error})` : `${TERMS[o.use].label}: ${o.accepted} row${o.accepted === 1 ? '' : 's'} accepted`)).join('. ') + '.'
        : 'Nothing to send: no use is on, or no group is large enough yet.',
    );
    setBusy(false);
    void load();
  };
  return (
    <div className="mt-4 max-w-[100ch]" data-testid="pool-panel">
      <h3 className="text-[13px] font-semibold">Pooled data store</h3>
      <p className="mt-1 text-[12.5px] text-muted">
        The store reads the agreement from this team&apos;s log, not from the page, and checks every row again. A new send replaces what it held for that use; at most one send per use an hour. Switching a use off deletes what it holds for it.
      </p>
      {err ? (
        <p className="mt-2 text-[12.5px] text-red">The pooled store could not be read: {err}</p>
      ) : !status ? (
        <p className="mt-2 text-[12.5px] text-muted" aria-live="polite">Reading the pooled store…</p>
      ) : (
        <table className="mt-2 w-full text-[12px]" data-testid="pool-status">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 pr-2 font-medium">Use</th>
              <th className="py-1 pr-2 font-medium">The store reads it as</th>
              <th className="py-1 pr-2 text-right font-medium">Rows held</th>
              <th className="py-1 pr-2 font-medium">Last sent</th>
              <th className="py-1 font-medium">Last deleted</th>
            </tr>
          </thead>
          <tbody>
            {status.map((s) => (
              <tr key={s.use} className="border-t border-line2">
                <td className="py-1 pr-2">{TERMS[s.use]?.label ?? s.use}</td>
                <td className="py-1 pr-2">{s.consentedFrom ? `On since ${abs(s.consentedFrom)}` : 'Off'}</td>
                <td className="tnum py-1 pr-2 text-right">{s.rowsHeld.toLocaleString('en-IN')}</td>
                <td className="py-1 pr-2 text-muted">{day(s.contributedAt)}</td>
                <td className="py-1 text-muted">{day(s.withdrawnAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canSend && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn kind="line" disabled={busy || !rows} onClick={send}>
            {busy ? 'Sending…' : `Send the agreed rows now (${rows.toLocaleString('en-IN')})`}
          </Btn>
        </div>
      )}
      {sent && <p className="mt-1 text-[12.5px]" data-testid="pool-sent">{sent}</p>}

      <h3 className="mt-4 text-[13px] font-semibold">Pooled rate benchmarks</h3>
      <p className="mt-1 text-[12.5px] text-muted">
        The middle of the teams&apos; prices per lane by region, unit and week, with the quarter points as its range. Shown only where at least {POOL_MIN_TEAMS} teams and {POOL_MIN_PRICES} prices stand behind a figure; no team&apos;s own price can be read from it.
      </p>
      {bench && !bench.length && <p className="mt-1 text-[12px] text-muted">No pooled figure yet: no lane has enough teams and prices behind it.</p>}
      {bench && bench.length > 0 && (
        <table className="mt-1 w-full text-[12px]" data-testid="pool-benchmarks">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 pr-2 font-medium">Week</th>
              <th className="py-1 pr-2 font-medium">Mode</th>
              <th className="py-1 pr-2 font-medium">Lane (regions)</th>
              <th className="py-1 pr-2 font-medium">Per</th>
              <th className="py-1 pr-2 text-right font-medium">Middle price (range)</th>
              <th className="py-1 text-right font-medium">Teams · prices</th>
            </tr>
          </thead>
          <tbody>
            {bench.slice(0, 40).map((b, i) => (
              <tr key={i} className="border-t border-line2">
                <td className="tnum py-1 pr-2">{b.week}</td>
                <td className="py-1 pr-2">{MODE_LABEL[b.mode] ?? b.mode}</td>
                <td className="py-1 pr-2">
                  {b.from} → {b.to}
                </td>
                <td className="py-1 pr-2">{b.unit}</td>
                <td className="tnum py-1 pr-2 text-right">
                  {rupees(b.priceInr)} ({rupees(b.lowInr)} to {rupees(b.highInr)})
                </td>
                <td className="tnum py-1 text-right">
                  {b.teams} · {b.prices}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Lane rate and reliability indices (#517), sandbox only: every figure is simulated and says so. */
function DataIndicesPanel({ now, contributor }: { now: number; contributor: boolean }) {
  const indices = useMemo(() => sampleDataIndices(now), [now]);
  const access = dataIndexAccess(contributor);
  const [msg, setMsg] = useState<string | null>(null);
  const [queue, setQueue] = useState<DataIndexQueue>('all');
  const shown = filterDataIndices(indices, queue);
  const figure = (f: { value: number; low: number; high: number; teams: number; observations: number } | undefined, format: (v: number) => string) =>
    f ? (
      <>
        {format(f.value)} <span className="text-muted">({format(f.low)} to {format(f.high)} · {f.teams} teams · {f.observations} observations)</span>
      </>
    ) : (
      '—'
    );
  return (
    <div className="mt-4 max-w-[110ch]" data-testid="data-indices">
      <h3 className="text-[13px] font-semibold">Lane rate and reliability indices <span className="rounded-[3px] bg-amberbg px-1 text-[10.5px] text-amber">simulated</span></h3>
      <p className="mt-1 text-[12.5px] text-muted">
        Practice indices for banks, analysts and large shippers, built only from simulated opted-in contributions. Rate, transit and on-time figures appear only where at least {POOL_MIN_TEAMS} teams and {POOL_MIN_PRICES} observations stand behind them, as medians with ranges and counts. {access.note}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        {(
          [
            ['attention', 'Needs attention', 'Queue: simulated lane weeks with a figure missing'],
            ['no-rate', 'No rate yet', 'Queue: simulated lane weeks with no rate index'],
            ['no-transit', 'No transit yet', 'Queue: simulated lane weeks with no transit index'],
            ['no-ontime', 'No on-time yet', 'Queue: simulated lane weeks with no on-time index'],
            ['complete', 'Every figure present', 'Queue: simulated lane weeks with every figure present'],
            ['all', 'All lane weeks', 'Queue: every simulated lane week'],
          ] as const
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted" data-testid="data-index-queue-count">
          {shown.length} of {indices.length} shown
        </span>
      </div>
      {!shown.length && <p className="mt-2 text-[12px] text-muted">{indices.length ? 'No lane weeks in this queue.' : 'No simulated lane weeks yet.'}</p>}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-[12px]" data-testid="data-indices-table">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 pr-2 font-medium">Week</th>
              <th className="py-1 pr-2 font-medium">Mode</th>
              <th className="py-1 pr-2 font-medium">Lane (regions)</th>
              <th className="py-1 pr-2 font-medium">Per</th>
              <th className="py-1 pr-2 text-right font-medium">Rate index (simulated)</th>
              <th className="py-1 pr-2 text-right font-medium">Transit index (simulated)</th>
              <th className="py-1 text-right font-medium">On-time index (simulated)</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr key={`${x.week}|${x.mode}|${x.from}|${x.to}|${x.unit}`} className="border-t border-line2 align-top">
                <td className="tnum py-1 pr-2">{x.week}</td>
                <td className="py-1 pr-2">{MODE_LABEL[x.mode] ?? x.mode}</td>
                <td className="py-1 pr-2">{x.from} → {x.to}</td>
                <td className="py-1 pr-2">{x.unit}</td>
                <td className="tnum py-1 pr-2 text-right">{figure(x.rateInr, rupees)}</td>
                <td className="tnum py-1 pr-2 text-right">{figure(x.transitDays, (v) => `${v} days`)}</td>
                <td className="tnum py-1 text-right">{figure(x.onTimePct, (v) => `${v}%`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="mt-2 text-[12.5px]">
        <summary className="cursor-pointer font-medium">Methodology ({DATA_INDEX_METHODOLOGY_VERSION}) and licence</summary>
        <ul className="mt-1 list-disc pl-5 text-muted">
          {DATA_INDEX_METHODOLOGY.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-1 text-muted">{DATA_INDEX_LICENCE}</p>
      </details>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn kind="line" onClick={async () => setMsg(await saveFile('simulated-lane-indices.csv', dataIndicesCsv(indices), 'text/csv;charset=utf-8'))}>
          Download simulated CSV
        </Btn>
        <Btn kind="line" onClick={async () => setMsg(await saveFile('simulated-lane-indices.json', dataIndicesJson(indices, contributor), 'application/json'))}>
          Download simulated JSON
        </Btn>
        {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
      </div>
    </div>
  );
}
