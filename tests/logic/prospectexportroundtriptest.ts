import { ok, done } from './_ok';
import * as X from 'xlsx';
import { sampleProspect } from '../../src/kernel/prospectsample';
import { auditProspect, guessProspect, reportSheets } from '../../src/kernel/prospect';
import { exportColumns, sheetDate, sheetNum, toRecords, toWorkbook, INTERNAL_WORDS } from '../../src/kernel/sheets';
import { readFileSheets } from '../../src/ui/xlsx';

const now = Date.UTC(2026, 11, 20, 6);
const sample = sampleProspect(now);
const pack = guessProspect(sample, true, ['synthetic-invoices.csv', 'synthetic-rates.csv']);
const report = auditProspect(pack, now), specs = reportSheets(report, 'Practice');
const wb = toWorkbook(X, specs[0], now);
for (const s of specs.slice(1)) { const one = toWorkbook(X, s, now); X.utils.book_append_sheet(wb, one.Sheets[one.SheetNames[0]], one.SheetNames[0]); }
const bytes = X.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
const workbook = await readFileSheets(new File([bytes], 'practice-report.xlsx'));
ok('all exported sheets read through the app importer', workbook.length === specs.length && workbook.every((w, i) => w.name === specs[i].title));
for (const [i, sheet] of workbook.entries()) {
  const spec = specs[i], cols = exportColumns(spec), data = toRecords(sheet.rows);
  ok(`${sheet.name}: headings and simulated label survive Excel`, data.headers.join('|') === cols.map(c => c.label).join('|') && sheet.rows.slice(0, 4).some(r => r[0].startsWith('Simulated data')));
  ok(`${sheet.name}: no internal headings appear`, data.headers.every(h => !INTERNAL_WORDS.test(h)));
  const csv = X.utils.sheet_to_csv(wb.Sheets[sheet.name]);
  const [csvSheet] = await readFileSheets(new File([csv], 'practice-report.csv'));
  const readCsv = toRecords(csvSheet.rows);
  ok(`${sheet.name}: a CSV made from the sheet reads back with headings and simulated label`, readCsv.headers.join('|') === data.headers.join('|') && csvSheet.rows.slice(0, 4).some(r => r[0].startsWith('Simulated data')));
}
const f = report.findings[0], source = sample.invoices[f.row - 1];
const findings = toRecords(workbook.find(w => w.name === 'Findings')!.rows).records;
const exported = findings.find(x => x.r['Invoice'] === f.invoice && Number(x.r['Row in the invoice file']) === f.row)!;
ok('a finding points to its source invoice row and retains its currency and amount', !!f && source[0] === f.invoice && exported.r['Currency'] === f.ccy && sheetNum(exported.r['Billed']) === f.billed);
ok('the workbook invoice date matches its source India calendar day', sheetDate(exported.r['Invoice date (India)']) === sheetDate(source[2]));
const csvFindings = await readFileSheets(new File([X.utils.sheet_to_csv(wb.Sheets.Findings)], 'findings.csv'));
const csvRecord = toRecords(csvFindings[0].rows).records.find(x => x.r['Invoice'] === f.invoice && Number(x.r['Row in the invoice file']) === f.row)!;
ok('the CSV invoice date, currency, amount and source row survive import', sheetDate(csvRecord.r['Invoice date (India)']) === sheetDate(source[2]) && csvRecord.r['Currency'] === f.ccy && sheetNum(csvRecord.r['Billed']) === f.billed);
const query = report.queries[0], querySource = sample.invoices[query.row! - 1];
const queryRows = toRecords(workbook.find(w => w.name === 'Worth asking about')!.rows).records;
const queryExport = queryRows.find(x => x.r.Invoice === query.invoice && x.r.Reference === query.ref)!;
const [queryCsv] = await readFileSheets(new File([X.utils.sheet_to_csv(wb.Sheets['Worth asking about'])], 'query.csv'));
const queryCsvRow = toRecords(queryCsv.rows).records.find(x => x.r.Invoice === query.invoice && x.r.Reference === query.ref)!;
ok('a query date retains its invoice calendar day in Excel and CSV', !!query && sheetDate(queryExport.r['Invoice date (India)']) === sheetDate(querySource[2]) && sheetDate(queryCsvRow.r['Invoice date (India)']) === sheetDate(querySource[2]));
const creditRows = [['Invoice','Carrier','Invoice date','Reference','Origin','Destination','Charge','Amount','Currency'], ['SIM-CREDIT','Practice carrier','21/12/2026','REF-C','Alpha','Beta','freight','-1200','INR']];
const rateRows = [['Carrier','Origin','Destination','Rate'], ['Practice carrier','Alpha','Beta','1000']];
const credit = auditProspect(guessProspect({ invoices: creditRows, rates: rateRows }, true), now);
const summary = toWorkbook(X, reportSheets(credit, 'Practice')[0], now), creditBytes = X.write(summary, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
const [creditSheet] = await readFileSheets(new File([creditBytes], 'credit.xlsx'));
const billed = toRecords(creditSheet.rows).records.find(x => x.r.Item === 'Billed');
const [creditCsv] = await readFileSheets(new File([X.utils.sheet_to_csv(summary.Sheets[summary.SheetNames[0]])], 'credit.csv'));
const billedCsv = toRecords(creditCsv.rows).records.find(x => x.r.Item === 'Billed');
ok('a negative synthetic billed amount retains its sign and INR heading in Excel and CSV', credit.billedInr === -1200 && sheetNum(billed?.r['Amount ₹']) === -1200 && sheetNum(billedCsv?.r['Amount ₹']) === -1200);
done();
