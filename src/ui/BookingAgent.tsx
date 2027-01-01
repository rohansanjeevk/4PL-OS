// Orders → Carrier desk (#1173): the ops room's Carrier desk at its everyday work. Who it proposes to book for each load with no carrier, the admin's limits for
// booking alone (zero until an admin sets them), and what it booked alone with how that turned out. Sandbox only: every
// booking is simulated. The rules and the gate are in kernel/bookingagent.ts; this screen only asks.
import { useId, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, MODE_LABEL, PARTY } from '@/kernel/ref';
import { bookingAdvice } from '@/kernel/aitasks';
import { advicePrompt, aloneSpend, bookingOutcome, bookingRecord, booksAlone, draftBooking, bookingStanding, filterWaitingBookings, needsCarrier, PRICE_LABEL, projectBookings, readAdvice, ruleAdvice, sameBooking, type BookingAdvice, type BookingState, type CarrierOption, type LegProposal, type WaitingBookingQueue } from '@/kernel/bookingagent';
import { DEFAULT_WEIGHTS, scoreCarriers } from '@/kernel/carrierscore';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { AGENT } from '@/kernel/ops';
import { AgentMark } from './AgentMark';
import { ExposureLine } from './Exposure';
import { SharedUnset } from './ActingAloneBanner';
import { Rehearsed } from './Rehearsed';
import { Btn, cx, Empty, Intro, ModeIcon, PageHead, SectionHead, Stat } from './bits';
import { Def } from './Explore';
import { Negotiations } from './Negotiations';
import { ReceiptButton } from './ReceiptButton';
import { abs } from './format';
import { SeeAsItWas } from './TimeMachine';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const place = (id: string) => LOC[id]?.name ?? id;
const carrier = (id: string) => PARTY[id]?.name ?? id;
const D = 864e5;
const field = 'h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';

/** Why the first carrier leads, from the figures in the table, by rule. */
function reason(g: LegProposal): string {
  const [a, ...rest] = g.options;
  if (!a) return 'No carrier passes the checks. Tender this leg by hand in Loads & tenders.';
  if (!rest.length) return `${carrier(a.partyId)} is the only carrier that passes the checks.`;
  const low = g.options.reduce((x, y) => (y.price.rateInr < x.price.rateInr ? y : x));
  // counted records only: nothing is claimed for a carrier with none
  const record = (o: CarrierOption) => [o.legsSeen ? `on time on ${o.legsOnTime} of ${o.legsSeen} legs` : '', o.tendersSeen ? `accepted ${o.tendersAccepted} of ${o.tendersSeen} tenders` : ''].filter(Boolean).join(', ') || 'no record with us yet';
  if (low === a) return `${carrier(a.partyId)} is the cheapest of the shortlist by ${inr(Math.min(...rest.map((r) => r.price.rateInr)) - a.price.rateInr)} (${record(a)}).`;
  return `${carrier(a.partyId)} costs ${inr(a.price.rateInr - low.price.rateInr)} more than ${carrier(low.partyId)}, and leads once its record is weighed in: ${record(a)}. ${carrier(low.partyId)}: ${record(low)}.`;
}

