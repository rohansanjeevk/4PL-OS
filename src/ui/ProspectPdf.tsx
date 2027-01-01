// The rows read from a prospect's PDF invoices, for a person to check before the free audit uses them (#1349). Each row
// is shown with the words it was read from; what the reader did not find is asked for, not filled in. Until "Confirm"
// is pressed nothing here is part of the audit.
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { labelOf } from './freightwords';
import { blankLine, canConfirm, cellOf, checkPdf, HEAD_KEYS, needsLook, PDF_LABEL, totalUsed, type Cells, type PdfFile, type PdfInvoice, type PdfKey, type PdfLine } from '@/kernel/prospectpdf';
import { Btn, cx } from './bits';

const field = 'h-7 w-full rounded-control border border-line bg-raise px-1.5 text-[16px] sm:text-small';
const COLS: { key: PdfKey; w: string; right?: boolean }[] = [
  { key: 'charge', w: 'min-w-[170px]' },
  { key: 'amount', w: 'w-[110px]', right: true },
  { key: 'ref', w: 'w-[130px]' },
  { key: 'origin', w: 'w-[120px]' },
  { key: 'destination', w: 'w-[120px]' },
  { key: 'equipment', w: 'w-[90px]' },
  { key: 'qty', w: 'w-[64px]', right: true },
  { key: 'weight', w: 'w-[84px]', right: true },
  { key: 'serviceDate', w: 'w-[110px]' },
];
/** Shown only when the PDF gave them, so the table stays readable. */
const RARE: { key: PdfKey; w: string; right?: boolean }[] = [
  { key: 'unitRate', w: 'w-[84px]', right: true },
  { key: 'currency', w: 'w-[72px]' },
];
const num = (v: number) => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function PdfReview({ files, blobs, replaces, onChange, onConfirm, onCancel }: { files: PdfFile[]; blobs: Record<string, Blob>; replaces?: string; onChange: (change: (files: PdfFile[]) => PdfFile[]) => void; onConfirm: () => void; onCancel: () => void }) {
  const invoices = useMemo(() => files.flatMap((f) => f.invoices), [files]);
  const rows = invoices.reduce((a, i) => a + i.lines.filter((l) => l.use).length, 0);
  const ready = useMemo(() => canConfirm(invoices), [invoices]);
  // a long list opens on what is in doubt. A row once shown stays, or it would go from under the person putting it right
  const [every, setEvery] = useState(false);
  const total = invoices.reduce((a, i) => a + i.lines.length, 0);
  const brief = total > SHORT && !every;
  const doubt = useRef(new Set<string>());
  for (const i of invoices) for (const id of inDoubt(i)) doubt.current.add(id);
  const doubtful = invoices.filter((i) => doubt.current.has(i.id) || i.lines.some((l) => doubt.current.has(l.id))).length;
  const left = useMemo(() => invoices.filter((i) => !canConfirm([i]) && i.lines.some((l) => l.use)).length, [invoices]);
  return (
    <section className="space-y-3 border-b border-line bg-bg p-5" aria-label="Check the PDF invoices">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-section font-semibold">Check the rows read from the PDFs</h2>
        <p className="max-w-[90ch] text-small text-muted">Compare each row with its invoice, correct what is wrong and untick what is not a charge. Rules read the files in this browser; no AI is used and nothing is sent. The audit uses only the rows you confirm.</p>
      </div>
      {total > SHORT && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body" data-testid="pdf-doubt">
          <span>
            {every ? `All ${total.toLocaleString('en-IN')} rows are shown.` : doubtful ? `${doubtful} of ${invoices.length} invoices ${doubtful === 1 ? 'needs' : 'need'} a look. In the rest nothing was in doubt, and the rows add up to the invoice total.` : `Nothing was in doubt: in every one of the ${invoices.length} invoices the rows add up to its total.`}
          </span>
          <button type="button" className="min-h-7 text-ai underline" onClick={() => setEvery(!every)}>
            {every ? 'Show only what needs a look' : `Show every row (${total.toLocaleString('en-IN')})`}
          </button>
        </p>
      )}
      {files.map((f) => (
        <FileCard key={f.id} f={f} blob={blobs[f.id]} few={files.length <= 5} every={every} doubt={brief ? doubt.current : undefined} onChange={onChange} />
      ))}
      <ReviewBar>
        <Btn kind="solid" disabled={!ready} onClick={onConfirm}>
          Confirm {rows.toLocaleString('en-IN')} row{rows === 1 ? '' : 's'}
        </Btn>
        <Btn kind="line" onClick={onCancel}>
          {rows ? 'Cancel' : 'Close'}
        </Btn>
        <span className="text-small text-muted" role="status">
          {!rows ? 'No row is ticked.' : left ? `${left} invoice${left === 1 ? ' needs' : 's need'} something filled in first.` : replaces ? `These rows replace ${replaces}.` : ''}
        </span>
      </ReviewBar>
    </section>
  );
}

