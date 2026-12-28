// What stands out in a look's scene on the Tower (#1506): the shipments with an open exception, each by its soonest clock.
// Nothing is measured a new way: open is open or acknowledged, the clock is `slaDue` and past it is `isBreached`
// (rules.ts), and the shipments are those of the arrivals river (arrivalsriver.ts).
import type { RiverItem } from './arrivalsriver';
import { isBreached, slaDue } from './rules';
import type { ExceptionState } from './types';

export interface Need {
  title: string;
  due: number; // when its clock runs out
  past: boolean;
  more: number; // other open exceptions on the same shipment
}

export function needsBy(exceptions: Iterable<ExceptionState>, now: number): Map<string, Need> {
  const out = new Map<string, Need>();
  for (const x of exceptions) {
    if (x.state !== 'open' && x.state !== 'acknowledged') continue;
    const n: Need = { title: x.title, due: slaDue(x), past: isBreached(x, now), more: 0 };
    const was = out.get(x.shipmentId);
    if (!was) out.set(x.shipmentId, n);
    else out.set(x.shipmentId, { ...(n.due < was.due ? n : was), more: was.more + 1 });
  }
  return out;
}

/** The open shipments whose clock runs out soonest, or ran out longest ago, whenever they are due. */
export const soonest = (items: RiverItem[], needs: Map<string, Need>, n: number) =>
  items
    .filter((i) => needs.has(i.id))
    .sort((a, b) => needs.get(a.id)!.due - needs.get(b.id)!.due || (a.id < b.id ? -1 : 1))
    .slice(0, n);
