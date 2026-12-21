// #560: customs filing through a broker: the declaration from the documents, approval before sending, the broker's
// messages and clearance as a milestone for a person to post.
import { ok, done } from './_ok';
import { approveEvent, clearanceCandidate, declarationFile, filingId, prepareDeclaration, preparedEvent, projectFilings, sentEvent, SIM_BROKER, statusEvent, systemFor } from '../../src/kernel/customsfiling';
import type { Doc } from '../../src/kernel/docs';
import type { ShipmentState } from '../../src/kernel/types';

const H = 3600_000;
const now = Date.UTC(2026, 11, 20, 8);
const ship = {
  id: 'S1',
  plan: { ref: 'KES-001', refs: { MBL: 'MAEU123', PO: 'PO-9' }, destination: 'INNSA', clientId: 'KES' },
  legs: [{ seq: 1, mode: 'ocean', partyId: 'MAEU', from: 'CNSHA', to: 'INNSA', details: {}, milestones: [{ code: 'ARRIVED', plannedAt: now, locationId: 'INNSA' }, { code: 'CUSTOMS_CLEARED', plannedAt: now + 24 * H, locationId: 'INNSA' }] }],
} as unknown as ShipmentState;
const f = (value: string) => ({ value, evidence: value });
const inv: Doc = { id: 'd1', name: 'Commercial invoice', kind: 'invoice', sha256: 'x', by: 'rules', excerpt: '', fields: { consignee: f('Kestrel Home Appliances Pvt Ltd'), hsCodes: f('841810, 841850'), value: f('USD 48,200.00'), origin: f('China'), invoiceNo: f('CI-2026-77'), grossWeightKg: f('12000') } } as unknown as Doc;
const pl: Doc = { ...inv, id: 'd2', name: 'Packing list', kind: 'packing', fields: { pieces: f('40') } } as unknown as Doc;

const p = prepareDeclaration(ship, [inv, pl]);
const d = p.declaration!;
ok('the declaration comes from the documents: India files on ICEGATE at the port', p.missing.length === 0 && d.system === 'ICEGATE' && d.port === 'INNSA' && d.importer.startsWith('Kestrel'), p.missing.join('; '));
ok('HS codes, value, origin, invoice, pieces and weight are as the documents say', d.hsCodes.join() === '841810,841850' && d.value.ccy === 'USD' && d.value.amount === 48200 && d.origin === 'China' && d.invoiceNo === 'CI-2026-77' && d.pieces === 40 && d.grossKg === 12000 && d.sources.includes('Commercial invoice'));
const short = prepareDeclaration(ship, [{ ...inv, fields: { ...inv.fields, origin: undefined, hsCodes: f('8418') } } as unknown as Doc]);
ok('nothing is made up: a missing field stops it, and says which (rule 7)', short.declaration === null && short.missing.includes('the country of origin') && short.missing.includes('HS codes of six digits'));
ok('a value without its currency is not guessed', prepareDeclaration(ship, [{ ...inv, fields: { ...inv.fields, value: f('48200') } } as unknown as Doc]).missing.some((m) => /currency and amount/.test(m)));
ok('the system follows the country: the US on ACE, the EU on ICS2, others not yet', systemFor('US') === 'ACE' && systemFor('NL') === 'ICS2' && systemFor('BR') === null);

// ---- approval before anything is sent ----
let n = 0;
const ev = (body: object) => ({ recordedAt: ++n, actor: 'u1', ...body }) as { type: string; recordedAt: number; actor: string };
const refuse = (g: () => unknown) => {
  try {
    g();
    return '';
  } catch (x) {
    return (x as Error).message;
  }
};
const id = filingId('S1', 1);
const prep = preparedEvent({ id, brokerId: SIM_BROKER.id, declaration: d });
let st = projectFilings([ev(prep)]);
ok('nothing goes to the broker without a person’s approval', /must approve/.test(refuse(() => sentEvent(st.get(id), 'simulated', 'R', true))));
const sentEarly = { type: 'CUSTOMS_FILING_SENT', filingId: id, via: 'simulated', brokerRef: 'X', simulated: true };
ok('and a send written before the approval does not count', projectFilings([ev(prep), ev(sentEarly)]).get(id)?.status === 'prepared');
const appr = approveEvent(st.get(id));
st = projectFilings([ev(prep), ev(appr)]);
const ref = (await SIM_BROKER.send(d)).brokerRef;
const sent = sentEvent(st.get(id), 'simulated', ref, true);
st = projectFilings([ev(prep), ev(appr), ev(sent)]);
ok('once approved it is sent, with the broker’s reference', st.get(id)?.status === 'sent' && /^SIMBRK-/.test(st.get(id)?.sent?.brokerRef ?? ''));

// ---- the broker's messages ----
const sentAt = st.get(id)!.sent!.at;
const early = SIM_BROKER.messages(d, ref, sentAt, sentAt + 0.5 * H);
const all = SIM_BROKER.messages(d, ref, sentAt, sentAt + 24 * H);
ok('the simulated broker acknowledges, files and clears, in order, saying it is simulated', early.length === 1 && early[0].status === 'acknowledged' && all[0].status === 'acknowledged' && all[all.length - 1].status === 'cleared' && all.slice(1).every((m) => /simulated/.test(m.message)));
let cur = st.get(id)!;
const evs = [ev(prep), ev(appr), ev(sent)];
for (const m of all) {
  evs.push(ev(statusEvent(cur, m.status, m.at, m.message, true)));
  cur = projectFilings(evs).get(id)!;
}
ok('each message is recorded on the filing; the last is cleared', cur.status === 'cleared' && cur.statuses.length === all.length);
ok('a status before the declaration was sent is refused', /not gone to the broker/.test(refuse(() => statusEvent(projectFilings([ev(prep)]).get(id), 'cleared', now, 'x', false))));
const c = clearanceCandidate(cur, ship, all[all.length - 1].at);
ok('clearance becomes a CUSTOMS_CLEARED milestone for a person to post, on the leg that plans it', c?.code === 'CUSTOMS_CLEARED' && c.classifier === 'ACT' && c.legSeq === 1 && c.location === 'INNSA' && c.shipmentId === 'S1' && /SIMBRK-/.test(c.evidence ?? ''));
ok('the file for a broker names where each field came from', JSON.parse(declarationFile(d)).sources.includes('Commercial invoice'));
done();