/** Up to this many rows are all shown at once. */
export const SHORT = 10;
/** The invoice and rows a person should look at. When the rows do not add up, or the invoice has something to say, any row may be the one. */
function inDoubt(i: PdfInvoice): string[] {
  const c = checkPdf(i);
  if (i.notes.length || c.head.length || !c.adds) return [i.id, ...i.lines.map((l) => l.id)];
  return i.lines.filter((l) => l.unsure || c.lines[l.id]).map((l) => l.id);
}
/** The confirm button and its count, in reach however long the list is. A page with its own bar below sets `--below`. */
export function ReviewBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky z-[5] -mx-5 -mb-5 flex flex-wrap items-center gap-3 border-t border-line bg-panel px-5 py-2.5" style={{ bottom: 'var(--below, 0px)' }} data-testid="review-bar">
      {children}
    </div>
  );
}

const FileCard = memo(function FileCard({ f, blob, few, every, doubt, onChange }: { f: PdfFile; blob?: Blob; few: boolean; every: boolean; doubt?: ReadonlySet<string>; onChange: (change: (files: PdfFile[]) => PdfFile[]) => void }) {
  // with many files open, the ones that need a look are open and the rest are one line each
  const [chosen, setOpen] = useState<boolean | null>(null);
  const [first] = useState(() => !!f.notes.length || f.invoices.some(needsLook));
  useEffect(() => setOpen(null), [every]);
  const open = chosen ?? (every || first || (few && !doubt));
  // opened by hand, a file shows all it has
  const only = chosen && !first ? undefined : doubt;
  const lines = f.invoices.reduce((a, i) => a + i.lines.filter((l) => l.use).length, 0);
  const sure = f.invoices.every((i) => checkPdf(i).adds);
  return (
    <div className="rounded-card border border-line bg-panel" data-testid="pdf-file">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
        <h3 className="text-body font-semibold">{f.name}</h3>
        {!f.refused && (
          <button className="text-small text-muted underline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Show'} {lines} row{lines === 1 ? '' : 's'}
          </button>
        )}
        {!f.refused && !open && <span className={cx('text-small', sure ? 'text-ok' : 'text-amber')}>{sure ? 'The rows add up to the invoice total' : 'Check this one'}</span>}
        {blob && <OpenPdf blob={blob} name={f.name} />}
        <button className="ml-auto text-small text-muted underline" onClick={() => onChange((all) => all.filter((x) => x.id !== f.id))} aria-label={`Leave out ${f.name}`}>
          Leave out
        </button>
      </div>
      {f.refused && <p className="border-t border-line px-4 py-2 text-small text-red">Not read. {f.refused}</p>}
      {f.notes.map((n) => (
        <p key={n} className="px-4 pb-2 text-small text-amber">
          {n}
        </p>
      ))}
      {open && f.invoices.map((inv) => <Invoice key={inv.id} inv={inv} only={only} many={f.invoices.length > 1} onChange={(next) => onChange((all) => all.map((x) => (x.id === f.id ? { ...x, invoices: x.invoices.map((y) => (y.id === next.id ? next : y)) } : x)))} />)}
    </div>
  );
// a card draws again only when its own file changed; `onChange` always works on the newest list
}, (a, b) => a.f === b.f && a.blob === b.blob && a.every === b.every && !a.doubt === !b.doubt);

export function OpenPdf({ blob, name }: { blob: Blob; name: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" className="text-small text-ai underline" aria-label={`Open ${name}`}>
      Open the PDF
    </a>
  ) : null;
}

