// Client credit exposure (#2332): owed, draft and delivered-unbilled amounts against a
// credit limit a person set. No limit on record means not checked, never a guessed one.
import { ok, done } from './_ok';
import { creditExposure } from '../../src/kernel/creditexposure';
import { TERM_KEYS, cleanTerms, type ContractState } from '../../src/kernel/contractseam';
import type { ClientInvoiceState } from '../../src/kernel/billing';
import type { Receivable } from '../../src/kernel/payables';

const now = Date.UTC(2027, 0, 2);
const D = 864e5;
const contract = (clientId: string, creditLimitInr?: number): ContractState => ({
  clientId,
  terms: creditLimitInr == null ? { paymentDays: 45 } : { paymentDays: 45, creditLimitInr },
  evidence: {},
  by: 'person',
  at: now - D,
});
const receivable = (clientId: string, outstandingInr: number, dueAt: number): Receivable => ({
  invoiceId: `inv-${clientId}-${outstandingInr}`,
  number: 'INV-1',
  clientId,
  amountInr: outstandingInr,
  receivedInr: 0,
  outstandingInr,
  dueAt,
});
const draft = (clientId: string, totalInr: number): ClientInvoiceState =>
  ({ id: `d-${clientId}`, number: 'D-1', clientId, status: 'draft', totalInr, credits: [] }) as unknown as ClientInvoiceState;

const contracts = new Map([
  ['over', contract('over', 100_000)],
  ['near', contract('near', 100_000)],
  ['within', contract('within', 100_000)],
  ['nolimit', contract('nolimit')],
  ['quiet', contract('quiet', 50_000)],
]);
const rows = creditExposure(
  [receivable('over', 70_000, now - D), receivable('over', 10_000, now + D), receivable('near', 60_000, now + D), receivable('within', 10_000, now + D), receivable('nolimit', 900_000, now - D)],
  [draft('over', 15_000), draft('near', 20_000)],
  contracts,
  new Map([['over', 10_000], ['within', 5_000]]),
  now,
);
const by = (id: string) => rows.find((r) => r.clientId === id)!;

ok('over the limit is flagged, parts named apart', by('over').state === 'over' && by('over').owedInr === 80_000 && by('over').draftInr === 15_000 && by('over').unbilledInr === 10_000 && by('over').totalInr === 105_000);
ok('the overdue part is named apart from what is owed', by('over').overdueInr === 70_000);
ok('headroom is negative when over', by('over').headroomInr === -5_000);
ok('four fifths used counts as near', by('near').state === 'near' && by('near').totalInr === 80_000 && by('near').headroomInr === 20_000);
ok('well under the limit is within it', by('within').state === 'within' && by('within').totalInr === 15_000);
ok('no limit on record is not checked, however much is owed', by('nolimit').state === 'not checked' && by('nolimit').limitInr === null && by('nolimit').headroomInr === null && by('nolimit').usedShare === null);
ok('a client with a limit and nothing owed is still listed', by('quiet').state === 'within' && by('quiet').totalInr === 0);
ok('over sorts before near, within and not checked', rows.map((r) => r.clientId).join() === 'over,near,within,quiet,nolimit');

// the limit is a person-set term only: cleaned like other terms, dropped when it makes
// no sense, and not a term the contract reader can return
ok('a person-set limit is kept', cleanTerms({ creditLimitInr: 250_000 }).creditLimitInr === 250_000);
ok('a limit that makes no sense is dropped, never corrected', cleanTerms({ creditLimitInr: 0 }).creditLimitInr === undefined && cleanTerms({ creditLimitInr: -5 }).creditLimitInr === undefined);
ok('the contract reader cannot set a limit', !(TERM_KEYS as readonly string[]).includes('creditLimitInr'));
ok('payment days alone never become a limit', creditExposure([], [], new Map([['x', contract('x')]]), new Map(), now).length === 0);

done();
