// Merged duplicates in the lists that price things (#744): once a merge is approved, items, rate cards, client rates
// and client contracts read under the record that stayed, the freight audit prices the old carrier's legs and invoices
// on that carrier's card, and nothing changes while no merge is approved.
import { ok, done } from './_ok';
import { accruals, cardAt, legContract, matchInvoices, projectAudit, type CardState, type RateCard } from '../../src/kernel/audit';
import { draftInvoice, projectBilling, revenueFor, type ClientRate } from '../../src/kernel/billing';
import { checkProposal } from '../../src/kernel/checker';
import { penalties, projectContracts, renewals, withContractTargets } from '../../src/kernel/clientcontract';
import { contractRegister, projectContractLife } from '../../src/kernel/contractlife';
import { packOf } from '../../src/kernel/loading';
import { findDuplicates, masterRecords, type MasterProposal } from '../../src/kernel/masterdata';
import { mergedIds } from '../../src/kernel/mergedids';
import { projectPay } from '../../src/kernel/payables';
import { densityOf, projectProducts, readProducts, PRODUCT_HEADER, type Product } from '../../src/kernel/product';
import { applyReference } from '../../src/kernel/ref';
import { guessMapping } from '../../src/kernel/sheets';
import { applySla, CLIENT_SLA } from '../../src/kernel/sla';
import { projectReference } from '../../src/kernel/work';
import { PROJECTION_TASKS } from '../../src/kernel/work/projectiontasks';
import type { Proposal } from '../../src/kernel/agents/contract';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const NOW = Date.UTC(2026, 11, 24, 8);
let n = 0;
const E = (x: object, at = NOW - 60 * D, actor = 'ana') => ({ id: `m${++n}`, aggregateId: '_m', shipmentId: '_m', occurredAt: at, recordedAt: at, source: 'manual', actor, ...x }) as unknown as KernelEvent;
/** a merge one person proposes and another approves */
const merge = (domain: MasterProposal['domain'], recordId: string, canonicalId: string, at = NOW - 10 * D, recordKind?: 'carrier' | 'client') => {
  const id = `mg-${domain}-${recordId}`;
  return [
    E({ type: 'MASTER_CHANGE_PROPOSED', proposal: { id, domain, kind: 'merge', recordId, canonicalId, reason: 'same record twice', ...(recordKind ? { recordKind } : {}) } }, at - 1000, 'ana'),
    E({ type: 'MASTER_CHANGE_DECIDED', proposalId: id, decision: 'approved' }, at, 'ben'),
  ];
};
const carriers = merge('parties', 'TCI-DUP', 'TCI', NOW - 10 * D, 'carrier');

// ---------- rate cards ----------
const card = (partyId: string, base: number, x: Partial<RateCard> = {}): RateCard => ({ id: `rc:${partyId}:${x.from ?? 'GGN'}:${x.to ?? 'BHW'}`, version: 1, partyId, from: 'GGN', to: 'BHW', mode: 'road', ccy: 'INR', basis: 'trip', base: { '*': base }, charges: [], validFrom: NOW - 90 * D, validTo: NOW + 90 * D, ...x });
const pub = (c: RateCard, at = NOW - 60 * D) => E({ type: 'RATECARD_PUBLISHED', card: c }, at);
const ship = (id: string, partyId: string, start = NOW - 9 * D) =>
  ({
    id, plan: { ref: id.toUpperCase(), refs: {}, clientId: 'KES', origin: 'GGN', destination: 'BHW', weightKg: 8000 }, actualDelivery: start + 2 * D, plannedEta: start + 2 * D, podUploaded: true, events: [], modes: ['road'],
    legs: [{ seq: 1, mode: 'road', from: 'GGN', to: 'BHW', partyId, details: {}, milestones: [{ code: 'PICKED_UP', plannedAt: start, act: start, locationId: 'GGN' }, { code: 'DELIVERED', plannedAt: start + 2 * D, act: start + 2 * D, locationId: 'BHW' }] }],
  }) as unknown as ShipmentState;
