import { ok, done } from './_ok';
import { parseCsv } from '../../src/kernel/intake';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { PROSPECT_FIELDS, readProspectInvoices } from '../../src/kernel/prospect';

const head = 'Invoice,Carrier,Invoice date,Reference,Origin,Destination,Charge,Amount';
const good = 'SIM-1,Practice carrier,21/12/2026,REF-1,Alpha,Beta,freight,1200';
const bad = 'SIM-2,Practice carrier,no-date,REF-2,Alpha,Beta,freight,1200';
const csv = `\uFEFF${head}\r\n\r\n${good}\r\n\r\n${bad}\r\n`;
const rows = parseCsv(csv, true);
const read = readProspectInvoices(rows, guessMapping(toRecords(rows).headers, PROSPECT_FIELDS.invoices.fields));
ok('blank CSV lines keep invoice and error source row numbers', read.items[0]?.row === 3 && read.errors.some(e => e.row === 5 && e.msg.includes('unreadable date')) && read.rows === 2);
ok('existing CSV consumers still drop blank lines by default', parseCsv(csv).length === 3);
const multiline = `${head}\nSIM-1,"Practice\ncarrier",21/12/2026,REF-1,Alpha,Beta,freight,1200\n${bad}`;
const multiRows = parseCsv(multiline, true);
const multi = readProspectInvoices(multiRows, guessMapping(toRecords(multiRows).headers, PROSPECT_FIELDS.invoices.fields));
ok('a quoted multiline field keeps subsequent source row numbers', multi.items[0]?.row === 2 && multi.errors.some(e => e.row === 4));
done();
