// The free invoice check: carrier invoices, agreed rates and an optional shipment export go in, a recovery report comes out,
// to print as a PDF or download as Excel. One component for two places, with the words and what is offered passed in: the app's
// audit for a prospect (ProspectAudit.tsx, #486) and the public page (src/check, #1621), where the visitor is the customer.
//
// The files stay in this page. They are read with the spreadsheet importer's own reader and column
// matching, audited by kernel/prospect.ts on the freight audit's own match, and held only in memory: nothing is
// recorded as an event, written to the store or browser storage, or sent anywhere. Reloading or closing the page
// clears them, and the browser asks first. Invoices may also be PDFs (#1349): their text, or a scan's by OCR, is read in the
// page into rows (kernel/prospectpdf.ts) that a person confirms (ProspectPdf.tsx) before they count as the invoice file.
// It takes no kernel and no store, so it cannot write to them.
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { auditProspect, FINDING_LABEL, headline, PROSPECT_FIELDS, prospectColumns, prospectMissing, readProspectInvoices, readProspectRates, readProspectShipments, reportSheets, type ProspectFile, type ProspectLeg, type ProspectLine, type ProspectPack, type ProspectRate, type ProspectRead, type ProspectReport } from '@/kernel/prospect';
import { SAMPLE_PROSPECT, sampleProspect } from '@/kernel/prospectsample';
import { toWorkbook, type SheetMapping } from '@/kernel/sheets';
import { money } from '@/kernel/audit';
import type { PdfFile } from '@/kernel/prospectpdf';
import type { PdfAgreement } from '@/kernel/prospectratespdf';
import { lazyAgain, LoadAgain } from './again';
import { Btn, cx, Stat, Waiting } from './bits';
import { OwnOpen } from './OwnOpen';
import { ExportXlsx, loadXlsx, NoReader, readFileRows, saveFile } from './xlsx';
import { day } from './format';
import { prospectErrorText } from './prospectErrorText';
import { askHeadline, asking, looked, nothingFound, tested, testedOn, testedShort, withoutRates, askKinds, askLines, askSheets, askTitle } from './asking';
import { ColumnsNeeded, ColumnSelect, GaveWayNote, Held, ListsAllQuestion, oneAmount, ReadAsLine, sentTwice, withoutRefusal, type ListsAll } from './checkreads';
import { chooseColumn, type GaveWay } from './columnchoice';
import { FILE_HELP, labelOf, plainly, termsIn } from './freightwords';

// only a prospect with PDFs needs the reader and its table
const PdfReview = lazyAgain(() => import('./ProspectPdf').then((m) => ({ default: m.PdfReview })));
const RatesReview = lazyAgain(() => import('./ProspectRatesPdf').then((m) => ({ default: m.RatesReview })));

