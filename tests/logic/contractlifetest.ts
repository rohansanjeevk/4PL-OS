// Contract lifecycle (#722): one register across client, carrier and warehouse contracts reusing
// clientcontract renewal arithmetic, event-backed obligations and version history, and missed value
// from the findings detectors read as-is and counted once, plus expired rates and indexation not
// passed on. Sandbox done-when: a practice contract shows its renewal date, an obligation overdue
// and a missed-indexation flag.
import { ok, done } from './_ok';
import {
  contractRecordErrors, contractRegister, missedValue, obligationErrors, practiceContract,
  projectContractLife, renewalCalendar, type ContractRecord, type Obligation,
} from '../../src/kernel/contractlife';
import { renewals, type ContractState } from '../../src/kernel/clientcontract';
import { contractLifeCard } from '../../src/kernel/processhub';
import { TRACKS } from '../../src/kernel/lessons/index';
import type { CardState, InvoiceState } from '../../src/kernel/audit';
import type { Finding } from '../../src/kernel/findings';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22);
const ev = (body: object, at: number, actor = 'alice'): KernelEvent =>
  ({ id: `e${at}-${actor}`, aggregateId: '_contracts', shipmentId: '_contracts', occurredAt: at, recordedAt: at, source: 'manual', actor, ...body } as KernelEvent);

// validation
ok('a contract ending before it starts is refused',
  contractRecordErrors({ id: 'x', kind: 'carrier', partyId: 'DLV', title: 'T', startAt: now, renewalAt: now - D }).length > 0);
ok('annual indexation needs a percentage and a date',
  contractRecordErrors({ id: 'x', kind: 'client', partyId: 'KES', title: 'T', indexation: { kind: 'annual', effectiveAt: now } }).length > 0);
ok('an obligation needs a side, a title and a due date',
  obligationErrors({ id: 'o', contractId: 'client:KES' }).length >= 3);

// the sandbox done-when
const { record, obligation } = practiceContract(now);
const state = projectContractLife([
  ev({ type: 'CONTRACT_RECORD_SET', record }, now - D),
  ev({ type: 'CONTRACT_OBLIGATION_SET', obligation }, now - D),
]);
let register = contractRegister({ clientContracts: new Map(), rateCards: [], state, now });
const practice = register.find((r) => r.id === 'client:KES')!;
ok('the practice contract is on the register with its renewal date',
  !!practice && practice.renewalAt === now + 45 * D && practice.renewal?.state === 'notice passed');
ok('its obligation of theirs is overdue', practice.obligations.length === 1 && practice.obligations[0].state === 'overdue' && practice.obligations[0].side === 'theirs');
let missed = missedValue({ register, findings: [], invoices: [], ships: new Map(), rateCards: [], clientRates: [], now, sandbox: true });
ok('missed indexation is flagged with evidence and no invented amount',
  missed.flags.length === 1 && missed.flags[0].kind === 'indexation-not-passed' && missed.flags[0].amountInr === null &&
  missed.flags[0].evidence.some((e) => e.includes('No client rate')) && missed.recoverableInr === 0);
// indexation passed into a newer client rate clears the flag
missed = missedValue({
  register, findings: [], invoices: [], ships: new Map(), rateCards: [], now, sandbox: true,
  clientRates: [{ id: 'r1', clientId: 'KES', mode: 'any', basis: 'markup', value: 10, ccy: 'INR', validFrom: now - 10 * D }],
});
ok('indexation that reached the client rates is not flagged', missed.flags.length === 0);

