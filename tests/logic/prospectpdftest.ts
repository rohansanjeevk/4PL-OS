// Carrier invoices as PDFs in the free audit (#1349), with made-up invoices only: the practice prospect's six months drawn
// as PDFs give the same findings as its Excel file; other layouts (one column per charge, tax columns, several invoices in
// a file, a credit note, a heading over two lines) read into the right rows; what cannot be read is refused with a reason;
// and a row nobody ticked, or a total that does not add up, never reaches the audit.
import { ok, done } from './_ok';
import { placedPages } from './_pdf';
import { pdfFromPages, samplePdfInvoices, type Drawn } from '../../src/kernel/prospectpdfsample';
import { addPdfFiles, blankLine, canConfirm, cellOf, checkPdf, NOT_AN_INVOICE, pdfRows, POOR_SCAN, readInvoicePdf, totalUsed, type PdfFile, type PdfInvoice, type PlacedPage } from '../../src/kernel/prospectpdf';
import { auditProspect, guessProspect, readProspectInvoices, type ProspectReport } from '../../src/kernel/prospect';
import { sampleProspect } from '../../src/kernel/prospectsample';

const now = Date.UTC(2026, 11, 19, 6, 30);
const readPdf = async (name: string, bytes: Uint8Array) => readInvoicePdf(name, await placedPages(bytes));
/** A page from rows of text at fixed places: [y, [x, text], ...]; a negative x is a right edge. */
const page = (...rows: [number, ...[number, string][]][]): Drawn[] => rows.flatMap(([y, ...cells]) => cells.map(([x, t]) => ({ t, x: Math.abs(x), y, right: x < 0, size: y < 60 ? 16 : 9 })));
const amounts = (inv?: PdfInvoice) => (inv?.lines ?? []).map((l) => `${l.cells.charge}=${l.cells.amount}`).join('; ');

// ---- the whole practice prospect, as PDFs and as Excel ----
const pack = sampleProspect(now);
const files: PdfFile[] = [];
const samples = samplePdfInvoices(now);
for (const s of samples) files.push(await readPdf(s.name, s.bytes));
ok('every sample PDF is read as one invoice', files.every((f) => !f.refused && f.invoices.length === 1), files.filter((f) => f.invoices.length !== 1).map((f) => `${f.name}: ${f.refused}`).join('; '));
const short = files.filter((f, i) => f.invoices[0]?.lines.length !== samples[i].rows.length);
ok('every charge on every PDF is a row, and nothing else is', !short.length, short.slice(0, 4).map((f) => `${f.name}: ${amounts(f.invoices[0])}`).join(' | '));
const all = files.flatMap((f) => f.invoices);
const blocked = all.filter((i) => !canConfirm([i]));
ok('a clean PDF needs nothing typed in', !blocked.length, blocked.slice(0, 3).map((i) => `${i.file}: ${JSON.stringify(checkPdf(i))}`).join(' | '));
const off = all.filter((i) => checkPdf(i).adds === false);
const planted = pack.planted.filter((p) => p.kind === 'total_mismatch').map((p) => p.invoice);
ok('the one invoice whose total is wrong is pointed out, and no other', off.length === planted.length && off.every((i) => planted.includes(i.head.invoice!)), off.map((i) => `${i.file} ${JSON.stringify(checkPdf(i))}`).join('; '));

const viaExcel = auditProspect({ ...guessProspect(pack, true) }, now);
const auditPdf = (invoices: PdfInvoice[]) => {
  const t = pdfRows(invoices);
  const read = readProspectInvoices(t.rows, t.map);
  return { read, t, report: auditProspect({ ...guessProspect(pack, true), lines: read.items }, now) };
};
// a person looked at the page and said the printed total really is that
const confirmed = all.map((i) => (off.includes(i) ? { ...i, useTotal: true } : i));
const viaPdf = auditPdf(confirmed);
const list = (r: ProspectReport) => r.findings.map((f) => [f.kind, f.invoice, f.ref, f.billed.toFixed(2), f.recoverable.toFixed(2), f.ccy].join(' ')).sort();
const a = list(viaExcel);
const b = list(viaPdf.report);
ok('the PDFs give the same findings as the same invoices in Excel', a.length > 10 && JSON.stringify(a) === JSON.stringify(b), `Excel only: ${a.filter((x) => !b.includes(x)).slice(0, 5).join(' | ')}; PDF only: ${b.filter((x) => !a.includes(x)).slice(0, 5).join(' | ')}`);
ok('and the same amounts billed, recoverable and not checked', viaExcel.recoverableInr === viaPdf.report.recoverableInr && Math.abs(viaExcel.billedInr - viaPdf.report.billedInr) < 1 && viaExcel.unchecked.length === viaPdf.report.unchecked.length && viaExcel.queries.length === viaPdf.report.queries.length, `${viaExcel.billedInr} ${viaPdf.report.billedInr}; ${viaExcel.unchecked.length} ${viaPdf.report.unchecked.length}; ${viaExcel.queries.length} ${viaPdf.report.queries.length}`);
ok('every row says which file and page it came from', viaPdf.read.items.every((l) => /^sample-.*\.pdf, page \d+$/.test(viaPdf.t.from[l.row] ?? '')), viaPdf.t.from[2]);