type Slot = {
  name: string;
  /** rows of our blank sheet that are still its examples: taken out before anything is read */
  examples?: number;
  rows: string[][];
  map: SheetMapping;
  /** the columns the visitor chose, and the page's guesses that gave way to them (columnchoice.ts) */
  chosen?: string[];
  gave?: GaveWay[];
  /** the visitor says it is a list of bills, whatever it looks like */
  bills?: true;
  /** invoices confirmed from PDFs: the files, to look at again, and where each row came from */
  pdf?: { files: PdfFile[]; from: Record<number, string> };
  /** rates confirmed from PDFs: the agreements, to look at again (#1402) */
  agreements?: PdfAgreement[];
};
interface Kept {
  who: string;
  files: Partial<Record<ProspectFile, Slot>>;
  simulated: boolean;
  /** the answer to "Does this file list every charge you agreed?", for the rate file now chosen */
  listsAll?: ListsAll;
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
const ORDER: ProspectFile[] = ['invoices', 'rates', 'shipments'];

/** What changes between the two places. */
export interface CheckWords {
  /** the head of the page, above the files */
  head: ReactNode;
  /** the name of the section with the company's name and the samples */
  area: string;
  who: { label: string; hint: string; name: string; none: string };
  sample: string;
  clear: string;
  made: string;
  /** said beside the button until it can run */
  needs: string;
  /** what the shipment export is, where the shared words speak of a prospect */
  shipments?: string;
  failed: string;
  /** what the evidence calls the agreed rates, which the audit names "Prospect rate sheet" */
  rateSheet?: string;
  /** the line in the Excel file on where its figures come from */
  dataLine?: string;
  /** speak of what to ask the carrier about, not of money to recover (asking.ts) */
  ask?: boolean;
  /** what the check does not look at, said in the report */
  limits?: string[];
}
export interface CheckOptions {
  now: number;
  /** offer the made-up company's files */
  samples: 'all' | 'files' | 'none';
  /** run on the invoices alone: what they show by themselves is found, and the report says the rest was not compared */
  ratesOptional?: boolean;
  words: CheckWords;
  /** each new number runs the made-up company straight to its report */
  runSample?: number;
  /** a report has been worked out and is on the page */
  onReport?: () => void;
  /** the element around the report, for the page to scroll to */
  report?: RefObject<HTMLDivElement | null>;
  /** said under the report's figures, with its buttons (print, save) */
  next?: (buttons: ReactNode) => ReactNode;
  /** the page's own arrangement of the same parts; without it, the three files side by side */
  layout?: (p: CheckParts) => ReactNode;
}
type Reads = { invoices: ProspectRead<ProspectLine> | null; rates: ProspectRead<ProspectRate> | null; shipments: ProspectRead<ProspectLeg> | null };
export interface CheckParts {
  reads: Reads;
  /** the file chosen for each, with how many example rows of the blank sheet were in it; `rows` is another object for each choice */
  files: Partial<Record<ProspectFile, { name: string; examples: number; rows: unknown; gave?: GaveWay[] }>>;
  simulated: boolean;
  /** something is loaded, or being looked at */
  loaded: boolean;
  /** the rows of PDFs that a person has still to confirm */
  review: ReactNode;
  rateReview: ReactNode;
  /** what it is doing, and what went wrong */
  status: ReactNode;
  who: string;
  setWho: (v: string) => void;
  ready: boolean;
  busy: boolean;
  reported: boolean;
  /** what a file still needs from the person: a column to choose, or the question on the rates; `open` until it is answered */
  need: (f: ProspectFile) => { open: boolean; columns: boolean; body: ReactNode } | null;
  run: () => void;
  clear: () => void;
  /** the control for one file: choose, columns, problems by row */
  slot: (f: ProspectFile) => ReactNode;
}
/** The first cell of the example rows in the blank sheets people download (check/blank.ts). */
const EXAMPLE = /^EXAMPLE \d$/;
export function InvoiceCheck({ now, samples, ratesOptional = false, words, runSample = 0, onReport, report: around, next, layout }: CheckOptions) {
  const [st, setSt] = useState<Kept>(kept);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const set = (next: Kept) => {
    kept = next;
    setSt(next);
  };
  const loaded = ORDER.some((f) => st.files[f]) || !!st.review || !!st.rateReview;
  // the browser asks before the page closes or reloads while somebody's own files are open, and not for the made-up company's,
  // nor once the report on the screen has been printed or downloaded
  const [savedReport, setSavedReport] = useState<ProspectReport | null>(null);
  const atRisk = loaded && !st.simulated && !(st.report && savedReport === st.report);
  useEffect(() => {
    if (!atRisk) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [atRisk]);

  const reads: Reads = useMemo(() => {
    const { invoices, rates, shipments } = st.files;
    return { invoices: invoices ? readProspectInvoices(invoices.rows, invoices.map, { bills: invoices.bills }) : null, rates: rates ? readProspectRates(rates.rows, rates.map) : null, shipments: shipments ? readProspectShipments(shipments.rows, shipments.map) : null };
  }, [st.files]);
  // with one amount for a whole bill there is no charge the answer could matter to
  const asksAll = !!reads.rates?.askListsAll && !oneAmount(reads.invoices);
  // a rate file that was chosen has to be readable, even where none is needed
  const ready = !!reads.invoices?.items.length && (st.files.rates || !ratesOptional ? !!reads.rates?.items.length : true) && !reads.invoices?.refused && !reads.rates?.refused && !st.review && !st.rateReview;

  // the reader itself is loaded before any file is opened: when it does not arrive, no file is to blame for it
  const readPdfs = async (files: { name: string; blob: Blob }[], sample: boolean) => {
    const [{ readPdfPlaced, PdfRefused }, { addPdfFiles, readInvoicePdf }] = await Promise.all([import('@/kernel/docscan').then(async (m) => (await m.loadPdfJs(), m)), import('@/kernel/prospectpdf')]);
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
    const [{ readPdfPlaced, PdfRefused }, { addRatePdfs, readRatesPdf }] = await Promise.all([import('@/kernel/docscan').then(async (m) => (await m.loadPdfJs(), m)), import('@/kernel/prospectratespdf')]);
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
    if (pdfs.length && pdfs.length === files.length && f !== 'shipments') return own(), openPdfs(pdfs.map((x) => ({ name: x.name, blob: x })), false, f);
    if (files.length > 1) return setErr('Choose either PDFs, as many as you like, or one Excel or CSV file.');
    return open(f, files[0]);
  };
  // a person's own file never stands beside the made-up company's: their invoices would be checked against made-up rates
  const own = () => (kept.simulated ? set({ who: '', files: {}, simulated: false, report: null }) : undefined);
  const open = async (f: ProspectFile, file: File) => {
    setErr(null);
    try {
      const all = await readFileRows(file, true, true);
      // emptied, not taken out, so every other row keeps the number it has in the file
      const rows = all.map((x) => (EXAMPLE.test(x[0] ?? '') ? [] : x));
      const examples = all.filter((x) => EXAMPLE.test(x[0] ?? '')).length;
      own();
      set({ ...kept, files: { ...kept.files, [f]: { name: file.name, ...(examples ? { examples } : {}), rows, map: prospectColumns(rows, f).map } }, simulated: false, report: null, ...(f === 'invoices' ? { review: undefined } : f === 'rates' ? { rateReview: undefined, listsAll: undefined } : {}) });
    } catch (e) {
      setErr(e instanceof NoReader ? e.message : 'This file could not be read. Save it as an Excel (.xlsx) or CSV file, then choose it again.');
    }
  };
  const sample = () => {
    const p = sampleProspect(now);
    const slot = (name: string, rows: string[][], f: ProspectFile): Slot => ({ name, rows, map: prospectColumns(rows, f).map });
    set({ who: SAMPLE_PROSPECT, files: { invoices: slot('sample-invoices.xlsx', p.invoices, 'invoices'), rates: slot('sample-rate-sheet.xlsx', p.rates, 'rates'), shipments: slot('sample-shipments.xlsx', p.shipments, 'shipments') }, simulated: true, report: null });
  };
  // the made-up company in one press: its files are chosen, and the audit runs once they have been read
  const [asked, setAsked] = useState(false);
  const openSample = () => {
    setAsked(false);
    setErr(null);
    sample();
    setAuto(true);
  };
  const wanted = useRef(0);
  useEffect(() => {
    if (!runSample || wanted.current === runSample) return;
    wanted.current = runSample;
    if (loaded && !st.simulated) return setAsked(true); // somebody's own files are not replaced without asking
    openSample();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runSample]);
  const [auto, setAuto] = useState(false);
  useEffect(() => {
    if (!auto || !ready || !st.simulated) return;
    setAuto(false);
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, ready, st.simulated]);
  // the practice prospect's rates and shipments, with a few of its invoices as the carriers would send them
  const samplePdfs = async () => {
    setErr(null);
    setStep('Making the sample PDFs…');
    const { samplePdfInvoices } = await import('@/kernel/prospectpdfsample');
    const p = sampleProspect(now);
    const bad = new Set(p.planted.filter((x) => ['base_overcharge', 'no_basis', 'total_mismatch', 'duplicate_line'].includes(x.kind)).map((x) => x.invoice));
    const pick = samplePdfInvoices(now).filter((x) => bad.has(x.invoice));
    const one = ['BHL', 'SAC', 'KRW'].flatMap((c) => pick.filter((x) => x.invoice.startsWith(c)).slice(0, c === 'KRW' ? 1 : 2));
    const slot = (name: string, rows: string[][], f: ProspectFile): Slot => ({ name, rows, map: prospectColumns(rows, f).map });
    set({ who: SAMPLE_PROSPECT, files: { rates: slot('sample-rate-sheet.xlsx', p.rates, 'rates'), shipments: slot('sample-shipments.xlsx', p.shipments, 'shipments') }, simulated: true, report: null });
    await openPdfs(one.map((x) => ({ name: x.name, blob: new Blob([x.bytes as BlobPart], { type: 'application/pdf' }) })), true);
  };
  // the practice prospect's invoices and shipments, with its rate sheet as the agreements its carriers would send
  const sampleRates = async () => {
    setErr(null);
    setStep('Making the sample PDFs…');
    const { sampleRatePdfs } = await import('@/kernel/prospectratespdfsample');
    const p = sampleProspect(now);
    const slot = (name: string, rows: string[][], f: ProspectFile): Slot => ({ name, rows, map: prospectColumns(rows, f).map });
    set({ who: SAMPLE_PROSPECT, files: { invoices: slot('sample-invoices.xlsx', p.invoices, 'invoices'), shipments: slot('sample-shipments.xlsx', p.shipments, 'shipments') }, simulated: true, report: null });
    await openPdfs(sampleRatePdfs(now).map((x) => ({ name: x.name, blob: new Blob([x.bytes as BlobPart], { type: 'application/pdf' }) })), true, 'rates');
  };
  const run = () => {
    setBusy(true);
    setErr(null);
    // let the button show that it is working before a big file is audited
    setTimeout(() => {
      try {
        const pack: ProspectPack = { lines: reads.invoices?.items ?? [], rates: reads.rates?.items ?? [], legs: reads.shipments?.items ?? [], simulated: st.simulated, files: ORDER.map((f) => st.files[f]?.name).filter(Boolean) as string[], ...(asksAll ? { listsAll: st.listsAll } : {}) };
        const audited = auditProspect(pack, Date.now());
        const report = words.ask && !st.files.rates ? withoutRates(audited) : audited;
        const say = (s: string) => {
          const t = plainly(words.rateSheet ? s.replaceAll('Prospect rate sheet', words.rateSheet) : s);
          return words.ask ? asking(t) : t;
        };
        set({
          ...kept,
          report: {
            ...report,
            findings: report.findings.map((f) => ({ ...f, evidence: say(f.evidence) })),
            queries: report.queries.map((q) => ({ ...q, why: say(q.why) })),
            unchecked: report.unchecked.map((u) => ({ ...u, reason: say(u.reason) })),
            uncheckedByReason: report.uncheckedByReason.map((u) => ({ ...u, reason: say(u.reason) })),
            assumptions: report.assumptions.map(say),
            coverage: report.coverage.map(say),
          },
        });
      } catch {
        setErr(words.failed);
      } finally {
        setBusy(false);
      }
    }, 20);
  };
  const report = st.report;
  const told = useRef(onReport);
  told.current = onReport;
  useEffect(() => {
    if (report) told.current?.();
  }, [report]);
  const clear = () => {
    setAsked(false);
    set({ who: '', files: {}, simulated: false, report: null });
  };

  // the columns asked for stay on the page until the file can be read, so the one being chosen does not go from under the hand
  const columnsAsked = useRef<Partial<Record<ProspectFile, { rows: unknown; keys: string[]; strange: boolean }>>>({});
  const columnsFor = (f: ProspectFile): string[] => {
    const [file, read] = [st.files[f], reads[f]];
    if (!file || !read || read.items.length) return delete columnsAsked.current[f], [];
    const before = columnsAsked.current[f];
    const keys = new Set(before?.rows === file.rows ? before.keys : []);
    // two heading rows, or one heading twice, are put right in the file and not by choosing
    if (read.errors.some((e) => /^(More than one possible header|Repeated column heading)/.test(e.msg))) return [];
    const missing = prospectMissing(file.rows, f, file.map);
    for (const x of PROSPECT_FIELDS[f].fields) if (missing.includes(x.label) || (read.refused && (read.refused.field === x.key || file.map[x.key] === read.refused.column))) keys.add(x.key);
    // not one heading was known when the file came: it is likely the wrong file
    const strange = file.bills ? false : before?.rows === file.rows ? before.strange : !!read.notBills || !Object.values(file.map).some(Boolean);
    columnsAsked.current[f] = { rows: file.rows, keys: [...keys], strange };
    return [...keys];
  };
  const onMap = (f: ProspectFile) => (map: SheetMapping) => set({ ...st, files: { ...st.files, [f]: { ...st.files[f]!, ...chooseColumn(st.files[f]!, map) } }, report: null, ...(f === 'rates' ? { listsAll: undefined } : {}) });
  const onRemove = (f: ProspectFile) => set({ ...st, files: { ...st.files, [f]: undefined }, report: null });
  const onListsAll = (listsAll: ListsAll) => set({ ...st, listsAll, report: null });
  const need: CheckParts['need'] = (f) => {
    const keys = columnsFor(f);
    const file = st.files[f];
    if (file && (keys.length || reads[f]?.notBills)) return { open: true, columns: true, body: <ColumnsNeeded key={file.name} f={f} name={file.name} rows={file.rows} map={file.map} keys={keys} gave={file.gave} not={reads[f]?.notBills} onBills={() => set({ ...st, files: { ...st.files, [f]: { ...file, bills: true } }, report: null })} refused={reads[f]?.refused} onMap={onMap(f)} another={columnsAsked.current[f]?.strange && <ChooseFile f={f} bare chosen fromPdf={false} busy={!!step} onOpen={(files) => openAll(f, files)} onRemove={() => onRemove(f)} />} /> };
    if (f === 'rates' && asksAll && !reads.rates?.refused) return { open: !st.listsAll, columns: false, body: <ListsAllQuestion value={st.listsAll} onAnswer={onListsAll} /> };
    return null;
  };
  // a file that is likely the wrong one is offered its button above the columns, and not a second time here
  const slot = (f: ProspectFile, bare = false) => bare && need(f)?.columns && columnsAsked.current[f]?.strange ? null : (
    <FileSlot key={f} f={f} bare={bare} onBills={() => set({ ...st, files: { ...st.files, [f]: { ...st.files[f]!, bills: true } }, report: null })} asked={bare && !!need(f)?.columns} help={f === 'shipments' ? words.shipments : undefined} slot={st.files[f]} result={reads[f]} asksAll={f === 'rates' && asksAll} listsAll={st.listsAll} onListsAll={onListsAll} busy={!!step} onOpen={(files) => openAll(f, files)} onReview={() => set({ ...st, ...(f === 'rates' ? { rateReview: st.files.rates?.agreements } : { review: st.files[f]?.pdf?.files }) })} onMap={onMap(f)} onRemove={() => onRemove(f)} />
  );
  const review = st.review && (
        <LoadAgain what="The page that shows what was read from your PDFs did not load." kept="Your files are still here.">
        <Suspense fallback={<Waiting className="p-5">Opening the rows…</Waiting>}>
          <PdfReview files={st.review} blobs={st.blobs ?? {}} replaces={st.files.invoices && !st.files.invoices.pdf ? st.files.invoices.name : undefined} onChange={(change) => set({ ...kept, review: change(kept.review ?? []) })} onConfirm={confirmPdfs} onCancel={() => set({ ...st, review: undefined })} />
        </Suspense>
        </LoadAgain>
  );
  const rateReview = st.rateReview && (
        <LoadAgain what="The page that shows the rates read from your PDFs did not load." kept="Your files are still here.">
        <Suspense fallback={<Waiting className="p-5">Opening the rates…</Waiting>}>
          <RatesReview files={st.rateReview} blobs={st.blobs ?? {}} replaces={st.files.rates && !st.files.rates.agreements ? st.files.rates.name : undefined} onChange={(change) => set({ ...kept, rateReview: change(kept.rateReview ?? []) })} onConfirm={confirmRates} onCancel={() => set({ ...st, rateReview: undefined })} />
        </Suspense>
        </LoadAgain>
  );
  const status = (
    <>
        {asked && <OwnOpen of={runSample} ask="Your own files are open. Open the made-up company’s instead?" keep="Keep my files" made="Open the made-up ones" onKeep={() => setAsked(false)} onMade={openSample} />}
        {step && (
          <Waiting inline className="text-small">
            {step}
          </Waiting>
        )}
        {err && <p className="text-[12.5px] text-red">{err}</p>}
    </>
  );
  const result = (
    <>
      {st.report && (
        <div ref={around} tabIndex={-1} className="outline-none">
          {st.report.held ? <Held h={st.report.held} twice={sentTwice(st.report)} /> : <Report onSaved={() => setSavedReport(st.report)} r={st.report} who={st.who.trim() || words.who.none} words={words} rates={!!st.files.rates} page={!!layout} next={next} from={st.files.invoices?.pdf?.from} />}
        </div>
      )}
    </>
  );
  if (layout)
    return (
      <>
        {layout({
          reads,
          files: Object.fromEntries(ORDER.flatMap((f) => (st.files[f] ? [[f, { name: st.files[f]!.name, examples: st.files[f]!.examples ?? 0, rows: st.files[f]!.rows, gave: st.files[f]!.gave }]] : []))),
          simulated: st.simulated,
          loaded,
          review,
          rateReview,
          status,
          who: st.who,
          setWho: (who) => set({ ...st, who }),
          ready,
          busy,
          reported: !!st.report,
          need,
          run,
          clear,
          slot: (f) => slot(f, true),
        })}
        {result}
      </>
    );
  return (
    <>
      {words.head}
      <section className="space-y-3 border-b border-line bg-bg px-5 py-4" aria-label={words.area}>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12.5px]">
            <span className="mr-2 text-muted">{words.who.label}</span>
            <input className="h-7 w-64 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" value={st.who} placeholder={words.who.hint} onChange={(e) => set({ ...st, who: e.target.value })} aria-label={words.who.name} />
          </label>
          {samples !== 'none' && <Btn onClick={sample}>{words.sample}</Btn>}
          {samples === 'all' && (
            <Btn onClick={samplePdfs} disabled={!!step}>
              Try sample PDF invoices
            </Btn>
          )}
          {samples === 'all' && (
            <Btn onClick={sampleRates} disabled={!!step}>
              Try sample PDF rates
            </Btn>
          )}
          {loaded && (
            <Btn kind="line" onClick={clear}>
              {words.clear}
            </Btn>
          )}
        </div>
        {st.simulated && <p className="text-[12px] text-amber">{words.made}</p>}
        {status}
      </section>

      <div className="grid gap-px border-b border-line bg-line lg:grid-cols-3">
        {ORDER.map((f) => slot(f))}
      </div>

      {review}

      {rateReview}

      <section className="flex flex-wrap items-center gap-3 border-b border-line bg-bg p-5">
        <Btn kind="solid" disabled={!ready || busy} onClick={run}>
          {busy ? 'Auditing…' : st.report ? 'Run the audit again' : 'Run the audit'}
        </Btn>
        {!ready && <span className="text-[12.5px] text-muted">{st.review || st.rateReview ? 'Confirm the rows read from the PDFs first.' : words.needs}</span>}
      </section>

      {result}
    </>
  );
}

/** The button for one file, and the way to take it out again. */
function ChooseFile({ f, bare, chosen, fromPdf, busy, onOpen, onRemove }: { f: ProspectFile; bare?: boolean; chosen: boolean; fromPdf: boolean; busy: boolean; onOpen: (files: File[]) => void; onRemove: () => void }) {
  const spec = PROSPECT_FIELDS[f];
  const takesPdf = f !== 'shipments';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className={cx('inline-flex cursor-pointer items-center rounded-[4px] border border-line bg-raise font-medium hover:bg-hover', bare ? 'min-h-11 px-4 text-body focus-within:ring-2 focus-within:ring-ai' : 'h-7 px-2.5 text-[12.5px]')}>
        {fromPdf ? 'Add PDFs or choose another file' : chosen ? 'Choose another file' : takesPdf ? 'Choose PDFs, or an Excel or CSV file' : 'Choose a file'}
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
      {chosen && (
        <button className="text-[12px] text-muted underline" onClick={onRemove}>
          Remove
        </button>
      )}
    </div>
  );
}
function FileSlot({ f, bare, onBills, asked, help, slot, result: read, asksAll, listsAll, onListsAll, busy, onOpen, onReview, onMap, onRemove }: { onBills: () => void; /** the page asks for its columns itself, above */ asked: boolean; asksAll: boolean; listsAll?: ListsAll; onListsAll: (a: ListsAll) => void; f: ProspectFile; bare?: boolean; help?: string; slot?: Slot; result: ProspectRead<unknown> | null; busy: boolean; onOpen: (files: File[]) => void; onReview: () => void; onMap: (m: SheetMapping) => void; onRemove: () => void }) {
  const spec = PROSPECT_FIELDS[f];
  const headers = useMemo(() => (slot ? prospectColumns(slot.rows, f).headers : []), [slot, f]);
  const missing = slot ? prospectMissing(slot.rows, f, slot.map) : [];
  const fromPdf = !!slot?.pdf || !!slot?.agreements;
  const refused = read?.refused;
  const readAs = read?.readAs;
  // a refused column is said once, by itself
  const result = read && { ...read, errors: withoutRefusal(read) };
  return (
    <section className={cx('space-y-2', !bare && 'bg-bg p-5')} aria-label={spec.label}>
      {!bare && <h2 className="text-section font-semibold">{spec.label}</h2>}
      {!bare && <p className="text-[12px] text-muted">{help ?? (f === 'shipments' ? spec.help : FILE_HELP[f])}</p>}
      <ChooseFile f={f} bare={bare} chosen={!!slot} fromPdf={fromPdf} busy={busy} onOpen={onOpen} onRemove={onRemove} />
      {slot && result && (
        <>
          {!asked && <p className={cx('text-[12.5px]', result.errors.length ? 'text-amber' : 'text-muted')} data-testid={`prospect-${f}-read`}>
            {slot.name}: {result.items.length.toLocaleString('en-IN')} of {result.rows.toLocaleString('en-IN')} rows read{result.errors.length ? `; ${result.errors.length.toLocaleString('en-IN')} problem${result.errors.length === 1 ? ', and that row is' : 's, and those rows are'} left out` : ''}
          </p>}
          {fromPdf && (
            <button className="text-[12px] text-muted underline" onClick={onReview}>
              See or change the rows
            </button>
          )}
          {readAs && !bare && <ReadAsLine r={readAs} />}
          {!bare && read?.notBills && (
            <button className="text-[12px] text-muted underline" onClick={onBills}>
              It is a list of bills
            </button>
          )}
          {!bare && <GaveWayNote f={f} gave={slot.gave} />}
          {refused && !bare && (
            <p className="text-body text-red" role="alert" data-testid={`refused-${f}`}>
              {refused.why} Choose another column for {labelOf(spec.fields.find((x) => x.key === refused.field)?.label ?? refused.field)}, below.
            </p>
          )}
          {asksAll && !refused && !bare && <ListsAllQuestion value={listsAll} onAnswer={onListsAll} />}
          {missing.length > 0 && !bare && <p className="text-[12.5px] text-red">Choose a column for {missing.map(labelOf).join(', ')}.</p>}
          {!fromPdf && !asked && <details open={missing.length > 0 || !!refused || undefined}>
            <summary className="cursor-pointer text-[12px] text-muted">Columns</summary>
            <div className="mt-2 grid gap-x-3 gap-y-1.5 sm:grid-cols-2">
              {spec.fields.map((fl) => (
                <ColumnSelect key={fl.key} field={fl} headers={headers} map={slot.map} wrong={(fl.required && !slot.map[fl.key]) || refused?.field === fl.key} onMap={onMap} />
              ))}
            </div>
          </details>}
          {result.errors.length > 0 && !asked && (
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
function Unclaimed({ r, ask }: { r: ProspectReport; ask: boolean }) {
  const lines = r.unchecked.filter((u) => u.expected != null);
  return (
    <>
      <p className="mt-3 text-small text-muted">{ask ? 'Not counted' : 'Not claimed'}: these agreements have a minimum charge we could not apply. Ask for its amount before raising these lines.</p>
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

async function downloadReport(r: ProspectReport, who: string, from: Record<number, string> | undefined, words: CheckWords, rates: boolean) {
  const X = await loadXlsx();
  const { dataLine } = words;
  const specs = (words.ask ? askSheets(r, who, from, words.limits, rates) : reportSheets(r, who, from)).map((s) => (dataLine && s.dataLine ? { ...s, dataLine } : s));
  const wb = toWorkbook(X, specs[0], r.generatedAt);
  for (const s of specs.slice(1)) {
    const one = toWorkbook(X, s, r.generatedAt);
    X.utils.book_append_sheet(wb, one.Sheets[one.SheetNames[0]], one.SheetNames[0]);
  }
  const buf = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const slug = who.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || (words.ask ? '' : 'prospect');
  saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `invoice-audit-${slug && `${slug}-`}${new Date(r.generatedAt).toISOString().slice(0, 10)}.xlsx`);
}

/** "5 Dec 2026", the day in India, as in the Excel file. */
const full = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const th = 'py-1 pr-3 text-left font-normal text-[11.5px] text-muted';
const td = 'py-1 pr-3 align-top';

function Report({ onSaved, r, who, from, words, rates, page: public_, next }: { onSaved: () => void; page: boolean; next?: CheckOptions['next']; r: ProspectReport; who: string; from?: Record<number, string>; words: CheckWords; rates: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const [all, setAll] = useState(false);
  const shown = all ? r.findings : r.findings.slice(0, 100);
  const ask = !!words.ask;
  // a report made in January is mostly about last year: its dates carry the year, and so do the lines when the invoices span two
  const on = r.period && full(r.period.from).slice(-4) !== full(r.period.to).slice(-4) ? full : day;
  const kinds: { kind: string; label: string; n: number; inr: number }[] = ask ? askKinds(r.findings) : r.byKind.filter((x) => x.n);
  const title = (f: ProspectReport['findings'][number]) => (ask ? askTitle(f) : FINDING_LABEL[f.kind]);
  const amount = ask ? 'To ask about' : 'Recoverable';
  const terms = useMemo(() => termsIn([...r.findings.map((f) => `${f.charge} ${title(f)} ${f.evidence}`), ...r.queries.map((q) => q.why), ...r.uncheckedByReason.map((u) => u.reason)].join(' ')), [r]);
  const buttons = (
    <div className="flex flex-wrap items-center gap-2">
      <Btn kind="solid" onClick={() => { printEl(page.current); onSaved(); }}>
        Print or save as PDF
      </Btn>
      <ExportXlsx label="Download Excel" save={() => downloadReport(r, who, from, words, rates)} onDone={onSaved} />
      <span className="text-[12px] text-muted">The PDF lists every finding; Excel also lists every line {ask && !rates ? 'whose price was not compared' : 'not checked'}.</span>
    </div>
  );
  return (
    <section className="bg-bg p-5" aria-label={ask ? 'What to ask about' : 'Recovery report'}>
      {!next && <div className="mb-3">{buttons}</div>}
      <div ref={page} className="mx-auto max-w-[1000px] rounded-[4px] border border-line bg-panel p-6 print:border-0 print:p-0" data-testid="prospect-report">
        <header className="border-b border-line pb-3">
          <h2 className="text-[18px] font-semibold">Freight invoice audit{who && ` for ${who}`}</h2>
          <p className="text-[12.5px] text-muted">
            {r.period ? `Invoices dated ${full(r.period.from)} to ${full(r.period.to)}` : 'No invoice dates'} · prepared {full(r.generatedAt)} · {r.counts.invoices.toLocaleString('en-IN')} invoice{r.counts.invoices === 1 ? '' : 's'} from {r.counts.carriers} carrier{r.counts.carriers === 1 ? '' : 's'}
          </p>
          {r.simulated && <p className="mt-1 text-[12.5px] font-medium text-amber">Sample data: every carrier, invoice and rate here is made up for practice. These are not real savings.</p>}
          <p className="mt-2 text-[14px]" data-testid="prospect-headline">
            {ask ? askHeadline(r, rates) : `${headline(r)}${rates ? ', as the contract supports it.' : '. No agreed rates were given, so this is only what the invoices show by themselves: charges billed twice, sums that do not add up and tax errors. No price was compared.'}`}
          </p>
        </header>

        <div className={cx('my-3 grid rounded-[4px] border border-line md:grid-cols-4', public_ ? 'grid-cols-2 print:!grid-cols-2' : 'grid-cols-1 min-[480px]:grid-cols-2')} data-testid="prospect-figures">
          {ask && !r.recoverableInr ? (
            <Stat label="What was found" value={nothingFound(r, rates)} sub={r.queries.length ? 'see what is also worth a look, below' : !rates ? 'in the bills themselves' : r.cannotSay ? 'the reasons are below' : 'in the lines that could be checked'} />
          ) : ask ? (
            <Stat label="To ask about" value={inr(r.recoverableInr)} sub={r.recoverableRateSheetInr ? `${inr(r.recoverableRateSheetInr)} of it holds only if your rates list every charge you agreed` : rates ? 'from the rates you gave and the invoices themselves' : 'from the invoices themselves'} tone={r.recoverableInr ? 'red' : undefined} />
          ) : (
            <Stat label={rates ? 'Recoverable on the contract' : 'Recoverable from the invoices alone'} value={inr(r.recoverableInr)} sub={r.recoverableRateSheetInr ? `${inr(r.recoverableRateSheetInr)} of it rests on the rate sheet listing every allowed charge` : 'from the rate cards and the invoices themselves'} tone={r.recoverableInr ? 'red' : 'ok'} />
          )}
          <Stat label="Billed" value={inr(r.billedInr)} sub={`${r.counts.lines.toLocaleString('en-IN')} invoice line${r.counts.lines === 1 ? '' : 's'}`} />
          {ask && !rates ? <Stat label="Looked at" value={looked(r)} sub={testedShort(r)} /> : ask ? <Stat label="Lines" value={askLines(r).count} sub={askLines(r).what} /> : (
            <Stat label="Lines with a finding" value={r.lineErrors.n ? `${Math.round((r.lineErrors.k / r.lineErrors.n) * 1000) / 10}%` : '–'} sub={r.lineErrors.text} />
          )}
          {ask && !rates ? <Stat label="Not compared" value="Prices" sub="no agreed rates were given" /> : <Stat label="Not checked" value={inr(r.uncheckedInr)} sub={ask && !r.unchecked.length ? 'every line was checked' : `${r.unchecked.length.toLocaleString('en-IN')} line${r.unchecked.length === 1 ? '' : 's'}; the reasons are below`} tone={r.uncheckedInr ? 'amber' : undefined} />}
        </div>

        {next && <div className="border-b border-line pb-4 print:hidden">{next(buttons)}</div>}

        <h3 className="mt-4 text-[13px] font-semibold">{ask ? 'What to ask about' : 'What can be recovered'}</h3>
        {kinds.length ? (
          <table className="mt-1 w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Finding</th>
                <th className={cx(th, 'text-right')}>Lines</th>
                <th className={cx(th, 'text-right')}>{amount}</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map((x) => (
                <tr key={x.label} className="tnum border-b border-line2">
                  <td className={td}>
                    {x.label}
                    {r.common?.filter((c) => c.kind === x.kind).map((c) => <div key={c.kind} className="max-w-[60ch] text-muted" data-testid="common">{c.text}</div>)}
                  </td>
                  <td className={cx(td, 'text-right')}>{x.n.toLocaleString('en-IN')}</td>
                  <td className={cx(td, 'text-right')}>{inr(x.inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[12.5px] text-muted">{ask ? r.cannotSay ? r.cannotSay : `${r.queries.length ? 'No clear mistake' : 'Nothing to ask about'} was found in the lines that could be checked.` : 'Nothing billed above what the contract supports was found in the lines that could be checked.'}</p>
        )}

        {r.findings.length > 0 && (
          <>
            <h3 className="mt-5 text-[13px] font-semibold">Each finding, with its evidence</h3>
            {public_ && (
              // on a phone each finding is a card: the table would leave its evidence off the side of the screen
              <ul className="mt-1 md:hidden print:hidden" aria-label="Findings, one by one">
                {shown.map((f) => (
                  <li key={f.id} className="tnum border-b border-line2 py-2.5 text-body">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-semibold">{title(f)}</span>
                      <span className="shrink-0 font-semibold">{money(f.recoverable, f.ccy)}</span>
                    </div>
                    <div className="text-muted">
                      {f.carrier}, {f.invoice}, {on(f.date)}. {f.ref && <span className="mono">{f.ref}</span>} {f.charge}, billed {money(f.billed, f.ccy)}
                    </div>
                    <div>{f.evidence}</div>
                    <div className="text-small text-muted">Row {f.row} of the invoice file</div>
                  </li>
                ))}
              </ul>
            )}
            <table className={cx('mt-1 w-full text-[12px]', public_ && 'max-md:!hidden print:!table')} aria-label="Findings">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Carrier and invoice</th>
                  <th className={th}>Reference and charge</th>
                  <th className={cx(th, 'text-right')}>Billed</th>
                  <th className={cx(th, 'text-right')}>{amount}</th>
                  <th className={th}>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.id} className="tnum border-b border-line2">
                    <td className={td}>
                      {f.carrier}
                      <div className="text-muted">
                        {f.invoice} · {on(f.date)}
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
                      <span className="font-medium">{title(f)}.</span> {f.evidence}
                      {f.basis === 'ratesheet' && <span className="text-muted"> {ask ? 'Holds if your rates list every charge you agreed.' : 'Holds if the rate sheet lists every charge the contract allows.'}</span>}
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
            <h3 className="mt-5 text-[13px] font-semibold">{ask ? 'Also worth a look' : 'Worth asking about'}</h3>
            <p className="text-[12px] text-muted">Not added to the {ask ? 'amount to ask about' : 'recoverable amount'}{r.queriesInr ? `: ${inr(r.queriesInr)} on invoices that look like another` : ''}.</p>
            <table className="mt-1 w-full text-[12px]" aria-label={ask ? 'Also worth a look' : 'Worth asking about'}>
              <tbody>
                {r.queries.slice(0, 60).map((q) => (
                  <tr key={q.id} className="tnum border-b border-line2">
                    <td className={td}>
                      {q.carrier || 'The file as a whole'}
                      {q.invoice && <div className="text-muted">{q.invoice} · {on(q.date)}</div>}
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

        <h3 className="mt-5 text-[13px] font-semibold">What was checked</h3>
        <table className="mt-1 w-full text-[12.5px]" aria-label="What was checked">
          <tbody>
            {testedOn(r).map((x) => (
              <tr key={x.what} className="tnum border-b border-line2">
                <td className={td}>{x.what}</td>
                <td className={cx(td, 'text-right')}>{x.n === tested(r).bills ? `${x.n === 1 ? 'the' : 'all'} ${looked(r).replace(/^1 /, '')}` : `${x.n.toLocaleString('en-IN')} of ${looked(r)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3 className="mt-5 text-[13px] font-semibold">{ask && !rates ? 'Prices not compared' : 'What could not be checked'}</h3>
        {r.uncheckedByReason.length ? (
          <table className="mt-1 w-full text-[12.5px]" aria-label="Not checked">
            <tbody>
              {r.uncheckedByReason.map((u) => (
                <tr key={u.reason} className="tnum border-b border-line2">
                  <td className={td}>{u.reason}</td>
                  <td className={cx(td, 'text-right')}>{u.n.toLocaleString('en-IN')} line{u.n === 1 ? '' : 's'}</td>
                  <td className={cx(td, 'text-right')}>{inr(u.inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-[12.5px] text-muted">{ask && !rates ? 'No line needed a price.' : `Every line was checked against ${ask ? 'the rates you gave' : 'the contract'}.`}</p>
        )}
        {r.unchecked.some((u) => u.expected != null) && <Unclaimed r={r} ask={ask} />}

        <h3 className="mt-5 text-[13px] font-semibold">By carrier</h3>
        <table className="mt-1 w-full text-[12.5px]" aria-label="By carrier">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Carrier</th>
              <th className={cx(th, 'text-right')}>Invoices</th>
              <th className={cx(th, 'text-right')}>Billed</th>
              <th className={cx(th, 'text-right')}>{amount}</th>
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

        {!!words.limits?.length && (
          <>
            <h3 className="mt-5 text-[13px] font-semibold">What this can’t tell you</h3>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-body">
              {words.limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </>
        )}

        {public_ && terms.length > 0 && (
          <>
            <h3 className="mt-5 text-[13px] font-semibold">Freight words in this report</h3>
            <dl className="mt-1 space-y-1 text-small">
              {terms.map((t) => (
                <div key={t.term}>
                  <dt className="inline font-medium">{t.term}: </dt>
                  <dd className="inline text-muted">{t.means}.</dd>
                </div>
              ))}
            </dl>
          </>
        )}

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
