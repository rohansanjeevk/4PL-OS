// Documents on the shipment: fields are read with the passage they came from, every difference from the
// booking is listed with both values, a person's decision settles it, and an open difference raises an exception.
import { ok, done } from './_ok';
import { checkFields, docHits, fromClaudeDoc, mismatches, projectDocs, readDocByRules, sameParty, sampleDoc, type Doc } from '../../src/kernel/docs';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 15, 10);
// an import from Shanghai to Bhiwandi for Kestrel
let plan: ReturnType<typeof makePlan>['plan'] | null = null, sid = '', created = 0;
for (let i = 0; i < 200 && !plan; i++) {
  const p = makePlan(i, 4444, now, 0);
  if (p.plan.legs[0].mode === 'ocean' && p.plan.legs[0].from === 'CNSHA') ({ plan, id: sid, createdAt: created } = p);
}
const ships = project([creationEvent(sid, plan!, created)], now);
const s = ships.get(sid)!;
const sample = sampleDoc(s);
const r = readDocByRules(sample.text);
const f = r.fields;
ok('a bill of lading is recognised', r.kind === 'BL');
ok('weight, packages, parties, ports, incoterm, HS code and references are read', !!f.grossWeightKg && !!f.pieces && !!f.consignee && !!f.shipper && !!f.pol && !!f.pod && f.incoterm?.value === s.plan.incoterm && f.hsCodes?.value === '841810' && !!f.MBL, Object.keys(f).join(', '));
ok('every field carries the passage it came from', Object.values(f).every((v) => v && sample.text.includes(v.evidence.split(';')[0].trim())));
const doc: Doc = { id: 'D1', name: sample.name, sha256: 'x', ...r };
const mm = mismatches(s, [doc], new Map());
ok('the planted weight difference is found, with both values side by side', mm.length === 1 && mm[0].field === 'grossWeightKg' && /kg/.test(mm[0].document) && mm[0].booking.includes(s.plan.weightKg.toLocaleString('en-IN')), mm.map((m) => `${m.field}: ${m.document} vs ${m.booking}`).join('; '));
ok('the client named as consignee is not a difference', !mm.some((m) => m.field === 'consignee'));
const bad: Doc = { ...doc, id: 'D2', fields: { ...f, consignee: { value: 'Someone Else Trading', evidence: 'Consignee: Someone Else Trading' }, pieces: { value: String(s.plan.pieces + 3), evidence: `No. of packages: ${s.plan.pieces + 3}` }, MBL: { value: 'ZZZZ999', evidence: 'B/L No: ZZZZ999' }, pol: { value: 'Singapore', evidence: 'Port of loading: Singapore' } } };
const mb = mismatches(s, [bad], new Map());
ok('a wrong consignee, package count, bill number and port are all listed', ['consignee', 'pieces', 'MBL', 'pol'].every((k) => mb.some((m) => m.field === k)), mb.map((m) => m.field).join(', '));
ok('names that share a meaningful word are the same party', sameParty('Kestrel Home Appliances Pvt Ltd', 'KESTREL HOME APPLIANCES') && !sameParty('Kestrel Home Appliances', 'Velo Auto Parts'));
// #479: a different company that shares only a trade word is not the client
ok('sharing only a trade word is a different party', !sameParty('Sarvottam Pharma Ltd', 'Saraswati Pharma Ltd') && !sameParty('Kestrel Textiles', 'Velo Textiles Exports') && !sameParty('Acme Logistics', 'Zenith Logistics India'));
ok('case and company suffix variants are the same party', sameParty('Saraswati Pharma', 'SARASWATI PHARMA LIMITED') && sameParty('saraswati pharma pvt. ltd.', 'Saraswati Pharma Ltd'));
ok('a small spelling slip in the distinctive name still matches', sameParty('Sarswati Pharma Ltd', 'Saraswati Pharma Ltd') && sameParty('Kestral Home Appliances', 'Kestrel Home Appliances'));
ok('a name with no distinctive part matches only itself', sameParty('Pharma Ltd', 'PHARMA LIMITED') && !sameParty('Pharma Ltd', 'Saraswati Pharma Ltd'));
// HS codes across documents
const inv: Doc = { id: 'D3', name: 'Invoice', sha256: 'y', kind: 'INVOICE', by: 'rules', excerpt: '', fields: { hsCodes: { value: '841821', evidence: 'HS code: 8418.21' } } };
ok('HS codes that differ between documents are listed', mismatches(s, [doc, inv], new Map()).some((m) => m.field === 'hsCodes' && m.against === doc.name));

