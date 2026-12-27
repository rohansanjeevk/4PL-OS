// Consolidation finder: open orders that could share a container or a truck.
//
// Orders for the same client on the same origin and destination, ready within a week of each other, are
// tried as one load against moving each on its own. A group is offered when one load costs less than
// separate loads at the best-ranked quotes. Waiting for the last order to be ready is the price of
// travelling together: each order's wait, and whether the shared delivery still meets its required date,
// is worked out. An order that would miss its date by waiting is left out of the group, and the group
// says so. Nothing is merged automatically: a person plans the group as one load, or does not.
//
// Saving in CO2e rests on an assumption, stated on screen: a truck or a container emits about the same
// whether it runs full or not, so a unit taken off the road saves its whole trip. The intensity per
// tonne-km in carbon.ts is read as that of a unit at 60% fill.
import type { Mode } from './types';
import { loadPrice, type AgreedCtx } from './agreed';
import { buildEquipment, loadCost, unitCapacityKg, type Equipment, type LoadState, type OrderState, type Scorecard } from './orders';
import { distanceKm } from './sim';
import { laneById, laneDuration, lanesFor } from './lanes';
import { INTENSITY } from './carbon';

const H = 36e5,
  D = 864e5;
/** Orders ready within this long of each other are tried together. */
export const WINDOW_D = 7;
/** The fill at which the per tonne-km intensities are taken (the CO2e assumption). */
export const REFERENCE_FILL = 0.6;

/** A load as it would be planned now, for pricing: no tenders yet. */
export function draftLoad(orders: OrderState[], laneId: string, now: number): LoadState {
  const w = orders.reduce((a, o) => a + o.weightKg, 0);
  const v = orders.reduce((a, o) => a + o.volumeCbm, 0);
  const lane = laneById(laneId);
  const startAt = Math.max(now + 2 * H, ...orders.map((o) => o.readyAt));
  return {
    id: 'draft',
    ref: '',
    clientId: orders[0].clientId,
    orderIds: orders.map((o) => o.id),
    laneId,
    equipment: buildEquipment(laneId, w, v),
    startAt,
    simulated: false,
    autopilot: false,
    createdAt: 0,
    createdBy: '',
    status: 'Planning',
    legs: (lane?.legs ?? []).map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, tenders: [] })),
    weightKg: w,
    volumeCbm: v,
    plannedDelivery: startAt + laneDuration(laneId),
    requiredAt: Math.min(...orders.map((o) => o.requiredAt)),
    costInr: 0,
  };
}

/** Trip emissions of the units an equipment plan puts on each leg, kg CO2e. Air is charged by weight, so it has no unit trips. */
export function unitTripsKg(eq: Equipment, laneId: string): number {
  if (eq.mode === 'air') return 0;
  const capT = unitCapacityKg(eq) / 1000;
  let kg = 0;
  for (const l of laneById(laneId)?.legs ?? []) {
    if (l.mode === 'air' || l.mode === 'warehouse') continue;
    kg += (eq.count * capT * REFERENCE_FILL * distanceKm(l.from, l.to) * INTENSITY[l.mode as Exclude<Mode, 'warehouse'>]) / 1000;
  }
  return kg;
}

export interface Member {
  order: OrderState;
  waitH: number; // how long it waits for the group, beyond its own earliest start
  spareH: number; // the shared delivery against its required date: negative is late
}
export interface Candidate {
  key: string;
  clientId: string;
  origin: string;
  destination: string;
  laneId: string;
  members: Member[];
  left: { order: OrderState; lateH: number }[]; // orders on the lane and week that would miss their date by waiting
  weightKg: number;
  volumeCbm: number;
  together: Equipment;
  separately: Equipment[];
  unitsSaved: number;
  costTogether: number;
  costSeparately: number;
  savingInr: number;
  /** some load here has no agreed rate (#1514): the group saves units, and its saving is not known. `costTogether` is the agreed price of
   *  the shared load where that one is known; a cost of 0 is a cost not known, never shown */
  noRate?: boolean;
  co2SavedKg: number;
  startAt: number;
  delivery: number;
}

