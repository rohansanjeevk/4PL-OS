// The most all agents could do alone in a day (#1382): the figure and what it is made of, a few questions with a fixed answer, and
// the line a limit's editor shows before a change is saved. All of it is worked out in kernel/exposure.ts.
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectLimits } from '@/kernel/ops';
import { earnedKinds, projectBars, standings } from '@/kernel/autonomy';
import { acceptance, decidedMoves } from '@/kernel/overrides';
import { bookingStanding, projectBookings } from '@/kernel/bookingagent';
import { earnedActions } from '@/kernel/agents/book';
import { DUTIES } from '@/kernel/agents/registry';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { KIND_LABEL } from '@/kernel/outreach';
import { askRule, changeLine, openMoves, proveWorstDay, RULES_ASKED, rupees, settingsOf, stepText, withChange, worstDay, type Channel, type ExposureChange, type ExposureSettings, type Proof } from '@/kernel/exposure';
import { Def } from './Explore';
import { Chevron, cx, SectionHead } from './bits';

function useSettings(): ExposureSettings {
  const k = useKernel();
  return useMemo(() => settingsOf(k.events, k.workspace, k.agentBook), [k.events, k.workspace, k.agentBook]);
}

/** What a change would do to the worst day, shown beside the button that saves it. */
export function ExposureLine({ change }: { change: ExposureChange }) {
  const s = useSettings();
  return (
    <p className="text-small text-ink" role="status" aria-label="Effect on the worst day">
      {changeLine(s, withChange(s, change))}
    </p>
  );
}

/** Whether a part has earned acting alone today: the figure assumes it has. */
function useEarned(channels: Channel[]): Map<string, boolean> {
  const k = useKernel();
  return useMemo(
    () =>
      new Map(
        channels.map((c) => {
          if (c.id === 'lead.room') return [c.id, earnedKinds(standings(acceptance(decidedMoves(k.plans, k.events)), k.reviews.values(), projectBars(k.events))).size > 0];
          if (c.id === 'carrier.booking') return [c.id, bookingStanding(projectBookings(k.events), { events: k.events, loads: k.loads, shipments: k.shipments }).earned];
          const earned = earnedActions(k.agentBook, c.id, k.events);
          return [c.id, Object.entries(DUTIES[c.id].actions).some(([id, a]) => a.alone && earned.has(id))];
        }),
      ),
    [channels, k.plans, k.events, k.reviews, k.loads, k.shipments, k.agentBook],
  );
}

export function Exposure() {
  const s = useSettings();
  const w = useMemo(() => worstDay(s), [s]);
  const [open, setOpen] = useState(false);
  const headline =
    w.moneyInr == null
      ? `There is no ceiling. The ops room’s budget is for one plan, and nothing counts the plans in a day.${w.boundedInr ? ` Everything else adds up to at most ${rupees(w.boundedInr)}.` : ''}`
      : w.moneyInr
        ? `At most ${rupees(w.moneyInr)}, if every agent did all that its limits allow.`
        : 'Nothing: as the settings stand, every step that spends money waits for a person.';
  return (
    <section id="worst-day" aria-label="The most agents could spend alone in a day">
      <SectionHead
        title={
          <>
            The most they could spend alone in 24 hours <Def name={OTHER_DEFINITIONS.agentWorstDay.name} text={OTHER_DEFINITIONS.agentWorstDay.definition} />
          </>
        }
      />
      <div className="px-5 text-body">
        <p className={cx('max-w-[90ch]', w.moneyInr == null && 'font-medium text-amber')}>{headline}</p>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 inline-flex min-h-8 items-center gap-1.5 font-medium text-ai hover:underline">
          <Chevron open={open} /> How it adds up
        </button>
        {open && <Detail s={s} />}
      </div>
    </section>
  );
}

