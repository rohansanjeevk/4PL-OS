// Container choice (#180): for a set of orders going by sea, what each option costs, 20ft, 40ft, 40ft high
// cube or LCL (a share of a consolidator's container), and which is the cheapest that fits.
//
// Fit comes from the packing plan (kernel/loading.ts): an FCL option needs as many boxes as the plan packs
// the goods into, so a box whose height lets cartons stack one layer higher can save a second box. LCL is
// charged by the revenue tonne (W/M): the larger of the cubic metres and the tonnes, with a minimum of one,
// and the consolidator packs the box, so there is nothing to plan.
//
// Cost comes from the contract rate cards on the lane's ocean leg, valid today, in rupees at finance's rates:
// - FCL: the card's base rate for that box times the boxes, plus its per-container charges times the boxes,
//   plus its per-shipment charges.
// - LCL: the card's LCL rate per W/M times the W/M charged, plus its per-shipment charges. Per-container
//   charges do not apply; the LCL rate is taken as covering the consolidator's handling.
// For each option the cheapest card that quotes it is used, and the carrier is named. An option with no rate
// on any card is shown but not priced. Nothing is estimated here except the packing plan itself; the costs
// are what the contracts say.
//
// The space left over is the part of the cost paid for room the goods do not use: the cost times one less
// the share used. For FCL the share used is the larger of volume and weight used (a box full by weight has no
// usable room left even when it looks empty); for LCL it is the goods' own W/M over the W/M charged, so it is
// above zero only when the one W/M minimum applies. Both figures are defined in metrics.ts (boxCost, boxLeftover).
//
// Nothing here writes to the log. A person chooses; the choice is a LOAD_EQUIPMENT_SET event (kernel/orders.ts).
import type { ProductMaster } from './product';
import { conv, type RateCard } from './audit';
import { laneLegTemplates } from './lanes';
import { oceanUnit, type Equipment, type Order } from './orders';
import { fillOf, planPacking, type PackingPlan } from './loading';
import type { Mode } from './types';

export type BoxType = '20GP' | '40GP' | '40HC' | 'LCL';
export const BOX_TYPES: BoxType[] = ['20GP', '40GP', '40HC', 'LCL'];
export const BOX_LABEL: Record<BoxType, string> = { '20GP': '20 ft', '40GP': '40 ft', '40HC': '40 ft high cube', LCL: 'LCL (shared container)' };
/** LCL is charged on at least this many revenue tonnes. */
export const LCL_MIN_WM = 1;
/** Revenue tonnes for LCL: the larger of cubic metres and tonnes, at least the minimum. */
export const revenueTonnes = (kg: number, cbm: number) => Math.max(LCL_MIN_WM, cbm, kg / 1000);

type LoadOrder = Pick<Order, 'id' | 'ref' | 'lines'>;

export interface BoxOption {
  type: BoxType;
  label: string; // "2 × 40GP" or "LCL · 5.2 W/M"
  count: number; // boxes; 1 for LCL
  fits: boolean;
  why?: string; // why it does not fit, or why it is not priced
  card?: { id: string; version: number; partyId: string };
  costInr: number | null;
  perPieceInr: number | null;
  perCbmInr: number | null;
  leftoverInr: number | null;
  used: number; // share of what is paid for that the goods use, 0..1: max(volume, weight) fill, or own W/M over charged W/M
  basis: string; // how the cost is made up, in words
  plan?: PackingPlan;
  equipment: Equipment; // what the load would carry if this option is chosen
}
export interface BoxChoice {
  leg: { from: string; to: string } | null; // the ocean leg priced; null when the lane has no ocean leg
  pieces: number;
  kg: number;
  cbm: number;
  options: BoxOption[];
  cheapest: BoxType | null; // the cheapest option that fits and is priced
  note: string;
}

/** The ocean leg of a lane, the first one if there are several. */
export function oceanLeg(laneId: string): { from: string; to: string } | null {
  const l = laneLegTemplates(laneId).find((x) => x.mode === 'ocean');
  return l ? { from: l.from, to: l.to } : null;
}

const fcl = (type: Exclude<BoxType, 'LCL'>, count: number, kg: number, cbm: number): Equipment => {
  const u = oceanUnit(type);
  return { mode: 'ocean', type, count, utilVol: cbm / (u.cbm * count), utilWt: kg / (u.kg * count), label: `${count} × ${type}` };
};
export const lclEquipment = (kg: number, cbm: number): Equipment => ({ mode: 'ocean', type: 'LCL', count: 1, utilVol: 0, utilWt: 0, label: `LCL · ${revenueTonnes(kg, cbm).toFixed(1)} W/M` });

