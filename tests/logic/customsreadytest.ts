// Customs readiness (#1186): papers missing or disagreeing found days before an import arrives, by when, who holds
// them, the message to them, and what being late could cost. Nothing is filed, classified or sent.
import { ok, done } from './_ok';
import { basisText, askedEvent, askedFor, customsReadiness, DOC_RULES, importLeg, lateCost, LATE_DAYS, papersDue, practiceImportPapers, projectAsked, SOURCES, type ReadyInput } from '../../src/kernel/customsready';
import { practiceShip } from '../../src/kernel/lessons/opscases';
import { project } from '../../src/kernel/projector';
import { boxes, DEFAULT_TERMS } from '../../src/kernel/dnd';
import { readDocByRules, type Doc } from '../../src/kernel/docs';
import { sampleDutyTable } from '../../src/kernel/landed';
import { projectBills } from '../../src/kernel/etrade';
import { planLessonStart } from '../../src/kernel/academy';
import { CUSTOMS_READY_LESSON, customsPapersCase } from '../../src/kernel/lessons/customsready';
import { projectDocs } from '../../src/kernel/docs';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { D, H } from '../../src/kernel/ids';

const NOW = Date.UTC(2026, 11, 23, 6);
const make = (profile: string, clientId: string, inDays: number, leg = 0) => {
  const p = practiceShip({ learner: 'u1', lessonId: `cr-${profile}`, attempt: 1, now: NOW }, { profile, clientId, anchor: { leg, code: 'ARRIVED', at: NOW + inDays * D }, doneUpTo: NOW - 2 * H });
  return project(p.events, NOW).get(p.id)!;
};
const run = (s: ReturnType<typeof make>, docs: Doc[], more: Partial<ReadyInput> = {}) =>
  customsReadiness({ ships: [s], docs: new Map([[s.id, docs]]), decisions: new Map(), now: NOW, live: false, duty: sampleDutyTable, boxes: boxes([s], () => DEFAULT_TERMS, () => 1, new Map(), NOW, false), ...more })[0];

// ---- the "done when": a missing certificate and a value that differs, days ahead ----
const s = make('IMP_OCEAN_AE', 'KES', 4);
const papers = practiceImportPapers(s);
const r = run(s, papers);
const gap = (row: typeof r, start: string) => row.gaps.find((g) => g.id.startsWith(start));
ok('the import leg is the sea leg into India', importLeg(s)?.to === 'INMUN');
ok('found days ahead', r.daysLeft > 2 && r.daysLeft < 4, String(r.daysLeft));
ok('a missing certificate of origin is found, with its source, as optional', gap(r, 'missing:COO')?.optional === true && basisText(gap(r, 'missing:COO')!.basis).includes('CAROTAR'));
const pieces = gap(r, 'differs:pieces')!;
ok('the package count that differs is one gap with every value and source', r.gaps.filter((g) => g.kind === 'differs').length === 1 && pieces.values!.length === 2 && pieces.values!.some((v) => v.value === String(s.plan.pieces - 3)) && pieces.detail.includes('the booking'), pieces.detail);
ok('not ready, and nothing else is claimed missing', !r.ready && r.gaps.length === 2, r.gaps.map((g) => g.id).join());
ok('one message to the supplier covers both, with the last day', r.drafts.length === 1 && r.drafts[0].gaps.length === 2 && r.drafts[0].body.includes('Practice Supplier FZE') && /by \d+ December 2026/.test(r.drafts[0].body), r.drafts[0].body);
ok('the message holds no cost and does not go to the client', !/₹|INR|USD|demurrage/i.test(r.drafts[0].body) && !r.drafts[0].holder.client);
ok('the same gaps give the same message id', run(s, papers).drafts[0].id === r.drafts[0].id && run(s, papers, { now: NOW + H }).drafts[0].id === r.drafts[0].id);
ok('settling the difference leaves it ready, with the certificate still offered', (() => {
  const pl = papers[2].id;
  const x = run(s, papers, { decisions: new Map([[`${pl}|pieces`, { right: 'booking', by: 'u1', at: NOW }]]) });
  return x.ready && x.gaps.length === 1 && x.late === null && x.drafts[0].id !== r.drafts[0].id;
})());