const bill = (id: string, partyId: string, number: string, ref: string, amount: number, at = NOW - 5 * D) => E({ type: 'INVOICE_RECEIVED', invoice: { id, partyId, number, date: at, ccy: 'INR', total: amount, lines: [{ n: 1, code: 'BASE', description: 'Freight', ref, amount }] } }, at);
const ships = new Map([['s1', ship('s1', 'TCI-DUP')], ['s2', ship('s2', 'TCI')]]);
const audit = (evs: KernelEvent[], ss = ships) => {
  const p = projectAudit(evs, ss, new Map());
  return { p, m: matchInvoices(p) };
};
const both = [pub(card('TCI', 100000)), pub(card('TCI-DUP', 90000))];

const apart = audit(both);
ok('with no merge there are two cards, each pricing its own carrier',
  apart.p.cards.size === 2 && apart.m.contractFor('s1', 1).expected[0].amount === 90000 && mergedIds(both).none);
const one = audit([...both, ...carriers]);
ok('after the carriers are merged the lane has one card, under the carrier that stayed',
  one.p.cards.size === 1 && [...one.p.cards.keys()][0] === 'rc:TCI:GGN:BHW' && [...one.p.cards.values()].every((c) => c.partyId === 'TCI'), [...one.p.cards.keys()].join());
ok('a leg the duplicate carried is priced on that card, not its own', one.m.contractFor('s1', 1).expected[0].amount === 100000 && one.m.contractFor('s1', 1).card?.id === 'rc:TCI:GGN:BHW');
ok('a lookup by the old card id answers with the card that stayed', one.p.cards.get('rc:TCI-DUP:GGN:BHW')?.base['*'] === 100000 && one.p.cards.has('rc:TCI-DUP:GGN:BHW'));

const only = audit([pub(card('TCI-DUP', 90000)), ...carriers]);
ok('a card only the duplicate had now belongs to the carrier that stayed, and prices both',
  only.p.cards.get('rc:TCI:GGN:BHW')?.partyId === 'TCI' && ['s1', 's2'].every((s) => only.m.contractFor(s, 1).expected[0]?.amount === 90000));

const keepsDup = audit([...both, ...merge('rates', 'rc:TCI:GGN:BHW', 'rc:TCI-DUP:GGN:BHW', NOW - 12 * D), ...carriers]);
ok('an approved rate merge says which of the two cards is kept', keepsDup.p.cards.size === 1 && keepsDup.p.cards.get('rc:TCI:GGN:BHW')?.base['*'] === 90000);

const oldTerms = audit([pub(card('TCI', 100000, { validFrom: NOW - 20 * D })), pub(card('TCI-DUP', 90000)), ...carriers], new Map([['s1', ship('s1', 'TCI-DUP', NOW - 40 * D)], ['s2', ship('s2', 'TCI')]]));
ok('the duplicate’s terms still price a leg from before the kept card began, and no later one',
  oldTerms.m.contractFor('s1', 1).expected[0].amount === 90000 && oldTerms.m.contractFor('s2', 1).expected[0].amount === 100000);

const renewed = audit([pub(card('TCI-DUP', 90000)), ...carriers, pub(card('TCI', 120000, { version: 2, validFrom: NOW - 2 * D }), NOW - 2 * D)]);
const rc = renewed.p.cards.get('rc:TCI:GGN:BHW')!;
ok('a card published after the merge is the next version of the one that stayed, and does not reprice earlier legs',
  rc.version === 2 && rc.base['*'] === 120000 && cardAt(rc, NOW - 9 * D).base['*'] === 90000 && renewed.m.contractFor('s1', 1).expected[0].amount === 90000);

const lanes = audit([pub(card('TCI', 100000)), pub(card('TCI', 40000, { to: 'BLR' })), pub(card('VRL', 70000)), ...merge('rates', 'rc:TCI:GGN:BHW', 'rc:TCI:GGN:BLR'), ...merge('rates', 'rc:VRL:GGN:BHW', 'rc:TCI:GGN:BHW')]);
ok('a rate merge into another lane or another carrier is not followed: every card keeps pricing its own',
  lanes.p.cards.size === 3 && lanes.m.contractFor('s2', 1).expected[0].amount === 100000);

