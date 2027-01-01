// The rates read from a prospect's PDF agreements, for a person to check before the free audit uses them (#1402). Each
// row is shown with the words it was read from. What the document does not say is asked for, not filled in, and a clause
// that names a charge and did not become a row needs an answer. Until "Confirm" is pressed nothing here is in the audit.
import { useMemo, useRef, useState } from 'react';
import { labelOf } from './freightwords';
import { blankRate, canConfirmRates, checkRates, countsNow, RATE_HEAD, RATE_LABEL, rateReady, type ClauseAnswer, type PdfAgreement, type PdfClause, type PdfRate, type RateCheck, type RateKey } from '@/kernel/prospectratespdf';
import { Btn, cx } from './bits';
import { OpenPdf, ReviewBar, SHORT } from './ProspectPdf';

const field = 'h-7 w-full rounded-control border border-line bg-raise px-1.5 text-[16px] text-ink placeholder:text-faint placeholder:italic sm:text-small';
const COLS: { key: RateKey; w: string; right?: boolean }[] = [
  { key: 'charge', w: 'sm:min-w-[150px]' },
  { key: 'rate', w: 'sm:w-[84px]', right: true },
  { key: 'currency', w: 'sm:w-[70px]' },
  { key: 'per', w: 'sm:w-[92px]' },
  { key: 'equipment', w: 'sm:w-[100px]' },
  { key: 'origin', w: 'sm:w-[120px]' },
  { key: 'destination', w: 'sm:w-[120px]' },
  { key: 'validFrom', w: 'sm:w-[108px]' },
  { key: 'validTo', w: 'sm:w-[108px]' },
  { key: 'free', w: 'sm:w-[64px]', right: true },
  { key: 'min', w: 'sm:w-[92px]', right: true },
];
const HEAD_LABEL: Partial<Record<RateKey, string>> = { min: 'Minimum, where a row does not say', per: 'Charged for each, where a row does not say', currency: 'Currency, where a row does not say' };
const ANSWERS: [ClauseAnswer, string][] = [
  ['included', 'Included in the rate: billed on its own, it is a finding'],
  ['open', 'Charged on top, no amount given: list it as not checked'],
  ['row', 'It has an amount: add a row for it'],
  ['none', 'Not a charge to check'],
];
const n = (v: number) => v.toLocaleString('en-IN');
type Change = (change: (files: PdfAgreement[]) => PdfAgreement[]) => void;

export function RatesReview({ files, blobs, replaces, onChange, onConfirm, onCancel }: { files: PdfAgreement[]; blobs: Record<string, Blob>; replaces?: string; onChange: Change; onConfirm: () => void; onCancel: () => void }) {
  const checks = useMemo(() => checkRates(files), [files]);
  const rows = files.reduce((a, f) => a + f.rows.filter((r) => r.use).length, 0);
  const left = files.filter((f) => !rateReady(checks[f.id])).length;
  // a long list opens on what is in doubt; what has been shown stays, or it would go from under the person putting it right
  const [every, setEvery] = useState(false);
  const total = files.reduce((a, f) => a + f.rows.length, 0);
  const doubt = useRef(new Set<string>());
  for (const f of files) {
    const c = checks[f.id];
    for (const r of f.rows) if (c.rows[r.id]?.length || r.unsure || r.needLane) doubt.current.add(`${f.id}|${r.id}`);
    for (const x of f.clauses) if (!x.answer) doubt.current.add(`${f.id}|${x.id}`);
  }
  const doubtful = files.reduce((a, f) => a + f.rows.filter((r) => doubt.current.has(`${f.id}|${r.id}`)).length, 0);
  return (
    <section className="space-y-3 border-b border-line bg-bg p-5" aria-label="Check the PDF rates">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-section font-semibold">Check the rates read from the PDFs</h2>
        <p className="max-w-[90ch] text-small text-muted">Compare each row with its agreement, correct what is wrong and untick what is not a rate. Rules read the files in this browser; no AI is used and nothing is sent. The audit uses only the rows you confirm.</p>
      </div>
      {total > SHORT && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body" data-testid="rates-doubt">
          <span>{every ? `All ${n(total)} rows are shown.` : doubtful ? `${n(doubtful)} of ${n(total)} rows ${doubtful === 1 ? 'needs' : 'need'} a look, and only ${doubtful === 1 ? 'that one is' : 'those are'} shown.` : `None of the ${n(total)} rows was in doubt.`}</span>
          <button type="button" className="min-h-7 text-ai underline" onClick={() => setEvery(!every)}>
            {every ? 'Show only what needs a look' : `Show every row (${n(total)})`}
          </button>
        </p>
      )}
      {files.map((f) => (
        <Agreement key={f.id} f={f} check={checks[f.id]} blob={blobs[f.id]} doubt={total > SHORT && !every ? doubt.current : undefined} onChange={onChange} />
      ))}
      <ReviewBar>
        <Btn kind="solid" disabled={!canConfirmRates(files, checks)} onClick={onConfirm}>
          Confirm {n(rows)} rate{rows === 1 ? '' : 's'}
        </Btn>
        <Btn kind="line" onClick={onCancel}>
          {rows ? 'Cancel' : 'Close'}
        </Btn>
        <span className="text-small text-muted" role="status">
          {!rows ? 'No row is ticked.' : left ? `${left} agreement${left === 1 ? ' needs' : 's need'} something from you first.` : replaces ? `These rates replace ${replaces}.` : ''}
        </span>
      </ReviewBar>
    </section>
  );
}

