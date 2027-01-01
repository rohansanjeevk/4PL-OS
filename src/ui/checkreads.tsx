// What the audit's readers say about a file beside its rows (#1628), and the questions that follow.
import { useMemo, type ReactNode } from 'react';
import { PROSPECT_FIELDS, prospectColumns, prospectMissing, type ProspectFile, type ProspectPack, type ProspectRead, type ProspectReport } from '@/kernel/prospect';
import type { Field, RowError, SheetMapping } from '@/kernel/sheets';
import { Btn, cx } from './bits';
import type { GaveWay } from './columnchoice';
import { labelOf } from './freightwords';

type ReadAs = NonNullable<ProspectRead<unknown>['readAs']>;
type HeldResult = NonNullable<ProspectReport['held']>;
export type ListsAll = NonNullable<ProspectPack['listsAll']>;

/** The file gives one amount for a whole bill, so no charge in it can be compared with a rate. */
export const oneAmount = (r: Pick<ProspectRead<unknown>, 'readAs'> | null) => !!r?.readAs && !r.readAs.charges.length && !!r.readAs.total;
/** The rows with a problem, less the refusal, which has a place of its own. */
export function withoutRefusal(r: Pick<ProspectRead<unknown>, 'errors' | 'refused'>): RowError[] {
  const why = r.refused?.why;
  return why ? r.errors.filter((e) => e.msg !== why) : r.errors;
}
/** Bills sent twice, which a held result still lists, with no amount: its findings are empty. */
export function sentTwice(r: ProspectReport): { carrier: string; invoice: string; why: string }[] {
  const seen = new Map(r.queries.filter((q) => q.kind === 'sent-twice').map((q) => [`${q.carrier}|${q.invoice}`, { carrier: q.carrier, invoice: q.invoice, why: `${q.why.replace(/, [^\s\d(),]{1,4}\s?[\d,.]*\d(?=\))/, '').replace(/\.$/, '')}.` }] as const));
  return [...seen.values()];
}

const n = (x: number) => x.toLocaleString('en-IN');
export function ReadAsLine({ r }: { r: ReadAs }) {
  const one = oneAmount({ readAs: r });
  // the reader gives the most charges on any one bill
  const each = one ? 'one amount each' : !r.charges.length ? 'one row for each charge' : r.chargesEach === 1 ? '1 charge each' : `up to ${n(r.chargesEach)} charges each`;
  const part = (label: string, xs: string[]) => xs.length > 0 && <li>{label}: {xs.join(', ')}</li>;
  return (
    <div className="text-body" data-testid="read-as">
      <p>
        Read as: {n(r.bills)} bill{r.bills === 1 ? '' : 's'}, {each}.
      </p>
      {r.entryNumber && <p className="mt-1" data-testid="entry-number">“{r.billNumber}” looks like your own entry number, a new one each time, so a bill sent twice can’t show by it. If the file has the carrier’s own bill number, choose that column.</p>}
      {one && !r.entryNumber && <p className="mt-1">This file has one amount per bill, so bills sent twice can be found, and sums where the file shows them. Add the charges to have prices checked.</p>}
      <ul className="mt-0.5 list-disc pl-5 text-small text-muted">
        {part('Charges', r.charges)}
        {part('Tax', r.tax)}
        {r.total && part('Bill total', [r.total])}
        {part('Left out', r.leftOut)}
        {r.notes?.map((x) => <li key={x}>{x}</li>)}
      </ul>
    </div>
  );
}

