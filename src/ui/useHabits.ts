import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { withArchived } from '@/kernel/audit';
import { decisionCases, habitsOf, settingsOf, type Choice, type DecisionCase, type Habits } from '@/kernel/habits';
import { agentCases, agreedAt, priceCases, type AgreedAt } from '@/kernel/habitmore';
import { useAgreed } from './useAgreed';

/** This person's decisions and what they show (#1413). Only their own: a lead's view is `teamPatterns`. Every area is read each
 *  time, so the page and the lines beside a decision always say the same. */
export function useHabits(): { cases: DecisionCase[]; habits: Habits; agreed: AgreedAt; set: (key: string, state: 'off' | 'on' | 'first' | 'no', choice?: Choice) => Promise<void> } {
  const k = useKernel();
  const ctx = useAgreed();
  const ships = useMemo(() => withArchived(k.shipments, k.archived), [k.shipments, k.archived]);
  const agreed = useMemo(() => agreedAt(k.loads, ctx), [k.loads, ctx]);
  const cases = useMemo(
    () =>
      [
        ...decisionCases({ events: k.events, invoices: k.invoices, ships }),
        ...priceCases({ events: k.events, agreed, loads: k.loads, live: k.workspace === 'live' }),
        ...agentCases(k.agentBook, { ships, invoices: new Map(k.invoices.map((i) => [i.id, i])) }),
      ].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)),
    [k.events, k.invoices, ships, agreed, k.loads, k.workspace, k.agentBook],
  );
  const day = Math.floor(k.now / 36e5);
  const habits = useMemo(() => habitsOf(k.me, cases, settingsOf(k.events, k.me), Date.now()), [cases, k.events, k.me, day]); // eslint-disable-line react-hooks/exhaustive-deps
  return { cases, habits, agreed, set: (key, state, choice) => k.record({ type: 'HABIT_SET', key, state, ...(choice ? { choice } : {}) }, 'habit', `${k.me}:${key}:${Date.now()}`) };
}