// decisions and the exception
const base = { aggregateId: sid, shipmentId: sid, source: 'manual' as const, actor: 'u1' };
const att: KernelEvent = { ...base, id: 'a1', type: 'DOC_ATTACHED', doc, occurredAt: now - 1000, recordedAt: now - 1000 };
let p = projectDocs([att]);
let hits = docHits(ships, p);
ok('an open difference raises a DOC_MISMATCH exception, dated when the document arrived', hits.length === 1 && hits[0].rule === 'DOC_MISMATCH' && hits[0].hit.openedAt === now - 1000 && /Gross weight/.test(hits[0].hit.detail));
const dec: KernelEvent = { ...base, id: 'a2', type: 'DOC_MISMATCH_DECIDED', docId: 'D1', field: 'grossWeightKg', right: 'booking', note: 'Tare included by mistake', occurredAt: now, recordedAt: now };
p = projectDocs([att, dec]);
hits = docHits(ships, p);
const m2 = mismatches(s, p.docs.get(sid)!, p.decisions)[0];
ok('a person\'s decision settles it and clears the exception', hits.length === 0 && m2.decided?.right === 'booking' && m2.decided.note === 'Tare included by mistake');
ok('attaching the same document twice keeps one copy', projectDocs([att, { ...att, id: 'a3' } as KernelEvent]).docs.get(sid)!.length === 1);

// Claude's reading is checked against the text
const cl = fromClaudeDoc({ kind: 'BL', fields: { grossWeightKg: { value: 9999, evidence: f.grossWeightKg!.evidence }, pieces: { value: s.plan.pieces, evidence: f.pieces!.evidence }, consignee: { value: 'X', evidence: 'Consignee: not in the text at all' } } }, sample.text);
ok('a number not in its passage, or a passage not in the text, is dropped and listed', !cl.fields.grossWeightKg && !!cl.fields.pieces && !cl.fields.consignee && cl.unread!.length === 2, cl.unread!.join(' | '));
ok('checkFields keeps a clean field', Object.keys(checkFields(sample.text, { pieces: f.pieces! }).fields).length === 1);
const aiText = 'HS 8471.30.10; invoice total INR 12,000.50.';
const invented = fromClaudeDoc({ kind: 'INVOICE', fields: { hsCodes: { value: '62010000', evidence: 'HS 8471.30.10' }, value: { value: 'USD 12000.50', evidence: 'invoice total INR 12,000.50.' } } }, aiText);
ok('Claude cannot attach an invented HS code or a changed currency to real passages', !invented.fields.hsCodes && !invented.fields.value && invented.unread?.length === 2);
const supported = fromClaudeDoc({ kind: 'INVOICE', fields: { hsCodes: { value: '84713010', evidence: 'HS 8471.30.10' }, value: { value: 'INR 12000.50', evidence: 'invoice total INR 12,000.50.' } } }, aiText);
ok('Claude can attach codes and values actually supported by their passages', !!supported.fields.hsCodes && !!supported.fields.value);
ok('the rule reader does not turn an ambiguous dollar sign into USD', !readDocByRules('Invoice value: $100').fields.value && readDocByRules('Invoice value: US$100').fields.value?.value === 'USD 100.00');
ok('the rule reader does not silently truncate an unsupported decimal', !readDocByRules('Invoice value: USD 100.123').fields.value);
const longHs = readDocByRules('Commercial invoice\nHS codes: 84713010, 8471301010');
ok('an unsupported longer HS code is not truncated or replaced by a partial list', !longHs.fields.hsCodes && !!longHs.unread?.some((x) => /HS codes.*unsupported/.test(x)));
const oldDoc: Doc = { id: 'old-hs', name: 'old', sha256: 'old', ...longHs };
const newDoc: Doc = { id: 'new-hs', name: 'new', sha256: 'new', ...readDocByRules('Commercial invoice\nHS code: 84713010') };
const docEvents: any[] = [
  { id: 'a', type: 'DOC_ATTACHED', shipmentId: 'S1', doc: oldDoc, actor: 'person', recordedAt: 1 },
  { id: 'b', type: 'DOC_ATTACHED', shipmentId: 'S1', doc: newDoc, actor: 'person', recordedAt: 2 },
  { id: 'c', type: 'DOC_HS_REVIEWED', shipmentId: 'S1', docId: oldDoc.id, replacementId: newDoc.id, reason: 'corrected-document', actor: 'person', source: 'manual', recordedAt: 3 },
];
const reviewedDocs = projectDocs([...docEvents].reverse()).docs.get('S1')!;
ok('a valid human review projects after both attachments even if events arrive out of order', reviewedDocs.find((d) => d.id === oldDoc.id)?.hsReview?.replacementId === newDoc.id);
const foreign = docEvents.map((e) => e.id === 'b' ? { ...e, shipmentId: 'S2' } : e);
ok('a replacement from another shipment is ignored', !projectDocs(foreign).docs.get('S1')?.find((d) => d.id === oldDoc.id)?.hsReview);
const forged = [{ ...docEvents[0], doc: { ...oldDoc, hsReview: { replacementId: newDoc.id, reason: 'corrected-document', by: 'fake', at: 1 } } }, docEvents[1]];
ok('a review embedded in an attachment is not trusted', !projectDocs(forged).docs.get('S1')?.find((d) => d.id === oldDoc.id)?.hsReview);
const automatic = docEvents.map((e) => e.id === 'c' ? { ...e, actor: 'system' } : e);
ok('a system actor cannot make a human HS review', !projectDocs(automatic).docs.get('S1')?.find((d) => d.id === oldDoc.id)?.hsReview);
const generated = docEvents.map((e) => e.id === 'c' ? { ...e, source: 'sim' } : e);
ok('a generated event cannot stand in for a manual HS review', !projectDocs(generated).docs.get('S1')?.find((d) => d.id === oldDoc.id)?.hsReview);
const tooEarly = docEvents.map((e) => e.id === 'c' ? { ...e, recordedAt: 0 } : e);
ok('a review cannot predate either document', !projectDocs(tooEarly).docs.get('S1')?.find((d) => d.id === oldDoc.id)?.hsReview);
const secondDoc: Doc = { ...newDoc, id: 'second-hs', name: 'second' };
const laterReview = [{ id: 'd', type: 'DOC_ATTACHED', shipmentId: 'S1', doc: secondDoc, actor: 'person', recordedAt: 4 }, { id: 'e', type: 'DOC_HS_REVIEWED', shipmentId: 'S1', docId: oldDoc.id, replacementId: secondDoc.id, reason: 'wrong-document', actor: 'person', source: 'manual', recordedAt: 5 }];
ok('the latest valid review wins', projectDocs([...laterReview, ...docEvents]).docs.get('S1')?.find((d) => d.id === oldDoc.id)?.hsReview?.replacementId === secondDoc.id);
ok('a document with nothing readable says what it could not find', readDocByRules('Hello, see attached.').unread!.length === 3);

