// What the one plan prices a load at (#1514): the rates each client's loads are then offered at (agreed.ts, #1499), never others.
//
//   tariff     a route is priced one way for every client nobody has a rate for in the practice world (tariff ''), and on its own for a
//              client the team added, or one with a rate card a person published on any of its legs (tariff: the client)
//   agreed     the carriers with a rate card in force for that leg, day and size, at that card's price: base, fuel and charges, worked
//              out by the freight audit's own rule. A card's price is a sum of so much a unit, a kg and a load, and it is taken apart
//              here into those three, so that the solver counts exactly what the tender will say
//   practice   a sample client's leg without one: the practice catalogue, as before
//   none       a leg nobody has an agreed rate for, for a client the team added: no price. A route with such a leg is not offered, and
//              an order with no other route is left out of the plan and named, not planned at a made-up price
//
// With no rate cards given (Live, the practice year, tests) every client is on the practice catalogue.
import { contractPrice, hasAgreedCard, isPracticeClient, legOffers, type AgreedCtx } from './agreed';
import { laneKeyOf } from './allocation';
import { conv } from './audit';
import type { PlanRoute } from './oneplan';
import { PALLET_CBM, quote, type Equipment, type LoadState, type Ranked, type Scorecard, type Weights } from './orders';
import { eligibleParties } from './sim';

/** A leg's price with one carrier, INR: for each unit, kg, chargeable kg by air, pallet in a warehouse, and once a load. */
export interface LegPrice {
  unit: number;
  kg: number;
  chg: number;
  pallet: number;
  load: number;
}
const FREE: LegPrice = { unit: 0, kg: 0, chg: 0, pallet: 0, load: 0 };
export interface LegPrices {
  basis: 'agreed' | 'practice' | 'none';
  by: Map<string, LegPrice>;
}

/** One leg's practice price with a carrier for one unit of a type, or for `Loose` cargo by air one chargeable kg (its road legs: the
 *  truck); for a stay in a warehouse, one pallet for the whole stay. */
export function legInr(r: PlanRoute, i: number, partyId: string, type: string): number {
  const l = r.legs[i];
  const air = r.mode === 'air';
  const kg = air ? 10_000 : 1000;
  const eq: Equipment = { mode: r.mode, type, count: 1, utilVol: 0, utilWt: 0, label: '' };
  const q = quote(partyId, { mode: l.mode, from: l.from, to: l.to, transitH: l.mode === 'warehouse' ? (l.dwellH ?? 72) : l.transitH, ...(r.trip ? { km: r.km } : {}) }, eq, kg, l.mode === 'warehouse' ? 1000 * PALLET_CBM : 1, r.laneId).rateInr;
  if (l.mode === 'warehouse') return q / 1000;
  return air && l.mode === 'air' ? q / kg : q;
}

