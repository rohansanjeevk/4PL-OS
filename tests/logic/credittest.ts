// The credit a disputed invoice is settled with (#1590): what a person may type, what is refused when it is written, and that
// the bill of the report (₹45,000.10, 149955 typed for 1499.55) can no longer be approved at a minus amount.
import { ok, done } from './_ok';
import { creditProblem, guardCredits, readCredit } from '../../src/kernel/credit';
import type { KernelEvent } from '../../src/kernel/types';

const bill = { total: 45000.1, ccy: 'INR' as const, disputed: 1499.55 };
const pays = (t: string) => readCredit(t, bill).pays;
ok('the credit asked for leaves the contract price, to the paisa', pays('1499.55') === 43500.55, String(pays('1499.55')));
ok('commas are read', pays('1,499.55') === 43500.55, String(pays('1,499.55')));
ok('a part credit is taken as it is', pays('1000') === 44000.1 && readCredit('1000', bill).above === 0);
const above = readCredit('14995.5', bill);
ok('above what is in dispute is no error, and says by how much', above.pays === 30004.6 && above.above === 13495.95, JSON.stringify(above));
ok('the whole bill credited leaves nothing to pay', pays('45000.10') === 0, String(pays('45000.10')));
ok('the slipped point of the report is refused, naming the bill', !!readCredit('149955', bill).problem?.includes('₹45,000.10'), readCredit('149955', bill).problem);
for (const t of ['', '  ', '0', '-5', 'abc', '52,75', '.']) ok(`“${t}” is refused with a reason`, !!readCredit(t, bill).problem && readCredit(t, bill).credit == null, JSON.stringify(readCredit(t, bill)));
ok('one paisa over the bill is refused, the bill itself is not', !!creditProblem(45000.11, 45000.1, 'INR') && !creditProblem(45000.1, 45000.1, 'INR'));

const ev = (id: string, body: Record<string, unknown>) => ({ id, aggregateId: 'i', shipmentId: '_audit', occurredAt: 1, recordedAt: 1, source: 'manual', actor: 'asha', ...body }) as unknown as KernelEvent;
const got = ev('got', { type: 'INVOICE_RECEIVED', invoice: { id: 'i', total: 45000.1, ccy: 'INR' } });
const settle = (credit: number) => ev('i:SETTLE', { type: 'DISPUTE_SETTLED', invoiceId: 'i', credit });
const refusal = (written: KernelEvent[], log: KernelEvent[]) => {
  try {
    guardCredits(written, () => log);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
ok('writing it is refused too, whoever writes', refusal([settle(149955)], [got]).includes('more than the bill'), refusal([settle(149955)], [got]));
ok('a minus credit and no number are refused', !!refusal([settle(-1)], [got]) && !!refusal([settle(NaN)], [got]));
ok('a good credit, none at all, and the whole bill are written', !refusal([settle(1499.55)], [got]) && !refusal([settle(0)], [got]) && !refusal([settle(45000.1)], [got]));
ok('an invoice in the same write is found', !!refusal([got, settle(50000)], []) && !refusal([got, settle(500)], []));
ok('the same settlement again is harmless', !refusal([settle(1499.55)], [got, settle(1499.55)]));
ok('another credit cannot take the place of one on record', refusal([settle(100)], [got, settle(1499.55)]).includes('already settled'));
let read = 0;
guardCredits([got], () => (read++, []));
ok('a write with no settlement does not read the log', read === 0);
done();
