import { ok, done } from './_ok';
import { describe, example, measure, parseSchedule, scheduleErrors } from '../../src/kernel/freetime';
import { SAMPLE_CONTRACT, draftCards, verify, readByRules } from '../../src/kernel/contract';
import { matchInvoices, projectAudit, conv, type RateCard } from '../../src/kernel/audit';
import { boxes, dndHits, projectReturns } from '../../src/kernel/dnd';
import { manualLegs } from '../../src/kernel/work';
import { project } from '../../src/kernel/projector';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const start = Date.UTC(2026, 11, 18, 6); // Friday at Nhava Sheva
const rate = parseSchedule(example)!;
ok('schedule round trip', describe(rate) === example.toLowerCase().replace('innsa 40hc','INNSA 40HC').replaceAll('usd','USD'));
ok('no gaps, mixed currencies or made up holiday dates', !parseSchedule(example.replace('6+', '7+')) && !parseSchedule(example.replace('USD 80','EUR 80')) && !parseSchedule(example.replace('12-25','02-29')));
ok('Friday and Monday free, the first charge starts on Tuesday', measure(start,start+D,rate).freeUntil === start + 4*D && measure(start,start+4*D,rate).amount === 0);
ok('started days count', measure(start,start+4*D+1,rate).amount === 50);
ok('Christmas and two weekends excluded, five days in the first band', measure(start,start+12*D,rate).amount === 250);
ok('only the sixth charged day moves up a band', measure(start,start+13*D,rate).amount === 330);
ok('including weekends counts Saturday and Sunday', measure(start,start+4*D,{...rate, skipWeekends:false}).amount === 100);
ok('an excluded weekend is measured at the port', measure(Date.UTC(2026,11,18,20),Date.UTC(2026,11,19,20),rate).days === 0);
const text = SAMPLE_CONTRACT + '\n' + example.replace('INNSA','NLRTM');
const read = verify(text, readByRules(text));
const draft = draftCards(read.terms, {}, new Map());
ok('contract reader proposes the full schedule for review', !draft.missing.length && draft.cards[0].containerTerms?.[0]?.slabs.length === 2);
ok('scoped clause retained alongside generic demurrage for disputes', !!draft.cards[0].passages?.some(p=>p.text.includes('days 6+ USD 80')));
ok('deselecting extracted terms leaves them out of publication', !draftCards(read.terms.filter(t => !t.schedule), {}, new Map()).cards[0].containerTerms);
ok('incomplete clauses cannot be reduced to a flat rate', !readByRules(example.replace('6+', '8+')).terms.length);
const legs = manualLegs([
  { mode:'ocean', partyId:'MAEU', from:'CNSHA', to:'INNSA', departAt:start-20*D, arriveAt:start, customs:true },
  { mode:'road', partyId:'DLV', from:'INNSA', to:'BHW', departAt:start+13*D, arriveAt:start+14*D }
]);
const plan = { ref:'BOX-A', clientId:'ACME', origin:'CNSHA', destination:'BHW', incoterm:'DAP', refs:{}, legs, weightKg:8000, pieces:1 };
const event = { id:'s1', aggregateId:'S', shipmentId:'S', occurredAt:start, recordedAt:start, source:'manual', actor:'u' } as const;
const ships = project([{ ...event, type:'SHIPMENT_CREATED', plan } as KernelEvent], start);
const s = ships.get('S')!;
s.legs[0].details.equipment = '40HC';
s.legs[0].milestones.find(m=>m.code === 'DISCHARGED')!.act = start;
const detention = parseSchedule('Import detention INNSA 40HC: 1 free day, days 1+ USD 10, weekends included, holidays included')!;
const origin = parseSchedule('Export detention CNSHA 40HC: 2 free days, days 1+ USD 20, weekends included, holidays included')!;
const card: RateCard = { id:'rc:MAEU:CNSHA:INNSA', version:1, source:'Named contract', partyId:'MAEU', from:'CNSHA', to:'INNSA', mode:'ocean', basis:'container', ccy:'USD', base:{'40HC':400}, charges:[], validFrom:start-50*D, validTo:start+50*D, containerTerms:[rate, detention, origin] };
ok('no duplicate or wrong endpoint schedules', scheduleErrors({...card,containerTerms:[rate,rate]}).length > 0 && scheduleErrors({...card,containerTerms:[{...origin,port:'INNSA'}]}).length > 0);
const events: KernelEvent[] = [{...event,type:'RATECARD_PUBLISHED',card}];
const audit = (events: KernelEvent[], sandbox = false) => matchInvoices(projectAudit(events,ships,new Map(),undefined,sandbox));
const run = (events: KernelEvent[]) => {
  const a = audit(events);
  return boxes(ships.values(), (s,seq) => a.contractFor(s.id,seq).container, () => 1, projectReturns(events), start+13*D, false);
};
const clocks = run(events);
ok('the clock and warning name the contract', clocks[0].accruedInr === conv(330,'USD','INR') && dndHits(clocks,start+13*D)[0].hit.detail.includes('Named contract'));
ok('no live fallback and explicit sandbox sample', audit([]).contractFor('S',1).container?.source === 'missing' && audit([],true).contractFor('S',1).container?.source === 'default');
s.legs[0].details.equipment = '20GP';
ok('equipment must match', audit(events).contractFor('S',1).container?.source === 'missing');
s.legs[0].details.equipment = '40HC';
s.legs[1].milestones[0].act = start + 13*D;
s.legs[0].milestones.find(m=>m.code==='RECEIVED')!.act = start - 20*D;
events.push({...event,type:'CONTAINER_RETURNED',legSeq:1,at:start+16*D},
  {...event,type:'CONTAINER_EMPTY_RELEASED',legSeq:1,at:start-23*D},
  {...event,type:'INVOICE_RECEIVED',invoice:{id:'inv',number:'INV',partyId:'MAEU',date:start+17*D,ccy:'USD',total:331,lines:[{n:1,ref:plan.ref,description:'Demurrage',code:'DEMURRAGE',amount:331}]}});
const result = audit(events);
const match = result.invoices[0].matches[0];
ok('one dollar above the slab charge is flagged and explained', match.status === 'over' && match.expected === 330 && match.why.includes('Named contract'));
ok('audit uses actual release and return dates for the two detention windows', result.contractFor('S',1).expected.find(x=>x.code==='DETENTION')?.amount === 40);
ok('without the return date no partial detention is audited', audit(events.filter(e=>e.type!=='CONTAINER_RETURNED')).contractFor('S',1).evidenceMissing.includes('DETENTION'));
done();
