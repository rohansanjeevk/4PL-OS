// The credit a disputed invoice is settled with (#1590). It is money off the bill, so it is never below zero and never above
// the bill. `guardCredits` runs in the kernel's `put`, so no screen, agent or import can write one that is.
import { exactMoney } from './intl';
import type { Ccy } from './orders';
import { typedNumber } from './typednumber';
import type { KernelEvent } from './types';

/** Two amounts this close are the same amount: less than a paisa or a cent apart. */
const CENT = 0.005;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** What is wrong with a credit on a bill, in words for the person, or null. */
export function creditProblem(credit: number, total: number, ccy: Ccy): string | null {
  if (!Number.isFinite(credit)) return 'The credit is not a number.';
  if (credit < 0) return 'A credit cannot be below zero.';
  if (credit > total + CENT) return `The credit is more than the bill, ${exactMoney(total, ccy)}.`;
  return null;
}

export type CreditRead =
  | { problem: string; credit?: undefined; pays?: undefined; above?: undefined }
  /** `pays` is what will be approved; `above` is how far the credit passes the amount in dispute, 0 when it does not */
  | { problem?: undefined; credit: number; pays: number; above: number };

/** What a person typed as the credit received on a dispute. */
export function readCredit(text: string, inv: { total: number; ccy: Ccy; disputed: number }): CreditRead {
  if (!text.trim()) return { problem: 'Enter the credit the carrier gave.' };
  const v = typedNumber(text);
  if (v == null) return { problem: 'This is not an amount. Type it like 1499.55 or 1,499.55.' };
  const credit = r2(v);
  const problem = creditProblem(credit, inv.total, inv.ccy);
  if (problem) return { problem };
  if (!credit) return { problem: 'With no credit, use “Carrier was right: pay in full”.' };
  return { credit, pays: Math.max(0, r2(inv.total - credit)), above: credit > inv.disputed + CENT ? r2(credit - inv.disputed) : 0 };
}

export class CreditError extends Error {}

/** Refuses a settlement whose credit is no amount off the bill, or that would replace one already on record. */
export function guardCredits(written: readonly KernelEvent[], log: () => readonly KernelEvent[]): void {
  const settled = written.filter((e) => e.type === 'DISPUTE_SETTLED');
  if (!settled.length) return;
  const all = [...log(), ...written];
  for (const s of settled) {
    // the latest reading of the invoice, as the projection takes it
    const got = all.filter((e) => e.type === 'INVOICE_RECEIVED' && e.invoice.id === s.invoiceId).at(-1);
    const inv = got?.type === 'INVOICE_RECEIVED' ? got.invoice : undefined;
    const problem = creditProblem(s.credit, inv?.total ?? Infinity, inv?.ccy ?? 'INR');
    if (problem) throw new CreditError(`Nothing was recorded. ${problem}`);
    // one settlement an invoice has one id, so a second with another credit would take the place of the first
    const before = log().find((e) => e.type === 'DISPUTE_SETTLED' && e.invoiceId === s.invoiceId);
    if (before?.type === 'DISPUTE_SETTLED' && Math.abs(before.credit - s.credit) > CENT) throw new CreditError('Nothing was recorded. This dispute is already settled with another credit.');
  }
}