function Agreement({ f, check, blob, doubt, onChange }: { doubt?: ReadonlySet<string>; f: PdfAgreement; check: RateCheck; blob?: Blob; onChange: Change }) {
  const [open, setOpen] = useState(true);
  const put = (next: (a: PdfAgreement) => PdfAgreement) => onChange((all) => all.map((x) => (x.id === f.id ? next(x) : x)));
  const ready = rateReady(check);
  // the rows of a scan are counted by eye, so all of them are shown
  const shown = <T extends { id: string }>(xs: T[]) => (doubt && !check.count ? xs.filter((x) => doubt.has(`${f.id}|${x.id}`)) : xs);
  const undated = f.noDates || check.head.some((t) => /tick that it gives none/.test(t));
  // a charge with no lane of its own is for every lane its agreement prices
  const lanes = f.rows.some((r) => !r.cells.charge && (r.cells.origin || r.cells.destination));
  const answer = (c: PdfClause, a?: ClauseAnswer) =>
    put((x) => ({
      ...x,
      clauses: x.clauses.map((y) => (y.id === c.id ? { ...y, answer: a } : y)),
      rows: a === 'row' && c.answer !== 'row' ? [...x.rows, blankRate(x, c)] : x.rows,
    }));
  return (
    <div className="rounded-card border border-line bg-panel" data-testid="pdf-agreement">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <h3 className="min-w-0 break-words text-body font-semibold">{f.name}</h3>
        {!f.refused && (
          <button className="text-small text-muted underline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Show'} {n(check.used)} row{check.used === 1 ? '' : 's'}
          </button>
        )}
        {!f.refused && check.used > 0 && <span className={cx('text-small', ready ? 'text-ok' : 'text-amber')}>{ready ? 'Nothing is missing' : 'Needs something from you'}</span>}
        {blob && <OpenPdf blob={blob} name={f.name} />}
        <button className="ml-auto text-small text-muted underline" onClick={() => onChange((all) => all.filter((x) => x.id !== f.id))} aria-label={`Leave out ${f.name}`}>
          Leave out
        </button>
      </div>
      {f.refused && <p className="border-t border-line px-4 py-2 text-small text-red">Not read. {f.refused}</p>}
      {!f.refused && open && (
        <div className="space-y-4 border-t border-line px-4 py-3">
          <div className="space-y-2">
            <div className="grid grid-cols-2 items-end gap-x-3 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-5">
              {RATE_HEAD.map((k) => (
                <label key={k} className="text-label text-muted">
                  {HEAD_LABEL[k] ?? labelOf(RATE_LABEL[k])}
                  <input className={field} value={f.head[k] ?? ''} placeholder={k === 'reverseCharge' ? 'yes or no' : ''} onChange={(e) => put((x) => ({ ...x, head: { ...x.head, [k]: e.target.value || undefined } }))} />
                </label>
              ))}
            </div>
            {check.count && <Count f={f} check={check} onChange={put} />}
            {undated && (
              <label className="flex items-center gap-1.5 text-small">
                <input type="checkbox" checked={!!f.noDates} onChange={(e) => put((x) => ({ ...x, noDates: e.target.checked || undefined }))} className="h-4 w-4 shrink-0 accent-[var(--ink)]" />
                The agreement gives no such date: use its rates for every date on that side
              </label>
            )}
            <fieldset className="space-y-1 text-small">
              <legend className="font-medium">A charge this agreement does not list</legend>
              {(
                [
                  ['none', 'is not allowed: report it as a finding'],
                  ['open', 'may be allowed, the agreement does not say: list it as not checked'],
                ] as const
              ).map(([v, t]) => (
                <label key={v} className="flex items-start gap-1.5">
                  <input type="radio" name={`others-${f.id}`} checked={f.others === v} onChange={() => put((x) => ({ ...x, others: v }))} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]" />
                  {t}
                </label>
              ))}
            </fieldset>
            <Said lines={check.head} tone="text-red" />
            <Said lines={f.notes} tone="text-amber" />
            <Said lines={f.hints} tone="text-muted" />
          </div>
          {shown(f.clauses).length > 0 && (
            <div>
              <h4 className="text-small font-semibold">
                What the text says that is not a row{check.open ? <span className="font-normal text-red">: {check.open} to answer</span> : null}
              </h4>
              <ul className="divide-y divide-line2">
                {shown(f.clauses).map((c) => [c, f.clauses.indexOf(c)] as const).map(([c, i]) => (
                  <li key={c.id} className="grid gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
                    <div className="min-w-0 text-small">
                      <p>
                        {c.charge && <span className="font-medium">{c.charge}. </span>}
                        <span className={c.answer ? 'text-muted' : 'text-red'}>{c.why}</span>
                      </p>
                      <p className="break-words text-label text-faint">
                        Page {c.page}: {c.text}
                      </p>
                    </div>
                    <select className={cx(field, 'self-start')} disabled={c.locked} value={c.answer ?? ''} onChange={(e) => answer(c, (e.target.value || undefined) as ClauseAnswer | undefined)} aria-label={`What clause ${i + 1} means${c.charge ? `: ${c.charge}` : ''}`}>
                      <option value="">Choose what it means</option>
                      {ANSWERS.map(([v, t]) => (
                        <option key={v} value={v}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="scroll-x">
            <table className="w-full border-collapse text-small max-sm:block sm:min-w-[1160px]" aria-label={`Rates in ${f.name}`}>
              <thead className="max-sm:hidden">
                <tr className="text-left text-muted">
                  <th className="w-10 border-b border-line py-1 pr-2 font-medium">Use</th>
                  {COLS.map((c) => (
                    <th key={c.key} className={cx('border-b border-line py-1 pr-2 font-medium', c.right && 'text-right')}>
                      {labelOf(RATE_LABEL[c.key])}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="max-sm:block">
                {shown(f.rows).map((r) => [r, f.rows.indexOf(r)] as const).map(([r, i]) => (
                  <Row key={r.id} f={f} r={r} at={i + 1} lanes={lanes} problems={check.rows[r.id]} onRow={(next) => put((x) => ({ ...x, rows: x.rows.map((y) => (y.id === r.id ? next : y)) }))} />
                ))}
              </tbody>
            </table>
          </div>
          <button className="text-small text-muted underline" onClick={() => put((x) => ({ ...x, rows: [...x.rows, blankRate(x)] }))}>
            Add a rate or charge that was missed
          </button>
        </div>
      )}
    </div>
  );
}

/** Whole rows of a scan can go missing without a trace, so the rows are counted by eye before they are used. */
function Count({ f, check, onChange }: { f: PdfAgreement; check: RateCheck; onChange: (next: (a: PdfAgreement) => PdfAgreement) => void }) {
  return (
    <div className="space-y-1.5 rounded-card border border-line bg-raise px-3 py-2 text-small" role="group" aria-label={`Count the rates in ${f.name}`}>
      <label className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">How many rates do the pages show?</span>
        <input className={cx(field, 'max-w-[72px] tnum')} inputMode="numeric" value={f.counted ?? ''} onChange={(e) => onChange((x) => ({ ...x, counted: e.target.value || undefined }))} />
        <span className="text-muted">Count every price: a line with three container sizes is three. {n(check.used)} {check.used === 1 ? 'is' : 'are'} ticked below.</span>
      </label>
      {check.count === 'asked' && <p className="text-red">This file is a scan, where whole rows can go missing. Enter the number you count.</p>}
      {check.count === 'differs' && <p className="text-red">You counted {n(Number(f.counted))} and {n(check.used)} {check.used === 1 ? 'is' : 'are'} ticked. Add what was missed, untick what is not a rate, or say the difference is meant.</p>}
      {(check.count === 'differs' || (check.count === 'settled' && f.differs === countsNow(f))) && (
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={f.differs === countsNow(f)} onChange={(e) => onChange((x) => ({ ...x, differs: e.target.checked ? countsNow(x) : undefined }))} className="h-4 w-4 shrink-0 accent-[var(--ink)]" />
          The numbers are meant to differ
        </label>
      )}
    </div>
  );
}

function Said({ lines, tone }: { lines: string[]; tone: string }) {
  return lines.map((t) => (
    <p key={t} className={cx('max-w-[100ch] text-small', tone)}>
      {t}
    </p>
  ));
}

function Row({ f, r, at, lanes, problems, onRow }: { f: PdfAgreement; r: PdfRate; at: number; lanes: boolean; problems?: string[]; onRow: (r: PdfRate) => void }) {
  const cell = (k: RateKey, v: string) => {
    const cells = { ...r.cells, [k]: v };
    // an emptied cell goes back to what the agreement says once
    if (!v) delete cells[k];
    onRow({ ...r, cells });
  };
  // what a blank cell stands for, shown faintly
  const blank = (k: RateKey) => {
    if (f.head[k]) return f.head[k];
    if (k === 'charge') return 'freight';
    if (!r.cells.charge || r.needLane) return '';
    if (k === 'origin' || k === 'destination') return lanes ? 'every lane' : '';
    if (k === 'validFrom' || k === 'validTo') return 'every period';
    return '';
  };
  return (
    <>
      <tr className={cx('align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-2 max-sm:pt-2', !r.use && 'opacity-50')}>
        <td className="pr-2 pt-1.5 max-sm:col-span-2">
          <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" checked={r.use} onChange={(e) => onRow({ ...r, use: e.target.checked })} aria-label={`Use rate ${at}`} className="h-4 w-4 accent-[var(--ink)]" />
            <span className="sm:hidden">Use this rate</span>
          </label>
        </td>
        {COLS.map((c) => (
          <td key={c.key} className={cx('pr-2 pt-1', c.w)}>
            <span className="text-label text-muted sm:hidden">{labelOf(RATE_LABEL[c.key])}</span>
            <input className={cx(field, c.right && 'tnum sm:text-right')} disabled={!r.use} value={r.cells[c.key] ?? ''} placeholder={blank(c.key)} onChange={(e) => cell(c.key, e.target.value)} aria-label={`${labelOf(RATE_LABEL[c.key])}, rate ${at}`} />
          </td>
        ))}
      </tr>
      <tr className="border-b border-line2 max-sm:block">
        <td className="max-sm:hidden" />
        <td colSpan={COLS.length} className="pb-1.5 pt-0.5 text-label text-faint max-sm:block">
          <span className="break-words">
            Page {r.page}: {r.text}
          </span>
          {r.use && r.unsure && <span className="ml-2 text-amber">{r.unsure}</span>}
          {r.use && r.needLane && r.cells.charge && !(r.cells.origin && r.cells.destination) && (
            <button className="ml-2 text-ink underline" onClick={() => onRow({ ...r, needLane: undefined, unsure: undefined, cells: { ...r.cells, origin: undefined, destination: undefined } })}>
              It is for every lane
            </button>
          )}
          {r.use &&
            problems?.map((p) => (
              <span key={p} className="ml-2 text-red">
                {p}
              </span>
            ))}
        </td>
      </tr>
    </>
  );
}
