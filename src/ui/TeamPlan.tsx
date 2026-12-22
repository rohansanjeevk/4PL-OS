// Plan (#495), under the team settings in Sim & data: the team's plan (Free, Starter or Growth), what it includes, and
// what is used this month against its limits, all from kernel/plans.ts. An admin of a team set up by hand moves it to
// another plan; a team that signed up on its own is moved by the 4PL OS team after an invoice (no card payments).
// Shown in a shipper team, or in any team once a plan is set: a 4PL team with no plan has no limits and sees nothing.
// In the sandbox the plans do not apply, and the panel says so.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PLAN_IDS, PLANS, planEvent, planUsage, projectPlan, type PlanId } from '@/kernel/plans';
import { Btn, cx } from './bits';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const n = (x: number) => x.toLocaleString('en-IN');

export function TeamPlan() {
  const k = useKernel();
  const live = k.workspace === 'live';
  const state = useMemo(() => (live ? projectPlan(k.events) : null), [live, k.events]);
  const usage = useMemo(() => (state ? planUsage(k.events, [...k.shipments.values(), ...k.archived.values()], k.now) : null), [state, k.events, k.shipments, k.archived, k.now]);
  const [pick, setPick] = useState<PlanId>('starter');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!state && k.teamKind !== 'shipper') return null;
  const canSet = live && k.isAdmin && k.can('TEAM_PLAN_SET') && !state?.selfServe;
  const move = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const e = planEvent(state, pick);
      await k.record(e as unknown as { type: string } & Record<string, unknown>, 'plan', `${pick}:${Date.now()}`);
      setMsg({ ok: true, t: `The team is on the ${PLANS[pick].label} plan now.` });
    } catch (err) {
      setMsg({ ok: false, t: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };
  const p = state ? PLANS[state.plan] : null;
  return (
    <section aria-label="Plan" className="mt-5">
      <h2 className="text-[13px] font-semibold">Plan</h2>
      {!live ? (
        <p className="mt-0.5 max-w-[860px] text-[12px] text-muted">Plans apply to the live workspace only. Practice data is simulated and has no limits.</p>
      ) : !state || !p || !usage ? (
        <p className="mt-0.5 max-w-[860px] text-[12px] text-muted">No plan is set, so there are no limits. Setting one starts its limits at once.</p>
      ) : (
        <>
          <p className="mt-0.5 max-w-[860px] text-[12px] text-muted">
            The team is on the <b className="text-ink">{p.label}</b> plan since {abs(state.at)}. {p.includes.join(', ')}. Paid plans are invoiced by hand; no card is taken here.
          </p>
          <table aria-label="Plan limits" className="mt-2 w-full max-w-[560px] text-[12.5px]">
            <tbody>
              <tr className="border-t border-line2">
                <td className="py-1 pr-3">Shipments tracked this month (UTC)</td>
                <td className={cx('py-1 text-right tabular-nums', usage.shipmentsThisMonth >= p.shipmentsPerMonth && 'text-red')}>
                  {n(usage.shipmentsThisMonth)} of {n(p.shipmentsPerMonth)}
                </td>
              </tr>
              <tr className="border-t border-line2">
                <td className="py-1 pr-3">Invoice audit imports</td>
                <td className={cx('py-1 text-right tabular-nums', p.auditImports != null && usage.auditImports >= p.auditImports && 'text-red')}>
                  {p.auditImports == null ? 'no limit' : `${n(usage.auditImports)} of ${n(p.auditImports)}`}
                </td>
              </tr>
              <tr className="border-t border-line2">
                <td className="py-1 pr-3">People, with invitations</td>
                <td className="py-1 text-right tabular-nums">up to {n(p.people)}</td>
              </tr>
            </tbody>
          </table>
          {state.selfServe && <p className="mt-2 max-w-[860px] text-[12px] text-muted">This team signed up on its own. To move to Starter or Growth, write to the 4PL OS team; the plan changes once the invoice is sent.</p>}
        </>
      )}
      {canSet && (
        <div className="mt-2 flex flex-wrap items-end gap-2 text-[12.5px]">
          <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
            Move the team to
            <select aria-label="Plan to move to" className={field} value={pick} onChange={(e) => setPick(e.target.value as PlanId)}>
              {PLAN_IDS.map((id) => (
                <option key={id} value={id}>
                  {PLANS[id].label}: {n(PLANS[id].shipmentsPerMonth)} shipments a month, {PLANS[id].people === 1 ? '1 person' : `${PLANS[id].people} people`}
                </option>
              ))}
            </select>
          </label>
          <Btn kind="line" disabled={busy || state?.plan === pick} onClick={() => void move()}>
            {busy ? 'Moving…' : 'Move'}
          </Btn>
        </div>
      )}
      {msg && (
        <p role={msg.ok ? 'status' : 'alert'} className={cx('mt-2 text-[12px]', msg.ok ? 'text-ok' : 'text-red')}>
          {msg.t}
        </p>
      )}
    </section>
  );
}
