// The words beside a picture of an invoice (#1506), the same in every look that has one.
import type { InvoiceState } from '@/kernel/audit';
import { numberFormat } from '@/kernel/intl';
import type { InvoiceLevels } from '@/kernel/moneyflow';

export function invoiceWords(inv: InvoiceState, l: InvoiceLevels) {
  const diff = l.agreed == null ? null : l.billed - l.agreed;
  const over = diff != null && diff > 0;
  // paise are shown on all of them or on none, so the three always add up as written
  const parts = [l.billed, l.agreed ?? 0].some((c) => c % 100 !== 0);
  const say = (c: number, whole = false) => numberFormat(inv.ccy === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: inv.ccy, minimumFractionDigits: parts && !whole ? 2 : 0, maximumFractionDigits: parts && !whole ? 2 : 0 }).format(c / 100);
  const word = diff == null ? 'No agreed price to check against' : diff === 0 ? 'Billed as agreed' : `${say(Math.abs(diff))} ${over ? 'over' : 'under'} what was agreed`;
  const summary = `Billed ${say(l.billed)}. ${diff == null ? `${word}: ${l.why}.` : `Agreed ${say(l.agreed!)}. ${word}.`}`;
  return { diff, over, say, word, summary };
}
