import { ok, done } from './_ok';
import * as X from 'xlsx';
import { guessMapping, missingFields, sheetRows } from '../../src/kernel/sheets';
import { PROSPECT_FIELDS, prospectTable, readProspectInvoices } from '../../src/kernel/prospect';
const ws = X.utils.aoa_to_sheet([
  ['Invoice', '', '', '', 'Route', '', 'Line', ''],
  ['No', 'Carrier', 'Date', 'Reference', 'Origin', 'Destination', 'Charge', 'Amount'],
  ['SIM-1', 'Practice carrier', '21/12/2026', 'REF-1', 'Alpha', 'Beta', 'freight', 1200],
]);
ws['!merges'] = [X.utils.decode_range('A1:D1'), X.utils.decode_range('E1:F1'), X.utils.decode_range('G1:H1')];
const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Invoices');
const back = X.read(X.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array', cellDates: true });
const rows = sheetRows(X, back.Sheets.Invoices), table = prospectTable(rows, 'invoices');
const map = guessMapping(table.headers, PROSPECT_FIELDS.invoices.fields);
ok('individual headings under merged groups are read, with No under Invoice taken as the bill number', !!map.invoice && !missingFields(map, PROSPECT_FIELDS.invoices.fields).length && !table.ambiguous, JSON.stringify(table.headers));
const read = readProspectInvoices(rows, map);
ok('the right value and original row are read, and the page is told the column was Invoice No', read.readAs?.billNumber === 'Invoice No' && read.items.length === 1 && read.items[0].invoice === 'SIM-1' && read.items[0].amount === 1200 && read.items[0].row === 3);
const ambiguous = [rows[0], rows[1], rows[1], rows[2]];
const refused = readProspectInvoices(ambiguous, { ...map, invoice: 'No' });
ok('two plausible partial header rows are refused with a reason', !refused.items.length && refused.errors.some(e => e.msg.includes('More than one possible header row')));
done();
