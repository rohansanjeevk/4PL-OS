import { ok, done } from './_ok';
import { parseCsv } from '../../src/kernel/intake';
import { guessMapping, readOrders, toRecords } from '../../src/kernel/sheets';
import { readFileRows, readTables } from '../../src/ui/xlsx';
const head = 'PO number;Customer;Ship from;Ship to;Cargo ready;Due date;SKU;Quantity;Gross weight kg;CBM';
const line = 'SIM-1;Kestrel;CNSHA;BHW;05-01-2027;30-01-2027;"item\ncontinued";3;1200;8';
const bad = ';Kestrel;CNSHA;BHW;05-01-2027;30-01-2027;A2;1;20;1';
const csv = `\uFEFF${head}\r\n\r\n${line}\r\n${bad}\r\n`;
const file = new File([csv], 'synthetic-orders.csv');
const variants = [parseCsv(csv, true), await readFileRows(file, true, true), (await readTables(file, true))[0].rows];
for (const [i, rows] of variants.entries()) {
  const read = readOrders(rows, guessMapping(toRecords(rows).headers, 'orders'), new Set());
  ok(`order CSV path ${i + 1} preserves the blank line and quoted multiline source positions`, read.orders.length === 1 && read.errors.some(e => e.row === 5 && e.msg.includes('PO')));
}
const normal = await readFileRows(file, true), table = await readTables(file);
ok('other import kinds keep their existing blank-line behaviour', normal.length === 3 && table[0].rows.length === 3);
done();
