// Small building blocks for the steps of the money, clients and carriers, analytics and admin tracks (#543, part B).
import type { KernelEvent } from '../types';
import type { LessonCtx, LessonStep, Txt } from '../academy';
import './businesscases'; // registers the practice cases these tracks name

type Ev = KernelEvent & Record<string, unknown>;
/** An event of this type written by the learner since the lesson began, matching `extra` if given. */
export const did = (c: LessonCtx, type: string, extra?: (e: Ev) => boolean) => c.since.some((e) => e.type === type && e.actor === c.me && (!extra || extra(e as Ev)));
/** Every such event, oldest first. */
export const done = (c: LessonCtx, type: string, extra?: (e: Ev) => boolean) => c.since.filter((e) => e.type === type && e.actor === c.me && (!extra || extra(e as Ev))) as Ev[];

const APP_LABEL: Record<string, string> = {
  audit: 'Audit',
  clients: 'Client updates',
  orders: 'Orders',
  analytics: 'Analytics',
  network: 'Network',
  twin: 'Twin',
  ops: 'Ops room',
  data: 'Sim & data',
};
/** "Open the X screen": passes once the learner is on it. */
export function openScreen(route: keyof typeof APP_LABEL, done?: string): LessonStep {
  const label = APP_LABEL[route];
  return {
    id: `open-${route}`,
    do: `Open the ${label} screen.`,
    hint: `The dark bar on the left lists the screens. Click “${label}”. If you cannot see it, scroll the bar.`,
    show: { target: `sel:nav[aria-label="Apps"] button[title^="${label}"]` },
    check: (c) => c.ui.route === route,
    ...(done ? { done } : {}),
  };
}

/** A question with fixed choices; the first choice listed is the right one, and they are shown in a fixed shuffle. */
export function question(id: string, ask: Txt, hint: Txt, right: string, wrong: string[], extra: Partial<LessonStep> = {}): LessonStep {
  const all = [right, ...wrong];
  // a fixed order that does not always put the right answer first
  const order = all.map((x, i) => ({ x, k: (x.length * 7 + i * 13) % 11 })).sort((a, b) => a.k - b.k || a.x.localeCompare(b.x)).map((o) => o.x);
  return { id, do: ask, hint, ask: { choices: () => order, answer: () => right }, ...extra };
}
