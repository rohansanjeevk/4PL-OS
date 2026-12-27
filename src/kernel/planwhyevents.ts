// Wishes kept on the one plan, and a client's standing rules (#1387): the events and what they come to. Apart from planwhy.ts so
// that reading the log does not load the planner.
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { Wish } from './oneplan';

export interface StandingRule {
  id: string;
  clientId: string;
  kind: 'carrier' | 'place';
  value: string;
  want: boolean;
}
export type PlanWhyEvent =
  | { type: 'PLAN_WISH_KEPT'; wishId: string; clientId: string; wish: Pick<Wish, 'kind' | 'orderIds' | 'value' | 'others' | 'want'>; why: string; priceInr: number }
  | { type: 'PLAN_WISH_DROPPED'; wishId: string }
  | { type: 'PLAN_RULE_SET'; rule: StandingRule; on: boolean; note: string };
export const PLANWHY_EVENT_FAMILY: Record<PlanWhyEvent['type'], FamilyId> = {
  PLAN_WISH_KEPT: 'orders',
  PLAN_WISH_DROPPED: 'orders',
  PLAN_RULE_SET: 'orders',
};
export interface KeptWish extends Wish {
  clientId: string;
  priceInr: number;
}
export interface RuleOffer {
  rule: StandingRule;
  orders: number;
  by: string[];
}
/** How many orders of a client must have carried the same wish before it is offered as a standing rule. */
export const RECUR = 3;
/** Wishes in force, standing rules, and the wishes that keep coming back. */
export function projectWishes(events: Iterable<KernelEvent>): { wishes: KeptWish[]; rules: (StandingRule & { by: string; at: number; note: string })[]; offers: RuleOffer[] } {
  const wishes = new Map<string, KeptWish>();
  const rules = new Map<string, StandingRule & { by: string; at: number; note: string }>();
  const mine = [...events].filter((e) => e.type === 'PLAN_WISH_KEPT' || e.type === 'PLAN_WISH_DROPPED' || e.type === 'PLAN_RULE_SET').sort((a, b) => a.recordedAt - b.recordedAt) as unknown as (PlanWhyEvent & { recordedAt: number; actor?: string })[];
  for (const e of mine) {
    if (e.type === 'PLAN_WISH_KEPT') wishes.set(e.wishId, { ...e.wish, id: e.wishId, clientId: e.clientId, by: e.actor ?? 'Somebody', at: e.recordedAt, why: e.why, priceInr: e.priceInr });
    else if (e.type === 'PLAN_WISH_DROPPED') wishes.delete(e.wishId);
    else if (e.on) rules.set(e.rule.id, { ...e.rule, by: e.actor ?? 'Somebody', at: e.recordedAt, note: e.note });
    else rules.delete(e.rule.id);
  }
  const groups = new Map<string, { rule: StandingRule; orders: Set<string>; by: Set<string> }>();
  for (const w of wishes.values()) {
    if (w.kind !== 'carrier' && w.kind !== 'place') continue;
    const id = ruleId(w.clientId, w.kind, w.value, w.want);
    const g = groups.get(id) ?? { rule: { id, clientId: w.clientId, kind: w.kind, value: w.value, want: w.want }, orders: new Set<string>(), by: new Set<string>() };
    for (const o of w.orderIds) g.orders.add(o);
    g.by.add(w.by!);
    groups.set(id, g);
  }
  return { wishes: [...wishes.values()], rules: [...rules.values()], offers: [...groups.values()].filter((g) => g.orders.size >= RECUR && !rules.has(g.rule.id)).map((g) => ({ rule: g.rule, orders: g.orders.size, by: [...g.by] })) };
}
export const ruleId = (clientId: string, kind: string, value: string, want: boolean) => `${clientId}-${kind}-${value}-${want ? 'yes' : 'no'}`;
