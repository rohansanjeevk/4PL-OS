// Landed cost and duties (#103): declared value read from documents, contract freight split at the border,
// insurance assumed, duties by the Indian formula from the duty table, nothing estimated for live shipments
// from the sample table, the highest rate where codes are not split, and value differences between invoice
// and bill of entry flagged.
import { ok, done } from './_ok';
import { landedCost, sampleDutyTable, INSURANCE_SHARE } from '../../src/kernel/landed';
import { readDocByRules, checkFields, mismatches, normValue, projectDocs, type Doc } from '../../src/kernel/docs';
import { sources } from '../../src/kernel/sources';

const inv = readDocByRules('COMMERCIAL INVOICE\nInvoice No: INV-7781\nHS Code: 8481.80\nTotal invoice value: USD 40,000.00\nIncoterm FOB');
ok('the rule reader takes the declared value as currency and amount', inv.fields.value?.value === 'USD 40000.00' && inv.kind === 'INVOICE');
const boe = readDocByRules('BILL OF ENTRY\nHS code 8481.80\nAssessable value: INR 3,250,000.00');
ok('a bill of entry is recognised', boe.kind === 'BOE' && boe.fields.value?.value === 'INR 3250000.00');
ok('currency signs are normalised', normValue('$1,234.5') === 'USD 1234.50' && normValue('€ 99') === 'EUR 99.00' && normValue('₹10,00,000') === 'INR 1000000.00');
const chk = checkFields('Total value USD 40,000', { value: { value: 'USD 41000', evidence: 'Total value USD 40,000' } });
ok('a value that is not in its passage is dropped', !chk.fields.value && chk.dropped.length === 1);

const doc = (id: string, kind: Doc['kind'], fields: Doc['fields']): Doc => ({ id, name: id, kind, sha256: '', by: 'rules', fields, excerpt: '' });
const s: any = { plan: { origin: 'CNSHA', destination: 'INNSA', clientId: 'x', weightKg: 1000, pieces: 1, incoterm: 'FOB', refs: {} }, legs: [{ seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean' }, { seq: 2, from: 'INNSA', to: 'INNSA', mode: 'road' }] };
const docs = [doc('inv', 'INVOICE', { value: { value: 'INR 1000000.00', evidence: '' }, hsCodes: { value: '848180', evidence: '' } })];
const cost = (seq: number) => (seq === 1 ? 50000 : 8000);
const l = landedCost(s, docs, cost, sampleDutyTable, { live: false });
ok('an import into India is recognised', l.importInto === 'IN');
ok('freight splits at the border', l.freightIntlInr === 50000 && l.freightDomesticInr === 8000);
ok('insurance is the stated assumption', l.insuranceInr === 1000000 * INSURANCE_SHARE);
const av = 1000000 + 50000 + 11250;
ok('the assessable value is goods + freight to the port + insurance', l.assessableInr === av);
const bcd = av * 0.075,
  sws = bcd * 0.1,
  igst = (av + bcd + sws) * 0.18;
ok('duties follow the formula: basic duty, 10% surcharge on it, IGST on all three', Math.abs(l.bcdInr! - bcd) < 1e-6 && Math.abs(l.swsInr! - sws) < 1e-6 && Math.abs(l.igstInr! - igst) < 1e-6 && Math.abs(l.dutiesInr! - (bcd + sws + igst)) < 1e-6);
const live = landedCost(s, docs, cost, sampleDutyTable, { live: true });
ok('no duty from the sample table on a live shipment', live.dutiesInr === null && live.notes.some((n) => /No duty table is connected/.test(n)));
const unreadDoc: Doc = { id: 'unread', name: 'unread', sha256: '', ...readDocByRules('Commercial invoice\nHS codes: 848180, 8481801234') };
const incompleteCodes = landedCost(s, [...docs, unreadDoc], cost, sampleDutyTable, { live: false });
ok('an unsupported HS code in another document prevents an estimate from only the known codes', incompleteCodes.dutiesInr === null && incompleteCodes.rate === null && incompleteCodes.notes.some((n) => /partial list/.test(n)));
const obsolete: Doc = { ...unreadDoc, fields: { ...unreadDoc.fields, value: { value: 'INR 9000', evidence: 'INR 9000' } } };
const corrected: Doc = { id: 'corrected', name: 'corrected', sha256: '', ...readDocByRules('COMMERCIAL INVOICE\nHS code: 848180\nTotal invoice value: INR 1000') };
const reviewEvents: any[] = [
  { id: 'a', type: 'DOC_ATTACHED', shipmentId: 'S1', doc: obsolete, actor: 'person', recordedAt: 1 },
  { id: 'b', type: 'DOC_ATTACHED', shipmentId: 'S1', doc: corrected, actor: 'person', recordedAt: 2 },
  { id: 'c', type: 'DOC_HS_REVIEWED', shipmentId: 'S1', docId: obsolete.id, replacementId: corrected.id, reason: 'corrected-document', actor: 'person', source: 'manual', recordedAt: 3 },
];
const reviewedList = projectDocs(reviewEvents).docs.get('S1')!;
const reviewedCost = landedCost(s, reviewedList, cost, sampleDutyTable, { live: false });
ok('a human-reviewed replacement restores the estimate without using the original goods value', reviewedCost.goods?.amount === 1000 && reviewedCost.dutiesInr != null && reviewedCost.notes.some((n) => /excluded from landed-cost/.test(n)));
const two = landedCost(s, [doc('inv', 'INVOICE', { value: { value: 'INR 100.00', evidence: '' }, hsCodes: { value: '848180, 870899', evidence: '' } })], cost, sampleDutyTable, { live: false });
ok('several codes without a split use the highest rate and say so', two.rate?.hs === '870899' && two.notes.some((n) => /highest rate/.test(n)));
const unpriced = landedCost(s, docs, () => null, sampleDutyTable, { live: false });
ok('without freight the assessable value and duties wait', unpriced.assessableInr === null && unpriced.dutiesInr === null && unpriced.freightIntlInr === null);
const exp = landedCost({ ...s, plan: { ...s.plan, origin: 'INNSA', destination: 'NLRTM' } }, docs, cost, sampleDutyTable, { live: false });
ok('an export gets no duty estimate here', exp.importInto === 'NL' ? exp.dutiesInr === null : exp.importInto === null);
const nodoc = landedCost(s, [], cost, sampleDutyTable, { live: false });
ok('no declared value, no goods figure and a note', nodoc.goods === null && nodoc.notes.some((n) => /commercial invoice/.test(n)));
ok('the duty table sits behind the sources seam and says it is a sample', sources.duty.simulated && /not the tariff/.test(sources.duty.label));

// value differences between documents
const ship: any = { plan: { clientId: 'x', weightKg: 1000, pieces: 1, incoterm: 'FOB', refs: {}, origin: 'CNSHA', destination: 'INNSA' }, legs: [{ seq: 1, mode: 'ocean', from: 'CNSHA', to: 'INNSA' }] };
const mm = mismatches(ship, [doc('inv', 'INVOICE', { value: { value: 'USD 40000.00', evidence: 'x' } }), doc('boe', 'BOE', { value: { value: 'USD 38000.00', evidence: 'y' } })], new Map());
ok('a different value on the bill of entry is flagged against the invoice', mm.some((m) => m.field === 'value' && m.against === 'inv'));
ok('the same value is not flagged', !mismatches(ship, [doc('a', 'INVOICE', { value: { value: 'USD 40000.00', evidence: '' } }), doc('b', 'BOE', { value: { value: 'USD 40000.40', evidence: '' } })], new Map()).length);
done();