// ---- what a person leaves out never reaches the audit ----
const first = all[0];
const cut: PdfInvoice = { ...first, lines: first.lines.map((l, i) => ({ ...l, use: i !== 0 })) };
const cutRows = auditPdf([cut]);
ok('a row with no tick is not in the rows the audit gets', cutRows.read.items.length === first.lines.length - 1 && !cutRows.read.items.some((l) => l.charge === first.lines[0].cells.charge));
ok('and the invoice’s total goes with it, so it is not taken for a wrong total', totalUsed(cut) === '' && !cutRows.report.findings.some((f) => f.kind === 'arithmetic'));
const missed: PdfInvoice = { ...first, lines: first.lines.slice(1) };
ok('a charge the reader missed shows as lines that do not add up, and the total is not audited until someone says so', checkPdf(missed).adds === false && totalUsed(missed) === '' && totalUsed({ ...missed, useTotal: true }) === first.head.total);
const added: PdfInvoice = { ...missed, lines: [...missed.lines, blankLine(missed)] };
ok('a line added by hand must be filled in before it can be confirmed', !canConfirm([added]) && checkPdf(added).lines[added.lines[added.lines.length - 1].id]?.length === 2, JSON.stringify(checkPdf(added)));
ok('nothing ticked is nothing to confirm', !canConfirm([{ ...first, lines: first.lines.map((l) => ({ ...l, use: false })) }]));

// ---- one column per charge, as transporters bill ----
const pivot = (
  await readPdf(
    'pivot.pdf',
    pdfFromPages([
      page(
        [40, [40, 'Sahyadri Transport Co']],
        [80, [40, 'Bill No. ST-77'], [330, 'Date'], [380, '14/10/2026']],
        [110, [40, 'Sr No'], [80, 'LR No'], [140, 'From'], [210, 'To'], [280, 'Vehicle Type'], [-400, 'Freight'], [-460, 'Loading'], [-555, 'Total']],
        [124, [40, '1'], [80, 'ST9001'], [140, 'Pune'], [210, 'Chakan'], [280, '32 ft MXL'], [-400, '21,000.00'], [-460, '500.00'], [-555, '21,500.00']],
        [138, [40, '2'], [80, 'ST9002'], [140, 'Pune'], [210, 'Chakan'], [280, '32 ft MXL'], [-400, '20,000.00'], [-460, '0.00'], [-555, '20,000.00']],
        [160, [280, 'Total'], [-555, '41,500.00']],
        [180, [40, 'Amount in words: Rupees forty one thousand five hundred only']],
      ),
    ]),
  )
).invoices[0];
ok('one column per charge: each amount is its own line, and a zero or the line total is not', amounts(pivot) === 'Freight=21,000.00; Loading=500.00; Freight=20,000.00', amounts(pivot));
ok('its number, date, total and references are read', pivot?.head.invoice === 'ST-77' && pivot.head.date === '14/10/2026' && pivot.head.total === '41,500.00' && pivot.lines[0].cells.ref === 'ST9001' && pivot.lines[2].cells.origin === 'Pune' && checkPdf(pivot).adds === true && canConfirm([pivot]), JSON.stringify([pivot?.head, checkPdf(pivot)]));

