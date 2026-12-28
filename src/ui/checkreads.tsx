// What the audit's readers say about a file beside its rows (#1628), and the questions that follow. The names are agreed with the
// builder of the readers; until their work is in, a read simply has none of them and nothing here shows.
import type { ProspectRead, ProspectReport } from '@/kernel/prospect';
import type { RowError } from '@/kernel/sheets';
import { Btn } from './bits';

/** A register with one row for each bill and its charges in columns, as it was understood. */
export interface ReadAs {
  bills: number;
  chargesEach: number;
  charges: string[];
  tax: string[];
  leftOut: string[];
  /** the column taken as the bill's total. With no `charges`, it is all the file gives */
  total?: string;
}
/** A column that cannot be what it was chosen for: `field` is the audit's key for it, `column` the file's heading. */
export interface RefusedColumn {
  column: string;
  field: string;
  /** a whole sentence; the reader puts the same one among its errors */
  why: string;
}
/** In place of a figure, when the result cannot be right yet. */
export interface HeldResult {
  cause: string;
  fix?: string;
}
export type ListsAll = 'yes' | 'no' | 'unsure';

type Read = Pick<ProspectRead<unknown>, 'items'> | null | undefined;
export const readAsOf = (r: Read) => (r as { readAs?: ReadAs } | null | undefined)?.readAs;
export const refusedOf = (r: Read) => (r as { refused?: RefusedColumn } | null | undefined)?.refused;
export const asksListsAll = (r: Read) => !!(r as { askListsAll?: boolean } | null | undefined)?.askListsAll;
export const heldOf = (r: ProspectReport | null) => (r as (ProspectReport & { held?: HeldResult }) | null)?.held;

/** The rows with a problem, less the refusal, which has a place of its own. */
export function withoutRefusal(r: NonNullable<Read> & { errors: RowError[] }): RowError[] {
  const why = refusedOf(r)?.why;
  return why ? r.errors.filter((e) => e.msg !== why) : r.errors;
}
/** Bills sent twice, which a held result still lists, with no amount: its findings are empty. */
export function sentTwice(r: ProspectReport): { carrier: string; invoice: string; why: string }[] {
  return r.queries.filter((q) => (q.kind as string) === 'sent-twice').map((q) => ({ carrier: q.carrier, invoice: q.invoice, why: `${q.why.replace(/\.$/, '')}.` }));
}

const n = (x: number) => x.toLocaleString('en-IN');
export function ReadAsLine({ r }: { r: ReadAs }) {
  const one = !r.charges.length && !!r.total;
  const part = (label: string, xs: string[]) => xs.length > 0 && <li>{label}: {xs.join(', ')}</li>;
  return (
    <div className="text-body" data-testid="read-as">
      <p>
        Read as: {n(r.bills)} bill{r.bills === 1 ? '' : 's'}, {one ? 'one amount each' : `${n(r.chargesEach)} charge${r.chargesEach === 1 ? '' : 's'} each`}.
      </p>
      {one && <p className="mt-1">This file has one amount per bill, so only bills sent twice can be found. Add the charges to have prices checked.</p>}
      <ul className="mt-0.5 list-disc pl-5 text-small text-muted">
        {part('Charges', r.charges)}
        {part('Tax', r.tax)}
        {r.total && part('Bill total', [r.total])}
        {part('Left out', r.leftOut)}
      </ul>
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