/** One column to choose, with the file's own headings to choose from. */
export function ColumnSelect({ field: fl, headers, map, wrong, onMap }: { field: Field; headers: string[]; map: SheetMapping; wrong?: boolean; onMap: (m: SheetMapping) => void }) {
  return (
    <label className="text-[11.5px]">
      <span className={cx(wrong && 'text-red')}>
        {labelOf(fl.label)}
        {fl.required ? '' : ' (optional)'}
      </span>
      <select className="h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={map[fl.key] ?? ''} onChange={(e) => onMap({ ...map, [fl.key]: e.target.value })} aria-label={`Column for ${labelOf(fl.label)}`} aria-invalid={wrong || undefined}>
        <option value="">Not in the file</option>
        {headers.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
    </label>
  );
}
/** What the page had taken a column for, before the visitor chose it for something else. */
export function GaveWayNote({ f, gave }: { f: ProspectFile; gave?: GaveWay[] }) {
  const label = (key: string) => labelOf(PROSPECT_FIELDS[f].fields.find((x) => x.key === key)?.label ?? key).toLowerCase();
  return gave?.length ? (
    <ul className="space-y-1 text-body" data-testid={`gave-${f}`}>
      {gave.map((g) => (
        <li key={g.key}>
          We had taken “{g.column}” as the {label(g.key)}. You chose it for the {label(g.to)}, so that is what it is now, and no column is set for the {label(g.key)}.
        </li>
      ))}
    </ul>
  ) : null;
}
const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0]);
/** What was looked for in the headings and not found, and only the choices that are needed; the rest wait under "More columns". */
export function ColumnsNeeded({ f, name, rows, map, keys, gave, not, onBills, refused, another, onMap }: { gave?: GaveWay[]; /** it is something else than a list of bills */ not?: ProspectRead<unknown>['notBills']; /** the visitor says it is one all the same */ onBills: () => void; /** the button for another file, where not one heading was known */ another?: ReactNode; f: ProspectFile; name: string; rows: string[][]; map: SheetMapping; keys: string[]; refused?: ProspectRead<unknown>['refused']; onMap: (m: SheetMapping) => void }) {
  const fields = PROSPECT_FIELDS[f].fields;
  const headers = useMemo(() => prospectColumns(rows, f).headers, [rows, f]);
  const label = (x: Field) => labelOf(x.label).toLowerCase();
  const lacks = prospectMissing(rows, f, map);
  const missing = fields.filter((x) => lacks.includes(x.label));
  const select = (x: Field) => <ColumnSelect key={x.key} field={x} headers={headers} map={map} wrong={missing.includes(x) || refused?.field === x.key || (!!refused && map[x.key] === refused.column)} onMap={onMap} />;
  const wrong = refused && fields.find((x) => x.key === refused.field);
  // one column chosen for two things: either may be the one to change, so both are shown and the reason already says what to do
  const both = !!refused && fields.filter((x) => map[x.key] === refused.column).length > 1;
  return (
    <div className="space-y-3" data-testid={`columns-${f}`}>
      {another && (
        <>
          <p className="text-body font-medium">{not ? `This looks like ${not.looksLike}.` : `This does not look like a list of ${f}.`}</p>
          {not && <p className="max-w-[70ch] text-body">{not.why} {not.bring}</p>}
          {another}
        </>
      )}
      <GaveWayNote f={f} gave={gave} />
      {refused ? (
        <p className="text-body text-red" role="alert" data-testid={`refused-${f}`}>
          {refused.why.replace(/\bEquipment\b/, labelOf('Equipment'))}
          {!both && ` Choose another column for ${labelOf(wrong?.label ?? refused.field)}, below.`}
        </p>
      ) : not ? null : missing.length > 0 ? (
        <p className="max-w-[70ch] text-body" role="status">
          We looked for {listed(missing.map(label))} in the headings of {name} and did not find {missing.length === 1 ? 'it' : 'them'}. Choose the column that holds {missing.length === 1 ? 'it' : 'each'}{another ? ' if this is the right file' : ', or choose another file'}.
        </p>
      ) : (
        <p className="max-w-[70ch] text-body" role="status">No row of {name} could be read with these columns. Check each one, or choose another file.</p>
      )}
      {not ? (
        <Btn kind="line" className="!min-h-11" onClick={onBills}>
          It is a list of bills
        </Btn>
      ) : (
        <>
          <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">{fields.filter((x) => keys.includes(x.key)).map(select)}</div>
          <details>
            <summary className="cursor-pointer text-[12px] text-muted">More columns</summary>
            <div className="mt-2 grid gap-x-3 gap-y-2 sm:grid-cols-2">{fields.filter((x) => !keys.includes(x.key)).map(select)}</div>
          </details>
        </>
      )}
    </div>
  );
}

const ANSWERS: [ListsAll, string][] = [['yes', 'Yes'], ['no', 'No, there may be others'], ['unsure', 'Not sure']];
/** Asked when the rates hold freight only. Buttons, not radio buttons: with those the arrow keys would answer on the way past. */
export function ListsAllQuestion({ value, onAnswer }: { value?: ListsAll; onAnswer: (a: ListsAll) => void }) {
  return (
    <div role="group" aria-labelledby="lists-all" className="rounded-card border border-line bg-raise px-4 py-3" data-testid="lists-all">
      <p id="lists-all" className="text-body font-medium">Does this file list every charge you agreed?</p>
      <p className="mt-0.5 max-w-[70ch] text-small text-muted">It has freight only. If other charges were agreed elsewhere, an extra on an invoice may be right, so it is listed as not checked.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {ANSWERS.map(([v, label]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onAnswer(v)} className={`min-h-11 rounded-control border px-4 text-body font-medium ${value === v ? 'border-ink bg-ink text-bg' : 'border-line bg-panel hover:bg-hover'}`}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** No figure is shown, and nothing to print or save: a wrong one would be sent to a carrier. */
export function Held({ h, twice = [], onBack }: { h: HeldResult; twice?: { carrier: string; invoice: string; why: string }[]; onBack?: () => void }) {
  return (
    <section className="bg-bg p-5" aria-label="Not ready yet">
      <div className="mx-auto max-w-[1000px] rounded-card border border-line bg-amberbg p-5 text-body" role="status" data-testid="check-held">
        <h2 className="text-section font-semibold">This doesn’t look right yet</h2>
        <p className="mt-1">{h.cause}</p>
        <p className="mt-2">{h.fix ?? 'Open “Columns” under your file and check that each one is right, then run it again.'}</p>
        <p className="mt-2 text-small text-muted">No amount is shown, because it would not be one you could ask a carrier about.</p>
        {onBack && (
          <Btn kind="line" className="mt-3 !min-h-11" onClick={onBack}>
            Go back to my files
          </Btn>
        )}
        {twice.length > 0 && (
          <>
            <h3 className="mt-4 font-semibold">Bills that look sent twice</h3>
            <ul className="mt-1 list-disc pl-5" aria-label="Bills that look sent twice">
              {twice.slice(0, 30).map((t) => (
                <li key={`${t.carrier}|${t.invoice}`}>
                  {t.carrier}, {t.invoice}. {t.why}
                </li>
              ))}
              {twice.length > 30 && <li>and {n(twice.length - 30)} more</li>}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
