// The quiet line beside a decision (#1413): why a choice is offered first, or the one question before there is a pattern.
// It changes the order of the choices and nothing else. Loads when a plan or an invoice waits for a decision.
import { useEffect, useMemo, useRef } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, PARTY } from '@/kernel/ref';
import { CHARGE_LABEL, type ChargeCode, type InvoiceState } from '@/kernel/audit';
import { FLAGGED } from '@/kernel/dispute';
import { LEVER } from '@/kernel/mitigate';
import type { Plan, PlanAction } from '@/kernel/ops';
import { comparable, didText, invoiceKey, isWide, offerFor, planKey, type Choice, type Offer } from '@/kernel/habits';
import { openTab } from './paths';
import { useUi } from './Shell';
import { Btn } from './bits';
import { useHabits } from './useHabits';

/** Asked once for each kind: the first case it appears on is remembered here, so ignoring it is an answer too. */
const SEEN = 'fourpl-habit-asked';
function firstTime(me: string, key: string, at: string): boolean {
  try {
    const all = JSON.parse(localStorage.getItem(SEEN) ?? '{}') as Record<string, string>;
    const id = `${me}:${key}`;
    if (!all[id]) localStorage.setItem(SEEN, JSON.stringify({ ...all, [id]: at }));
    return !all[id] || all[id] === at;
  } catch {
    return true;
  }
}
function Line({ offer, about, place, set }: { offer: Offer; about: string; place: string; set: ReturnType<typeof useHabits>['set'] }) {
  const k = useKernel();
  const ui = useUi();
  // counted over everyone, not only the client or carrier in view: the line says so
  const over = isWide(offer.key) ? (offer.key.startsWith('plan') ? ', counting every client' : ', counting every carrier') : '';
  const mine = () => (openTab('mywork', 'decide'), ui.go('mywork'));
  return (
    <p className="w-full max-w-[90ch] text-small text-muted" data-testid="habit-line" data-why={offer.why}>
      {offer.why === 'ask' ? (
        <>
          {about}: you {didText(offer.choice)} the last {offer.n} times{over}. Do you want that {place}?{' '}
          <span className="inline-flex gap-1 align-middle">
            <Btn kind="line" disabled={!k.canWrite} onClick={() => void set(offer.key, 'first', offer.choice)}>Yes</Btn>
            <Btn disabled={!k.canWrite} onClick={() => void set(offer.key, 'no')}>No</Btn>
          </span>
        </>
      ) : (
        <>
          {about}: {place}, because {offer.why === 'asked' ? 'you asked for this.' : `you ${didText(offer.choice)} ${offer.pattern.k} of ${offer.pattern.n} times${over}.`}{' '}
          <button className="font-medium text-ai hover:underline" onClick={mine}>
            How you decide
          </button>
        </>
      )}
    </p>
  );
}

export function PlanHabits({ plan, onLast }: { plan: Plan; onLast: (ids: ReadonlySet<string>) => void }) {
  const k = useKernel();
  const { cases, habits, set } = useHabits();
  const lines = useMemo(() => {
    const groups = new Map<string, PlanAction[]>();
    for (const c of plan.candidates ?? []) groups.set(planKey(c.kind, c.clientId), [...(groups.get(planKey(c.kind, c.clientId)) ?? []), c]);
    const put = new Set(plan.actions.map((a) => a.id));
    return [...groups].flatMap(([key, cs]) => {
      const mine = cs.filter((c) => put.has(c.id)); // as the reader has it: the moves in the plan, or all where it put none
      const offer = offerFor(habits, key, mine.length ? 'take' : 'leave', cases);
      return offer ? [{ offer, key, ids: mine.map((c) => c.id), about: `${LEVER[cs[0].kind].label} for ${CLIENT[cs[0].clientId]?.short ?? cs[0].clientId}` }] : [];
    });
  }, [plan, habits, cases]);
  const last = lines.filter((l) => l.offer.why !== 'ask' && l.offer.choice === 'leave').flatMap((l) => l.ids);
  const lastKey = last.join();
  useEffect(() => onLast(new Set(last)), [lastKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // one question at most, and none beside a line that already explains something
  const ask = lines.some((l) => l.offer.why !== 'ask') ? undefined : lines.find((l) => l.offer.why === 'ask' && firstTime(k.me, l.offer.key, plan.revises ?? plan.id));
  const shown = [...lines.filter((l) => l.offer.why !== 'ask'), ...(ask ? [ask] : [])];
  if (!shown.length) return null;
  return (
    <div className="mt-1 space-y-1">
      {shown.map((l) => (
        <Line key={l.key} offer={l.offer} about={l.about} set={set} place={l.offer.choice === 'leave' ? 'listed last' : l.offer.why === 'ask' ? 'pointed out when the plan leaves it out' : 'not in this plan but priced under the trade-off above'} />
      ))}
    </div>
  );
}

export function InvoiceHabit({ inv, onLead }: { inv: InvoiceState; onLead: (c: 'accept' | 'approve' | null) => void }) {
  const k = useKernel();
  const { cases, habits, set } = useHabits();
  // one line billed twice, or by the wrong carrier, and the whole invoice keeps its usual order: "Dispute" first
  const codes = useMemo(() => {
    const flagged = inv.matches.filter((m) => FLAGGED.has(m.status));
    return flagged.every(comparable) ? [...new Set(flagged.map((m) => m.code))] : [];
  }, [inv]);
  const offers = codes.map((c) => ({ code: c, offer: offerFor(habits, invoiceKey(c, inv.partyId), 'dispute', cases) }));
  // several charges in doubt: only where the person's way is the same for all of them
  const first = offers[0]?.offer;
  const same = !!first && offers.every((o) => o.offer && o.offer.why !== 'ask' && o.offer.choice === first.choice);
  const lead: Choice | null = same ? first!.choice : null;
  const cb = useRef(onLead);
  cb.current = onLead;
  useEffect(() => cb.current(lead === 'accept' || lead === 'approve' ? lead : null), [lead]);
  const ask = codes.length === 1 && first?.why === 'ask' && firstTime(k.me, first.key, inv.id) ? first : null;
  const say = same ? first! : ask;
  if (!say) return null;
  return <Line offer={say} about={`${codes.length > 2 ? `These ${codes.length} charges` : codes.map((c: ChargeCode) => CHARGE_LABEL[c]).join(' and ')} above the contract from ${PARTY[inv.partyId]?.name ?? inv.partyId}`} place="offered first" set={set} />;
}
