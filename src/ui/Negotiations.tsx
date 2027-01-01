// Orders → Carrier desk → Counter-offers (#1185): the desk asks a carrier for a better price on a bid it has made. Sandbox
// only: carriers are simulated and nothing is sent. The rules and the gate are in kernel/negotiation.ts; this only asks.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import type { BookingCtx } from '@/kernel/bookingagent';
import { filterNegotiations, MAX_REPLY, MAX_ROUNDS, negotiates, negotiationId, negotiationRecord, negotiationTerms, openBids, projectNegotiations, rateText, validNegotiationLimits, type NegotiationQueue, type NegotiationState, type Subject, type Terms } from '@/kernel/negotiation';
import { waitingFor } from '@/kernel/agents/book';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Btn, cx, SectionHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';
import { abs } from './format';

const carrier = (id: string) => PARTY[id]?.name ?? id;
const place = (id: string) => LOC[id]?.name ?? id;
const pct = (v: number) => `${v.toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;
const field = 'h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
/** The most bids listed at once, soonest to close first. */
const SHOWN = 12;

export function Negotiations() {
  const k = useKernel();
  const book = useMemo(() => projectNegotiations(k.events), [k.events]);
  const bids = useMemo(() => {
    const ctx: BookingCtx = { events: k.events, loads: k.loads, shipments: k.shipments, cards: k.cards, rateCards: k.rateCards, evidence: { diesel: k.diesel, sandbox: true }, blocked: k.blockedCarriers, workspace: k.workspace, role: k.role, me: k.me, now: Date.now() };
    const all = openBids(ctx).filter((s) => !book.all.has(negotiationId(s)));
    return { more: Math.max(0, all.length - SHOWN), rows: all.slice(0, SHOWN).map((s) => ({ s, ...negotiationTerms(s, ctx, book) })) };
  }, [k.events, k.loads, k.shipments, k.cards, k.rateCards, k.diesel, k.blockedCarriers, k.workspace, k.role, k.me, book]);
  const all = [...book.all.values()].sort((a, b) => b.at - a.at);
  const [queue, setQueue] = useState<NegotiationQueue>('all');
  const queueOptions: QueueOption<NegotiationQueue>[] = ([
    ['person', 'Needs a person', 'Queue: counter-offers needing a person'],
    ['open', 'Open', 'Queue: open counter-offers'],
    ['settled', 'Settled', 'Queue: settled counter-offers'],
    ['stopped', 'Stopped', 'Queue: stopped counter-offers'],
    ['ended', 'Ended', 'Queue: ended counter-offers'],
    ['all', 'All talks', 'Queue: every counter-offer talk'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterNegotiations(all, v).length]);
  const shown = queueShown(all, filterNegotiations(all, queue), queueOptions.map((o) => o[3]));
  const open = filterNegotiations(all, 'open');
  const ended = filterNegotiations(all, 'ended');
  const rec = negotiationRecord(ended);
  const on = negotiates(book.limits);
  return (
    <section aria-label="Counter-offers" className="border-t border-line">
      <SectionHead title="Counter-offers" note="Simulated carriers. No message leaves the app" />
      <p className="max-w-[90ch] px-5 text-muted">
        The Carrier desk asks a carrier for a better price on its bid, inside a floor and a ceiling an admin sets. The carrier never sees either, and it is told it is talking to an automated assistant. A better price becomes the carrier’s bid; awarding it still takes an admin.
      </p>
      <Limits />
      {ended.length > 0 && (
        <div className="px-5 pt-3" data-testid="negotiation-record">
          {rec.settled} settled, {rec.person} passed to a person, {rec.stopped} stopped.
          {rec.gain && (
            <>
              {' '}
              Settled prices fell by a median of <span className="tnum font-medium">{pct(rec.gain.mid)}</span>, from {pct(rec.gain.lo)} to {pct(rec.gain.hi)} <Def name={OTHER_DEFINITIONS.agentNegotiationGain.name} text={OTHER_DEFINITIONS.agentNegotiationGain.definition} />
            </>
          )}
        </div>
      )}
      {all.length > 0 && <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={all.length} shown={Math.min(shown.length, 20)} groupLabel="Filter counter-offers by queue" countTestId="negotiation-queue-count" className="px-5 pt-3" />}
      <div className="space-y-3 px-5 pb-4 pt-3">
        {all.length > 0 && !shown.length && <p className="text-muted">No counter-offers in this queue.</p>}
        {shown.slice(0, 20).map((n) => (
          <Talk key={n.id} n={n} />
        ))}
        {shown.length > 20 && <p className="text-small text-muted">{shown.length - 20} more in this queue, older first out of sight.</p>}
        {(queue === 'all' || queue === 'open') && bids.rows.length > 0 ? (
          <ul aria-label="Bids that can be negotiated" className="rounded-card border border-line bg-raise">
            {bids.rows.map((b) => (
              <BidRow key={negotiationId(b.s)} {...b} />
            ))}
            {bids.more > 0 && <li className="border-t border-line2 px-4 py-2 text-small text-muted">{bids.more} more, later to close.</li>}
          </ul>
        ) : (
          (queue === 'all' || queue === 'open') && !open.length && <p className="text-muted">No bid is open{on ? '' : ', and no limits are set'}. Offer a load to a pool of carriers, or open a lane tender, in Analytics → Tenders.</p>
        )}
      </div>
    </section>
  );
}

function BidRow({ s, terms: t, no }: { s: Subject; terms: Terms | null; no: string[] }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  // where the desk itself has proposed this one, starting it is the approval, so it counts towards the desk's record
  const proposed = useMemo(() => waitingFor(k.agentBook, 'carrier.negotiate').find((p) => p.target.id === negotiationId(s)), [k.agentBook, s]);
  const start = async () => {
    setBusy(true);
    setMsg('');
    try {
      await (proposed ? k.decideAgent(proposed.id, 'approved') : k.startNegotiation(s));
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line2 px-4 py-2.5 first:border-t-0" data-testid="negotiable-bid">
      <div className="min-w-0 flex-1 basis-[260px]">
        <div>
          <span className="font-medium">{carrier(s.partyId)}</span>
          {t && (
            <span className="text-muted">
              {' '}
              on {t.ref}, {place(t.from)} to {place(t.to)}
            </span>
          )}
          {proposed && <span className="text-small text-muted">, proposed by the desk</span>}
        </div>
        <div className="text-small text-muted">{no.length ? `${no[0]}${t ? ` Target ${rateText(t.target.mid, t.ccy)}, range ${rateText(t.target.lo, t.ccy)} to ${rateText(t.target.hi, t.ccy)}.` : ''}` : t && `Target ${rateText(t.target.mid, t.ccy)}, range ${rateText(t.target.lo, t.ccy)} to ${rateText(t.target.hi, t.ccy)}, from ${t.target.n} price${t.target.n === 1 ? '' : 's'}. ${t.target.label}.`}</div>
        {msg && (
          <div role="status" className="text-small text-amber">
            {msg}
          </div>
        )}
      </div>
      {t && (
        <span className="tnum font-medium">
          {rateText(t.first, t.ccy)} <span className="text-small font-normal text-muted">per {t.unit}</span>
        </span>
      )}
      <Btn kind="line" busy={busy} disabled={busy || !!no.length || !k.canWrite} onClick={() => void start()}>
        Ask for a better price
      </Btn>
    </li>
  );
}

const RESULT = { open: 'Waiting for the carrier', settled: 'Settled', person: 'For a person to decide', stopped: 'Stopped' } as const;
function Talk({ n }: { n: NegotiationState }) {
  const k = useKernel();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const act = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what);
    setMsg('');
    try {
      await f();
      setText('');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const said: { who: 'us' | 'them'; text: string; at: number; note?: string }[] = [{ who: 'us', text: n.opening.text, at: n.at }];
  for (const t of n.turns) {
    said.push({ who: 'them', text: t.text, at: t.at, note: t.via === 'sim' ? 'simulated' : `typed by ${k.nameOf(t.by)}` });
    said.push({ who: 'us', text: t.move.text, at: t.at });
  }
  const round = [n.opening, ...n.turns.map((t) => t.move)].filter((m) => m.kind === 'counter').length;
  return (
    <article className="rounded-card border border-line bg-raise shadow-rest" data-testid="negotiation" aria-label={`Counter-offers to ${carrier(n.subject.partyId)} on ${n.ref}`}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 pt-3">
        <h3 className="font-semibold">{carrier(n.subject.partyId)}</h3>
        <span className="text-muted">
          {n.ref}, {place(n.from)} to {place(n.to)}
        </span>
        <span className={cx('ml-auto font-medium', n.status === 'settled' ? 'text-ok' : n.status === 'person' ? 'text-amber' : 'text-muted')}>{RESULT[n.status]}</span>
      </header>
      <PriceLine n={n} />
      <ol aria-label="Messages" className="space-y-2 px-4 pt-3">
        {said.map((m, i) => (
          <li key={i} className={cx('max-w-[62ch] rounded-card px-3 py-2', m.who === 'us' ? 'bg-panel' : 'ml-auto border border-line')}>
            <div className="text-small text-muted">
              {m.who === 'us' ? 'Carrier desk' : carrier(n.subject.partyId)}, {abs(m.at)}
              {m.note && `, ${m.note}`}
            </div>
            <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</div>
          </li>
        ))}
      </ol>
      {n.status !== 'open' ? (
        <p className="px-4 pb-3 pt-3">
          {n.status === 'settled' ? `Best price ${rateText(n.ask, n.ccy)}, inside the floor and ceiling${n.ask < n.first ? `, ${rateText(n.first - n.ask, n.ccy)} below the first bid` : ''}. ${n.subject.kind === 'spot' ? 'Look for carriers above to see it on the shortlist; an admin approves it.' : 'An admin awards it in Analytics → Tenders.'}` : n.why}
          {n.outside && <span className="font-medium text-red"> Outside the limits: {n.outside}. Check it.</span>}
        </p>
      ) : (
        <footer className="mt-3 border-t border-line2 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Btn kind="line" busy={busy === 'sim'} disabled={!!busy || !k.canWrite} onClick={() => void act('sim', () => k.answerNegotiation(n.id, { via: 'sim' }))}>
              Get the simulated reply
            </Btn>
            <Btn disabled={!!busy || !k.canWrite} onClick={() => void act('stop', () => k.endNegotiation(n.id, ''))}>
              Stop and take over
            </Btn>
            <span className="text-small text-muted">
              Counter-offer {round} of at most {n.limits.rounds}
            </span>
          </div>
          <details className="mt-1.5">
            <summary className="cursor-pointer text-small text-muted">Answer as the carrier instead</summary>
            <form
              className="mt-1.5 flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void act('typed', () => k.answerNegotiation(n.id, { via: 'typed', text }));
              }}
            >
              <input className={cx(field, 'min-w-0 flex-1 sm:max-w-[420px]')} aria-label="Reply as the carrier" placeholder={`e.g. We can do ${rateText(Math.round(n.ask), n.ccy)}`} maxLength={MAX_REPLY} value={text} onChange={(e) => setText(e.target.value)} />
              <Btn kind="line" type="submit" busy={busy === 'typed'} disabled={!!busy || !text.trim() || !k.canWrite}>
                Reply
              </Btn>
            </form>
            <p className="mt-1 text-small text-muted">Only a price or a yes is read from it. Try asking for the ceiling: a person gets it, and the carrier is told nothing.</p>
          </details>
        </footer>
      )}
      {msg && (
        <p role="status" className="px-4 pb-3 text-amber">
          {msg}
        </p>
      )}
    </article>
  );
}

/** Where the prices stand between the floor and the ceiling. The same facts are in words underneath. */
function PriceLine({ n }: { n: NegotiationState }) {
  const top = Math.max(n.ceiling, n.first, n.target.hi);
  const pad = (top - n.floor) * 0.03 || 1;
  const x = (v: number) => `${Math.min(100, Math.max(0, ((v - (n.floor - pad)) / (top - n.floor + 2 * pad)) * 100))}%`;
  const mark = 'absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-[left] duration-slow ease-move';
  return (
    <div className="px-4 pt-3">
      <div className="relative h-8" aria-hidden="true">
        <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 bg-line" style={{ left: x(n.floor), right: `calc(100% - ${x(n.ceiling)})` }} />
        <div className="absolute top-1/2 h-1.5 -translate-y-1/2 bg-ai/40" style={{ left: x(n.target.lo), right: `calc(100% - ${x(n.target.hi)})`, minWidth: 2 }} />
        {[n.floor, n.ceiling].map((v, i) => (
          <i key={i} className="absolute top-1.5 h-5 w-px bg-ink" style={{ left: x(v) }} />
        ))}
        {n.last != null && <i className={cx(mark, 'border-ai bg-ai')} style={{ left: x(n.last) }} />}
        <i className={cx(mark, 'border-ink bg-raise')} style={{ left: x(n.ask) }} />
      </div>
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-small [&_dd]:tnum [&_dd]:inline [&_dt]:inline [&_dt]:text-muted">
        <div>
          <i aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full border-2 border-ink align-middle" />
          <dt>Carrier’s price </dt>
          <dd>
            {rateText(n.ask, n.ccy)}
            {n.ask !== n.first && `, first ${rateText(n.first, n.ccy)}`}
          </dd>
        </div>
        {n.last != null && (
          <div>
            <i aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-ai align-middle" />
            <dt>Our counter-offer </dt>
            <dd>{rateText(n.last, n.ccy)}</dd>
          </div>
        )}
        <div>
          <dt>Target </dt>
          <dd title={n.target.label}>
            {rateText(n.target.mid, n.ccy)}, range {rateText(n.target.lo, n.ccy)} to {rateText(n.target.hi, n.ccy)}
          </dd>
        </div>
        <div>
          <dt>Floor </dt>
          <dd>{rateText(n.floor, n.ccy)}</dd>
        </div>
        <div>
          <dt>Ceiling, never shown to the carrier </dt>
          <dd>{rateText(n.ceiling, n.ccy)}</dd>
        </div>
      </dl>
      <details className="mt-1 text-small text-muted">
        <summary className="cursor-pointer">Where the target comes from</summary>
        <ul className="mt-0.5">
          {[n.target, ...n.others].map((r) => (
            <li key={r.kind}>
              {r.label}: median {rateText(r.mid, n.ccy)}, range {rateText(r.lo, n.ccy)} to {rateText(r.hi, n.ccy)}, {r.n} price{r.n === 1 ? '' : 's'}
              {r === n.target ? '. Used for the target.' : '. For comparison.'}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Limits() {
  const k = useKernel();
  const { limits: l, changes } = useMemo(() => projectNegotiations(k.events), [k.events]);
  const [v, setV] = useState<{ floorPct?: string; ceilingPct?: string; rounds?: string }>({});
  const [msg, setMsg] = useState('');
  const admin = k.can('AGENT_NEGOTIATION_LIMITS_SET') && k.canWrite;
  const num = (x: string | undefined, was: number) => (x === undefined ? was : x.trim() === '' ? NaN : Number(x));
  const next = { floorPct: num(v.floorPct, l.floorPct), ceilingPct: num(v.ceilingPct, l.ceilingPct), rounds: num(v.rounds, l.rounds) };
  const changed = next.floorPct !== l.floorPct || next.ceilingPct !== l.ceilingPct || next.rounds !== l.rounds;
  const save = async (x: typeof next) => {
    setMsg('');
    try {
      await k.record({ type: 'AGENT_NEGOTIATION_LIMITS_SET', ...x }, 'negotiation', `limits:${Date.now()}`);
      setV({});
      setMsg('Saved.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const input = (key: keyof typeof next, label: string, max: number) => (
    <label className="text-small text-muted">
      {label}
      <input type="number" min={0} max={max} step={key === 'rounds' ? 1 : 'any'} disabled={!admin} className={cx(field, 'tnum mt-0.5 block w-[150px] text-ink')} value={v[key] ?? l[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </label>
  );
  return (
    <div role="region" aria-label="Limits for counter-offers" className="px-5 pt-3">
      <p className="max-w-[90ch]">
        {negotiates(l) ? `On: prices from ${pct(l.floorPct)} under the target to ${pct(l.ceilingPct)} over it, at most ${l.rounds} counter-offer${l.rounds === 1 ? '' : 's'} a bid.` : 'Off: nothing is negotiated until the ceiling and the number of counter-offers are above zero.'}{' '}
        <span className="text-muted">Each request also keeps to the counter-offer limits of the spot offer or tender. {l.at ? `Set by ${k.nameOf(l.by)} ${abs(l.at)}.` : ''}</span>
      </p>
      <form
        className="mt-2 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save(next);
        }}
      >
        {input('floorPct', 'Floor, % under target', 90)}
        {input('ceilingPct', 'Ceiling, % over target', 100)}
        {input('rounds', `Counter-offers, up to ${MAX_ROUNDS}`, MAX_ROUNDS)}
        <Btn kind="line" type="submit" disabled={!admin || !changed || !validNegotiationLimits(next)}>
          Save these limits
        </Btn>
        {negotiates(l) && (
          <Btn disabled={!admin} onClick={() => void save({ floorPct: 0, ceilingPct: 0, rounds: 0 })}>
            Turn counter-offers off
          </Btn>
        )}
        <span role="status" className="pb-1.5 text-small text-muted">
          {msg || (!admin ? 'Only an admin changes these limits.' : '')}
        </span>
      </form>
      {changes.length > 0 && (
        <details className="mt-1.5 text-small">
          <summary className="cursor-pointer text-muted">
            {changes.length} change{changes.length === 1 ? '' : 's'} on record
          </summary>
          <ul className="mt-1">
            {[...changes].reverse().slice(0, 20).map((c) => (
              <li key={c.at} className="tnum">
                {abs(c.at)}, {k.nameOf(c.by)}: floor {pct(c.from.floorPct)} to {pct(c.to.floorPct)}, ceiling {pct(c.from.ceilingPct)} to {pct(c.to.ceilingPct)}, counter-offers {c.from.rounds} to {c.to.rounds}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