function cardCost(c: RateCard, type: BoxType, count: number, kg: number, cbm: number): { inr: number; basis: string } | null {
  const base = c.base[type];
  if (base == null || !(base > 0)) return null;
  const qty = type === 'LCL' ? revenueTonnes(kg, cbm) : count;
  let inr = conv(base * qty, c.ccy, 'INR');
  const parts = [type === 'LCL' ? `${base} ${c.ccy} per W/M × ${qty.toFixed(1)}` : `${base} ${c.ccy} per ${type} × ${count}`];
  for (const ch of c.charges) {
    if (ch.per === 'container' && type === 'LCL') continue;
    const q = ch.per === 'container' ? count : ch.per === 'kg' ? kg : 1;
    inr += conv(ch.amount * q, ch.ccy, 'INR');
    parts.push(`${ch.code.toLowerCase()} ${ch.amount} ${ch.ccy} per ${ch.per}${q !== 1 ? ` × ${Number.isInteger(q) ? q : q.toFixed(1)}` : ''}`);
  }
  return { inr, basis: parts.join(' + ') };
}

/** Each container option for these orders on this lane, priced from the rate cards, and the cheapest that fits. */
export function chooseBox(orders: LoadOrder[], laneId: string, cards: Iterable<RateCard>, now: number, master?: ProductMaster): BoxChoice {
  const kg = orders.reduce((a, o) => a + o.lines.reduce((b, l) => b + l.weightKg, 0), 0);
  const cbm = orders.reduce((a, o) => a + o.lines.reduce((b, l) => b + l.volumeCbm, 0), 0);
  const leg = oceanLeg(laneId);
  if (!leg) return { leg: null, pieces: 0, kg, cbm, options: [], cheapest: null, note: 'This lane has no sea leg, so there is no container to choose.' };
  const valid = [...cards].filter((c) => c.mode === ('ocean' as Mode) && c.from === leg.from && c.to === leg.to && c.validFrom <= now && now <= c.validTo);
  let pieces = 0;
  const options: BoxOption[] = BOX_TYPES.map((type) => {
    let count = 1;
    let fits = true;
    let why: string | undefined;
    let plan: PackingPlan | undefined;
    let used: number;
    let equipment: Equipment;
    if (type === 'LCL') {
      const own = Math.max(cbm, kg / 1000);
      used = own / revenueTonnes(kg, cbm);
      equipment = lclEquipment(kg, cbm);
    } else {
      plan = planPacking(orders, fcl(type, 1, kg, cbm), 40, master);
      pieces = plan.pieces;
      count = Math.max(1, plan.units.length);
      if (plan.unplaced.length) {
        fits = false;
        why = plan.unplaced[0].why;
      }
      const f = fillOf(plan);
      used = f ? Math.max(f.vol.mean, f.wt.mean) : 0;
      equipment = fcl(type, count, kg, cbm);
    }
    let best: { c: RateCard; inr: number; basis: string } | null = null;
    for (const c of valid) {
      const x = cardCost(c, type, count, kg, cbm);
      if (x && (!best || x.inr < best.inr)) best = { c, ...x };
    }
    if (!best && fits) why = `No ${type === 'LCL' ? 'LCL' : type} rate on any contract for this sea leg`;
    const costInr = best ? best.inr : null;
    return {
      type,
      label: equipment.label,
      count,
      fits,
      why,
      card: best ? { id: best.c.id, version: best.c.version, partyId: best.c.partyId } : undefined,
      costInr,
      perPieceInr: costInr != null && pieces ? costInr / pieces : null,
      perCbmInr: costInr != null && cbm > 0 ? costInr / cbm : null,
      leftoverInr: costInr != null ? costInr * Math.max(0, 1 - Math.min(1, used)) : null,
      used,
      basis: best ? best.basis : '',
      plan,
      equipment,
    };
  });
  // per package for LCL uses the same package count as the boxes
  for (const o of options) if (o.type === 'LCL' && o.costInr != null && pieces) o.perPieceInr = o.costInr / pieces;
  const priced = options.filter((o) => o.fits && o.costInr != null);
  priced.sort((a, b) => a.costInr! - b.costInr! || a.count - b.count);
  const cheapest = priced[0]?.type ?? null;
  const note = !valid.length ? 'No contract rate card on this sea leg is valid today, so no option can be priced.' : cheapest ? `Cheapest that fits: ${options.find((o) => o.type === cheapest)!.label}.` : 'No option both fits and has a rate.';
  return { leg, pieces, kg, cbm, options, cheapest, note };
}