export function BookingAgentView({ onOpenLoad }: { onOpenLoad: (id: string) => void }) {
  const k = useKernel();
  const book = useMemo(() => projectBookings(k.events), [k.events]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<WaitingBookingQueue>('all');
  const scores = useMemo(() => new Map(scoreCarriers({ ships: [...k.archived.values(), ...k.shipments.values()], invoices: k.invoices, tenders: k.tenders, from: Date.now() - 90 * D, to: Date.now(), weights: DEFAULT_WEIGHTS }).map((s) => [s.partyId, s.score])), [k.archived, k.shipments, k.invoices, k.tenders]);
  if (k.workspace === 'live') return <Empty title="The Carrier desk books in the sandbox only">It books simulated carriers for practice. In this workspace, tender loads in Loads &amp; tenders.</Empty>;

  const all = [...book.proposals.values()].sort((a, b) => b.at - a.at);
  const waiting = all.filter((p) => p.status === 'waiting');
  const shown = filterWaitingBookings(waiting, queue);
  const shipOf = (id: string) => k.shipments.get(id) ?? k.archived.get(id);
  const made = all.filter((p) => p.made);
  const outcome = (p: BookingState) => bookingOutcome(p, k.loads, shipOf);
  const alone = made.filter((p) => p.made!.alone);
  const byPerson = made.filter((p) => !p.made!.alone);
  const refused = all.filter((p) => p.status === 'refused');
  const seen = new Set(all.filter((p) => p.status === 'waiting' || p.status === 'refused').map((p) => p.loadId));
  const loads = [...k.loads.values()];
  const fresh = loads.filter((l) => needsCarrier(l) && !seen.has(l.id)).length;
  const spent = aloneSpend(all, k.now);
  const rec = bookingRecord(alone.map(outcome));
  const l = book.limits;

  const run = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await k.runBookingAgent();
      setMsg(r.alone + r.waiting ? `${r.alone} booked alone, ${r.waiting} waiting for a person.` : 'No load needs a carrier now. Plan a load in Orders first.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="text-body" aria-label="Carrier desk">
      <PageHead
        eyebrow={
          <span className="mb-1 flex items-center gap-2">
            <AgentMark a="carrier" /> {AGENT.carrier.name}
          </span>
        }
        title={waiting.length ? `${waiting.length} booking${waiting.length === 1 ? '' : 's'} to decide` : 'No booking to decide'}
        sub={
          <>
            <Intro
              className=""
              more="It works on planned loads with simulated carriers that are not on autopilot. Carriers with a lapsed document, no space left, or that already turned the leg down are left out; the rest are ranked on price, on-time record and tenders accepted with the weights Orders uses, which lean a short record towards an average one. A booking goes ahead alone only within both limits, once its record has earned it, at a complete contract rate, with delivery by the required date, never for a load where a person refused or cancelled a booking, and only when the network twin shows the load arriving in time more often than not, across the whole range. It never contacts a client."
            >
              The Carrier desk from the ops room proposes a carrier for each load without one. A person approves each booking, unless an admin has set a limit below which it books alone.
            </Intro>
            <div className="text-small text-amber">Practice: carriers, prices and bookings here are simulated.</div>
          </>
        }
      >
        <Btn kind="solid" busy={busy} disabled={busy || !k.canWrite} onClick={() => void run()}>
          Look for carriers
        </Btn>
      </PageHead>
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Waiting for a person" value={waiting.length} sub={fresh ? `${fresh} more load${fresh === 1 ? '' : 's'} not looked at yet` : 'every load has been looked at'} />
        <Stat label="Booked alone, last 24 hours" value={inr(spent)} sub={booksAlone(l) ? `of ${inr(l.perDayInr)} allowed` : 'booking alone is off'} />
        <Stat label="Booked alone, in all" value={alone.length} sub={`${byPerson.length} approved by a person`} />
        <Stat label={<>On time, booked alone <Def name={OTHER_DEFINITIONS.agentBookingOnTime.name} text={OTHER_DEFINITIONS.agentBookingOnTime.definition} /></>} value={rec.n ? pct(rec.k / rec.n) : 'None yet'} sub={rec.n ? `${rec.k} of ${rec.n} legs, range ${pct(rec.lo)} to ${pct(rec.hi)}` : 'no finished leg'} />
      </div>
      {msg && (
        <p role="status" className="border-b border-line px-5 py-2">
          {msg}
        </p>
      )}

      <section aria-label="Bookings to decide">
        <SectionHead title="To decide" />
        <div className="space-y-3 px-5 pb-2">
          {waiting.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: waiting bookings needing a look'],
                  ['late', 'Planned late', 'Queue: waiting bookings planned after the required date'],
                  ['nocarrier', 'No carrier on a leg', 'Queue: waiting bookings with a leg nobody can carry'],
                  ['ready', 'Ready and on time', 'Queue: waiting bookings ready and on time'],
                  ['all', 'All waiting', 'Queue: every waiting booking'],
                ] as [WaitingBookingQueue, string, string][]
              ).map(([q, label, aria]) => (
                <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="text-[12px] text-muted">
                {shown.length} of {waiting.length} shown
              </span>
            </div>
          )}
          {shown.map((p) => (
            <Proposal key={p.id} p={p} scores={scores} onOpenLoad={onOpenLoad} />
          ))}
          {waiting.length > 0 && !shown.length && <p className="text-muted">No bookings in this queue.</p>}
          {!waiting.length && <p className="text-muted">{fresh ? `${fresh} load${fresh === 1 ? ' has' : 's have'} no carrier. Press “Look for carriers”.` : 'Nothing waits. Plan a load in Orders, then look for carriers here.'}</p>}
        </div>
      </section>

      <LimitsPanel />
      <Negotiations />

      <section aria-label="Booked alone">
        <SectionHead title="What it booked alone" note="Newest first, each with the limit in force at the time" />
        <Made list={alone} outcome={outcome} onOpenLoad={onOpenLoad} empty="Nothing. The Carrier desk has not booked without a person." />
      </section>
      <section aria-label="Approved by a person">
        <SectionHead title="Approved by a person" />
        <Made list={byPerson} outcome={outcome} onOpenLoad={onOpenLoad} empty="None yet." />
      </section>
      {refused.length > 0 && (
        <section aria-label="Refused bookings">
          <SectionHead title="Refused" />
          <ul className="px-5 pb-4">
            {refused.slice(0, 20).map((p) => (
              <li key={p.id} className="border-t border-line2 py-1.5">
                <span className="font-medium">{p.loadRef}</span> refused by {k.nameOf(p.decided?.by)} {p.decided && abs(p.decided.at)}
                {p.decided?.reason ? `: ${p.decided.reason}` : ''} <ReceiptButton of={{ bookingId: p.id }} title={`Carrier booking for ${p.loadRef}`} plain />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Proposal({ p, scores, onOpenLoad }: { p: BookingState; scores: Map<string, number | null>; onOpenLoad: (id: string) => void }) {
  const k = useKernel();
  const load = k.loads.get(p.loadId);
  // what the kernel would find now: a changed price or carrier must be looked at again before it can be approved
  const stale = useMemo(() => {
    const d = draftBooking(load, { events: k.events, loads: k.loads, shipments: k.shipments, cards: k.cards, rateCards: k.rateCards, evidence: { diesel: k.diesel, sandbox: true }, blocked: k.blockedCarriers, workspace: k.workspace, role: k.role, me: k.me, now: Date.now() });
    return !d ? 'This load no longer needs a carrier.' : !sameBooking(d, p) ? 'Carriers or prices have changed since. Look for carriers again.' : '';
  }, [load, k.events, k.loads, k.shipments, k.cards, k.rateCards, k.diesel, k.blockedCarriers, k.workspace, k.role, k.me, p]);
  const [picks, setPicks] = useState<Record<number, string>>({});
  const [why, setWhy] = useState('');
  const [refusing, setRefusing] = useState(false);
  const [advice, setAdvice] = useState<(BookingAdvice & { by: 'claude' | 'rules' }) | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const pickOf = (g: LegProposal) => picks[g.legSeq] ?? g.options[0]?.partyId;
  const cost = p.legs.reduce((a, g) => a + (g.options.find((o) => o.partyId === pickOf(g))?.price.rateInr ?? 0), 0);
  const act = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what);
    setMsg('');
    try {
      await f();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const ask = () =>
    act('ask', async () => {
      try {
        const a = readAdvice(await bookingAdvice(advicePrompt(p)), p);
        setAdvice({ ...a, by: 'claude' });
        setPicks((x) => ({ ...x, ...a.picks }));
        if (!Object.keys(a.picks).length) setMsg('Claude named no carrier on the shortlist. The ranking stands.');
      } catch {
        const a = ruleAdvice(p);
        setAdvice({ ...a, by: 'rules' });
        setPicks((x) => ({ ...x, ...a.picks }));
        setMsg('Claude is unavailable, so the rule-written advice below preselects the ranking’s first choice. You still approve.');
      }
    });
  const late = p.plannedDelivery > p.requiredAt;
  const ready = p.legs.every((g) => g.options.length > 0);
  return (
    <article className="rounded-card border border-line bg-raise shadow-rest" data-testid="booking-proposal" aria-label={`Booking for ${p.loadRef}`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-3">
        <button type="button" className="font-semibold hover:underline" onClick={() => onOpenLoad(p.loadId)}>
          {p.loadRef}
        </button>
        <span className="text-muted">
          {place(p.legs[0]?.from)} to {place(p.legs[p.legs.length - 1]?.to)}
        </span>
        <span className="tnum ml-auto text-section font-semibold">{inr(cost)}</span>
        <span className="w-full text-small text-muted">
          <SeeAsItWas at={p.decided?.at ?? p.at} label={p.decided ? 'See it as it was when decided' : 'See it as it was when proposed'} />
        </span>
      </header>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 px-4 pt-1 text-small">
        <div>
          <dt className="inline text-muted">Planned delivery </dt>
          <dd className={cx('tnum inline', late && 'text-red')}>
            {abs(p.plannedDelivery)}
            {late && ', after the required date'}
          </dd>
        </div>
        <div>
          <dt className="inline text-muted">Required by </dt>
          <dd className="tnum inline">{abs(p.requiredAt)}</dd>
        </div>
        <div>
          <dt className="inline text-muted">Predicted arrival, estimate </dt>
          <dd className="tnum inline">{p.arrival ? `${abs(p.arrival.p50)}, 8 in 10 between ${abs(p.arrival.p10)} and ${abs(p.arrival.p90)}` : 'too little history'}</dd>
        </div>
      </dl>
      <Rehearsed r={p.rehearsal} none="Not tried in the twin." className="px-4 pt-2" />
      {p.legs.map((g) => (
        <fieldset key={g.legSeq} className="min-w-0 px-4 pt-3">
          <legend className="sr-only">Carrier for leg {g.legSeq}</legend>
          <div className="flex items-center gap-2 text-small text-muted">
            <ModeIcon m={g.mode} /> Leg {g.legSeq}, {MODE_LABEL[g.mode].toLowerCase()}, {place(g.from)} to {place(g.to)}
          </div>
          <p className="mt-0.5">{reason(g)}</p>
          {g.options.length > 0 && <Options g={g} pick={pickOf(g)} scores={scores} onPick={(id) => setPicks({ ...picks, [g.legSeq]: id })} advised={advice?.picks[g.legSeq]} />}
          {g.options.length > 0 && (
            <details className="mt-1 text-small text-muted">
              <summary className="cursor-pointer">What each price is made of</summary>
              <ul className="mt-0.5">
                {g.options.map((o) => (
                  <li key={o.partyId}>
                    {carrier(o.partyId)}: {o.price.why}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {g.leftOut.length > 0 && <p className="mt-1 text-small text-muted">Left out: {g.leftOut.map((x) => `${carrier(x.partyId)} (${x.why})`).join(', ')}.</p>}
        </fieldset>
      ))}
      {advice?.why && (
        <p className="mx-4 mt-3 border-l-2 border-ai pl-3">
          <span className="font-medium text-ai">{advice.by === 'rules' ? 'Rule-written: ' : 'Claude: '}</span>
          {advice.why}
        </p>
      )}
      <p className="px-4 pt-3 text-small text-muted" data-testid="booking-waits">
        <span className="font-medium text-ink">Why it waited:</span> {p.waits.join(' ') || 'It was within the limits.'}
      </p>
      <footer className="mt-3 flex flex-wrap items-center gap-2 border-t border-line2 px-4 py-2.5">
        <Btn kind="solid" busy={busy === 'ok'} disabled={!!busy || !!stale || !ready || !k.can('AGENT_BOOKING_DECIDED') || !k.canWrite} onClick={() => void act('ok', () => k.decideBooking(p.id, 'approved', { picks }))}>
          Approve and book
        </Btn>
        {refusing ? (
          <>
            <input className={cx(field, 'min-w-0 flex-1 sm:max-w-[280px]')} aria-label="Reason for refusing" placeholder="Reason (optional)" value={why} onChange={(e) => setWhy(e.target.value)} />
            <Btn kind="line" busy={busy === 'no'} disabled={!!busy} onClick={() => void act('no', () => k.decideBooking(p.id, 'refused', { reason: why }))}>
              Confirm refusal
            </Btn>
          </>
        ) : (
          <Btn kind="line" disabled={!!busy || !k.canWrite} onClick={() => setRefusing(true)}>
            Refuse
          </Btn>
        )}
        <Btn kind="ai" busy={busy === 'ask'} disabled={!!busy || !!stale || !ready} onClick={() => void ask()} title="Claude may suggest a carrier from this shortlist. You still approve.">
          Ask Claude
        </Btn>
        <ReceiptButton of={{ bookingId: p.id }} title={`Carrier booking for ${p.loadRef}`} />
        {(stale || msg) && (
          <span role="status" className="text-amber">
            {stale || msg}
          </span>
        )}
      </footer>
    </article>
  );
}

function Options({ g, pick, scores, onPick, advised }: { g: LegProposal; pick?: string; scores: Map<string, number | null>; onPick: (id: string) => void; advised?: string }) {
  const num = 'tnum py-1.5 pl-4 text-right';
  const group = useId(); // each card its own set of radio buttons
  const space = (o: CarrierOption) => (o.space ? `${o.space.used} of ${o.space.held} used` : 'none held');
  return (
    <table className="mt-1.5 w-full">
      <thead className="text-small text-muted">
        <tr>
          <th className="py-1 text-left font-normal">Shortlist</th>
          <th className="pl-4 text-right font-normal">Price</th>
          <th className="pl-4 text-right font-normal">On time</th>
          <th className="pl-4 text-right font-normal">Accepted</th>
          <th className="pl-4 text-right font-normal" title="Carrier score out of 100, last 90 days, as in Carrier scorecards">
            Score, 90 days
          </th>
          <th className="pl-4 text-right font-normal">Space that week</th>
        </tr>
      </thead>
      <tbody>
        {g.options.map((o) => {
          const score = scores.get(o.partyId);
          return (
            <tr key={o.partyId} className={cx('border-t border-line2 align-top', pick === o.partyId && 'bg-sel')}>
              <td className="py-1.5 max-sm:min-w-[10rem]">
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="radio" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]" name={group} checked={pick === o.partyId} onChange={() => onPick(o.partyId)} />
                  <span>
                    {carrier(o.partyId)}
                    {o.rank === 1 && <span className="text-small text-muted"> proposed</span>}
                    {advised === o.partyId && <span className="text-small text-ai"> Claude&apos;s choice</span>}
                  </span>
                </label>
              </td>
              <td className={num} title={o.price.why}>
                {inr(o.price.rateInr)}
                <div className={cx('text-small', o.price.kind === 'contract' && o.price.complete ? 'text-muted' : 'text-amber')}>
                  {PRICE_LABEL[o.price.kind]}
                  {o.price.kind === 'contract' && !o.price.complete && ', incomplete'}
                  {o.price.kind === 'contract' && o.price.complete && o.price.estimate && ', fuel estimated'}
                </div>
              </td>
              <td className={num}>
                {o.legsSeen ? `${o.legsOnTime} of ${o.legsSeen}` : 'no record'}
                {o.legsSeen > 0 && <div className="text-small text-muted">legs</div>}
              </td>
              <td className={num}>
                {o.tendersSeen ? `${o.tendersAccepted} of ${o.tendersSeen}` : 'no record'}
                {o.tendersSeen > 0 && <div className="text-small text-muted">tenders</div>}
              </td>
              <td className={num}>{score == null ? 'no record' : Math.round(score)}</td>
              <td className={num}>{space(o)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function LimitsPanel() {
  const k = useKernel();
  const { limits, changes } = useMemo(() => projectBookings(k.events), [k.events]);
  const standing = useMemo(() => bookingStanding(projectBookings(k.events), { events: k.events, loads: k.loads, shipments: k.shipments }), [k.events, k.loads, k.shipments]);
  const [per, setPer] = useState<string | null>(null);
  const [dayMax, setDayMax] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const admin = k.can('AGENT_BOOKING_LIMITS_SET') && k.canWrite;
  const a = Number(per ?? limits.perBookingInr);
  const b = Number(dayMax ?? limits.perDayInr);
  const bad = !Number.isFinite(a) || !Number.isFinite(b) || a < 0 || b < 0 || per === '' || dayMax === '';
  const save = async (x: number, y: number) => {
    setMsg('');
    try {
      await k.record({ type: 'AGENT_BOOKING_LIMITS_SET', perBookingInr: x, perDayInr: y }, 'booking', `limits:${Date.now()}`);
      setPer(null);
      setDayMax(null);
      setMsg('Saved.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <section aria-label="Limits for booking alone" className="mt-3 border-y border-line bg-panel pb-4">
      <SectionHead title="Limits for booking alone" note={limits.at ? `Set by ${k.nameOf(limits.by)} ${abs(limits.at)}` : 'Never set, so both are zero'} />
      <div className="px-5">
        <p className="max-w-[90ch]">{booksAlone(limits) ? `Booking alone is limited to ${inr(limits.perBookingInr)} a booking and ${inr(limits.perDayInr)} in any 24 hours. Anything else waits for a person. The same limits hold for the autopilot in Loads & tenders.` : 'Off: every booking waits for a person. It turns on only when both limits are above zero.'}</p>
        {booksAlone(limits) && <SharedUnset what="nothing is booked alone" />}
        <p className={cx('mt-1 max-w-[90ch] text-small', standing.earned ? 'text-ok' : 'text-muted')} aria-label="Earned">
          {standing.earned ? 'Booking alone is earned. ' : 'Booking alone is not earned yet, so a limit by itself changes nothing. '}
          {standing.why}
        </p>
        <form
          className="mt-2 flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save(a, b);
          }}
        >
          <label className="text-small text-muted">
            Most a booking, ₹
            <input type="number" min={0} step="any" disabled={!admin} className={cx(field, 'tnum mt-0.5 block w-[150px] text-ink')} value={per ?? limits.perBookingInr} onChange={(e) => setPer(e.target.value)} />
          </label>
          <label className="text-small text-muted">
            Most in 24 hours, ₹
            <input type="number" min={0} step="any" disabled={!admin} className={cx(field, 'tnum mt-0.5 block w-[150px] text-ink')} value={dayMax ?? limits.perDayInr} onChange={(e) => setDayMax(e.target.value)} />
          </label>
          <Btn kind="line" type="submit" disabled={!admin || bad || (a === limits.perBookingInr && b === limits.perDayInr)}>
            Save limits
          </Btn>
          {booksAlone(limits) && (
            <Btn disabled={!admin} onClick={() => void save(0, 0)}>
              Turn off
            </Btn>
          )}
          <span role="status" className="pb-1.5 text-small text-muted">
            {msg || (!admin ? 'Only an admin changes these limits.' : '')}
          </span>
        </form>
        {!bad && (a !== limits.perBookingInr || b !== limits.perDayInr) && (
          <div className="mt-2 max-w-[90ch]">
            <ExposureLine change={{ booking: { perBookingInr: a, perDayInr: b } }} />
          </div>
        )}
        {changes.length > 0 && (
          <details className="mt-2 text-small">
            <summary className="cursor-pointer text-muted">
              {changes.length} change{changes.length === 1 ? '' : 's'} on record
            </summary>
            <ul className="mt-1">
              {[...changes].reverse().slice(0, 20).map((c) => (
                <li key={c.at} className="tnum">
                  {abs(c.at)}, {k.nameOf(c.by)}: {inr(c.from.perBookingInr)} to {inr(c.to.perBookingInr)} a booking, {inr(c.from.perDayInr)} to {inr(c.to.perDayInr)} in 24 hours
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

const STATE = { covered: 'Covered, not yet a shipment', moving: 'Shipment on its way', delivered: 'Delivered', cancelled: 'Cancelled' } as const;
function Made({ list, outcome, onOpenLoad, empty }: { list: BookingState[]; outcome: (p: BookingState) => ReturnType<typeof bookingOutcome>; onOpenLoad: (id: string) => void; empty: string }) {
  const k = useKernel();
  const [open, setOpen] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [msg, setMsg] = useState('');
  if (!list.length) return <p className="px-5 pb-4 text-muted">{empty}</p>;
  const cancel = async (id: string) => {
    setMsg('');
    try {
      await k.cancelBooking(id, why);
      setOpen(null);
      setWhy('');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <ul className="px-5 pb-4">
      {list.slice(0, 40).map((p) => {
        const m = p.made!;
        const o = outcome(p);
        return (
          <li key={p.id} className="border-t border-line2 py-2" data-testid="booking-made">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <button type="button" className="font-medium hover:underline" onClick={() => onOpenLoad(p.loadId)}>
                {p.loadRef}
              </button>
              <span>{m.legs.map((x) => carrier(x.partyId)).join(', ')}</span>
              <span className={cx(o.state === 'cancelled' && 'text-muted')}>
                {STATE[o.state]}
                {o.legsDone > 0 && `, ${o.legsOnTime} of ${o.legsDone} legs on time`}
              </span>
              <span className="tnum ml-auto font-medium">{inr(m.costInr)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-muted">
              <span>
                {abs(m.at)}, {m.alone ? `limit then ${inr(m.limits.perBookingInr)} a booking, ${inr(m.limits.perDayInr)} in 24 hours, set by ${k.nameOf(m.limitsSetBy)}` : `approved by ${k.nameOf(m.by)}`}
              </span>
              <ReceiptButton of={{ bookingId: p.id }} title={`Carrier booking for ${p.loadRef}`} plain />
              {m.outside && <span className="font-medium text-red">Outside the limits: {m.outside}. Check it.</span>}
              {p.cancelled && (
                <span>
                  Cancelled by {k.nameOf(p.cancelled.by)} {abs(p.cancelled.at)}: {p.cancelled.reason}
                </span>
              )}
              {o.state === 'covered' &&
                k.canWrite &&
                (open === p.id ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <input className={field} aria-label="Reason for cancelling" placeholder="Why it is cancelled" value={why} onChange={(e) => setWhy(e.target.value)} />
                    <Btn kind="line" disabled={!why.trim()} onClick={() => void cancel(p.id)}>
                      Confirm cancellation
                    </Btn>
                    {msg && (
                      <span role="status" className="text-amber">
                        {msg}
                      </span>
                    )}
                  </span>
                ) : (
                  <Btn
                    onClick={() => {
                      setOpen(p.id);
                      setWhy('');
                      setMsg('');
                    }}
                  >
                    Cancel booking
                  </Btn>
                ))}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
