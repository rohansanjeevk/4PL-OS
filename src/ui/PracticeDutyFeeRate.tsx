import type { DutyAssessment, DutyFinState } from '@/kernel/dutyfin';
import { practiceDutyFeeRate, PRACTICE_DUTY_FEE_RATE_DEFINITION } from '@/kernel/metrics';

export function PracticeDutyFeeRate({ assessments, requests }: { assessments: readonly DutyAssessment[]; requests: ReadonlyMap<string, DutyFinState> }) {
  const rows = assessments.map((a) => ({ id: a.id, reference: a.reference, rate: practiceDutyFeeRate(a, requests.get(a.id)) })).filter((r) => r.rate !== null);
  if (!rows.length) return null;
  return <section className="mt-2 text-[12px]" aria-label="Practice duty-financing fee comparison" data-testid="practice-duty-fee-rate" title={PRACTICE_DUTY_FEE_RATE_DEFINITION}>
    <p className="text-muted">Practice arithmetic: the full quoted fee divided by the amount and annualised over the term using 365 days. Current examples include a flat charge. This is a simple percentage, not APR or a real loan.</p>
    <ul>{rows.map((r) => <li key={r.id}>{r.reference}: {r.rate!.toFixed(2)}% simple annualised fee (simulated).</li>)}</ul>
  </section>;
}