// ---- tax in its own columns, a two-line heading, a description that runs on ----
const taxed = (
  await readPdf(
    'taxed.pdf',
    pdfFromPages([
      page(
        [40, [40, 'Coastal Clearing and Freight LLP']],
        [80, [40, 'Tax Invoice No'], [200, 'Invoice Date']],
        [92, [40, 'CC/26/118'], [200, '5th December 2026']],
        [110, [40, 'POL: Nhava Sheva'], [200, 'POD: Shanghai'], [360, 'B/L No: BHLSHA88121']],
        [140, [40, 'Description of'], [260, 'SAC'], [-380, 'Taxable'], [-450, 'CGST'], [-505, 'SGST'], [-565, 'Total']],
        [150, [40, 'services'], [-380, 'value']],
        [166, [40, 'Terminal handling charges'], [260, '996511'], [-380, '8,000.00'], [-450, '720.00'], [-505, '720.00'], [-565, '9,440.00']],
        [180, [40, 'Documentation fee for export'], [260, '996511'], [-380, '2,000.00'], [-450, '180.00'], [-505, '180.00'], [-565, '2,360.00']],
        [190, [40, 'shipping bill']],
        [210, [260, 'Grand Total (INR)'], [-565, '11,800.00']],
        [240, [40, 'GSTIN: 27AAAAA0000A1Z5'], [260, 'Due date: 04 Jan 2027']],
      ),
    ]),
  )
).invoices[0];
ok('tax columns are added up into one tax line each, on the value before tax', amounts(taxed) === 'Terminal handling charges=8,000.00; Documentation fee for export shipping bill=2,000.00; CGST=900.00; SGST=900.00', amounts(taxed));
ok('a label over its value, and a day written 5th December 2026', taxed?.head.invoice === 'CC/26/118' && taxed.head.date === '5 December 2026' && taxed.head.ref === 'BHLSHA88121' && taxed.head.origin === 'Nhava Sheva' && taxed.head.currency === 'INR' && checkPdf(taxed).adds === true && canConfirm([taxed]), JSON.stringify([taxed?.head, checkPdf(taxed)]));

const incl = (await readPdf('incl.pdf', pdfFromPages([page([40, [40, 'Coastal Clearing LLP']], [80, [40, 'Invoice No: CC-2'], [300, 'Invoice Date: 05-12-2026']], [120, [40, 'Particulars'], [-450, 'IGST'], [-555, 'Total']], [134, [40, 'Terminal handling'], [-450, '1,440.00'], [-555, '9,440.00']])]))).invoices[0];
ok('when only amounts with tax in them are printed, that is said and no tax line is made up', amounts(incl) === 'Terminal handling=9,440.00' && incl.notes.some((x) => /have tax in them/.test(x)), JSON.stringify([amounts(incl), incl.notes]));

// ---- several invoices in one file, no table heading, dollars ----
const simple = (no: string, amt: string) => page([40, [40, 'Sea Star Lines']], [80, [40, `Invoice No: ${no}`], [300, 'Invoice Date: Dec 5, 2026']], [94, [40, 'Container: BHLU 821941 6'], [300, 'Shanghai to Nhava Sheva']], [108, [40, 'Route: Shanghai to Nhava Sheva']], [130, [40, 'Ocean freight 40HC'], [-555, `USD ${amt}`]], [144, [40, 'Bunker surcharge'], [-555, 'USD 120.00']], [170, [40, 'Total due'], [-555, `USD ${(Number(amt.replace(',', '')) + 120).toFixed(2)}`]]);
const two = await readPdf('two.pdf', pdfFromPages([simple('SS-1', '1,700.00'), simple('SS-2', '1,900.00')]));
ok('a file with two invoices gives two, each with its own page', two.invoices.length === 2 && two.invoices[1].head.invoice === 'SS-2' && two.invoices[1].pages.join() === '2' && two.invoices[0].pages.join() === '1');
ok('charges with no table heading are read, in dollars', amounts(two.invoices[0]) === 'Ocean freight 40HC=USD 1,700.00; Bunker surcharge=USD 120.00' && two.invoices[0].head.currency === 'USD' && two.invoices[0].head.origin === 'Shanghai' && two.invoices[0].head.date === '5 Dec 2026' && canConfirm(two.invoices), JSON.stringify([amounts(two.invoices[0]), two.invoices[0].head, checkPdf(two.invoices[0])]));