/** `agreed`: the rates loads are offered at (agreed.ts, #1499); without it every load is priced from the catalogue, as before. */
export function findConsolidations(orders: Iterable<OrderState>, cards: Map<string, Scorecard>, now: number, agreed?: AgreedCtx | null): Candidate[] {
  const by = new Map<string, OrderState[]>();
  for (const o of orders) {
    if (o.status !== 'Open') continue;
    const k = `${o.clientId}|${o.origin}|${o.destination}`;
    const a = by.get(k);
    if (a) a.push(o);
    else by.set(k, [o]);
  }
  const out: Candidate[] = [];
  for (const [k, list] of by) {
    if (list.length < 2) continue;
    const laneId = lanesFor(list[0].origin, list[0].destination, list[0].clientId)[0]?.id;
    if (!laneId) continue;
    list.sort((a, b) => a.readyAt - b.readyAt || a.id.localeCompare(b.id));
    const used = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      if (used.has(list[i].id)) continue;
      // the orders ready within the window of this one
      let group = list.slice(i).filter((o) => !used.has(o.id) && o.readyAt - list[i].readyAt <= WINDOW_D * D);
      const left: Candidate['left'] = [];
      // leave out whichever order the wait would make late, last-ready first, while two or more remain
      for (;;) {
        if (group.length < 2) break;
        const d = draftLoad(group, laneId, now);
        const late = group.filter((o) => d.plannedDelivery > o.requiredAt);
        if (!late.length) break;
        const drop = [...group].sort((a, b) => b.readyAt - a.readyAt)[0];
        const alone = draftLoad([drop], laneId, now);
        if (late.includes(drop) && alone.plannedDelivery <= drop.requiredAt) left.push({ order: drop, lateH: (d.plannedDelivery - drop.requiredAt) / H });
        else if (!late.includes(drop)) {
          // the last-ready order holds the others back
          for (const o of late) left.push({ order: o, lateH: (d.plannedDelivery - o.requiredAt) / H });
          group = group.filter((o) => !late.includes(o));
          continue;
        }
        group = group.filter((o) => o !== drop);
      }
      if (group.length < 2) continue;
      const together = draftLoad(group, laneId, now);
      const singles = group.map((o) => draftLoad([o], laneId, now));
      const price = (l: LoadState) => (agreed ? loadPrice(l, cards, agreed) : { inr: loadCost(l, cards), open: [] });
      const one = price(together),
        each = singles.map(price);
      const noRate = [one, ...each].some((p) => p.open.length > 0);
      const costTogether = one.open.length ? 0 : one.inr;
      const costSeparately = noRate ? 0 : each.reduce((a, p) => a + p.inr, 0);
      const unitsSep = singles.reduce((a, s) => a + (s.equipment.mode === 'air' ? 0 : s.equipment.count), 0);
      // with no price to go by, only a group that needs fewer units is worth showing
      if (noRate ? together.equipment.mode === 'air' || unitsSep <= together.equipment.count : costSeparately - costTogether <= 0) continue;
      for (const o of group) used.add(o.id);
      out.push({
        key: `${k}|${group.map((o) => o.id).join(',')}`,
        clientId: group[0].clientId,
        origin: group[0].origin,
        destination: group[0].destination,
        laneId,
        members: group.map((o) => {
          const ownStart = Math.max(now + 2 * H, o.readyAt);
          return { order: o, waitH: (together.startAt - ownStart) / H, spareH: (o.requiredAt - together.plannedDelivery) / H };
        }),
        left,
        weightKg: together.weightKg,
        volumeCbm: together.volumeCbm,
        together: together.equipment,
        separately: singles.map((s) => s.equipment),
        unitsSaved: together.equipment.mode === 'air' ? 0 : unitsSep - together.equipment.count,
        costTogether,
        costSeparately,
        savingInr: noRate ? 0 : costSeparately - costTogether,
        ...(noRate ? { noRate } : {}),
        co2SavedKg: Math.max(0, singles.reduce((a, s) => a + unitTripsKg(s.equipment, laneId), 0) - unitTripsKg(together.equipment, laneId)),
        startAt: together.startAt,
        delivery: together.plannedDelivery,
      });
    }
  }
  // an order left out of one group may travel in another: name only those left with no group at all, once
  const grouped = new Set(out.flatMap((c) => c.members.map((m) => m.order.id)));
  const named = new Set<string>();
  for (const c of out)
    c.left = c.left.filter((l) => {
      if (grouped.has(l.order.id) || named.has(l.order.id)) return false;
      named.add(l.order.id);
      return true;
    });
  return out.sort((a, b) => b.savingInr - a.savingInr || b.unitsSaved - a.unitsSaved);
}