const places = audit([pub(card('TCI', 100000, { to: 'BHW-2' })), ...merge('places', 'BHW-2', 'BHW')]);
ok('a card to a merged place prices the place that stayed', places.p.cards.get('rc:TCI:GGN:BHW')?.to === 'BHW' && places.m.contractFor('s2', 1).source === 'ratecard');

// ---------- invoices ----------
const inv = audit([...both, bill('i1', 'TCI', 'T-1', 'S1', 100000), bill('i2', 'TCI-DUP', 'T-2', 'S2', 118000), bill('i3', 'TCI-DUP', 'T-1', 'S1', 100000, NOW - 4 * D), ...carriers]);
const of = (id: string) => inv.m.invoices.find((x) => x.id === id)!;
ok('the carrier that stayed can bill a leg written under the duplicate', of('i1').matches[0].status === 'ok' && of('i1').status === 'Clean', JSON.stringify(of('i1').matches[0]));
ok('an invoice under the duplicate is held to the kept card', of('i2').matches[0].status === 'over' && Math.round(of('i2').matches[0].variance) === 18000);
ok('the same invoice number under both ids is one invoice received twice', of('i3').duplicateOf === 'i1' && of('i3').partyId === 'TCI-DUP');
const before = audit([...both, bill('i1', 'TCI', 'T-1', 'S1', 100000)]);
ok('without the merge that invoice names a carrier that carried nothing', before.m.invoices[0].matches[0].status === 'unexpected');
ok('accruals read the kept card too', accruals(ships, one.m.contractFor, []).every((r) => r.expectedInr === 100000));

const evs = [...both, bill('i1', 'TCI', 'T-1', 'S1', 100000), ...carriers];
const sent = structuredClone(PROJECTION_TASKS.audit(evs, ships, new Map(), undefined, true));
ok('a background worker, which holds no reference lists, gives the same answer', sent.cards.size === 1 && sent.matched.invoices[0].status === 'Clean' && sent.matched.contracts.get('s1|1')?.expected[0].amount === 100000);

// readers that price a leg by carrier and lane, and the Checker, agree
applyReference(projectReference(carriers), true);
ok('any screen that prices a leg from the cards gets the kept card', legContract(ships.get('s1')!, 1, one.p.cards, new Map()).expected[0].amount === 100000);
const steps = [...ships.values()].flatMap((s) => s.legs[0].milestones.map((m) => ({ ...E({ type: 'MILESTONE', classifier: 'ACT', code: m.code, legSeq: 1, at: m.act, locationId: m.locationId }, m.act!), shipmentId: s.id }) as KernelEvent));
const faults = (id: string, amount: number, log: KernelEvent[]) =>
  checkProposal({ id: 'p', duty: 'finance.audit', action: 'approve', target: { kind: 'invoice', id, ref: 'T' }, key: 'k', title: 't', reason: 'r', evidence: [], moneyInr: amount, contacts: 'none', simulated: true } as unknown as Proposal, [E({ type: 'INVOICE_APPROVED', invoiceId: id, amount }, NOW)], { events: log, shipments: ships, staging: [] }, NOW)
    .filter((f) => f.check === 'shipment' || f.check === 'contract' || f.check === 'money').filter((f) => !/does not say so/.test(f.why)).map((f) => f.why).join(' | ');
const log = [...both, ...steps, ...carriers];
ok('the Checker finds no fault in the kept carrier billing the duplicate’s leg', faults('i1', 100000, [...log, bill('i1', 'TCI', 'T-1', 'S1', 100000)]) === '', faults('i1', 100000, [...log, bill('i1', 'TCI', 'T-1', 'S1', 100000)]));
ok('and holds the duplicate’s invoice to the kept card', /rate card v1 gives/.test(faults('i2', 118000, [...log, bill('i2', 'TCI-DUP', 'T-2', 'S2', 118000)])));
applyReference(projectReference([]), true);

