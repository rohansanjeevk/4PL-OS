import { ok, done } from './_ok';
import { guessMapping, readOrders } from '../../src/kernel/sheets';
const h = ['PO number','Customer','Ship from','Ship to','Cargo ready','Due date','Quantity','Gross weight kg','CBM'];
const line = ['SIM-1','Kestrel','CNSHA','BHW','05-01-2027','30-01-2027','3','1200','8'];
const map = guessMapping(h, 'orders');
for (const qty of ['garbage','0','-2','1e999']) {
  const r = readOrders([h, line.map((v,i) => i === 6 ? qty : v)], map, new Set());
  ok(`quantity ${qty} is refused with row and correction`, !r.orders.length && r.errors.some(e => e.row === 2 && e.msg.includes('Quantity') && e.msg.includes('above zero') && e.msg.includes('Enter')));
}
const valid = readOrders([h,line],map,new Set());
ok('an explicit valid quantity is retained', valid.orders[0]?.lines[0].qty === 3 && !valid.errors.length);
const blank = readOrders([h,line.map((v,i) => i === 6 ? '' : v)],map,new Set());
ok('an optional blank quantity keeps the existing default', blank.orders[0]?.lines[0].qty === 1 && !blank.errors.length);
const repeated = readOrders([h,line,line.map((v,i) => i === 6 ? 'bad' : v)],map,new Set());
ok('a bad quantity on a later line refuses the full PO', !repeated.orders.length && repeated.errors.some(e => e.row === 3 && e.msg.includes('Quantity')));
done();