// ---- a credit note, and two currencies with nothing said ----
const credit = (await readPdf('credit.pdf', pdfFromPages([page([40, [40, 'Sea Star Lines']], [70, [40, 'CREDIT NOTE']], [84, [40, 'Credit Note No: CN-9'], [300, 'Date: 11-12-2026'], [430, 'Original Invoice No: SS-1']], [98, [40, 'Route: Shanghai to Nhava Sheva'], [300, 'Container: BHLU8219416']], [120, [40, 'Description'], [-555, 'Amount (USD)']], [134, [40, 'Ocean freight 40HC'], [-555, '200.00']], [160, [40, 'Total'], [-555, '200.00']])]))).invoices[0];
ok('a credit note’s amounts become credits, under its own number', credit?.head.invoice === 'CN-9' && credit.lines[0].cells.amount === '-200.00' && credit.head.currency === 'USD' && checkPdf(credit).adds === true && canConfirm([credit]) && auditPdf([credit]).read.items[0].amount === -200, JSON.stringify([credit?.head, amounts(credit), checkPdf(credit)]));
const mixed = (await readPdf('mixed.pdf', pdfFromPages([page([40, [40, 'Sea Star Lines']], [84, [40, 'Invoice No: SS-7'], [300, 'Invoice Date: 11-12-2026']], [98, [40, 'Route: Shanghai to Nhava Sheva'], [300, 'Container: BHLU8219416']], [120, [40, 'Description'], [-555, 'Amount']], [134, [40, 'Ocean freight 40HC'], [-555, '1,700.00']], [160, [40, 'Total'], [-555, '1,700.00']], [190, [40, 'Pay in USD, or in INR at the day rate']])]))).invoices[0];
ok('two currencies and none stated: a person has to say which', !!mixed.askCurrency && !canConfirm([mixed]) && canConfirm([{ ...mixed, head: { ...mixed.head, currency: 'USD' } }]), JSON.stringify([mixed.head, checkPdf(mixed)]));

// ---- what is not on the page is asked for, not made up ----
const bare = (await readPdf('bare.pdf', pdfFromPages([page([84, [40, 'Invoice No: X-1']], [120, [40, 'Description'], [-555, 'Amount']], [134, [40, 'Freight'], [-555, '1,700.00']], [148, [40, 'Toll'], [-555, '90.00']])]))).invoices[0];
ok('a carrier, date and lane the PDF does not give stay empty and stop the confirmation', !bare.head.carrier && !bare.head.date && !cellOf(bare, bare.lines[0], 'origin') && !canConfirm([bare]) && ['carrier', 'origin', 'destination'].every((w) => checkPdf(bare).head.some((x) => x.includes(w))) && checkPdf(bare).head.some((x) => /invoice date/.test(x)), JSON.stringify([bare.head, checkPdf(bare)]));

// ---- refused, with a reason ----
const letter = await readPdf('letter.pdf', pdfFromPages([page([40, [40, 'Sea Star Lines']], [90, [40, 'Dear customer, our rates change on 1 January 2027.']], [104, [40, 'Call us with any question.']])]));
ok('a PDF that is not an invoice is refused with a reason', letter.refused === NOT_AN_INVOICE && !letter.invoices.length, JSON.stringify(letter));
const scan = (conf: number, words = ['Invoice', 'No:', 'SC-1', 'Freight', '1,700.00']): PlacedPage[] => [{ page: 1, via: 'ocr', items: words.map((s, i) => ({ s, x: 40 + i * 60, y: 90, w: 50, h: 9, conf })) }];
ok('a scan too poor to read says so', readInvoicePdf('blur.pdf', scan(0.3)).refused === POOR_SCAN && readInvoicePdf('empty.pdf', scan(0.9, [])).refused === POOR_SCAN);
const scanned = files.length ? readInvoicePdf('scan.pdf', (await placedPages(samples[0].bytes)).map((p) => ({ ...p, via: 'ocr' as const, items: p.items.map((x) => ({ ...x, conf: x.s === 'BAF' ? 0.5 : 0.93 })) }))) : undefined;
ok('a readable scan is read, says it is one, and marks the row it was unsure of', !scanned?.refused && !!scanned?.notes.some((x) => /scan/.test(x)) && scanned.invoices[0].lines.filter((l) => l.unsure).length === 1, JSON.stringify(scanned?.notes));
const again = addPdfFiles([files[0]], [{ ...(await readPdf('copy of it.pdf', samples[0].bytes)) }]);
ok('a second copy of one document is counted once, and says so', again.length === 2 && !again[1].invoices.length && /same document as sample-BHL/.test(again[1].refused ?? ''), again[1]?.refused);
done();