function Detail({ s }: { s: ExposureSettings }) {
  const k = useKernel();
  const w = useMemo(() => worstDay(s), [s]);
  const earned = useEarned(w.channels);
  const left = useMemo(() => (w.endless ? openMoves(k.shipments.values(), projectLimits(k.events)) : null), [w, k.shipments, k.events]);
  const [proof, setProof] = useState<Proof | null>(null);
  useEffect(() => {
    let on = true;
    setProof(null);
    void proveWorstDay(s).then((p) => on && setProof(p));
    return () => void (on = false);
  }, [s]);
  const [amount, setAmount] = useState('100000');
  const inr = Math.max(0, Number(amount) || 0);
  const stepOf = (c: Channel) => w.steps.find((x) => x.id === c.id);
  return (
    <div className="mt-1 grid gap-x-8 gap-y-4 lg:grid-cols-2">
      <div>
        <h3 className="font-semibold">What may act alone</h3>
        {!w.channels.length && <p className="mt-1 text-muted">Nothing. Every job proposes and a person decides, or its limits are at zero.</p>}
        <ul className="mt-1 space-y-2" aria-label="What may act alone">
          {w.channels.map((c) => {
            const step = stepOf(c);
            return (
              <li key={c.id}>
                <span className="font-medium">{c.name}: </span>
                {c.perDayInr == null
                  ? `${stepText(w.endless!)} on one plan, then the same on the next, without end.`
                  : step
                    ? `${stepText(step)}, ${rupees(c.perDayInr)} together.`
                    : `up to ${c.actions} ${c.unit[c.actions === 1 ? 0 : 1]}, none of which spends money.`}
                <div className="text-small text-muted">
                  It could {c.records.join(', ')}.
                  {c.perDayInr == null && ` Someone starts each plan; nobody has to approve its moves. A move is made once on a shipment, so the shipments on record now allow at most ${left!.moves} more ${left!.moves === 1 ? 'move' : 'moves'}, ${rupees(left!.inr)}.`}
                  {!earned.get(c.id) && ' It has not earned acting alone yet, so today everything still waits for a person.'}
                </div>
              </li>
            );
          })}
        </ul>
        <h3 className="mt-3 font-semibold">Messages with nobody approving each</h3>
        <p className="mt-1 text-muted">
          {w.messages.kinds.length ? `To simulated carriers, with no limit on how many: ${w.messages.kinds.map((x) => KIND_LABEL[x].toLowerCase()).join(', ')}.` : 'None is set to go alone.'}
          {w.messages.perNegotiation > 0 && ` Up to ${w.messages.perNegotiation} counter-offers in each negotiation a person starts.`} A client is never written to without a person.
        </p>
        <p className="mt-3 text-small text-muted" role="status" aria-label="Second check">
          {!proof
            ? 'Checking the figure with a separate solver…'
            : proof.status === 'agrees'
              ? 'Worked out from the limits, and a separate solver (HiGHS) finds the same.'
              : proof.status === 'unavailable'
                ? 'Worked out from the limits. The solver that checks it could not run here.'
                : ''}
          {proof?.status === 'differs' && <span className="text-red">A separate solver finds {proof.moneyInr == null ? 'no ceiling' : rupees(proof.moneyInr)} instead. Rely on neither until this is fixed.</span>}
        </p>
        <p className="mt-1 text-small text-muted">
          This is about the settings and the checks on every write, with the limits left as they are. It does not say that a decision would be a good one, and it does not cover someone who writes to the store without the app.{k.workspace === 'sandbox' && ' Practice data: what is ordered and booked here is simulated.'}
        </p>
      </div>
      <div>
        <h3 className="font-semibold">Ask about a rule</h3>
        <label className="mt-1 flex items-center gap-2 text-small text-muted">
          Amount (₹)
          <input type="number" min={0} step={10000} value={amount} onChange={(e) => setAmount(e.target.value)} className="h-8 w-[120px] rounded-control border border-line bg-raise px-2 text-right text-[16px] text-ink sm:text-body" />
        </label>
        <dl className="mt-2 space-y-2" aria-label="Rules">
          {RULES_ASKED.map((q) => {
            const a = askRule(q.id, s, inr);
            return (
              <div key={q.id}>
                <dt className="text-muted">{q.amount ? q.ask.replace('this amount', rupees(inr)) : q.ask}</dt>
                <dd>
                  <span className={cx('font-medium', a.yes && 'text-amber')}>{a.yes ? 'Yes.' : 'No.'}</span> {a.why}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </div>
  );
}
