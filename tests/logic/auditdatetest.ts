// Fixes found by the synthetic 4PL test (#477):
//  - a rate revision no longer reprices legs that moved before it: the audit prices each leg on the card version in
//    force when the leg started;
//  - GST on a carrier invoice is checked: a reverse-charge carrier that bills GST, and tax worked on the wrong base,
//    go to review; tax at a GST rate passes;
//  - the document reader takes a container number only after a container label or when its check digit holds, not
//    any four letters and seven digits (a house bill number looks the same);
//  - a place on a document is the one it names in full, not a site whose bracket names the same city;
//  - Ask the OS reads a team's own references (MCP-2611-1856), not only the OS's own shape;
//  - an order sheet's client written without its legal form ("Pvt Ltd") is still recognised.
import { ok, done } from './_ok';
import { cardAt, matchInvoices, projectAudit, type Invoice, type RateCard } from '../../src/kernel/audit';
import { project } from '../../src/kernel/projector';
import { applyReference, CLIENTS } from '../../src/kernel/ref';
import { placeOf, readDocByRules } from '../../src/kernel/docs';
import { clientByText } from '../../src/kernel/orders';
import { checkAnswer, parseQuestion } from '../../src/kernel/ask';
import type { KernelEvent, ShipmentPlan } from '../../src/kernel/types';

const H = 36e5;
const D = 864e5;
const now = Date.UTC(2026, 11, 19, 6, 30);
let n = 1;
const E = (x: Record<string, unknown>) => ({ id: 'e' + n, aggregateId: String(x.shipmentId ?? '_t'), shipmentId: '_t', occurredAt: n, recordedAt: n++, source: 'manual', actor: 'admin', ...x }) as unknown as KernelEvent;

applyReference({ clients: [], lanes: [], locations: [
  { id: 'KOLD', name: 'Dankuni DC (Kolkata)', code: 'IN-KOL-01', kind: 'dc', country: 'IN', lat: 22.68, lon: 88.29, tz: 'Asia/Kolkata' },
  { id: 'INCCU', name: 'Kolkata port (Syama Prasad Mookerjee)', code: 'INCCU', kind: 'port', country: 'IN', lat: 22.55, lon: 88.31, tz: 'Asia/Kolkata' },
], parties: [{ id: 'RCX', name: 'Reverse Charge Roadways', kind: 'road', code: 'RCX', feed: 'Email status', reverseCharge: true, gstin: '27AAPFN7702H1ZZ' }] }, true);

// two road shipments on one lane, one before the revision and one after
const ship = (id: string, start: number, partyId: string, lr: string): KernelEvent[] => {
  const plan: ShipmentPlan = { ref: id, clientId: 'KES', origin: 'GGN', destination: 'BHW', incoterm: 'DAP', refs: { LR: lr }, weightKg: 9000, pieces: 10, legs: [{ seq: 1, mode: 'road', partyId, from: 'GGN', to: 'BHW', details: { lr }, milestones: [{ code: 'PICKED_UP', plannedAt: start, locationId: 'GGN' }, { code: 'DELIVERED', plannedAt: start + 60 * H, locationId: 'BHW' }] }] };
  return [
    E({ shipmentId: id, type: 'SHIPMENT_CREATED', plan, occurredAt: start - D, recordedAt: start - D }),
    E({ shipmentId: id, type: 'MILESTONE', classifier: 'ACT', code: 'PICKED_UP', legSeq: 1, at: start, locationId: 'GGN', occurredAt: start, recordedAt: start }),
    E({ shipmentId: id, type: 'MILESTONE', classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at: start + 60 * H, locationId: 'BHW', pod: true, occurredAt: start + 60 * H, recordedAt: start + 60 * H }),
  ];
};
const rev = now - 60 * D;
const v1: RateCard = { id: 'rc:DLV:GGN:BHW', version: 1, partyId: 'DLV', from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': 80000 }, charges: [], validFrom: now - 400 * D, validTo: now + 200 * D };
const v2: RateCard = { ...v1, version: 2, base: { '*': 75000 }, validFrom: rev };
const rcx: RateCard = { ...v1, id: 'rc:RCX:GGN:BHW', partyId: 'RCX' };
const inv = (id: string, partyId: string, lines: [string, string, number][]): Invoice => ({ id, partyId, number: id, date: now - 2 * D, ccy: 'INR', lines: lines.map(([code, ref, amount], i) => ({ n: i + 1, code: code as never, description: code, ref, amount })), total: lines.reduce((a, l) => a + l[2], 0) });
const events: KernelEvent[] = [
  E({ type: 'RATECARD_PUBLISHED', card: v1 }),
  E({ type: 'RATECARD_PUBLISHED', card: v2 }),
  E({ type: 'RATECARD_PUBLISHED', card: rcx }),
  ...ship('OLD', rev - 30 * D, 'DLV', 'LR1001'),
  ...ship('NEW', rev + 10 * D, 'DLV', 'LR1002'),
  ...ship('RC', rev + 12 * D, 'RCX', 'LR1003'),
  ...ship('TAXB', rev + 14 * D, 'DLV', 'LR1004'),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('INV-OLD', 'DLV', [['BASE', 'LR1001', 80000], ['TAX', 'LR1001', 14400]]) }),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('INV-NEW', 'DLV', [['BASE', 'LR1002', 80000]]) }),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('INV-RC', 'RCX', [['BASE', 'LR1003', 80000], ['TAX', 'LR1003', 4000]]) }),
  E({ type: 'INVOICE_RECEIVED', invoice: inv('INV-TAXB', 'DLV', [['BASE', 'LR1004', 75000], ['TAX', 'LR1004', 6750], ['TAX', 'LR1004', 8100]]) }),
];
const ships = project(events, now);
const p = projectAudit(events, ships, new Map());
const m = matchInvoices(p);
const get = (id: string) => m.invoices.find((i) => i.id === id)!;