export class Tariffs {
  private readonly ctx: AgreedCtx | null;
  private readonly was = new Map<string, LegPrices>();
  private readonly kinds = new Map<string, string>();
  constructor(ctx?: AgreedCtx | null) {
    this.ctx = ctx ?? null;
  }
  /** how a client's loads are priced on a route: '' for the practice catalogue on every leg, else the client's own id */
  of(clientId: string, r: PlanRoute): string {
    if (!this.ctx) return '';
    const k = `${clientId}|${r.id}`;
    let t = this.kinds.get(k);
    if (t == null) this.kinds.set(k, (t = isPracticeClient(clientId) && !this.ctx.live && (r.trip || !r.legs.some((l) => hasAgreedCard(l, clientId, this.ctx!))) ? '' : clientId));
    return t;
  }
  /** the load a tariff's prices are asked for */
  private draft(tariff: string, r: PlanRoute, type: string, start: number, count: number, kg: number, cbm: number): LoadState {
    return {
      id: 'plan', ref: '', clientId: tariff, orderIds: [], laneId: r.laneId, equipment: { mode: r.mode, type, count, utilVol: 0, utilWt: 0, label: '' }, startAt: start, simulated: true, autopilot: false, createdAt: 0, createdBy: '', status: 'Planning',
      legs: r.legs.map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, tenders: [] })), weightKg: kg, volumeCbm: cbm, plannedDelivery: start, requiredAt: start, costInr: 0,
      ...(r.trip ? { trip: { origin: r.legs[0].from, stops: r.stops.map((s) => ({ destination: s.site, orderIds: [] })), truck: type, km: Math.round(r.km), by: '', at: 0 } } : {}),
    };
  }
  /** the carriers of a leg, best first, as the load would be offered to them */
  ranked(tariff: string, r: PlanRoute, i: number, type: string, start: number, kg: number, cbm: number, cards: Map<string, Scorecard>, w: Weights): Ranked[] {
    return legOffers(this.draft(tariff, r, type, start, 1, kg, cbm), i + 1, cards, this.ctx, w).ranked;
  }
  /** what each carrier that may be offered the leg would charge */
  leg(tariff: string, r: PlanRoute, i: number, type: string, start: number): LegPrices {
    const k = tariff ? `${tariff}|${r.id}|${i}|${type}|${start}` : `|${r.id}|${i}|${type}`;
    const hit = this.was.get(k);
    if (hit) return hit;
    const l = r.legs[i];
    const usual = (p: string): LegPrice => {
      const inr = legInr(r, i, p, type);
      return { ...FREE, ...(l.mode === 'warehouse' ? { pallet: inr } : r.mode === 'air' && l.mode === 'air' ? { chg: inr } : { unit: inr }) };
    };
    const out: LegPrices = { basis: 'practice', by: new Map() };
    if (!tariff) for (const p of eligibleParties(l.mode, l.from)) out.by.set(p.id, usual(p.id));
    else {
      const o = legOffers(this.draft(tariff, r, type, start, 1, 1000, 5), i + 1, new Map(), this.ctx);
      out.basis = o.basis === 'agreed' ? 'agreed' : o.basis === 'none' ? 'none' : 'practice';
      for (const q of o.ranked) out.by.set(q.partyId, o.basis === 'agreed' ? this.apart(tariff, r, i, type, start, q) : usual(q.partyId));
    }
    this.was.set(k, out);
    return out;
  }
  /** a card's price as so much a unit, a kg and a load: asked for one unit, for a thousand more, and for a million kg more */
  private apart(tariff: string, r: PlanRoute, i: number, type: string, start: number, q: Ranked): LegPrice {
    const N = 1000,
      KG = 1e6;
    const at = (count: number, kg: number) => contractPrice(this.draft(tariff, r, type, start, count, kg, 5), i + 1, q.partyId, this.ctx!)?.rateInr ?? 0;
    const one = at(1, 1000);
    const unit = (at(1 + N, 1000) - one) / N;
    const kg = (at(1, 1000 + KG) - one) / KG;
    const load = one - unit - 1000 * kg;
    // a tender is a whole amount of the card's currency, so less than one of it is only rounding
    return { ...FREE, unit, kg, load: load > conv(1, q.ccy, 'INR') ? load : 0 };
  }
  /** the carriers a leg may be offered to at a price, with any of these sizes */
  carriers(tariff: string, r: PlanRoute, i: number, types: string[], start: number): string[] {
    const l = r.legs[i];
    if (!tariff) return eligibleParties(l.mode, l.from).map((p) => p.id);
    return [...new Set(types.flatMap((t) => [...this.leg(tariff, r, i, t, start).by.keys()]))];
  }
  /** whether some size has a price on every leg */
  priced(tariff: string, r: PlanRoute, types: string[], start: number): boolean {
    return !tariff || types.some((t) => r.legs.every((_, i) => this.leg(tariff, r, i, t, start).by.size > 0));
  }
  /** the first leg with no price in any size, in words */
  open(tariff: string, r: PlanRoute, types: string[], start: number): { from: string; to: string; laneKey: string } | null {
    const l = r.legs.find((_, i) => types.every((t) => !this.leg(tariff, r, i, t, start).by.size)) ?? r.legs[0];
    return l ? { from: l.from, to: l.to, laneKey: laneKeyOf(l.mode, l.from, l.to) } : null;
  }
}
