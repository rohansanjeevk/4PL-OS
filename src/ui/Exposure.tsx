// The most all agents could do alone in a day (#1382): the figure and what it is made of, a few questions with a fixed answer, and
// the line a limit's editor shows before a change is saved. All of it is worked out in kernel/exposure.ts.
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { earnedKinds, projectBars, standings } from '@/kernel/autonomy';
import { acceptance, decidedMoves } from '@/kernel/overrides';
import { bookingStanding, projectBookings } from '@/kernel/bookingagent';
import { earnedActions } from '@/kernel/agents/book';
import { DUTIES } from '@/kernel/agents/registry';
import { SHARED_ON_LIVE, sharedLimit, sharedParts } from '@/kernel/sharedlimit';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { KIND_LABEL } from '@/kernel/outreach';
import { askRule, changeLine, filterChannels, proveWorstDay, RULES_ASKED, rupees, settingsOf, stepText, withChange, worstDay, type Channel, type ChannelQueue, type ExposureChange, type ExposureSettings, type Proof } from '@/kernel/exposure';
import { Def } from './Explore';
import { Btn, Chevron, cx, SectionHead } from './bits';
import { rel } from './format';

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
  // what each agent's own limits would let through together, were there no shared one
  const own = useMemo(() => worstDay({ ...s, sharedInr: Infinity }).ownInr, [s]);
  const headline = w.moneyInr
    ? own > w.moneyInr
      ? `At most ${rupees(w.moneyInr)}: the limit all agents share. Their own limits add up to ${rupees(own)}.`
      : `At most ${rupees(w.moneyInr)}, if every agent did all that its limits allow.`
    : own > 0
      ? `Nothing: the limit all agents share is ${s.sharedInr > 0 ? 'too low for any step' : 'not set'}, so every step that spends money waits for a person. Their own limits add up to ${rupees(own)}.`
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
        <p className="max-w-[90ch]">{headline}</p>
        <SharedLimitForm />
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 inline-flex min-h-8 items-center gap-1.5 font-medium text-ai hover:underline">
          <Chevron open={open} /> How it adds up
        </button>
        {open && <Detail s={s} />}
      </div>
    </section>
  );
}

