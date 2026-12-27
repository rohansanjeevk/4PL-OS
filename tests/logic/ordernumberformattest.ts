import { ok, done } from './_ok';
import { guessMapping, readOrders } from '../../src/kernel/sheets';
const h = ['PO number','Customer','Ship from','Ship to','Cargo ready','Due date','Quantity','Gross weight kg','CBM'];
const base = ['SIM-1','Kestrel','CNSHA','BHW','05-01-2027','30-01-2027','3','1200','8'];
const map = guessMapping(h,'orders');
const read = (i:number, value:string) => readOrders([h,base.map((v,j) => i === j ? value : v)],map,new Set());
for (const [i,value] of [[7,'1200,50'],[7,'1.200,50'],[8,'12,50'],[6,'1,5']] as const) {
  const r=read(i,value); ok(`ambiguous number ${value} is refused with row and correction`, !r.orders.length && r.errors.some(e => e.row === 2 && e.msg.includes('decimal point') && e.msg.includes('this row')));
}
for (const [value,weight] of [['1,200.50',1200.5],['1,23,456.50',123456.5],['1200.50',1200.5]] as const) ok(`valid grouping ${value} keeps its weight`, read(7,value).orders[0]?.weightKg === weight);
for (const [i,label] of [[7,'Weight'],[8,'Volume']] as const) ok(`${label} infinity is refused with a correction`, read(i,'1e999').errors.some(e => e.row === 2 && e.msg.includes(label) && e.msg.includes('Enter')));
done();
