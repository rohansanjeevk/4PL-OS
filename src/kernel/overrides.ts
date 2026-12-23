// Learning from overrides (#246): what people approve of what the ops room proposes, and the room taking it in.
//
//   decisions   every plan a person decided (not one the room carried out alone within its limits): each move
//               the plan proposed was either approved or turned down; a plan rejected whole turns down all of
//               its moves. A reason, where a person gave one, is kept with the move (MOVE_DECLINED)
//   acceptance  per kind of move, the share approved, with its range, from the last LOOKBACK decided moves
//   taking it in once a kind has MIN_DECIDED decisions and even the top of its range is under half, the room
//               proposes it only where it pays back at least PAYBACK times its cost, and says so in the plan.
//               With fewer decisions, or a range that reaches a half, nothing changes
import type { KernelEvent } from './types';
import type { PlanState } from './ops';
import type { LeverKind } from './mitigate';
import { wilson } from './metrics';
import type { FamilyId } from './eventfamily';

export const MIN_DECIDED = 8;
export const LOOKBACK = 60;
export const PAYBACK = 2;
export interface Decided<K extends string = LeverKind> {
  planId: string;
  moveId: string;
  kind: K;
  approved: boolean;
  at: number;
  by: string;
  reason?: string;
}
export type OverrideEvent = { type: 'MOVE_DECLINED'; planId: string; moveId: string; reason: string };

/** Security-pack family of each OverrideEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const OVERRIDE_EVENT_FAMILY: Record<OverrideEvent['type'], FamilyId> = {
  MOVE_DECLINED: 'automation',
};

export function decidedMoves(plans: PlanState[], events: KernelEvent[]): Decided[] {
  const why = new Map<string, string>();
  for (const e of events) if (e.type === 'MOVE_DECLINED') why.set(`${(e as any).planId}|${(e as any).moveId}`, String((e as any).reason ?? '').slice(0, 200));
  const out: Decided[] = [];
  for (const p of plans) {
    const d = p.decided;
    if (!d || d.auto) continue;
    for (const a of p.actions) {
      const approved = !d.rejected && d.approved.includes(a.id);
      out.push({ planId: p.id, moveId: a.id, kind: a.kind, approved, at: d.at, by: d.by, reason: approved ? undefined : why.get(`${p.id}|${a.id}`) });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
export interface Acceptance<K extends string = LeverKind> {
  kind: K;
  n: number;
  approved: number;
  rate: number;
  lo: number;
  hi: number;
  reasons: string[];
  /** the room proposes this kind only where it pays back PAYBACK times its cost */
  held: boolean;
}
/** Also used for the everyday actions of agents (agents/book.ts), where the kind is the action. */
export function acceptance<K extends string = LeverKind>(moves: Decided<K>[]): Acceptance<K>[] {
  const by = new Map<K, Decided<K>[]>();
  for (const m of moves) by.set(m.kind, [...(by.get(m.kind) ?? []), m]);
  return [...by.entries()]
    .map(([kind, all]) => {
      const xs = all.slice(-LOOKBACK);
      const ok = xs.filter((x) => x.approved).length;
      const [lo, hi] = wilson(ok, xs.length);
      return { kind, n: xs.length, approved: ok, rate: ok / xs.length, lo, hi, reasons: xs.filter((x) => x.reason).map((x) => x.reason!).slice(-5), held: xs.length >= MIN_DECIDED && hi < 0.5 };
    })
    .sort((a, b) => b.n - a.n);
}
/** Whether the room should still propose a move, given what people have approved of its kind. */
export function stillPropose(acc: Acceptance[] | undefined, o: { kind: LeverKind; costInr: number; avoidedInr: number }): boolean {
  const a = acc?.find((x) => x.kind === o.kind);
  return !a?.held || o.avoidedInr >= PAYBACK * o.costInr;
}
