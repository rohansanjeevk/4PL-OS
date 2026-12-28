// Free invoice audit for a prospect (#486), in Freight audit: the prospect's carrier invoices, rate cards and an
// optional shipment export go in, a recovery report comes out, to print as a PDF or download as Excel.
//
// The prospect's files stay in this page. They are read with the spreadsheet importer's own reader and column
// matching, audited by kernel/prospect.ts on the freight audit's own match, and held only in memory: nothing is
// recorded as an event, written to the store or browser storage, or sent anywhere. Reloading or closing the page
// clears them, and the browser asks first. Invoices may also be PDFs (#1349): their text, or a scan's by OCR, is read in the
// page into rows (kernel/prospectpdf.ts) that a person confirms (ProspectPdf.tsx) before they count as the invoice file.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { auditProspect, FINDING_LABEL, headline, PROSPECT_FIELDS, prospectTable, readProspectInvoices, readProspectRates, readProspectShipments, reportSheets, type ProspectFile, type ProspectPack, type ProspectReport } from '@/kernel/prospect';
import { SAMPLE_PROSPECT, sampleProspect } from '@/kernel/prospectsample';
import { guessMapping, missingFields, toWorkbook, type RowError, type SheetMapping } from '@/kernel/sheets';
import { money } from '@/kernel/audit';
import type { PdfFile } from '@/kernel/prospectpdf';
import type { PdfAgreement } from '@/kernel/prospectratespdf';
import { Btn, cx, Intro, PageHead, Stat, Waiting } from './bits';
import { loadXlsx, readFileRows, saveFile } from './xlsx';
import { day } from './format';
import { prospectErrorText } from './prospectErrorText';

// only a prospect with PDFs needs the reader and its table
const PdfReview = lazy(() => import('./ProspectPdf').then((m) => ({ default: m.PdfReview })));
const RatesReview = lazy(() => import('./ProspectRatesPdf').then((m) => ({ default: m.RatesReview })));

type Slot = {
  name: string;
  rows: string[][];
  map: SheetMapping;
  /** invoices confirmed from PDFs: the files, to look at again, and where each row came from */
  pdf?: { files: PdfFile[]; from: Record<number, string> };
  /** rates confirmed from PDFs: the agreements, to look at again (#1402) */
  agreements?: PdfAgreement[];
};
interface Kept {
  who: string;
  files: Partial<Record<ProspectFile, Slot>>;
  simulated: boolean;
  report: ProspectReport | null;
  /** rows read from PDFs and not confirmed yet: no part of the audit */
  review?: PdfFile[];
  /** the same for rate agreements */
  rateReview?: PdfAgreement[];
  /** the PDFs themselves, by file id, so a person can open the page beside the rows */
  blobs?: Record<string, Blob>;
}
const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
// Held in this module, not in the store, so moving to another tab and back keeps the files; a reload clears them.
let kept: Kept = { who: '', files: {}, simulated: false, report: null };

const inr = (v: number) => money(Math.round(v), 'INR');
const sel = 'h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
const ORDER: ProspectFile[] = ['invoices', 'rates', 'shipments'];