// register folds client contracts and carrier cards, renewal arithmetic shared with clientcontract
const clientContracts = new Map<string, ContractState>([
  ['AUR', { clientId: 'AUR', terms: { ref: 'LSA-1', renewalAt: now + 90 * D, noticeDays: 30, paymentDays: 45, onTimeTarget: 0.95 }, evidence: {}, by: 'alice', at: now - 100 * D }],
]);
const card = {
  id: 'rc:DLV:BHW:GGN', version: 2, partyId: 'DLV', from: 'BHW', to: 'GGN', mode: 'road', ccy: 'INR', basis: 'trip',
  base: { '*': 40000 }, charges: [], validFrom: now - 200 * D, validTo: now + 30 * D,
  publishedBy: 'bob', publishedAt: now - 20 * D,
  history: [{ version: 1, publishedBy: 'alice', publishedAt: now - 200 * D }, { version: 2, publishedBy: 'bob', publishedAt: now - 20 * D }],
  volumeTiers: { tiers: [{ from: 10, discountPct: 3 }] },
} as unknown as CardState;
const whCard = { ...card, id: 'rc:W3PL:BHW:BHW', partyId: 'W3PL', from: 'BHW', to: 'BHW', mode: 'warehouse', volumeTiers: undefined } as unknown as CardState;
register = contractRegister({ clientContracts, rateCards: [card, whCard], state: projectContractLife([]), now });
ok('client, carrier and warehouse contracts share one register',
  register.map((r) => r.kind).sort().join() === 'carrier,client,warehouse');
const aur = register.find((r) => r.id === 'client:AUR')!;
const ren = renewals(clientContracts, now)[0];
ok('client renewal state matches clientcontract renewals exactly',
  aur.renewal?.state === ren.state && aur.renewal?.noticeBy === ren.noticeBy && aur.renewal?.days === ren.days);
const dlv = register.find((r) => r.id === 'carrier:DLV')!;
ok('a carrier contract reads its term and terms from the rate cards',
  dlv.renewalAt === card.validTo && dlv.version === 2 && (dlv.sla ?? '').includes('volume tiers') && dlv.history.length >= 1);
ok('the renewal calendar is soonest notice deadline first',
  renewalCalendar(register).every((r, i, a) => i === 0 || a[i - 1].renewal!.noticeBy <= r.renewal!.noticeBy));

// recorded contract folds over the cards and keeps version history
const rec: ContractRecord = {
  id: 'contract-carrier-DLV', kind: 'carrier', partyId: 'DLV', title: 'Delhivery framework agreement',
  ref: 'FA-9', noticeDays: 90, indexation: { kind: 'fuel', effectiveAt: now - 10 * D },
};
const recState = projectContractLife([
  ev({ type: 'CONTRACT_RECORD_SET', record: rec }, now - 5 * D),
  ev({ type: 'CONTRACT_RECORD_SET', record: { ...rec, noticeDays: 60 } }, now - 2 * D, 'bob'),
  ev({ type: 'CLIENT_CONTRACT_SET', clientId: 'AUR', terms: { ref: 'LSA-1' } }, now - 50 * D),
]);
register = contractRegister({ clientContracts, rateCards: [card], state: recState, now });
const folded = register.find((r) => r.id === 'carrier:DLV')!;
ok('a recorded contract folds over the rate cards without duplicating the register entry',
  register.filter((r) => r.id === 'carrier:DLV').length === 1 && folded.title.includes('framework') &&
  folded.noticeDays === 60 && folded.indexation?.kind === 'fuel' && folded.source.includes('recorded'));
ok('version history keeps every recorded version with who and when',
  folded.history.filter((h) => h.note.startsWith('Record')).length === 2 &&
  register.find((r) => r.id === 'client:AUR')!.history.some((h) => h.note.includes('Client contract')));

// missed value: detector findings read as-is, counted once by id and by invoice line
const finding = (over: Partial<Finding>): Finding => ({
  id: 'F1', type: 'rebate', rule: 'tier-missed', title: 'Volume tier not applied', partyId: 'DLV',
  ccy: 'INR', amount: 12000, amountInr: 12000, evidence: ['tier evidence'], at: now - D,
  lines: [{ invoiceId: 'inv1', invoiceNumber: 'N1', n: 0 }], alsoAudit: false, simulated: true, ...over,
});
missed = missedValue({
  register, invoices: [], ships: new Map(), rateCards: [card], clientRates: [], now, sandbox: true,
  findings: [
    finding({}),
    finding({}), // same finding twice
    finding({ id: 'F2', rule: 'fuel-index', title: 'Fuel above the clause', amountInr: 3000 }), // same line
    finding({ id: 'F3', rule: 'fx-index', title: 'Exchange rate above finance’s rate', amountInr: 2000, lines: [{ invoiceId: 'inv2', invoiceNumber: 'N2', n: 1 }] }),
    finding({ id: 'F4', rule: 'reweigh', title: 'Billed weight above ours', amountInr: 9999, lines: [{ invoiceId: 'inv3', invoiceNumber: 'N3', n: 0 }] }),
  ],
});
ok('missed value counts each finding and invoice line once, and only contract rules',
  missed.flags.length === 2 && missed.recoverableInr === 14000 &&
  missed.flags.every((f) => f.contractId === 'carrier:DLV'));