function Invoice({ inv, only, many, onChange }: { inv: PdfInvoice; only?: ReadonlySet<string>; many: boolean; onChange: (i: PdfInvoice) => void }) {
  const check = useMemo(() => checkPdf(inv), [inv]);
  const all = inv.lines.every((l) => l.use);
  const cols = [...COLS, ...RARE.filter((c) => inv.lines.some((l) => l.cells[c.key] != null))];
  const put = (cells: Cells, k: PdfKey, v: string): Cells => ({ ...cells, [k]: v });
  // an emptied cell goes back to what the invoice says once
  const line = (l: PdfLine, k: PdfKey, v: string) => {
    const cells = put(l.cells, k, v);
    if (!v) delete cells[k];
    onChange({ ...inv, lines: inv.lines.map((x) => (x.id === l.id ? { ...l, cells } : x)) });
  };
  const name = inv.head.invoice || 'without a number';
  const lines = only ? inv.lines.map((l, i) => ({ l, i })).filter(({ l }) => only.has(l.id)) : inv.lines.map((l, i) => ({ l, i }));
  if (only && !lines.length && !only.has(inv.id))
    return (
      <p className="border-t border-line px-4 py-2 text-small text-muted">
        Invoice {name}: {inv.lines.length} row{inv.lines.length === 1 ? '' : 's'}, nothing in doubt.
      </p>
    );
  return (
    <div className="space-y-2 border-t border-line px-4 py-3" role="group" aria-label={`Invoice ${name}`}>
      {many && (
        <p className="text-small text-muted">
          Invoice {name}, page {inv.pages.join(', ')}
        </p>
      )}
      <div className="grid gap-x-3 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-6">
        {HEAD_KEYS.map((k) => (
          <label key={k} className="text-label text-muted">
            {labelOf(PDF_LABEL[k])}
            <input className={field} value={inv.head[k] ?? ''} placeholder={k === 'currency' && !inv.askCurrency ? 'INR when left out' : ''} onChange={(e) => onChange({ ...inv, head: put(inv.head, k, e.target.value), ...(k === 'total' ? { useTotal: undefined } : {}) })} />
          </label>
        ))}
      </div>
      {[...inv.notes.map((t) => [t, 'text-amber'] as const), ...check.head.map((t) => [t, 'text-red'] as const)].map(([t, c]) => (
        <p key={t} className={cx('text-small', c)}>
          {t}
        </p>
      ))}
      {inv.hints.map((t) => (
        <p key={t} className="text-small text-muted">
          {t}
        </p>
      ))}
      <div className="scroll-x">
        <table className="w-full min-w-[1040px] border-collapse text-small" aria-label={`Charges on invoice ${name}`}>
          <thead>
            <tr className="text-left text-muted">
              <th className="w-10 border-b border-line py-1 pr-2 font-medium">Use</th>
              {cols.map((c) => (
                <th key={c.key} className={cx('border-b border-line py-1 pr-2 font-medium', c.right && 'text-right')}>
                  {labelOf(PDF_LABEL[c.key])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(({ l, i }) => (
              <Row key={l.id} inv={inv} l={l} n={i + 1} cols={cols} problems={check.lines[l.id]} onCell={(k, v) => line(l, k, v)} onUse={(use) => onChange({ ...inv, lines: inv.lines.map((x) => (x.id === l.id ? { ...l, use } : x)) })} />
            ))}
          </tbody>
        </table>
      </div>
      {lines.length < inv.lines.length && <p className="text-small text-muted">{inv.lines.length - lines.length} other row{inv.lines.length - lines.length === 1 ? '' : 's'} on this invoice, nothing in doubt.</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
        <button className="text-muted underline" onClick={() => onChange({ ...inv, lines: [...inv.lines, blankLine(inv)] })}>
          Add a charge that was missed
        </button>
        {check.sum != null && check.total != null && all && check.adds && <span className="text-ok">The rows add up to the invoice total, {num(check.total)}.</span>}
        {all && !inv.head.total && <span className="text-amber">No invoice total was found, so a missed charge would not show here. Count the rows against the page.</span>}
        {!all && inv.head.total && <span className="text-muted">The invoice total is not checked, because a row is left out.</span>}
        {check.sum != null && check.total != null && all && !check.adds && (
          <span className="flex flex-wrap items-center gap-2 text-amber">
            The rows add up to {num(check.sum)}, but the total read is {num(check.total)}. Look for a charge that was missed or misread.
            <label className="inline-flex items-center gap-1.5 text-ink">
              <input type="checkbox" checked={!!totalUsed(inv)} onChange={(e) => onChange({ ...inv, useTotal: e.target.checked || undefined })} className="h-4 w-4 accent-[var(--ink)]" />
              The invoice really says this; report the difference
            </label>
          </span>
        )}
      </div>
    </div>
  );
}

function Row({ inv, l, n, cols, problems, onCell, onUse }: { inv: PdfInvoice; l: PdfLine; n: number; cols: { key: PdfKey; w: string; right?: boolean }[]; problems?: string[]; onCell: (k: PdfKey, v: string) => void; onUse: (use: boolean) => void }) {
  return (
    <>
      <tr className={cx('align-top', !l.use && 'opacity-50')}>
        <td className="pr-2 pt-1.5">
          <input type="checkbox" checked={l.use} onChange={(e) => onUse(e.target.checked)} aria-label={`Use row ${n}`} className="h-4 w-4 accent-[var(--ink)]" />
        </td>
        {cols.map((c) => (
          <td key={c.key} className={cx('pr-2 pt-1', c.w)}>
            {/* a value the invoice states once shows faintly, until this row says otherwise */}
            <input className={cx(field, c.right && 'tnum text-right')} disabled={!l.use} value={l.cells[c.key] ?? ''} placeholder={cellOf(inv, l, c.key)} onChange={(e) => onCell(c.key, e.target.value)} aria-label={`${labelOf(PDF_LABEL[c.key])}, row ${n}`} />
          </td>
        ))}
      </tr>
      <tr className="border-b border-line2">
        <td />
        <td colSpan={cols.length} className="pb-1.5 text-label text-faint">
          Page {l.page}: {l.text}
          {l.use && l.unsure && <span className="ml-2 text-amber">{l.unsure}</span>}
          {l.use && problems?.map((p) => (
            <span key={p} className="ml-2 text-red">
              {p}
            </span>
          ))}
        </td>
      </tr>
    </>
  );
}
