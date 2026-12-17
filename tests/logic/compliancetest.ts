// Trade compliance (#125): name matching and the hold, clearing by a person, nothing screened live against the
// sample list, the duty saving under a trade agreement only with a certificate, and Indian road papers.
import { ok, done } from './_ok';
import { nameMatch, screen, projectClearances, originCheck, roadPapers, complianceOf, countryCode, sampleDeniedList, MATCH_AT } from '../../src/kernel/compliance';
import { landedCost, sampleDutyTable, dutyOn } from '../../src/kernel/landed';
import { readDocByRules, type Doc } from '../../src/kernel/docs';
import { sources } from '../../src/kernel/sources';
import { allows } from '../../src/kernel/roles';

ok('company suffixes and word order do not matter', nameMatch('Meridian Crest Trading FZE', 'Crest Meridian Trading Co. Ltd') === 1);
ok('a near name scores by shared words', nameMatch('Meridian Crest Trading', 'Meridian Crest Logistics Trading') === 0.75 && nameMatch('Meridian Foods', 'Meridian Crest Trading FZE') < MATCH_AT);
ok('an empty name matches nothing', nameMatch('Ltd', 'Meridian Crest Trading FZE') === 0);

const doc = (id: string, kind: Doc['kind'], fields: Doc['fields']): Doc => ({ id, name: id, kind, sha256: '', by: 'rules', fields, excerpt: '' });
const fld = (value: string) => ({ value, evidence: value });
const H = 3600e3;
const now = 1000 * H;
const s: any = {
  id: 's1',
  plan: { origin: 'AEJEA', destination: 'INNSA', clientId: 'KES', refs: {} },
  modes: ['ocean', 'road'],
  legs: [
    { seq: 1, mode: 'ocean', from: 'AEJEA', to: 'INNSA', partyId: 'MAEU', status: 'active', details: {}, milestones: [{ plannedAt: now }] },
    { seq: 2, mode: 'road', from: 'INNSA', to: 'INNSA', partyId: 'DLV', status: 'planned', details: { ewayBill: '123', ewayExpiresAt: now + 10 * H }, milestones: [{ plannedAt: now }, { plannedAt: now + 20 * H }] },
  ],
};
const docs = [doc('bl', 'BL', { consignee: fld('Meridian Crest Trading'), shipper: fld('Gulf Parts LLC') })];
let sc = screen(s, docs, sampleDeniedList, new Map(), { live: false });
ok('the client, carriers, shipper and consignee are all screened', sc.screened.length >= 4 && sc.screened.some((p) => p.role === 'Consignee'));
ok('a possible match puts the shipment on hold', sc.state === 'hold' && sc.hits.length === 1 && sc.hits[0].entry.id === 'sd1');
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_c', shipmentId: '_compliance', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const cl = projectClearances([E({ type: 'COMPLIANCE_CLEARED', sid: 's1', key: sc.hits[0].key, reason: 'Different company: registered in Pune' }), E({ type: 'COMPLIANCE_CLEARED', sid: 's1', key: 'x', reason: ' ' })]);
ok('a clearance needs a reason', cl.size === 1);
sc = screen(s, docs, sampleDeniedList, cl, { live: false });
ok('cleared by a person, with who and why', sc.state === 'cleared' && sc.hits[0].cleared?.by === 'u');
ok('a clearance on one shipment does not clear another', screen({ ...s, id: 's2' }, docs, sampleDeniedList, cl, { live: false }).state === 'hold');
ok('live shipments are not screened against the sample list', screen(s, docs, sampleDeniedList, new Map(), { live: true }).state === 'no list');
ok('no match is clear', screen(s, [], sampleDeniedList, new Map(), { live: false }).state === 'clear');
ok('clearing a match needs admin access', !allows('contributor', 'COMPLIANCE_CLEARED') && allows('admin', 'COMPLIANCE_CLEARED'));
ok('the list sits behind the sources seam and says it is made up', sources.denied.simulated && /made-up/.test(sources.denied.label));

// origin and duty
const inv = doc('inv', 'INVOICE', { value: fld('INR 1000000.00'), hsCodes: fld('848180') });
const landed = landedCost(s, [inv], () => 50000, sampleDutyTable, { live: false });
const noCert = originCheck(s, [inv], landed, sampleDutyTable);
ok('without a certificate the goods do not qualify, but the possibility is shown', !noCert.qualifies && !!noCert.agreement && /certificate of origin/.test(noCert.note ?? '') && noCert.savingInr! > 0);
const coo = readDocByRules('CERTIFICATE OF ORIGIN\nCountry of origin: United Arab Emirates\nHS Code 8481.80');
ok('a certificate of origin is recognised with its country', coo.kind === 'COO' && countryCode(coo.fields.origin!.value) === 'AE');
const withCert = originCheck(s, [inv, doc('coo', 'COO', coo.fields)], landed, sampleDutyTable);
const A = landed.assessableInr!;
ok('with a certificate the saving is duty at the normal rate less duty at the agreement rate', withCert.qualifies && Math.abs(withCert.savingInr! - (dutyOn(A, landed.rate!).totalInr - dutyOn(A, { ...landed.rate!, bcd: landed.rate!.bcd / 2 }).totalInr)) < 1e-6);
const cn = originCheck({ ...s, plan: { ...s.plan, origin: 'CNSHA' } }, [inv, doc('coo', 'COO', { origin: fld('China') })], landedCost({ ...s, plan: { ...s.plan, origin: 'CNSHA' } }, [inv], () => 50000, sampleDutyTable, { live: false }), sampleDutyTable);
ok('an origin with no agreement gets no lower rate', !cn.qualifies && cn.agreement === null && cn.savingInr === null);

// road papers
ok('an e-way bill that expires before the truck is expected is flagged', roadPapers(s, [], now).some((r) => r.legSeq === 2 && /expires before/.test(r.issue)));
const leg2 = (details: any, status = 'planned') => ({ ...s, legs: [s.legs[0], { ...s.legs[1], details, status }] });
ok('a missing e-way bill is flagged', roadPapers(leg2({}), [], now).some((r) => /No e-way bill/.test(r.issue)));
ok('an expired e-way bill is flagged', roadPapers(leg2({ ewayBill: '1', ewayExpiresAt: now - H }), [], now).some((r) => /has expired/.test(r.issue)));
ok('a valid bill and a finished leg raise nothing', roadPapers(leg2({ ewayBill: '1', ewayExpiresAt: now + 99 * H }), [], now).length === 0 && roadPapers(leg2({}, 'done'), [], now).length === 0);
const dom = { ...s, plan: { ...s.plan, origin: 'INNSA' } };
ok('an invoice on an Indian road shipment without an IRN is flagged', roadPapers(dom, [doc('inv', 'INVOICE', {})], now).some((r) => /IRN/.test(r.issue)));
const irn = readDocByRules('TAX INVOICE\nIRN: ' + 'a1'.repeat(32) + '\nTotal invoice value: INR 5,000.00');
ok('the rule reader takes the 64-character IRN', irn.fields.irn?.value === 'a1'.repeat(32) && !roadPapers(dom, [doc('inv', 'INVOICE', irn.fields)], now).some((r) => /IRN/.test(r.issue)));
ok('the shipment is held only while a match is uncleared', complianceOf(s, docs, landed, sampleDutyTable, sampleDeniedList, new Map(), now, { live: false }).held && !complianceOf(s, docs, landed, sampleDutyTable, sampleDeniedList, cl, now, { live: false }).held);
done();