// expired rates still billed: flagged on the leg's own lane card, no invented recoverable figure
const expiredCard = { ...card, validFrom: now - 400 * D, validTo: now - 30 * D, versions: undefined } as unknown as CardState;
const ship = {
  id: 'S1', legs: [{ seq: 1, partyId: 'DLV', from: 'BHW', to: 'GGN', mode: 'road', milestones: [] }],
} as unknown as ShipmentState;
const invoice = {
  id: 'inv9', partyId: 'DLV', number: 'N9', date: now - 5 * D, ccy: 'INR', total: 40000,
  lines: [], matches: [{ n: 0, shipmentId: 'S1', legSeq: 1, amount: 40000, status: 'ok', variance: 0, why: '' }],
} as unknown as InvoiceState;
missed = missedValue({
  register, findings: [], invoices: [invoice], ships: new Map([['S1', ship]]),
  rateCards: [expiredCard], clientRates: [], now, sandbox: true,
});
ok('an expired rate still billed is flagged with what is not known stated',
  missed.flags.length === 1 && missed.flags[0].kind === 'expired-rate' && missed.flags[0].amountInr === null &&
  missed.flags[0].evidence.some((e) => e.includes('no recoverable figure')));
// a newer version covering the invoice date clears it
const renewedCard = {
  ...expiredCard,
  versions: [{ ...expiredCard, version: 3, validFrom: now - 30 * D, validTo: now + 300 * D, publishedBy: 'bob', publishedAt: now - 30 * D }],
} as unknown as CardState;
missed = missedValue({
  register, findings: [], invoices: [invoice], ships: new Map([['S1', ship]]),
  rateCards: [renewedCard], clientRates: [], now, sandbox: true,
});
ok('a renewed card version covering the invoice is not flagged', missed.flags.length === 0);

// obligations: done and due-soon states
const obl = (over: Partial<Obligation>): Obligation => ({ id: 'o1', contractId: 'client:AUR', side: 'ours', title: 'Send QBR pack', dueAt: now + 5 * D, ...over });
const oblState = projectContractLife([
  ev({ type: 'CONTRACT_OBLIGATION_SET', obligation: obl({}) }, now - D),
  ev({ type: 'CONTRACT_OBLIGATION_SET', obligation: obl({ id: 'o2', title: 'Pay rebate', dueAt: now - 2 * D, doneAt: now - D }) }, now - D),
]);
register = contractRegister({ clientContracts, rateCards: [], state: oblState, now });
const aur2 = register.find((r) => r.id === 'client:AUR')!;
ok('obligations carry done, due-soon and overdue states',
  aur2.obligations.find((o) => o.id === 'o1')?.state === 'due-soon' &&
  aur2.obligations.find((o) => o.id === 'o2')?.state === 'done');

// hub card (#728) and Academy lessons exist in the same slice
const hub = contractLifeCard('3 contracts · 1 obligation overdue', true);
ok('the processes-hub card names stages, framework, Academy track and health',
  hub.issue === 722 && hub.stages.length >= 5 && hub.academyTrack === 'admin' && hub.attention);
const admin = TRACKS.find((t) => t.id === 'admin')!;
ok('the Academy teaches the register and missed value',
  admin.lessons.some((l) => l.id === 'ad-contracts-register') && admin.lessons.some((l) => l.id === 'ad-contracts-missed-value'));

done();
