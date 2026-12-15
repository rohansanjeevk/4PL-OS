import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { marketCards, projectAudit, matchInvoices, simInvoices, accruals, money } from '../../src/kernel/audit';
const now=Date.now(); const evs:any[]=[];
for (let i=0;i<100;i++){ const {id,plan,createdAt}=makePlan(i,99,now); plan.ref='R'+i; const c=creationEvent(id,plan,createdAt); const f=project([c],now).get(id)!; evs.push(c,...dueEvents(f,new Set(),now)); }
const ships=project(evs,now);
const cards=marketCards(now); console.log('cards',cards.length);
cards.forEach((c,i)=>evs.push({id:'rc'+i,aggregateId:c.id,shipmentId:c.id,type:'RATECARD_PUBLISHED',card:c,occurredAt:now,recordedAt:now,source:'manual',actor:'fin'}));
let p=projectAudit(evs,ships,new Map()); let m=matchInvoices(p);
const invs=simInvoices(ships,m.contractFor,m.invoices,now,40); console.log('invoices',invs.length);
invs.forEach((iv,i)=>evs.push({id:'iv'+i,aggregateId:iv.id,shipmentId:iv.id,type:'INVOICE_RECEIVED',invoice:iv,occurredAt:now,recordedAt:now+i,source:'sim',actor:'sim'}));
p=projectAudit(evs,ships,new Map()); m=matchInvoices(p);
const st:any={}; for(const i of m.invoices) st[i.status]=(st[i.status]||0)+1; console.log(st);
const ls:any={}; for(const i of m.invoices) for(const l of i.matches) ls[l.status]=(ls[l.status]||0)+1; console.log(ls);
console.log('overbilled INR', Math.round(m.invoices.reduce((a,i)=>a+i.overbilledInr,0)));
const bad=m.invoices.find(i=>i.status==='Review'); console.log(bad?.number, bad?.holds, bad?.matches.map(x=>`${x.code} ${x.status} ${money(x.amount,bad.ccy)} vs ${x.expected?.toFixed(0)} :: ${x.why}`));
const acc=accruals(ships,m.contractFor,m.invoices); console.log('accrual rows',acc.length, Math.round(acc.filter(a=>a.state==='accrue').reduce((a,r)=>a+r.expectedInr,0)));