export function ProspectAudit() {
  const k = useKernel();
  const [st, setSt] = useState<Kept>(kept);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const set = (next: Kept) => {
    kept = next;
    setSt(next);
  };
  const loaded = ORDER.some((f) => st.files[f]) || !!st.review || !!st.rateReview;
  // the browser asks before the page closes or reloads while a prospect's files are open
  useEffect(() => {
    if (!loaded) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [loaded]);

  const reads = useMemo(() => {
    const { invoices, rates, shipments } = st.files;
    return { invoices: invoices ? readProspectInvoices(invoices.rows, invoices.map) : null, rates: rates ? readProspectRates(rates.rows, rates.map) : null, shipments: shipments ? readProspectShipments(shipments.rows, shipments.map) : null };
  }, [st.files]);
  const ready = !!reads.invoices?.items.length && !!reads.rates?.items.length && !st.review && !st.rateReview;

  const readPdfs = async (files: { name: string; blob: Blob }[], sample: boolean) => {
    const [{ readPdfPlaced, PdfRefused }, { addPdfFiles, readInvoicePdf }] = await Promise.all([import('@/kernel/docscan'), import('@/kernel/prospectpdf')]);
    const read: PdfFile[] = [];
    const blobs: Record<string, Blob> = {};
    for (const [i, { name, blob }] of files.entries()) {
      const say = (s: string) => setStep(files.length > 1 ? `File ${i + 1} of ${files.length}: ${s}` : s);
      let one: PdfFile;
      try {
        const { pages, notes } = await readPdfPlaced(blob, say);
        one = readInvoicePdf(name, pages, notes);
      } catch (e) {
        const why = e instanceof PdfRefused ? e.message : 'This PDF could not be read. Save its charges as an Excel (.xlsx) or CSV file and choose that instead.';
        one = { id: `pdf-${i}-${name}`, name, print: '', invoices: [], notes: [], refused: why };
      }
      read.push(one);
      blobs[one.id] = blob;
    }
    // more PDFs join the ones already open or confirmed; a refused file from last time is not shown again
    const before = kept.review ?? kept.files.invoices?.pdf?.files ?? [];
    // a sample among them keeps the whole marked as sample data (rule 8)
    set({ ...kept, simulated: sample || (before.length > 0 && kept.simulated), review: addPdfFiles(before.filter((x) => !x.refused), read), blobs: { ...kept.blobs, ...blobs } });
  };
  // rate agreements the same way (#1402): read in the page, and no part of the audit until a person confirms the rows
  const readRatePdfs = async (files: { name: string; blob: Blob }[], sample: boolean) => {
    const [{ readPdfPlaced, PdfRefused }, { addRatePdfs, readRatesPdf }] = await Promise.all([import('@/kernel/docscan'), import('@/kernel/prospectratespdf')]);
    const read: PdfAgreement[] = [];
    const blobs: Record<string, Blob> = {};
    for (const [i, { name, blob }] of files.entries()) {
      let one: PdfAgreement;
      try {
        const { pages, notes } = await readPdfPlaced(blob, (s) => setStep(files.length > 1 ? `File ${i + 1} of ${files.length}: ${s}` : s));
        one = readRatesPdf(name, pages, notes);
      } catch (e) {
        const why = e instanceof PdfRefused ? e.message.replace('its charges', 'its rates') : 'This PDF could not be read. Save its rates as an Excel (.xlsx) or CSV file and choose that instead.';
        one = { id: `rates-${i}-${name}`, name, print: '', head: {}, rows: [], clauses: [], notes: [], hints: [], refused: why };
      }
      read.push(one);
      blobs[one.id] = blob;
    }
    const before = kept.rateReview ?? kept.files.rates?.agreements ?? [];
    set({ ...kept, simulated: sample || (before.length > 0 && kept.simulated), rateReview: addRatePdfs(before.filter((x) => !x.refused), read), blobs: { ...kept.blobs, ...blobs } });
  };
  const confirmRates = async () => {
    const { rateRows } = await import('@/kernel/prospectratespdf');
    const agreements = (kept.rateReview ?? []).filter((a) => a.rows.some((r) => r.use));
    const { rows, map } = rateRows(agreements);
    set({ ...kept, files: { ...kept.files, rates: { name: agreements.length === 1 ? agreements[0].name : `${agreements.length} PDF agreements`, rows, map, agreements } }, rateReview: undefined, report: null });
  };
  const openPdfs = async (files: { name: string; blob: Blob }[], sample = false, f: ProspectFile = 'invoices') => {
    setErr(null);
    setStep('Opening the PDF…');
    try {
      await (f === 'rates' ? readRatePdfs : readPdfs)(files, sample);
    } catch {
      setErr('The PDF reader could not start. Check the connection and try again, or choose an Excel or CSV file.');
    } finally {
      setStep(null);
    }
  };
  const confirmPdfs = async () => {
    const { pdfRows } = await import('@/kernel/prospectpdf');
    const files = (kept.review ?? []).filter((f) => f.invoices.some((i) => i.lines.some((l) => l.use)));
    const { rows, map, from } = pdfRows(files.flatMap((f) => f.invoices));
    const name = files.length === 1 ? files[0].name : `${files.length} PDF invoices`;
    set({ ...kept, files: { ...kept.files, invoices: { name, rows, map, pdf: { files, from } } }, review: undefined, report: null });
  };
  const openAll = (f: ProspectFile, files: File[]) => {
    const pdfs = files.filter(isPdf);
    if (pdfs.length && pdfs.length === files.length && f !== 'shipments') return openPdfs(pdfs.map((x) => ({ name: x.name, blob: x })), false, f);
    if (files.length > 1) return setErr('Choose either PDFs, as many as you like, or one Excel or CSV file.');
    return open(f, files[0]);
  };
  const open = async (f: ProspectFile, file: File) => {
    setErr(null);
    try {
      const rows = await readFileRows(file, true, true);
      set({ ...st, files: { ...st.files, [f]: { name: file.name, rows, map: guessMapping(prospectTable(rows, f).headers, PROSPECT_FIELDS[f].fields) } }, simulated: false, report: null, ...(f === 'invoices' ? { review: undefined } : f === 'rates' ? { rateReview: undefined } : {}) });
    } catch {
      setErr('This file could not be read. Save it as an Excel (.xlsx) or CSV file, then choose it again.');
    }
  };
  const sample = () => {
    const p = sampleProspect(k.now);
    const slot = (name: string, rows: string[][], f: ProspectFile): Slot => ({ name, rows, map: guessMapping(prospectTable(rows, f).headers, PROSPECT_FIELDS[f].fields) });
    set({ who: SAMPLE_PROSPECT, files: { invoices: slot('sample-invoices.xlsx', p.invoices, 'invoices'), rates: slot('sample-rate-sheet.xlsx', p.rates, 'rates'), shipments: slot('sample-shipments.xlsx', p.shipments, 'shipments') }, simulated: true, report: null });
  };
  // the practice prospect's rates and shipments, with a few of its invoices as the carriers would send them
  const samplePdfs = async () => {
    setErr(null);
    setStep('Making the sample PDFs…');
    const { samplePdfInvoices } = await import('@/kernel/prospectpdfsample');
    const p = sampleProspect(k.now);
    const bad = new Set(p.planted.filter((x) => ['base_overcharge', 'no_basis', 'total_mismatch', 'duplicate_line'].includes(x.kind)).map((x) => x.invoice));
    const pick = samplePdfInvoices(k.now).filter((x) => bad.has(x.invoice));
    const one = ['BHL', 'SAC', 'KRW'].flatMap((c) => pick.filter((x) => x.invoice.startsWith(c)).slice(0, c === 'KRW' ? 1 : 2));
    const slot = (name: string, rows: string[][], f: ProspectFile): Slot => ({ name, rows, map: guessMapping(prospectTable(rows, f).headers, PROSPECT_FIELDS[f].fields) });
    set({ who: SAMPLE_PROSPECT, files: { rates: slot('sample-rate-sheet.xlsx', p.rates, 'rates'), shipments: slot('sample-shipments.xlsx', p.shipments, 'shipments') }, simulated: true, report: null });
    await openPdfs(one.map((x) => ({ name: x.name, blob: new Blob([x.bytes as BlobPart], { type: 'application/pdf' }) })), true);
  };
  // the practice prospect's invoices and shipments, with its rate sheet as the agreements its carriers would send
  const sampleRates = async () => {
    setErr(null);
    setStep('Making the sample PDFs…');
    const { sampleRatePdfs } = await import('@/kernel/prospectratespdfsample');
    const p = sampleProspect(k.now);
    const slot = (name: string, rows: string[][], f: ProspectFile): Slot => ({ name, rows, map: guessMapping(prospectTable(rows, f).headers, PROSPECT_FIELDS[f].fields) });
    set({ who: SAMPLE_PROSPECT, files: { invoices: slot('sample-invoices.xlsx', p.invoices, 'invoices'), shipments: slot('sample-shipments.xlsx', p.shipments, 'shipments') }, simulated: true, report: null });
    await openPdfs(sampleRatePdfs(k.now).map((x) => ({ name: x.name, blob: new Blob([x.bytes as BlobPart], { type: 'application/pdf' }) })), true, 'rates');
  };
  const run = () => {
    setBusy(true);
    setErr(null);
    // let the button show that it is working before a big file is audited
    setTimeout(() => {
      try {
        const pack: ProspectPack = { lines: reads.invoices?.items ?? [], rates: reads.rates?.items ?? [], legs: reads.shipments?.items ?? [], simulated: st.simulated, files: ORDER.map((f) => st.files[f]?.name).filter(Boolean) as string[] };
        set({ ...kept, report: auditProspect(pack, Date.now()) });
      } catch {
        setErr('The audit could not finish. Check the file problems shown and try again. If it still cannot finish, ask your administrator for help.');
      } finally {
        setBusy(false);
      }
    }, 20);
  };
  const clear = () => set({ who: '', files: {}, simulated: false, report: null });

  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Free invoice audit for a prospect"
        sub={
          <Intro className="" more="The report lists what was billed above the contract, billed twice, billed with no contract basis or taxed wrongly, with the evidence for each line, and what could not be checked and why. Reloading or closing the page clears the files.">
            Load about six months of a prospect’s carrier invoices and rate cards to get a recovery report. Their files stay in this browser: nothing is saved to your workspace or sent anywhere.
          </Intro>
        }
      />
      <section className="space-y-3 border-b border-line bg-bg px-5 py-4" aria-label="Prospect audit">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12.5px]">
            <span className="mr-2 text-muted">Prospect</span>
            <input className="h-7 w-64 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" value={st.who} placeholder="Their company name, for the report" onChange={(e) => set({ ...st, who: e.target.value })} aria-label="Prospect name" />
          </label>
          {k.canSimulate && <Btn onClick={sample}>Try the sample prospect</Btn>}
          {k.canSimulate && (
            <Btn onClick={samplePdfs} disabled={!!step}>
              Try sample PDF invoices
            </Btn>
          )}
          {k.canSimulate && (
            <Btn onClick={sampleRates} disabled={!!step}>
              Try sample PDF rates
            </Btn>
          )}
          {loaded && (
            <Btn kind="line" onClick={clear}>
              Clear their files
            </Btn>
          )}
        </div>
        {st.simulated && <p className="text-[12px] text-amber">Sample prospect: every carrier, invoice and rate in it is made up for practice.</p>}
        {step && (
          <Waiting inline className="text-small">
            {step}
          </Waiting>
        )}
        {err && <p className="text-[12.5px] text-red">{err}</p>}
      </section>

      <div className="grid gap-px border-b border-line bg-line lg:grid-cols-3">
        {ORDER.map((f) => (
          <FileSlot key={f} f={f} slot={st.files[f]} result={reads[f]} busy={!!step} onOpen={(files) => openAll(f, files)} onReview={() => set({ ...st, ...(f === 'rates' ? { rateReview: st.files.rates?.agreements } : { review: st.files[f]?.pdf?.files }) })} onMap={(map) => set({ ...st, files: { ...st.files, [f]: { ...st.files[f]!, map } }, report: null })} onRemove={() => set({ ...st, files: { ...st.files, [f]: undefined }, report: null })} />
        ))}
      </div>

      {st.review && (
        <Suspense fallback={<Waiting className="p-5">Opening the rows…</Waiting>}>
          <PdfReview files={st.review} blobs={st.blobs ?? {}} replaces={st.files.invoices && !st.files.invoices.pdf ? st.files.invoices.name : undefined} onChange={(change) => set({ ...kept, review: change(kept.review ?? []) })} onConfirm={confirmPdfs} onCancel={() => set({ ...st, review: undefined })} />
        </Suspense>
      )}

      {st.rateReview && (
        <Suspense fallback={<Waiting className="p-5">Opening the rates…</Waiting>}>
          <RatesReview files={st.rateReview} blobs={st.blobs ?? {}} replaces={st.files.rates && !st.files.rates.agreements ? st.files.rates.name : undefined} onChange={(change) => set({ ...kept, rateReview: change(kept.rateReview ?? []) })} onConfirm={confirmRates} onCancel={() => set({ ...st, rateReview: undefined })} />
        </Suspense>
      )}

      <section className="flex flex-wrap items-center gap-3 border-b border-line bg-bg p-5">
        <Btn kind="solid" disabled={!ready || busy} onClick={run}>
          {busy ? 'Auditing…' : st.report ? 'Run the audit again' : 'Run the audit'}
        </Btn>
        {!ready && <span className="text-[12.5px] text-muted">{st.review || st.rateReview ? 'Confirm the rows read from the PDFs first.' : 'Needs the invoices and the rate cards; the shipment export is optional.'}</span>}
      </section>

      {st.report && <Report r={st.report} who={st.who.trim() || 'the prospect'} from={st.files.invoices?.pdf?.from} />}
    </div>
  );
}