/** The limit every agent acting alone shares (#1459): what it is, what has gone in the last 24 hours, and an admin's change to it. */
function SharedLimitForm() {
  const k = useKernel();
  const now = useMemo(() => sharedLimit(k.events), [k.events]);
  const parts = useMemo(() => sharedParts(k.events, k.now), [k.events, k.now]);
  const spent = parts.reduce((a, p) => a + p.inr, 0);
  const [draft, setDraft] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const admin = k.can('AGENT_SHARED_LIMIT_SET');
  if (k.workspace === 'live' && !SHARED_ON_LIVE)
    return (
      <p role="note" aria-label="Limit all agents share" className="mt-1 max-w-[90ch] text-muted">
        One limit for all agents together cannot be set in the live workspace yet, so nothing here spends money without a person.
      </p>
    );
  const value = draft === null ? now.perDayInr : Math.round(Number(draft));
  const bad = draft !== null && (draft.trim() === '' || !Number.isFinite(value) || value < 0);
  const changed = !bad && value !== now.perDayInr;
  const save = async () => {
    setMsg('');
    try {
      await k.record({ type: 'AGENT_SHARED_LIMIT_SET', perDayInr: value }, 'agents', `shared:${Date.now()}`);
      setDraft(null);
      setMsg('Saved.');
    } catch (e) {
      setMsg((e as Error)?.message ?? 'The limit could not be saved.');
    }
  };
  return (
    <form
      aria-label="Limit all agents share"
      className="mt-2 max-w-[90ch]"
      onSubmit={(e) => {
        e.preventDefault();
        if (admin && changed) void save();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-small text-muted">
          Most all agents may spend alone in 24 hours (₹)
          <input type="number" min={0} step="any" disabled={!admin} value={draft ?? now.perDayInr} onChange={(e) => (setMsg(''), setDraft(e.target.value))} className="tnum mt-0.5 block h-8 w-[150px] rounded-control border border-line bg-raise px-2 text-right text-[16px] text-ink sm:text-body" />
        </label>
        <Btn type="submit" kind="line" disabled={!admin || !changed}>
          Save the shared limit
        </Btn>
        <span role="status" className="pb-1.5 text-small text-muted">
          {msg || (!admin ? 'Only an admin changes this limit.' : '')}
        </span>
      </div>
      {changed && (
        <div className="mt-1.5">
          <ExposureLine change={{ sharedInr: value }} />
        </div>
      )}
      <p className="mt-1 text-small text-muted">
        {now.by ? `Set by ${k.nameOf(now.by)} ${rel(now.at!, k.now)}. ` : 'Never set, so nothing that spends goes ahead alone. '}
        {!Number.isFinite(spent)
          ? 'What agents have spent alone in the last 24 hours is not known, so everything that spends waits.'
          : spent > 0
            ? `${rupees(spent)} spent alone in the last 24 hours: ${parts.map((p) => `${p.name} ${rupees(p.inr)}`).join(', ')}.${now.perDayInr > 0 && spent >= now.perDayInr ? ' The rest waits for a person until some of it is a day old.' : ''}`
            : 'Nothing spent alone in the last 24 hours.'}{' '}
        It sits on top of each agent’s own limits and replaces none.
      </p>
    </form>
  );
}

function Detail({ s }: { s: ExposureSettings }) {
  const k = useKernel();
  const w = useMemo(() => worstDay(s), [s]);
  const earned = useEarned(w.channels);
  const [proof, setProof] = useState<Proof | null>(null);
  useEffect(() => {
    let on = true;
    setProof(null);
    void proveWorstDay(s).then((p) => on && setProof(p));
    return () => void (on = false);
  }, [s]);
  const [amount, setAmount] = useState('100000');
  const inr = Math.max(0, Number(amount) || 0);
  const [queue, setQueue] = useState<ChannelQueue>('all');
  const shown = filterChannels(w.channels, queue, earned);
  const stepOf = (c: Channel) => w.own.find((x) => x.id === c.id);
  return (
    <div className="mt-1 grid gap-x-8 gap-y-4 lg:grid-cols-2">
      <div>
        <h3 className="font-semibold">What may act alone</h3>
        {!w.channels.length && <p className="mt-1 text-muted">Nothing. Every job proposes and a person decides, or its limits are at zero.</p>}
        {w.channels.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="What may act alone queue">
            {(
              [
                ['unearned', 'Not earned yet', 'Queue: parts that have not earned acting alone'],
                ['spends', 'Spends money', 'Queue: parts that may spend money alone'],
                ['free', 'Spends nothing', 'Queue: parts that spend nothing alone'],
                ['earned', 'Earned', 'Queue: parts that have earned acting alone'],
                ['all', 'All', 'Queue: every part that may act alone'],
              ] as [ChannelQueue, string, string][]
            ).map(([val, label, aria]) => (
              <button key={val} type="button" aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-small sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-small text-muted" data-testid="exposure-queue-count">
              {shown.length} of {w.channels.length} shown
            </span>
          </div>
        )}
        {w.channels.length > 0 && shown.length === 0 && <p className="mt-1 text-muted">Nothing in this queue.</p>}
        <ul className="mt-1 space-y-2" aria-label="What may act alone">
          {shown.map((c) => {
            const step = stepOf(c);
            return (
              <li key={c.id}>
                <span className="font-medium">{c.name}: </span>
                {step
                  ? `${stepText(step)}, ${rupees(c.perDayInr)} together.`
                  : `up to ${c.actions} ${c.unit[c.actions === 1 ? 0 : 1]}, none of which spends money.`}
                <div className="text-small text-muted">
                  It could {c.records.join(', ')}.
                  {c.id === 'lead.room' && ' Counted over every plan.'}
                  {!earned.get(c.id) && ' It has not earned acting alone yet, so today everything still waits for a person.'}
                </div>
              </li>
            );
          })}
        </ul>
        {w.ownInr > w.moneyInr && <p className="mt-2">By their own limits they add up to {rupees(w.ownInr)}, and the limit they share stops them at {rupees(w.moneyInr)}, whoever spends first.</p>}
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