// ---- nothing attached, and nothing invented ----
const bare = run(s, []);
ok('no papers: one line naming all three, with an official source for India, and one message', bare.gaps.map((g) => g.id).join() === 'none' && bare.gaps[0].basis.kind === 'official' && bare.drafts.length === 1 && /invoice, packing list and bill of lading/.test(bare.drafts[0].body));
ok('an unnamed supplier stays unnamed', bare.drafts[0].holder.name === null && bare.drafts[0].body.startsWith('Hello,'));
const listOnly = run(s, [papers[2]]);
ok('with one paper here, the others are named one by one', gap(listOnly, 'missing:BL')?.basis.kind === 'official' && gap(listOnly, 'missing:INVOICE')?.basis.kind === 'official' && !gap(listOnly, 'missing:PACKING'));
ok('the carrier is asked for the bill and the supplier for the rest', listOnly.drafts.length === 2 && ['carrier', 'supplier'].every((x) => listOnly.drafts.some((d) => d.holder.role === x)));
ok('without an HS code the certificate is said to be unjudged, not missing', !gap(listOnly, 'missing:COO') && listOnly.unchecked.some((x) => x.includes('HS code')));
const doc = (id: string, kind: Doc['kind'], text: string): Doc => ({ id, name: id, sha256: id, ...readDocByRules(text, kind), kind });
const combined = run(s, [papers[0], doc('inv', 'INVOICE', `COMMERCIAL INVOICE\nShipper: Practice Supplier FZE\nConsignee: Kestrel Home Appliances\nInvoice no: CI-1\nCountry of origin: China\nHS code: 841810\nTotal invoice value: USD 100.00\nNo. of packages: ${s.plan.pieces}\nGross weight: ${s.plan.weightKg} kg`)]);
ok('an invoice that states packages and weight may be a combined packing list: said, not flagged', !gap(combined, 'missing:PACKING') && combined.unchecked.some((x) => x.includes('combined')));
ok('no certificate is asked for where the origin has no lower rate', !gap(combined, 'missing:COO'));
ok('a field the declaration needs is listed, not filled in', !!gap(run(s, [doc('i2', 'INVOICE', 'COMMERCIAL INVOICE\nInvoice no: CI-2')]), 'field:HS codes'));
const hsClash = run(s, [papers[0], papers[1], doc('pl', 'PACKING_LIST', `PACKING LIST\nHS code: 851660\nNo. of packages: ${s.plan.pieces}\nGross weight: ${s.plan.weightKg} kg`)]);
ok('codes that differ are asked about, and no code is chosen', gap(hsClash, 'differs:hsCodes')!.ask.includes('which code you declared'));

// ---- live ----
const live = run(s, papers, { live: true });
ok('live: sample duty rates are not used to ask for a certificate', !gap(live, 'missing:COO') && live.unchecked.some((x) => x.includes('No duty table')));

// ---- by when ----
const leg = importLeg(s)!;
const arrives = Date.UTC(2026, 11, 27, 20); // 28 December, 01:30 in India
ok('India by sea: before the day of arrival begins, on the port’s own clock', papersDue(leg, arrives).at === Date.UTC(2026, 11, 27, 18, 30) && papersDue(leg, arrives).basis.kind === 'official');
ok('India by air: the end of the day of arrival', papersDue({ ...leg, mode: 'air', to: 'BOM' }, arrives).at === Date.UTC(2026, 11, 28, 18, 30));
ok('elsewhere the date is a practice rule', papersDue({ ...leg, to: 'NLRTM' }, arrives).basis.kind === 'practice');
const past = run(s, [], { now: NOW + 3.95 * D });
ok('past the filing day it says so', past.daysLeft < 0 && past.drafts[0].body.includes('already due'));

// ---- cost of being late ----
const cost = lateCost(NOW, boxes([s], () => DEFAULT_TERMS, () => 2, new Map(), NOW, false)[0])!;
ok('the cost is a range from the container’s own terms, for all its containers', cost.loInr === 0 && cost.hiInr > 0 && cost.hiInr === 2 * lateCost(NOW, boxes([s], () => DEFAULT_TERMS, () => 1, new Map(), NOW, false)[0])!.hiInr && cost.sample && LATE_DAYS.lo < LATE_DAYS.hi);
ok('no terms, no cost', run(s, papers, { boxes: [] }).late === null);

