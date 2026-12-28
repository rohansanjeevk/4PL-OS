// How this person usually answers a carrier's bid above the agreed rate, and an agent's proposal (#1413, slice 2). The first
// may put "Ask for a better price" beside a bid; the second lists some proposals last and always says so. Neither hides or
// decides anything. Loads with an open offer, or with a proposal that waits.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { BookedProposal } from '@/kernel/agents/book';
import { didText, isWide, kindText, movesUp, offerFor, paidOver, type Offer } from '@/kernel/habits';
import { agentKey, bandOf, keepsPlace, listedLast, priceKey, whoFor, type UrgencyCtx } from '@/kernel/habitmore';
import { payTerms } from '@/kernel/payables';
import { projectSpot, type SpotOfferState } from '@/kernel/spot';
import { PARTY } from '@/kernel/ref';
import { openTab } from './paths';
import { useUi } from './Shell';
import { Btn } from './bits';
import { firstTime, Line } from './HabitLines';
import { useHabits } from './useHabits';

export function BidHabits({ offer: o, loadRef, onAskFirst }: { offer: SpotOfferState; loadRef: string; onAskFirst: (partyIds: ReadonlySet<string>) => void }) {
  const k = useKernel();
  const { habits, cases, agreed, set } = useHabits();
  const at = Math.floor(k.now / 36e5) * 36e5;
  const lines = useMemo(
    () =>
      o.bids.flatMap((b) => {
        const rate = agreed(o, b.partyId, at);
        const band = rate ? bandOf(b.rateInr, rate) : null;
        const offer = band ? offerFor(habits, priceKey(band, b.partyId), 'pass', cases) : null;
        return offer ? [{ b, offer, band: band! }] : [];
      }),
    [o, agreed, habits, cases, at],
  );
  const up = lines.filter((l) => l.offer.why !== 'ask' && l.offer.choice === 'counter' && k.canSimulate).map((l) => l.b.partyId);
  const cb = useRef(onAskFirst);
  cb.current = onAskFirst;
  const key = up.join();
  useEffect(() => cb.current(new Set(up)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = lines.filter((l) => l.offer.why !== 'ask');
  const ask = said.length ? undefined : lines.find((l) => l.offer.why === 'ask' && firstTime(k.me, l.offer.key, o.id));
  const shown = [...said, ...(ask ? [ask] : [])];
  if (!shown.length) return null;
  return (
    <div className="mt-2 space-y-1" aria-label={`How you usually answer bids like those on ${loadRef}`}>
      {shown.map(({ b, offer, band }) => (
        <Line key={b.id} offer={offer} about={`${PARTY[b.partyId]?.name ?? b.partyId}, ${band === 'some' ? 'up to 5%' : 'more than 5%'} above the agreed rate`} place="“Ask for a better price” is offered first" cost={offer.why === 'learned' ? paidOver(offer.pattern) : 0} set={set} />
      ))}
    </div>
  );
}

/** Which proposals go last is settled when each is first seen, before it is drawn, and holds until the list is opened again:
 *  no card moves down in front of a person unless they ask. One that becomes urgent goes back to its place at once. `late`: the
 *  list was drawn before this file was here, so nothing moves by itself. */
export function ProposalHabits({ waiting, onOrder, late }: { waiting: readonly BookedProposal[]; onOrder: (ids: readonly string[] | null) => void; late: boolean }) {
  const k = useKernel();
  const ui = useUi();
  const { habits, cases, ships, set } = useHabits();
  const [undone, setUndone] = useState(false);
  const seen = useRef<Map<string, boolean> | null>(null);
  // the log is read again only when it changes. The time is the end of this hour, so that what falls due within it already
  // counts as soon: being early only keeps a proposal in its place
  const hour = Math.ceil(k.now / 36e5) * 36e5;
  const offers = useMemo(() => projectSpot(k.events).offers, [k.events]);
  const terms = useMemo(() => payTerms(k.events).carrier, [k.events]);
  const invoices = useMemo(() => new Map(k.invoices.map((i) => [i.id, i])), [k.invoices]);
  const x: UrgencyCtx = useMemo(() => ({ now: hour, ships, invoices, exceptions: k.exceptions, offers, terms }), [hour, ships, invoices, k.exceptions, offers, terms]);
  const read = useMemo(() => {
    const found = waiting.flatMap((p) => {
      const o = offerFor(habits, agentKey(p, whoFor(p, x) ?? undefined), 'agree', cases);
      return o && movesUp(o.choice) ? [{ p, o, keep: keepsPlace(p, x) }] : [];
    });
    const usual = found.filter((f) => f.o.why !== 'ask');
    return { usual, last: usual.filter((f) => !f.keep), kept: usual.filter((f) => f.keep), ask: usual.length ? undefined : found.find((f) => f.o.why === 'ask' && !f.keep) };
  }, [waiting, habits, cases, x]);
  const can = new Set(read.last.map((f) => f.p.id));
  const first = !seen.current;
  const at = (seen.current ??= new Map());
  for (const p of waiting) if (!at.has(p.id)) at.set(p.id, !(first && late) && !undone && can.has(p.id));
  const ids = new Set([...can].filter((id) => at.get(id)));
  const order = ids.size ? listedLast(waiting, ids, (p) => !!keepsPlace(p, x)).map((p) => p.id) : null;
  const put = (last: boolean) => {
    for (const p of waiting) at.set(p.id, last && can.has(p.id));
    setUndone(!last);
  };
  const key = order?.join() ?? '';
  const cb = useRef(onOrder);
  cb.current = onOrder;
  // before anything is painted, so the list is drawn once, in this order
  useLayoutEffect(() => cb.current(order), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cb.current(null), []);
  const link = (
    <button className="font-medium text-ai hover:underline" onClick={() => (openTab('mywork', 'decide'), ui.go('mywork'))}>
      How you decide
    </button>
  );
  if (!read.usual.length) return read.ask && firstTime(k.me, read.ask.o.key, read.ask.p.id) ? <div className="px-5 pb-2"><Line offer={read.ask.o} about={kindText(read.ask.o.key)} place="listed last when it can wait" set={set} /></div> : null;
  const why = [...new Map([...read.last, ...read.kept].map((f) => [f.o.key, f.o])).values()];
  const n = ids.size;
  const more = can.size - n;
  return (
    <div className="max-w-[100ch] px-5 pb-2 text-small text-muted" data-testid="proposal-habits">
      {n > 0 && (
        <p>
          <b className="font-medium text-ink">{n} of {waiting.length} moved down the list.</b>{' '}
          <Btn className="text-ink" kind="line" onClick={() => put(false)}>
            Put them back
          </Btn>
        </p>
      )}
      {more > 0 && (
        <p>
          <b className="font-medium text-ink">{undone && !n ? `${more} of ${waiting.length} put back in ${more === 1 ? 'its place' : 'their places'}.` : `${more} ${n ? 'more' : `of ${waiting.length}`} can wait and ${more === 1 ? 'is of a kind' : 'are of kinds'} you usually refuse.`}</b>{' '}
          <Btn className="text-ink" kind="line" onClick={() => put(true)}>
            {undone && !n ? 'List them last again' : more === 1 ? 'List it last' : 'List them last'}
          </Btn>
        </p>
      )}
      <ul className="mt-1 space-y-0.5">
        {why.slice(0, 4).map((o) => (
          <li key={o.key}>{reason(o)}</li>
        ))}
        {why.length > 4 && <li>And {why.length - 4} more kinds.</li>}
      </ul>
      {read.kept.length > 0 && (
        <p className="mt-0.5" data-testid="proposal-kept">
          {read.kept.length} of these kinds {read.kept.length === 1 ? 'keeps its place' : 'keep their places'}: {[...new Set(read.kept.map((f) => `${f.p.target.ref}, ${f.keep}`))].slice(0, 3).join('; ')}
          {read.kept.length > 3 ? '; and others' : ''}.
        </p>
      )}
      <p className="mt-0.5">{link}</p>
    </div>
  );
}
const reason = (o: Offer) => `${kindText(o.key)}: ${o.why === 'learned' ? `you ${didText(o.choice)} ${o.pattern.k} of ${o.pattern.n} times${isWide(o.key) ? ', counting everyone' : ''}` : 'you asked for this'}.`;