// ---------- items ----------
const item = (sku: string, l: number, x: Partial<Product> = {}): Product => ({ sku, l, w: 1, h: 1, grossKg: 100 * l, clientId: 'KES', ...x });
const items = [E({ type: 'PRODUCT_SET', product: item('FR-340', 1) }), E({ type: 'PRODUCT_SET', product: item('FR340', 2) })];
const itemMerge = merge('items', 'FR340', 'FR-340');
const pm = projectProducts([...items, ...itemMerge]);
ok('a merged item is listed once, under the SKU that stayed', [...pm.items.keys()].join() === 'FR-340' && pm.merged?.get('FR340') === 'FR-340');
ok('an order naming the old SKU is packed as the item that stayed', packOf('FR340', pm).pack.l === 1 && packOf('FR340', projectProducts(items)).pack.l === 2);
ok('and its density is read from that item', Math.round(densityOf(pm, [{ sku: 'FR340' }])!.kgPerCbm) === 100);
ok('an item written for the old SKU after the merge does not bring it back', projectProducts([...items, ...itemMerge, E({ type: 'PRODUCT_SET', product: item('FR340', 3) }, NOW)]).items.size === 1);
const sheet = [PRODUCT_HEADER, PRODUCT_HEADER.map((h) => ({ SKU: 'FR340', 'Length m': '3', 'Width m': '1', 'Height m': '1' })[h] ?? '')];
const row = readProducts(sheet, guessMapping(PRODUCT_HEADER, 'products'), pm);
ok('a spreadsheet row for a merged SKU is refused, naming the item to change', row.products.length === 0 && row.errors.some((e) => e.msg.includes('FR340 was merged into FR-340')), JSON.stringify(row));

// ---------- client rates ----------
const rate = (id: string, clientId: string, value: number, x: Partial<ClientRate> = {}): ClientRate => ({ id, clientId, mode: 'any', basis: 'perShipment', value, ccy: 'INR', validFrom: NOW - 100 * D, ...x });
const rates = [E({ type: 'CLIENT_RATE_SET', rate: rate('r1', 'KES', 5000) }), E({ type: 'CLIENT_RATE_SET', rate: rate('r2', 'KES', 7000) }), E({ type: 'CLIENT_RATE_SET', rate: rate('r3', 'KES', 40, { mode: 'road', basis: 'perKm' }) })];
ok('a merged client rate is left out and the one that stayed prices the shipment',
  projectBilling([...rates, ...merge('rates', 'r2', 'r1')]).rates.map((r) => r.id).join() === 'r1,r3' && revenueFor(ships.get('s2')!, projectBilling([rates[0], rates[1], ...merge('rates', 'r2', 'r1')]).rates, () => null)?.inr === 5000);
ok('a merge into a rate for another kind of charge is not followed', projectBilling([...rates, ...merge('rates', 'r1', 'r3')]).rates.length === 3);
const clients = merge('parties', 'KES-DUP', 'KES', NOW - 10 * D, 'client');
const dupShip = { ...ship('s3', 'TCI'), plan: { ...ship('s3', 'TCI').plan, clientId: 'KES-DUP' } } as ShipmentState;
applyReference(projectReference(clients), true);
const merged = projectBilling([E({ type: 'CLIENT_RATE_SET', rate: rate('r9', 'KES-DUP', 6000) }), ...clients]).rates;
const revenue = revenueFor(dupShip, merged, () => null);
ok('a merged client’s rates and shipments price and bill under the client that stayed',
  merged[0].clientId === 'KES' && revenue?.inr === 6000 &&
  draftInvoice([{ s: dupShip, revenue, revenueInr: 6000, costInr: null, marginInr: null }], 'KES', NOW - 30 * D, NOW, 18, 1, 'x')?.subtotalInr === 6000);

