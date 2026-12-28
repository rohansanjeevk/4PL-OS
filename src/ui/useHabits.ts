import { useMemo } from 'react';
import type { AgreedCtx } from '@/kernel/agreed';
import type { AgentBook } from '@/kernel/agents/book';
import { withArchived, type InvoiceState } from '@/kernel/audit';
import { decisionCases, habitsOf, settingsOf, type Choice, type DecisionCase, type Habits } from '@/kernel/habits';
import { agentCases, agreedAt, priceCases, type AgreedAt } from '@/kernel/habitmore';
import { useKernel, type KernelApi } from '@/kernel/kernel';
import type { LoadState } from '@/kernel/orders';
import type { KernelEvent, ShipmentState } from '@/kernel/types';
import { useAgreed } from './useAgreed';

/** Keeps the last answer for as long as it is asked about the same things. Unlike `useMemo` it outlives the screen, so opening
 *  the next invoice does not read the whole log again. */
function keep<A extends unknown[], R>(work: (...a: A) => R): (...a: A) => R {
  let was: { a: A; r: R } | null = null;
  return (...a) => {
    if (!was || a.some((x, i) => x !== was!.a[i])) was = { a, r: work(...a) };
    return was.r;
  };
}
const shipsOf = keep((live: KernelApi['shipments'], archived: KernelApi['archived']) => withArchived(live, archived));
const agreedOf = keep((loads: ReadonlyMap<string, LoadState>, rateCards: AgreedCtx['rateCards'], diesel: NonNullable<AgreedCtx['evidence']>['diesel'], live: boolean): AgreedAt => agreedAt(loads, { rateCards, evidence: { diesel, sandbox: !live }, now: Date.now(), live }));
const plansAndBills = keep((events: readonly KernelEvent[], invoices: readonly InvoiceState[], ships: ReadonlyMap<string, ShipmentState>) => decisionCases({ events, invoices, ships }));
const prices = keep((events: readonly KernelEvent[], agreed: AgreedAt, loads: ReadonlyMap<string, LoadState>, live: boolean) => priceCases({ events, agreed, loads, live }));
const answers = keep((book: AgentBook, invoices: readonly InvoiceState[], ships: ReadonlyMap<string, ShipmentState>) => agentCases(book, { ships, invoices: new Map(invoices.map((i) => [i.id, i])) }));
const together = keep((a: DecisionCase[], b: DecisionCase[], c: DecisionCase[]) => [...a, ...b, ...c].sort((x, y) => x.at - y.at || x.id.localeCompare(y.id)));
const mine = keep((me: string, cases: DecisionCase[], events: readonly KernelEvent[], _hour: number) => habitsOf(me, cases, settingsOf(events, me), Date.now()));

/** This person's decisions and what they show (#1413). Only their own: a lead's view is `teamPatterns`. Every area is read, so
 *  the page and the lines beside a decision always say the same. */
export function useHabits(): { cases: DecisionCase[]; habits: Habits; agreed: AgreedAt; ships: ReadonlyMap<string, ShipmentState>; set: (key: string, state: 'off' | 'on' | 'first' | 'no', choice?: Choice) => Promise<void> } {
  const k = useKernel();
  const ctx = useAgreed();
  const live = k.workspace === 'live';
  const hour = Math.floor(k.now / 36e5);
  const read = useMemo(() => {
    const ships = shipsOf(k.shipments, k.archived);
    const agreed = agreedOf(k.loads, ctx.rateCards, ctx.evidence?.diesel, live);
    const cases = together(plansAndBills(k.events, k.invoices, ships), prices(k.events, agreed, k.loads, live), answers(k.agentBook, k.invoices, ships));
    return { ships, agreed, cases, habits: mine(k.me, cases, k.events, hour) };
  }, [k.shipments, k.archived, k.loads, ctx, live, k.events, k.invoices, k.agentBook, k.me, hour]);
  return { ...read, set: (key, state, choice) => k.record({ type: 'HABIT_SET', key, state, ...(choice ? { choice } : {}) }, 'habit', `${k.me}:${key}:${Date.now()}`) };
}
