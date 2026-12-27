// The simulated lender behind the lender seam (#515): made-up terms for practice in the sandbox, so the early-payment
// flow can be tried end to end. It is not a lender, its terms are not an offer of credit, and no money moves. A real
// lender (RBI-regulated: a bank, an NBFC or TReDS) is a provider of its own behind the same seam, after legal advice.
//
//   pays       the invoice's net less its fee, the next day
//   fee        1.5% of the net for each 30 days to the due date, pro rata, plus ₹250, rounded to the rupee
//   refuses    under 3 or over 90 days to the due date, a net under ₹10,000 or over ₹50,00,000
//   offer      stands for 48 hours
//   statement  repaid the net on the due date; pays us 20% of its fee (all simulated)
import type { Lender } from '../earlypay';

const D = 864e5;
export const SIM_LENDER_TERMS = { pctPer30Days: 1.5, flatInr: 250, minDays: 3, maxDays: 90, minInr: 10_000, maxInr: 5_000_000, offerHours: 48, ourShare: 0.2 } as const;

export const simulatedLender: Lender = {
  id: 'sim-lender',
  name: 'Sample Lender (simulated)',
  simulated: true,
  quote(v, now) {
    const t = SIM_LENDER_TERMS;
    const days = Math.ceil((v.dueAt - now) / D);
    if (days < t.minDays) return { ok: false, reason: `due in under ${t.minDays} days` };
    if (days > t.maxDays) return { ok: false, reason: `due in over ${t.maxDays} days` };
    if (v.netInr < t.minInr) return { ok: false, reason: 'under ₹10,000' };
    if (v.netInr > t.maxInr) return { ok: false, reason: 'over ₹50,00,000' };
    const feeInr = Math.round((v.netInr * t.pctPer30Days * days) / 30 / 100 + t.flatInr);
    return { ok: true, advanceInr: Math.round((v.netInr - feeInr) * 100) / 100, feeInr, days, payOn: now + D, repayOn: v.dueAt, expiresAt: now + t.offerHours * 3600_000 };
  },
  statement({ netInr, feeInr }) {
    return { repaidInr: netInr, ourFeeInr: Math.round(feeInr * SIM_LENDER_TERMS.ourShare) };
  },
};
