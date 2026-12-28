// What the audit's readers say about a file beside its rows (#1628), and the questions that follow.
import type { ProspectPack, ProspectRead, ProspectReport } from '@/kernel/prospect';
import type { RowError } from '@/kernel/sheets';
import { Btn } from './bits';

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
  const seen = new Map(r.queries.filter((q) => q.kind === 'sent-twice').map((q) => [`${q.carrier}|${q.invoice}`, { carrier: q.carrier, invoice: q.invoice, why: `${q.why.replace(/\.$/, '')}.` }] as const));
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
