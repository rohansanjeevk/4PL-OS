// Master data → Customs tariff (#460): the Indian customs tariff at eight digits, imported by an admin from the schedule
// the team downloads (never fetched by the page), with its date and source; a lookup that says the level it used; and
// the exemption notifications the team adds, which apply to a shipment only when the shipment claims them.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { exemptionErrors, filterExemptions, filterSchedules, LEVEL_LABEL, lookupTariff, tariffBook, tariffCode, tariffDate, WORKED_EXAMPLE, type Exemption, type ExemptionQueue, type ScheduleQueue } from '@/kernel/tariff';
import { scheduleDate } from '@/kernel/sheetreads';
import { dutyOn } from '@/kernel/landed';
import { Btn, cx, Intro } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Loading, SheetImport } from './screens';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const head = 'border-b border-line px-3 py-1.5 text-left text-[11.5px] font-medium text-muted';
const cell = 'border-b border-line px-3 py-1.5';
const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;
const rupees = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export function useTariffBook() {
  const k = useKernel();
  return tariffBook(k.events, k.workspace === 'live');
}

export function TariffMasterView() {
  const k = useKernel();
  const book = useTariffBook();
  const t = book.current;
  const [importing, setImporting] = useState(false);
  const [scheduleQueue, setScheduleQueue] = useState<ScheduleQueue>('all');
  const shownSchedules = filterSchedules(book.schedules, scheduleQueue, t?.id ?? null);
  const [q, setQ] = useState('');
  const hit = useMemo(() => (t && q.replace(/\D/g, '').length >= 2 ? lookupTariff(t, q) : null), [t, q]);
  const w = WORKED_EXAMPLE;
  const check = dutyOn(w.assessableInr, w);
  return (
    <div data-testid="tariff-master">
      <div className="border-b border-line px-4 py-3 text-[12.5px]">
        <Intro className="max-w-[100ch] text-muted" more={<>Download the schedule as a spreadsheet and import it here; the OS never fetches it. A code is looked up at eight digits, then six, four and the chapter, and the level used is said.</>}>
          The customs tariff landed cost uses for imports into India. Rates change with every budget, so each schedule keeps its own date and source, and the date is shown wherever one of its rates is used.
        </Intro>
        {t ? (
          <p className={cx('mt-1', t.sample ? 'text-amber' : '')} role="note">
            In use: {t.sample ? 'a sample schedule, made-up rates for practice, ' : ''}dated {tariffDate(t.asOf)}, {t.source} · {t.lines.size.toLocaleString('en-IN')} lines
          </p>
        ) : (
          <p className="mt-1 text-amber" role="note">
            No tariff imported in this workspace. {k.workspace === 'live' ? 'Live shipments get no duty estimate until one is.' : 'The sandbox uses sample rates by chapter until one is.'}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn kind={importing ? 'solid' : 'line'} disabled={!k.can('TARIFF_IMPORTED')} title={k.can('TARIFF_IMPORTED') ? undefined : 'Needs an admin'} onClick={() => setImporting(!importing)}>
            {importing ? 'Close the import' : 'Import the tariff from Excel'}
          </Btn>
          <input className={field} placeholder="Look up a code, e.g. 8471.30.10" aria-label="Look up a tariff code" value={q} onChange={(e) => setQ(e.target.value)} />
          {t && q.replace(/\D/g, '').length >= 2 && (
            <span data-testid="tariff-hit">
              {hit
                ? `${tariffCode(hit.code)} at ${LEVEL_LABEL[hit.level]}: basic duty ${pct(hit.line.bcd)}, ${hit.line.sws ? `surcharge ${pct(hit.line.sws)} of it` : 'no surcharge'}, IGST ${pct(hit.line.igst)}${hit.description ? ` (${hit.description})` : ''}. ${hit.note ?? ''}`
                : 'Nothing in the schedule covers that code, not even its chapter.'}
            </span>
          )}
        </div>
      </div>
      {importing && (
        <div className="border-b border-line" role="region" aria-label="Import the tariff">
          <Loading>
            <SheetImport kinds={['tariff']} initial="tariff" />
          </Loading>
        </div>
      )}
      <section className="border-b border-line px-4 py-3 text-[12.5px]" aria-label="How duty is worked out">
        <h2 className="text-[13px] font-semibold">How duty is worked out</h2>
        <p className="max-w-[100ch] text-muted">
          Basic customs duty is the rate times the assessable value (goods + freight to the port + insurance). The social welfare surcharge is its share of the basic duty (10% unless the line says otherwise or it does not apply). IGST is its rate times the assessable value plus both. Worked example: on {rupees(w.assessableInr)} at basic duty {pct(w.bcd)}, surcharge {pct(w.sws)} and IGST {pct(w.igst)}, the basic duty is {rupees(check.bcdInr)}, the surcharge {rupees(check.swsInr)}, IGST {pct(w.igst)} of {rupees(w.assessableInr + check.bcdInr + check.swsInr)} = {rupees(check.igstInr)}, together {rupees(check.totalInr)}. Not included: specific duties, the agriculture cess, anti-dumping and safeguard duties, and trade-agreement rates.
        </p>
      </section>
      <Exemptions />
      {book.schedules.length > 0 && (
        <section className="px-4 py-3 text-[12.5px]" aria-label="Schedules imported">
          <h2 className="text-[13px] font-semibold">Schedules imported</h2>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: tariff schedules needing a look'],
                ['in-use', 'In use', 'Queue: the tariff schedule in use'],
                ['sample', 'Sample', 'Queue: sample tariff schedules'],
                ['parts-missing', 'Parts missing', 'Queue: tariff schedules with parts still missing'],
                ['older', 'Older', 'Queue: older tariff schedules'],
                ['all', 'All schedules', 'Queue: every tariff schedule imported'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={scheduleQueue === v} onClick={() => setScheduleQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', scheduleQueue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="schedule-queue-count">
              {shownSchedules.length} of {book.schedules.length} shown
            </span>
          </div>
          {!shownSchedules.length && <p className="mt-2 text-[12.5px] text-muted">No tariff schedules in this queue.</p>}
          {shownSchedules.length > 0 && (
          <div className="overflow-x-auto">
          <table className="mt-1 text-[12.5px]" aria-label="Tariff schedules imported">
            <thead>
              <tr>
                <th className={head}>Dated</th>
                <th className={head}>Source</th>
                <th className={head}>Lines</th>
                <th className={head}>State</th>
              </tr>
            </thead>
            <tbody>
              {shownSchedules.map((s) => (
                <tr key={s.id}>
                  <td className={cell}>{tariffDate(s.asOf)}</td>
                  <td className={cell}>{s.source}{s.sample ? ' (sample)' : ''}</td>
                  <td className={cn}>{s.lines.size.toLocaleString('en-IN')}</td>
                  <td className={cell}>{s === t ? 'in use' : s.partsIn < s.parts ? `${s.partsIn} of ${s.parts} parts in` : 'older'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          )}
        </section>
      )}
    </div>
  );
}
const cn = cx(cell, 'tnum text-right');

type Draft = { notification: string; slNo: string; codes: string; bcd: string; igst: string; sws: boolean; condition: string; from: string; to: string };
const EMPTY: Draft = { notification: '', slNo: '', codes: '', bcd: '', igst: '', sws: true, condition: '', from: '', to: '' };
function fromDraft(d: Draft): Exemption {
  const codes = d.codes.split(/[,;\s]+/).map((c) => c.replace(/\D/g, '')).filter(Boolean);
  const x: Exemption = { id: `${d.notification.trim()}#${d.slNo.trim() || codes.join('-')}`.replace(/[^A-Za-z0-9._:/#-]/g, '-').slice(0, 80), notification: d.notification.trim(), codes, bcd: d.bcd.trim() === '' ? NaN : Number(d.bcd) / 100 };
  if (d.slNo.trim()) x.slNo = d.slNo.trim();
  if (d.igst.trim() !== '') x.igst = Number(d.igst) / 100;
  if (!d.sws) x.swsApplies = false;
  if (d.condition.trim()) x.condition = d.condition.trim();
  const f = scheduleDate(d.from);
  const t = scheduleDate(d.to);
  if (f != null) x.from = f;
  if (t != null) x.to = t + 86_399_000;
  return x;
}

/** Exemption notifications the team adds; a shipment claims one on its Documents tab. */
function Exemptions() {
  const k = useKernel();
  const book = useTariffBook();
  const [d, setD] = useState<Draft>(EMPTY);
  const [msg, setMsg] = useState('');
  const can = k.canWrite && k.can('TARIFF_EXEMPTION_SET');
  const x = fromDraft(d);
  const errs = d.notification.trim() || d.codes.trim() ? exemptionErrors(x) : [];
  const write = async (e: Exemption, removed?: boolean) => {
    try {
      await k.record({ type: 'TARIFF_EXEMPTION_SET', exemption: e, ...(removed ? { removed: true } : {}) }, 'tariff', `ex:${e.id}:${Date.now()}`);
      setMsg(removed ? `Notification ${e.notification} removed.` : `Notification ${e.notification} saved. A shipment with a code it covers can now claim it.`);
      if (!removed) setD(EMPTY);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Nothing was written.');
    }
  };
  const list = [...book.exemptions.values()].sort((a, b) => a.notification.localeCompare(b.notification));
  const [queue, setQueue] = useState<ExemptionQueue>('all');
  const queueOptions: readonly QueueOption<ExemptionQueue>[] = (
    [
      ['now', 'Holding now', 'Queue: exemption notifications holding now'],
      ['not-yet', 'Not yet holding', 'Queue: exemption notifications not yet holding'],
      ['ended', 'Ended', 'Queue: ended exemption notifications'],
      ['undated', 'No dates given', 'Queue: exemption notifications with no dates given'],
      ['all', 'All notifications', 'Queue: every exemption notification'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterExemptions(list, v, k.now).length]);
  const shown = queueShown(list, filterExemptions(list, queue, k.now), queueOptions.map((o) => o[3]));
  return (
    <section className="border-b border-line px-4 py-3 text-[12.5px]" aria-label="Exemptions">
      <h2 className="text-[13px] font-semibold">Exemption notifications</h2>
      <p className="max-w-[100ch] text-muted">Rows the team adds from the notifications it relies on. One applies to a shipment only when the shipment claims it, on its Documents tab, and the landed cost then shows the rate with and without it. Only an admin adds or removes these.</p>
      <form
        className="mt-2 flex flex-wrap items-end gap-2 text-[12px]"
        aria-label="Exemption"
        onSubmit={(e) => {
          e.preventDefault();
          if (!errs.length && d.notification.trim()) void write(x);
        }}
      >
        {(
          [
            ['notification', 'Notification', 'w-36', 'e.g. 50/2017-Customs'],
            ['slNo', 'Entry', 'w-16', ''],
            ['codes', 'Codes it covers', 'w-44', 'e.g. 84713010, 8471'],
            ['bcd', 'Basic duty %', 'w-20', ''],
            ['igst', 'IGST % (if set)', 'w-20', ''],
            ['condition', 'Condition', 'w-56', ''],
          ] as const
        ).map(([key, label, wd, ph]) => (
          <label key={key} className="flex flex-col">
            {label}
            <input className={cx(field, wd)} aria-label={label} placeholder={ph} value={d[key]} onChange={(e) => setD({ ...d, [key]: e.target.value })} />
          </label>
        ))}
        <label className="flex flex-col">
          From
          <input type="date" className={field} aria-label="Valid from" value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} />
        </label>
        <label className="flex flex-col">
          To
          <input type="date" className={field} aria-label="Valid to" value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} />
        </label>
        <label className="flex items-center gap-1 pb-1.5">
          <input type="checkbox" checked={d.sws} onChange={(e) => setD({ ...d, sws: e.target.checked })} aria-label="Surcharge still applies" />
          Surcharge still applies
        </label>
        <Btn kind="solid" type="submit" disabled={!can || !d.notification.trim() || errs.length > 0}>
          Add notification
        </Btn>
      </form>
      {errs.length > 0 && <p className="mt-1 text-red">{errs.join('; ')}</p>}
      {msg && (
        <p className="mt-1 text-ok" role="status">
          {msg}
        </p>
      )}
      {list.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Filter exemption notifications by queue" countTestId="exemption-queue-count" />
      )}
      {list.length > 0 && !shown.length && <p className="mt-2 text-[12.5px] text-muted">No exemption notifications in this queue.</p>}
      {shown.length > 0 && (
        <div className="overflow-x-auto">
        <table className="mt-2 text-[12.5px]" aria-label="Exemption notifications">
          <thead>
            <tr>
              <th className={head}>Notification</th>
              <th className={head}>Codes</th>
              <th className={head}>Sets</th>
              <th className={head}>Holds</th>
              <th className={head}>Condition</th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <tr key={e.id}>
                <td className={cell}>{e.notification}{e.slNo ? `, entry ${e.slNo}` : ''}</td>
                <td className={cx(cell, 'mono')}>{e.codes.map(tariffCode).join(', ')}</td>
                <td className={cell}>basic duty {pct(e.bcd)}{e.igst != null ? `, IGST ${pct(e.igst)}` : ''}{e.swsApplies === false ? ', no surcharge' : ''}</td>
                <td className={cell}>{e.from || e.to ? `${e.from ? tariffDate(e.from) : 'any time'} to ${e.to ? tariffDate(e.to) : 'no end'}` : 'no dates given'}</td>
                <td className={cell}>{e.condition ?? ''}</td>
                <td className={cell}>
                  <Btn kind="line" disabled={!can} onClick={() => void write(e, true)}>
                    Remove
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}

export default TariffMasterView;