// #480: a port or airport the OS does not know is flagged, not passed over
const unknown: Doc = { ...doc, id: 'D4', fields: { ...f, grossWeightKg: undefined, pol: { value: 'Bengaluru airport (BLR)', evidence: 'Port of loading: Bengaluru airport (BLR)' } } };
const mu = mismatches(s, [unknown], new Map());
ok('an unknown port of loading is listed as not a place on record', mu.some((m) => m.field === 'pol' && m.document.includes('not a place on record')), mu.map((m) => `${m.field}: ${m.document}`).join('; '));
const unknownPod: Doc = { ...doc, id: 'D5', fields: { ...f, grossWeightKg: undefined, pod: { value: 'Port Klang Westports', evidence: 'Port of discharge: Port Klang Westports' } } };
ok('an unknown port of discharge is listed too', mismatches(s, [unknownPod], new Map()).some((m) => m.field === 'pod' && m.document.includes('not a place on record')));
ok('a known matching port still passes', !mismatches(s, [{ ...doc, fields: { ...f, grossWeightKg: undefined } }], new Map()).some((m) => m.field === 'pol' || m.field === 'pod'));
ok('a known different port is still flagged as before', mb.some((m) => m.field === 'pol' && !m.document.includes('not a place on record')));
const noPort: Doc = { ...doc, id: 'D6', fields: { ...f, grossWeightKg: undefined, pol: undefined, pod: { value: '  ', evidence: 'Port of discharge:' } } };
ok('an absent or blank port field is not flagged', !mismatches(s, [noPort], new Map()).some((m) => m.field === 'pol' || m.field === 'pod'));
done();

