import { useMemo } from 'react';
import { useKernel } from '@/kernel/kernel';
import { withArchived } from '@/kernel/audit';
import { decisionCases, habitsOf, settingsOf, type Choice, type DecisionCase, type Habits } from '@/kernel/habits';

/** This person's decisions and what they show (#1413). Only their own: a lead's view is `teamPatterns`. */
export function useHabits(): { cases: DecisionCase[]; habits: Habits; set: (key: string, state: 'off' | 'on' | 'first' | 'no', choice?: Choice) => Promise<void> } {
  const k = useKernel();
  const cases = useMemo(() => decisionCases({ events: k.events, invoices: k.invoices, ships: withArchived(k.shipments, k.archived) }), [k.events, k.invoices, k.shipments, k.archived]);
  const day = Math.floor(k.now / 36e5);
  const habits = useMemo(() => habitsOf(k.me, cases, settingsOf(k.events, k.me), Date.now()), [cases, k.events, k.me, day]); // eslint-disable-line react-hooks/exhaustive-deps
  return { cases, habits, set: (key, state, choice) => k.record({ type: 'HABIT_SET', key, state, ...(choice ? { choice } : {}) }, 'habit', `${k.me}:${key}:${Date.now()}`) };
}
