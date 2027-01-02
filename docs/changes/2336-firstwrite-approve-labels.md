## First-write browser test accepts every Approve label (#2336)

The first-write browser test now finds the Approve button under any of its three labels — “Approve N move(s)”, “Approve the plan”, or “Approve with no paid moves…” — instead of only the paid-moves label, which a plan with no paid moves at some simulated hours does not show. The offline save and `OPS_PLAN_DECIDED` checks are unchanged, and no app code changes.