// ---- which shipments ----
ok('an import that has arrived is left to the exception rules', customsReadiness({ ships: [project(practiceShip({ learner: 'u1', lessonId: 'x', attempt: 1, now: NOW }, { profile: 'IMP_OCEAN_AE', clientId: 'KES', anchor: { leg: 0, code: 'ARRIVED', at: NOW - D }, doneUpTo: NOW }).events, NOW).values().next().value!], docs: new Map(), decisions: new Map(), now: NOW, live: false }).length === 0);
ok('a shipment that stays in one country is not an import', importLeg({ ...s, plan: { ...s.plan, destination: 'DXB' }, legs: s.legs.map((l) => ({ ...l, to: 'DXB' })) }) === undefined);
const onlyList = [doc('pl-only', 'PACKING_LIST', 'PACKING LIST')];
const usShip = make('EXP_AIR_US', 'AUR', 3, 1);
const usLeg = importLeg(usShip)!;
const us = run(usShip, onlyList, { now: usLeg.milestones.find((m) => m.code === 'ARRIVED')!.plannedAt - 2 * H });
ok('into the US: the invoice from the regulation, the air waybill as practice; our client holds the invoice', us.gaps.find((g) => g.id === 'missing:INVOICE')!.basis.kind === 'official' && us.gaps.find((g) => g.id === 'missing:AWB')!.basis.kind === 'practice' && us.drafts.some((d) => d.holder.client));
ok('into the EU nothing is said to be law', run(make('EXP_OCEAN_EU', 'KES', 3, 1), onlyList).gaps.every((g) => g.basis.kind === 'practice'));

// ---- a bill somebody still holds ----
const bill = { id: 'bl-x', forShipment: s.id, form: 'paper', toOrder: true, fields: [{ key: 'number', label: '', dcsa: '', value: 'MB1', source: 'Booking' }], holder: 'Practice Bank', simulated: true };
const held = run(s, papers, { bills: projectBills([{ type: 'BL_ISSUED', recordedAt: 1, actor: 'u1', bill } as never]) });
ok('a bill not surrendered is chased with whoever holds it', held.drafts.some((d) => d.holder.role === 'bill holder' && d.holder.name === 'Practice Bank' && d.body.includes('MB1')));
ok('every official source has a page and the date it was read', Object.values(SOURCES).every((x) => x.url.startsWith('https://') && /^\d{4}-\d\d-\d\d$/.test(x.read)) && Object.keys(DOC_RULES).join() === 'IN,US');

// ---- asked for, and the lesson ----
const wrote = (id: string, at: number, d = r.drafts[0]) => ({ ...askedEvent(d), id, recordedAt: at, actor: 'u1' });
const log = projectAsked([wrote('a', 2), wrote('b', 3)] as never).get(s.id)!;
ok('asking twice for the same thing counts once, and each gap knows when', log.length === 1 && askedFor(pieces.id, log)?.at === 2 && !askedFor('missing:BL', log));
ok('the event has a family in the security pack', EVENT_FAMILY.CUSTOMS_ASKED === 'shipments');
ok('the late cost has its one definition', /assumption/.test(OTHER_DEFINITIONS.customsLate.definition));
const start = planLessonStart(CUSTOMS_READY_LESSON, 'ocean-air', { learner: 'u1', lessonId: CUSTOMS_READY_LESSON.id, attempt: 1, now: NOW, canSimulate: true });
ok('the practice case starts in the sandbox', start.ok);
const made = customsPapersCase({ learner: 'u1', lessonId: CUSTOMS_READY_LESSON.id, attempt: 1, now: NOW });
const lessonShip = project(made.events, NOW).get(String(made.facts.shipmentId))!;
const found = run(lessonShip, projectDocs(made.events as never).docs.get(lessonShip.id)!);
ok('the practice case shows what the lesson asks about', found.gaps.map((g) => g.id.split(':').slice(0, 2).join(':')).join() === 'differs:pieces,missing:COO');
done();