function FileSlot({ f, slot, result, busy, onOpen, onReview, onMap, onRemove }: { f: ProspectFile; slot?: Slot; result: { items: unknown[]; errors: RowError[]; rows: number } | null; busy: boolean; onOpen: (files: File[]) => void; onReview: () => void; onMap: (m: SheetMapping) => void; onRemove: () => void }) {
  const spec = PROSPECT_FIELDS[f];
  const headers = useMemo(() => (slot ? prospectTable(slot.rows, f).headers.filter(Boolean) : []), [slot, f]);
  const missing = slot ? missingFields(slot.map, spec.fields) : [];
  const takesPdf = f !== 'shipments';
  const fromPdf = !!slot?.pdf || !!slot?.agreements;
  return (
    <section className="space-y-2 bg-bg p-5" aria-label={spec.label}>
      <h2 className="text-section font-semibold">{spec.label}</h2>
      <p className="text-[12px] text-muted">{spec.help}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
          {fromPdf ? 'Add PDFs or choose another file' : slot ? 'Choose another file' : takesPdf ? 'Choose PDFs, or an Excel or CSV file' : 'Choose a file'}
          <input
            type="file"
            accept={takesPdf ? '.pdf,.xlsx,.xls,.csv,application/pdf' : '.xlsx,.xls,.csv'}
            multiple={takesPdf}
            disabled={busy}
            className="sr-only"
            aria-label={`${spec.label} file`}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = ''; // the same file can be chosen again after it was left out
              if (files.length) onOpen(files);
            }}
          />
        </label>
        {slot && (
          <button className="text-[12px] text-muted underline" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      {slot && result && (
        <>
          <p className={cx('text-[12.5px]', result.errors.length ? 'text-amber' : 'text-muted')} data-testid={`prospect-${f}-read`}>
            {slot.name}: {result.items.length.toLocaleString('en-IN')} of {result.rows.toLocaleString('en-IN')} rows read{result.errors.length ? `; ${result.errors.length} problems, those rows are left out` : ''}
          </p>
          {fromPdf && (
            <button className="text-[12px] text-muted underline" onClick={onReview}>
              See or change the rows
            </button>
          )}
          {missing.length > 0 && <p className="text-[12.5px] text-red">Choose a column for {missing.join(', ')}.</p>}
          {!fromPdf && <details open={missing.length > 0}>
            <summary className="cursor-pointer text-[12px] text-muted">Columns</summary>
            <div className="mt-2 grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
              {spec.fields.map((fl) => (
                <label key={fl.key} className="text-[11.5px]">
                  <span className={cx(fl.required && !slot.map[fl.key] && 'text-red')}>
                    {fl.label}
                    {fl.required ? '' : ' (optional)'}
                  </span>
                  <select className={sel} value={slot.map[fl.key] ?? ''} onChange={(e) => onMap({ ...slot.map, [fl.key]: e.target.value })} aria-label={`Column for ${fl.label}`}>
                    <option value="">Not in the file</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </details>}
          {result.errors.length > 0 && (
            <details>
              <summary className="cursor-pointer text-[12px] text-muted">Problems by row</summary>
              <ul className="mt-1 max-h-40 overflow-auto text-[12px] text-red">
                {result.errors.slice(0, 100).map((e, i) => (
                  <li key={i}>
                    {prospectErrorText(e)}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}

/** Lines billed above what the rate alone comes to, where a minimum of unknown amount may explain it: shown, and never claimed. */
function Unclaimed({ r }: { r: ProspectReport }) {
  const lines = r.unchecked.filter((u) => u.expected != null);
  return (
    <>
      <p className="mt-3 text-small text-muted">Not claimed: these agreements have a minimum charge we could not apply. Ask for its amount before raising these lines.</p>
      <div className="scroll-x">
      <table className="w-full text-small" aria-label="Lines a minimum charge may explain">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1 pr-3 font-medium">Carrier and invoice</th>
            <th className="py-1 pr-3 font-medium">Reference and charge</th>
            <th className="py-1 pr-3 text-right font-medium">Billed</th>
            <th className="py-1 text-right font-medium">Worked out</th>
          </tr>
        </thead>
        <tbody>
          {lines.slice(0, 60).map((u, i) => (
            <tr key={i} className="tnum border-b border-line2">
              <td className="py-1 pr-3">
                {u.carrier}, {u.invoice}
              </td>
              <td className="py-1 pr-3">
                {u.ref}, {u.charge}
              </td>
              <td className="py-1 pr-3 text-right">{money(u.amount, u.ccy)}</td>
              <td className="py-1 text-right">{money(u.expected ?? 0, u.ccy)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {lines.length > 60 && <p className="mt-1 text-small text-muted">{(lines.length - 60).toLocaleString('en-IN')} more in the Excel file.</p>}
    </>
  );
}

export function printEl(el: HTMLElement | null) {
  if (!el) return;
  el.setAttribute('data-print-sheet', '');
  document.body.classList.add('print-sheet');
  const done = () => {
    document.body.classList.remove('print-sheet');
    el.removeAttribute('data-print-sheet');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  try {
    window.print();
  } catch {
    done();
  }
}

async function downloadReport(r: ProspectReport, who: string, from?: Record<number, string>) {
  const X = await loadXlsx();
  const specs = reportSheets(r, who, from);
  const wb = toWorkbook(X, specs[0], r.generatedAt);
  for (const s of specs.slice(1)) {
    const one = toWorkbook(X, s, r.generatedAt);
    X.utils.book_append_sheet(wb, one.Sheets[one.SheetNames[0]], one.SheetNames[0]);
  }
  const buf = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const slug = who.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'prospect';
  saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `invoice-audit-${slug}-${new Date(r.generatedAt).toISOString().slice(0, 10)}.xlsx`);
}

const th = 'py-1 pr-3 text-left font-normal text-[11.5px] text-muted';
const td = 'py-1 pr-3 align-top';

function Report({ r, who, from }: { r: ProspectReport; who: string; from?: Record<number, string> }) {
  const page = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const shown = all ? r.findings : r.findings.slice(0, 100);
  const kinds = r.byKind.filter((x) => x.n);
  return (
    <section className="bg-bg p-5" aria-label="Recovery report">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Btn kind="solid" onClick={() => printEl(page.current)}>
          Print or save as PDF
        </Btn>
        <Btn kind="line" onClick={() => downloadReport(r, who, from)}>
          Download Excel
        </Btn>
        <span className="text-[12px] text-muted">The PDF lists every finding; Excel also lists every line not checked.</span>
      </div>
      <div ref={page} className="mx-auto max-w-[1000px] rounded-[4px] border border-line bg-panel p-6 print:border-0 print:p-0" data-testid="prospect-report">
        <header className="border-b border-line pb-3">
          <h2 className="text-[18px] font-semibold">Freight invoice audit for {who}</h2>
          <p className="text-[12.5px] text-muted">
            {r.period ? `Invoices dated ${day(r.period.from)} to ${day(r.period.to)}` : 'No invoice dates'} · prepared {day(r.generatedAt)} · {r.counts.invoices.toLocaleString('en-IN')} invoices from {r.counts.carriers} carriers
          </p>
          {r.simulated && <p className="mt-1 text-[12.5px] font-medium text-amber">Sample data: every carrier, invoice and rate here is made up for practice. These are not real savings.</p>}
          <p className="mt-2 text-[14px]" data-testid="prospect-headline">
            {headline(r)}, as the contract supports it.
          </p>
        </header>

        <div className="my-3 grid grid-cols-2 rounded-[4px] border border-line md:grid-cols-4">
          <Stat label="Recoverable on the contract" value={inr(r.recoverableInr)} sub={r.recoverableRateSheetInr ? `${inr(r.recoverableRateSheetInr)} of it rests on the rate sheet listing every allowed charge` : 'from the rate cards and the invoices themselves'} tone={r.recoverableInr ? 'red' : 'ok'} />
          <Stat label="Billed" value={inr(r.billedInr)} sub={`${r.counts.lines.toLocaleString('en-IN')} invoice lines`} />
          <Stat label="Lines with a finding" value={r.lineErrors.n ? `${Math.round((r.lineErrors.k / r.lineErrors.n) * 1000) / 10}%` : '–'} sub={r.lineErrors.text} />
          <Stat label="Not checked" value={inr(r.uncheckedInr)} sub={`${r.unchecked.length.toLocaleString('en-IN')} lines; the reasons are below`} tone={r.uncheckedInr ? 'amber' : undefined} />
        </div>

        <h3 className="mt-4 text-[13px] font-semibold">What can be recovered</h3>
        {kinds.length ? (
          <table className="mt-1 w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Finding</th>
                <th className={cx(th, 'text-right')}>Lines</th>
                <th className={cx(th, 'text-right')}>Recoverable</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map((x) => (
                <tr key={x.kind} className="tnum border-b border-line2">
                  <td className={td}>{x.label}</td>
                  <td className={cx(td, 'text-right')}>{x.n.toLocaleString('en-IN')}</td>
                  <td className={cx(td, 'text-right')}>{inr(x.inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[12.5px] text-muted">Nothing billed above what the contract supports was found in the lines that could be checked.</p>
        )}

        {r.findings.length > 0 && (
          <>
            <h3 className="mt-5 text-[13px] font-semibold">Each finding, with its evidence</h3>
            <table className="mt-1 w-full text-[12px]" aria-label="Findings">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Carrier and invoice</th>
                  <th className={th}>Reference and charge</th>
                  <th className={cx(th, 'text-right')}>Billed</th>
                  <th className={cx(th, 'text-right')}>Recoverable</th>
                  <th className={th}>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.id} className="tnum border-b border-line2">
                    <td className={td}>
                      {f.carrier}
                      <div className="text-muted">
                        {f.invoice} · {day(f.date)}
                      </div>
                    </td>
                    <td className={td}>
                      <span className="mono">{f.ref || '–'}</span>
                      <div className="text-muted">{f.charge}</div>
                    </td>
                    <td className={cx(td, 'text-right')}>{money(f.billed, f.ccy)}</td>
                    <td className={cx(td, 'text-right font-medium')}>
                      {money(f.recoverable, f.ccy)}
                      {f.ccy !== 'INR' && <div className="font-normal text-muted">{inr(f.recoverableInr)}</div>}
                    </td>
                    <td className={td}>
                      <span className="font-medium">{FINDING_LABEL[f.kind]}.</span> {f.evidence}
                      {f.basis === 'ratesheet' && <span className="text-muted"> Holds if the rate sheet lists every charge the contract allows.</span>}
                      <div className="text-faint">{from ? `${from[f.row] ?? 'the PDF invoices'} (row ${f.row})` : `row ${f.row} of the invoice file`}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.findings.length > 100 && !all && (
              <button className="mt-2 text-[12px] text-muted underline print:hidden" onClick={() => setAll(true)}>
                Show all {r.findings.length.toLocaleString('en-IN')} findings
              </button>
            )}
          </>
        )}

        {r.queries.length > 0 && (
          <>
            <h3 className="mt-5 text-[13px] font-semibold">Worth asking about</h3>
            <p className="text-[12px] text-muted">Not added to the recoverable amount{r.queriesInr ? `: ${inr(r.queriesInr)} on invoices that look like another` : ''}.</p>
            <table className="mt-1 w-full text-[12px]" aria-label="Worth asking about">
              <tbody>
                {r.queries.slice(0, 60).map((q) => (
                  <tr key={q.id} className="tnum border-b border-line2">
                    <td className={td}>
                      {q.carrier}
                      <div className="text-muted">
                        {q.invoice} · {day(q.date)}
                      </div>
                    </td>
                    <td className={cx(td, 'mono')}>{q.ref}</td>
                    <td className={td}>{q.why}</td>
                    <td className={cx(td, 'text-right')}>{q.amount ? money(q.amount, q.ccy) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.queries.length > 60 && <p className="mt-1 text-[12px] text-muted">{r.queries.length - 60} more in the Excel file.</p>}
          </>
        )}

        <h3 className="mt-5 text-[13px] font-semibold">What could not be checked</h3>
        {r.uncheckedByReason.length ? (
          <table className="mt-1 w-full text-[12.5px]" aria-label="Not checked">
            <tbody>
              {r.uncheckedByReason.map((u) => (
                <tr key={u.reason} className="tnum border-b border-line2">
                  <td className={td}>{u.reason}</td>
                  <td className={cx(td, 'text-right')}>{u.n.toLocaleString('en-IN')} lines</td>
                  <td className={cx(td, 'text-right')}>{inr(u.inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[12.5px] text-muted">Every line was checked against the contract.</p>
        )}
        {r.unchecked.some((u) => u.expected != null) && <Unclaimed r={r} />}

        <h3 className="mt-5 text-[13px] font-semibold">By carrier</h3>
        <table className="mt-1 w-full text-[12.5px]" aria-label="By carrier">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Carrier</th>
              <th className={cx(th, 'text-right')}>Invoices</th>
              <th className={cx(th, 'text-right')}>Billed</th>
              <th className={cx(th, 'text-right')}>Recoverable</th>
            </tr>
          </thead>
          <tbody>
            {r.byCarrier.map((c) => (
              <tr key={c.carrier} className="tnum border-b border-line2">
                <td className={td}>{c.carrier}</td>
                <td className={cx(td, 'text-right')}>{c.invoices.toLocaleString('en-IN')}</td>
                <td className={cx(td, 'text-right')}>{inr(c.billedInr)}</td>
                <td className={cx(td, 'text-right')}>{inr(c.recoverableInr)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3 className="mt-5 text-[13px] font-semibold">How this was checked</h3>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12px] text-muted">
          {[...r.coverage, ...r.assumptions].map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        <p className="mt-4 border-t border-line pt-2 text-[11.5px] text-faint">Prepared with 4PL OS. {r.files.length ? `Files: ${r.files.join(', ')}. ` : ''}The files were read in the browser and not stored.</p>
      </div>
    </section>
  );
}
