// Simple annualisation of the entire illustrative fee; not APR or a live credit offer.
import { dutyOffer, type DutyAssessment, type DutyFinState } from './dutyfin';

/** Percent per 365-day year: fee / amount × 365 / term days × 100. */
export function practiceDutyFeeRate(a: DutyAssessment, request?: DutyFinState): number | null {
  if (a.simulated !== true) return null;
  const offer = request?.offer ?? dutyOffer(a);
  if ('refused' in offer || offer.simulated !== true || offer.illustrative !== true || !Number.isFinite(offer.amountInr) || offer.amountInr <= 0 || offer.amountInr > Number.MAX_SAFE_INTEGER / 100 || !Number.isFinite(offer.feeInr) || offer.feeInr < 0 || offer.feeInr > Number.MAX_SAFE_INTEGER / 100 || !Number.isSafeInteger(offer.termDays) || offer.termDays <= 0) return null;
  const rate = (offer.feeInr / offer.amountInr) * (36500 / offer.termDays);
  return Number.isFinite(rate) && rate <= Number.MAX_SAFE_INTEGER / 100 ? rate : null;
}
