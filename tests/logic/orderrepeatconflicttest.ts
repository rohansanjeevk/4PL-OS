import { ok, done } from './_ok';
import { guessMapping, readOrders } from '../../src/kernel/sheets';
const head = ['PO number','Customer','Ship from','Ship to','Cargo ready','Due date','Incoterm','SKU','Quantity','Gross weight kg','CBM'];
const first = ['SIM-1','Kestrel','CNSHA','BHW','05-01-2027','30-01-2027','FOB','A1','3','1200','8'];
const map = guessMapping(head, 'orders');
const read = (second: string[]) => readOrders([head, first, second], map, new Set());
const same = read(first.map((v, i) => i === 7 ? 'A2' : v));
ok('consistent lines of a repeated PO remain one order', same.orders.length === 1 && same.orders[0].lines.length === 2 && !same.errors.length);
for (const [column, value, word] of [[1,'Nobody Ltd','Client'], [2,'Atlantis','Origin'], [3,'DEL','Destination'], [4,'nonsense','Ready date'], [5,'31-01-2027','Required date'], [6,'CIF','Incoterm']] as const) {
  const r = read(first.map((v, i) => i === column ? value : v));
  ok(`a repeated PO with a conflicting ${word} is refused with a correction and row`, !r.orders.length && r.errors.some(e => e.row === 3 && e.msg.includes(word) && e.msg.includes('Enter')));
}
const empty = read(first.map((v, i) => i === 1 ? '' : v));
ok('a blank required repeated field is refused with its row and what to change', !empty.orders.length && empty.errors.some(e => e.row === 3 && e.msg.includes('Client') && e.msg.includes('Enter')));
const other = ['SIM-2','Kestrel','CNSHA','BHW','05-01-2027','30-01-2027','FOB','B1','1','20','1'];
const mixed = readOrders([head, first, first.map((v, i) => i === 3 ? 'DEL' : v), other], map, new Set());
ok('a rejected PO does not prevent a different valid PO importing', mixed.orders.length === 1 && mixed.orders[0].ref === 'SIM-2' && mixed.errors.some(e => e.row === 3));
done();
