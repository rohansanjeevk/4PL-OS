// A file is read once (#2198): the page and the readers ask for the same rows many times over, and get the same reading.
import { prospectColumns, prospectTable, readProspectInvoices } from '../../src/kernel/prospect';
import { done, ok } from './_ok';

const t = (s: string) => s.split('\n').map((l) => l.split('|'));
const file = () => t('Supplier|Bill No|Bill Date|Code|Amount\nHeronsgate Haulage|H1|03/11/2026|USD|100\nHeronsgate Haulage|H2|04/11/2026|USD|200');
const rows = file();
const before = JSON.stringify(rows);
ok('the same rows give the same reading', prospectTable(rows, 'invoices') === prospectTable(rows, 'invoices'));
ok('as rates they are another', prospectTable(rows, 'rates') !== prospectTable(rows, 'invoices') && prospectTable(rows, 'rates') === prospectTable(rows, 'rates'));
ok('and with a currency column chosen another', prospectTable(rows, 'invoices', 'Code') !== prospectTable(rows, 'invoices'));
ok('rows that only look the same are read for themselves', prospectTable(file(), 'invoices') !== prospectTable(rows, 'invoices'));
const map = prospectColumns(rows, 'invoices').map;
const auto = JSON.stringify(readProspectInvoices(rows, map));
const swapped = JSON.stringify(readProspectInvoices(rows, { ...map, invoice: 'Code', currency: '' }));
ok('another choice of columns reads differently, and the first choice again as at first', swapped !== auto && JSON.stringify(readProspectInvoices(rows, map)) === auto && JSON.stringify(readProspectInvoices(file(), map)) === auto);
ok('and the rows are as they were', JSON.stringify(rows) === before);
done();
