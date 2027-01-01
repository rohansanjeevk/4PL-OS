// Arithmetic on illustrative sandbox offers; no lending or payment is performed.
import type { DutyFinState, DutyOffer } from './dutyfin';

/** A request keeps the offer recorded with it even if the current example terms change. */
export function practiceDutyShownOffer(current: DutyOffer | { refused: string }, request?: DutyFinState): DutyOffer | { refused: string } {
  return request?.offer ?? current;
}

/** Hypothetical amount plus fee in INR, or null when the practice inputs cannot be safely added. */
export function practiceDutyTotal(offer: DutyOffer): number | null {
  if (offer.simulated !== true || offer.illustrative !== true || !Number.isFinite(offer.amountInr) || offer.amountInr <= 0 || !Number.isFinite(offer.feeInr) || offer.feeInr < 0) return null;
  const total = offer.amountInr + offer.feeInr;
  return Number.isFinite(total) && total <= Number.MAX_SAFE_INTEGER / 100 ? total : null;
}