// ---- the card in force when the leg moved ----
const card = p.cards.get('rc:DLV:GGN:BHW')!;
ok('the projected card keeps every version', card.versions?.map((v) => v.version).join(',') === '1,2', String(card.versions?.length));
ok('before the revision the old version is in force', cardAt(card, rev - D).version === 1);
ok('after the revision the new version is in force', cardAt(card, rev + D).version === 2);
ok('a leg that moved before the revision is priced on version 1 and passes', get('INV-OLD').matches[0].status === 'ok', get('INV-OLD').matches[0].why);
ok('a leg that moved after it, billed the old rate, is over', get('INV-NEW').matches[0].status === 'over', get('INV-NEW').matches[0].why);
ok('the contract basis names the version used', /v1/.test(get('INV-OLD').matches[0].why) && /v2/.test(get('INV-NEW').matches[0].why));

// ---- GST on the invoice ----
ok('GST at 18% on the freight passes', get('INV-OLD').matches[1].status === 'ok' && get('INV-OLD').status === 'Clean', `${get('INV-OLD').matches[1].status} ${get('INV-OLD').matches[1].why}`);
const rc = get('INV-RC').matches[1];
ok('a reverse-charge carrier that bills GST is unexpected', rc.status === 'unexpected' && get('INV-RC').status === 'Review', rc.why);
const tb = get('INV-TAXB').matches;
ok('tax split over two lines is checked once, on the first', tb[1].status === 'over' && tb[2].status === 'pass', `${tb[1].status} ${tb[2].status}`);
ok('tax at 19.8% of the freight (18% on a base 10% too high) goes to review', get('INV-TAXB').status === 'Review' && /19\.80%/.test(tb[1].why), tb[1].why);

// ---- container numbers on documents ----
const bl = (extra: string) => readDocByRules(`BILL OF LADING\nB/L No: BWCL123456789\nHBL No: MCPH6417637\n${extra}No. of packages: 10\nGross weight: 9,000 kg`);
ok('a house bill number is not read as the container', bl('').fields.Container == null, bl('').fields.Container?.value);
ok('a labelled container is read', bl('Container: BWCU 940219 7 40HC\n').fields.Container?.value === 'BWCU9402197', bl('Container: BWCU 940219 7 40HC\n').fields.Container?.value);
ok('an unlabelled container with a good check digit is read', bl('Equipment BWCU9402197 40HC\n').fields.Container?.value === 'BWCU9402197', bl('Equipment BWCU9402197 40HC\n').fields.Container?.value);
ok('an unlabelled one with a bad check digit is not', bl('Equipment BWCU9402190 40HC\n').fields.Container == null);

// ---- places named on documents ----
ok('a port named in full is that port, not a site whose bracket names the city', placeOf('Port of discharge: Kolkata port (Syama Prasad Mookerjee)') === 'INCCU', placeOf('Port of discharge: Kolkata port (Syama Prasad Mookerjee)'));
ok('the city alone still finds the site whose bracket names it', placeOf('Kolkata') === 'KOLD', placeOf('Kolkata'));
ok('a code is matched as a word, not inside another word', placeOf('Record of loading: Nhava Sheva (JNPT)') === 'INNSA', placeOf('Record of loading: Nhava Sheva (JNPT)'));

// ---- client names on an order sheet ----
const kes = CLIENTS.find((c) => c.id === 'KES')!;
ok('the client name with "Pvt Ltd" added is recognised', clientByText(`${kes.name} Pvt. Ltd.`) === 'KES');
ok('the exact name still is', clientByText(kes.name) === 'KES' && clientByText('KES') === 'KES');
ok('another company is not', clientByText('Kestrel Home Furnishings Ltd') == null);
// ---- Ask the OS reads a team's own references ----
ok('a team reference in a question is read', parseQuestion('Where is MCP-2611-1856?', now).refs.join() === 'MCP-2611-1856', parseQuestion('Where is MCP-2611-1856?', now).refs.join());
ok('a PO with a four-letter client code is read', parseQuestion('status of PO-ORBE-123456', now).refs.includes('PO-ORBE-123456'));
ok('the OS’s own references still are', parseQuestion('where is 4PL-2612-0042', now).refs.includes('4PL-2612-0042'));
ok('a model answer naming a team reference not in its facts is struck', checkAnswer({ answer: 'MCP-2611-9999 is late' }, []).struck.includes('MCP-2611-9999'));
done();
