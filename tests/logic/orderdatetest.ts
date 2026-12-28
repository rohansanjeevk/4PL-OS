import { ok, done } from './_ok';
import { guessMapping, readOrders } from '../../src/kernel/sheets';
const h=['PO number','Customer','Ship from','Ship to','Cargo ready','Due date','Gross weight kg','CBM'];
const row=['SIM-1','Kestrel','CNSHA','BHW','05-01-2027','30-01-2027','1200','8'];
const map=guessMapping(h,'orders');
const read=(i:number, value:string)=>readOrders([h,row.map((v,j)=>i===j?value:v)],map,new Set(),'dmy');
for(const d of ['05-01-2027','05/01/2027','05 Jan 2027','2027-01-05','05-01-2027 10:00']) ok(`supported date ${d} reads`,read(4,d).orders.length===1);
for(const d of ['05-01-2027 nonsense','2027-01-05 extra','2027-02-30T10:30:00Z']) { const r=read(4,d);ok(`date ${d} is refused with row and correction`,!r.orders.length&&r.errors.some(e=>e.row===2&&e.msg.includes('Ready date')&&e.msg.includes('Enter a valid date'))); }
const required=read(5,'30-01-2027 trailing');
ok('bad required date is refused with row and correction',!required.orders.length&&required.errors.some(e=>e.row===2&&e.msg.includes('Required date')&&e.msg.includes('Enter a valid date')));
done();