// ---------- client contracts ----------
const terms = (clientId: string, t: object | null, at = NOW - 60 * D) => E({ type: 'CLIENT_CONTRACT_SET', clientId, terms: t }, at);
const a = { ref: 'A-1', renewalAt: NOW + 40 * D, noticeDays: 30, paymentDays: 45, onTimeTarget: 0.95, podH: 12, penalty: { perLate: 500 } };
const b = { ref: 'B-1', renewalAt: NOW + 80 * D, paymentDays: 15, onTimeTarget: 0.8, podH: 48 };
const cs = [terms('KES', a), terms('KES-DUP', b), ...clients];
const held = projectContracts(cs);
ok('two merged clients have one contract, the surviving client’s', held.size === 1 && held.get('KES')?.terms.ref === 'A-1' && held.get('KES-DUP')?.terms.ref === 'A-1' && renewals(held, NOW).length === 1);
ok('its target holds for shipments written under either id', ['KES', 'KES-DUP'].every((c) => withContractTargets(new Map(), held).get(c)?.onTime === 0.95));
applySla(cs);
ok('so do its hours for proof of delivery', CLIENT_SLA['KES-DUP']?.podH === 12 && CLIENT_SLA.KES?.podH === 12);
ok('and its payment days', projectPay(cs, [], [], NOW).terms.client['KES-DUP'] === 45);
const late = { ...dupShip, legs: [{ ...dupShip.legs[0], milestones: dupShip.legs[0].milestones.map((m) => ({ ...m, plannedAt: m.plannedAt - 9 * D })) }], plannedEta: dupShip.plannedEta - 9 * D } as ShipmentState;
ok('its late penalty counts a merged client’s late delivery', penalties([late], held.get('KES')!, NOW - 30 * D, NOW).length === 1);
applySla([]);
ok('terms saved after the merge change the one contract', projectContracts([...cs, terms('KES-DUP', { ...b, ref: 'B-2' }, NOW)]).get('KES')?.terms.ref === 'B-2' && projectContracts([...cs, terms('KES', null, NOW)]).size === 0);
const keepB = projectContracts([terms('KES', a), terms('KES-DUP', b), ...merge('contracts', 'KES', 'KES-DUP', NOW - 11 * D), ...clients]);
ok('a contract merge says which terms are kept when the clients are merged too', keepB.size === 1 && keepB.get('KES')?.terms.ref === 'B-1');
const apartClients = projectContracts([terms('AUR', a), terms('VEL', b), ...merge('contracts', 'VEL', 'AUR')]);
ok('a contract merged between two clients is read for both and listed once', apartClients.size === 1 && apartClients.get('VEL')?.terms.ref === 'A-1');

const life = [...cs, E({ type: 'CONTRACT_OBLIGATION_SET', obligation: { id: 'o1', contractId: 'client:KES-DUP', side: 'ours', title: 'Quarterly review', dueAt: NOW + 5 * D } })];
const cards = audit([...both, ...carriers]).p.cards;
const register = contractRegister({ clientContracts: projectContracts(life), rateCards: [...cards.values()] as CardState[], state: projectContractLife([...life, ...carriers]), now: NOW });
ok('the contract register holds one contract per client and carrier, with the duplicate’s obligation on it',
  register.map((r) => r.id).sort().join() === 'carrier:TCI,client:KES' && register.find((r) => r.id === 'client:KES')?.obligations.length === 1, JSON.stringify(register.map((r) => [r.id, r.obligations.length])));

// ---------- governance ----------
const records = masterRecords({ places: [], parties: [], clients: [], items: [...pm.items.values()], rateCards: [...keepsDup.p.cards.values()], clientRates: [], contracts: [...keepB.values()], merges: [...carriers], retired: new Set() } as never);
ok('governance lists the card and contract that stayed, whichever was kept', records.filter((r) => r.domain === 'rates').length === 1 && records.filter((r) => r.domain === 'contracts').length === 1);
const pairs = (cs2: RateCard[]) => findDuplicates(masterRecords({ places: [], parties: [], clients: [], items: [], rateCards: cs2 as CardState[], clientRates: [], contracts: [], merges: [], retired: new Set() })).length;
ok('cards for two lanes, or two carriers on one lane, are not offered as duplicates', pairs([card('TCI', 1), card('TCI', 1, { to: 'BLR' }), card('VRL', 1)]) === 0);
applyReference(projectReference([]), true);

done();
