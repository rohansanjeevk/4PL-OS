// Landed cost comparison before an order (#499): two to five ways of buying one item (supplier, origin, incoterm,
// lane and mode), each costed to the buyer's site, so the buyer sees which is cheapest landed and not only
// cheapest ex-works.
//
// For each option, for one order of the same quantity:
//
//   goods        the supplier's price × the quantity, converted to rupees at the app's exchange rates: a quote
//   freight      the lane's legs, priced from one source the buyer picks, each labelled:
//                  contract     the lowest rate card in force on each leg, base rate × the quantity in the card's
//                               unit (kg, 40 ft containers or trips), before surcharges
//                  market       the newest market figure for each leg in the same unit (kernel/market.ts)
//                  should-cost  what a truck trip ought to cost (kernel/shouldcost.ts); road legs only
//                  entered      a freight quote the buyer types in, for the whole lane
//                A source that cannot price every leg is not offered for that option.
//                The incoterm says which part the buyer pays: EXW, FCA and FOB leave all freight to the buyer;
//                CFR, CIF, DAP and DDP include it in the price
//   insurance    1.125% of the goods (INSURANCE_SHARE, the figure landed.ts uses), an assumption; paid by the
//                buyer under EXW, FCA, FOB and CFR, included in the price under CIF, DAP and DDP
//   duty, taxes  for an import into India, the formula and duty table landed.ts uses (dutyOn, the sources seam),
//                on the assessable value: goods plus the international freight and insurance the buyer pays (legs
//                with both ends inside India are left out, as in landed.ts). A lower rate under a trade agreement
//                is used only when the buyer says the goods qualify. Under DDP the duty is in the price. In the
//                live workspace no duty is estimated from the sample table (rule 7)
//   transit      door to door from delivered shipments on the lane's origin country, site and main mode: the
//                median with the 10th and 90th percentiles (measured), else the lane book's planned time
//   holding      the stock in transit: landed value × the yearly holding rate × mean transit days ÷ 365, and the
//                safety stock the transit spread needs at the service level (lanecost.ts safetyStock), charged to
//                one order by the orders a year at the stated daily use. Both estimates on stated assumptions
//
// Every part of the total is a quote, an assumption or an estimate for a future order; nothing measured is added
// in (rule 10), and the total is labelled an estimate. Margin and other teams' data are never read.
import type { Mode } from './types';
import type { Ccy } from './orders';
import type { CardState } from './audit';
import { SAMPLE_CARD_SOURCE, conv } from './audit';
import { LOC } from './ref';
import type { Lane } from './lanes';
import { laneFrom, laneTo } from './lanes';
import { INSURANCE_SHARE, dutyOn, type DutyRate, type DutyTable } from './landed';
import { laneFigure, unitFor, type MarketSeries, type MarketSettings } from './market';
import { DEFAULT_TRUCK, shouldCost, type CostInputState } from './shouldcost';
import { laneId, mainMode, safetyStock, zFor, type LaneHistory, type ModeHistory } from './lanecost';

export const INCOTERMS = ['EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP'] as const;
export type Incoterm = (typeof INCOTERMS)[number];
export const INCOTERM_LABEL: Record<Incoterm, string> = {
  EXW: 'EXW: the buyer pays all freight and insurance',
  FCA: 'FCA: the buyer pays all freight and insurance',
  FOB: 'FOB: the buyer pays all freight and insurance',
  CFR: 'CFR: freight in the price, the buyer insures',
  CIF: 'CIF: freight and insurance in the price',
  DAP: 'DAP: delivered, the buyer pays duty',
  DDP: 'DDP: delivered with duty paid',
};
const BUYER_FREIGHT: Incoterm[] = ['EXW', 'FCA', 'FOB'];
const BUYER_INSURES: Incoterm[] = ['EXW', 'FCA', 'FOB', 'CFR'];
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 5;

export type FreightSource = 'contract' | 'market' | 'should-cost' | 'entered';
export const FREIGHT_LABEL: Record<FreightSource, string> = {
  contract: 'Contract rates',
  market: 'Market rates',
  'should-cost': 'Should-cost',
  entered: 'Freight quote entered',
};

export interface LandedOption {
  label: string; // supplier or option name
  laneId: string;
  incoterm: Incoterm;
  unitPrice: number;
  ccy: Ccy;
  hs: string;
  /** the goods qualify for a trade agreement's lower duty (a certificate of origin is held) */
  preference: boolean;
  /** containers or truck trips the order needs */
  loads: number;
  freight: FreightSource;
  enteredFreightInr?: number;
}
export interface OrderInputs {
  qty: number; // units in one order
  weightKg: number; // the order's chargeable weight
  holdingRatePct: number; // a year, of the stock's value
  serviceLevelPct: number;
  /** units used a day, for the safety stock; null leaves it out */
  dailyUse: number | null;
}
export interface FreightContext {
  cards: Iterable<CardState>;
  series: MarketSeries[];
  marketSettings: MarketSettings;
  costInputs: Pick<CostInputState, 'inputs' | 'tolls' | 'diesel' | 'placeDiesel'>;
  now: number;
}
export interface LegPrice {
  seq: number;
  from: string;
  to: string;
  mode: Mode;
  inr: number;
  how: string;
  domestic: boolean;
}
export interface FreightQuote {
  source: FreightSource;
  inr: number;
  intlInr: number; // legs not wholly inside the country of import
  legs: LegPrice[];
  /** practice figures or out-of-date market figures in it */
  notes: string[];
  simulated: boolean;
}
export interface OptionResult {
  option: LandedOption;
  lane: Lane | null;
  errors: string[];
  importInto: string | null;
  goodsInr: number | null;
  freightOffered: FreightSource[];
  freight: FreightQuote | null;
  freightPaidInr: number | null; // what the buyer pays on top of the price
  insuranceInr: number | null; // assumption
  assessableInr: number | null;
  rate: (DutyRate & { hs: string; agreement?: string }) | null;
  dutiesInr: number | null; // estimate
  landedInr: number | null; // estimate: goods + freight paid + insurance + duties
  landedPerUnitInr: number | null;
  transit: { p10: number | null; p50: number | null; p90: number | null; meanD: number | null; sdD: number | null; shipments: number; from: 'history' | 'plan' } | null;
  pipelineInr: number | null; // holding while in transit, estimate
  spreadInr: number | null; // safety stock for the transit spread, charged to one order, estimate
  totalInr: number | null; // landed + pipeline + spread (spread only when every complete option has one)
  notes: string[];
}
export interface Comparison {
  results: OptionResult[];
  cheapest: number | null; // index into results
  spreadCounted: boolean;
  errors: string[];
  assumptions: string[];
}

const country = (loc: string) => LOC[loc]?.country ?? '';
const place = (id: string) => LOC[id]?.name ?? id;
const r0 = (v: number) => Math.round(v).toLocaleString('en-IN');

/** Problems with the order inputs, in words. */
export function orderErrors(o: OrderInputs): string[] {
  const e: string[] = [];
  if (!(o.qty > 0) || !Number.isFinite(o.qty)) e.push('The quantity must be more than zero.');
  if (!(o.weightKg >= 0) || !Number.isFinite(o.weightKg)) e.push('The weight must be zero or more, in kg.');
  if (!(o.holdingRatePct >= 0 && o.holdingRatePct <= 100)) e.push('The holding rate must be between 0% and 100% a year.');
  if (!(o.serviceLevelPct >= 50 && o.serviceLevelPct <= 99.9)) e.push('The service level must be between 50% and 99.9%.');
  if (o.dailyUse != null && !(o.dailyUse > 0 && Number.isFinite(o.dailyUse))) e.push('Daily use must be more than zero, or left blank.');
  return e;
}
/** Problems with one option, in words. */
export function optionErrors(x: LandedOption, lane: Lane | null): string[] {
  const e: string[] = [];
  if (!x.label.trim()) e.push('Name the option (the supplier, for example).');
  if (!lane) e.push('Pick a lane from the lane book.');
  if (!INCOTERMS.includes(x.incoterm)) e.push('Pick an incoterm.');
  if (!(x.unitPrice > 0) || !Number.isFinite(x.unitPrice)) e.push('The price a unit must be more than zero.');
  if (!(x.loads >= 1) || !Number.isInteger(x.loads)) e.push('Containers or trips must be a whole number, at least 1.');
  if (x.freight === 'entered' && !(x.enteredFreightInr != null && x.enteredFreightInr >= 0 && Number.isFinite(x.enteredFreightInr))) e.push('Enter the freight quote in rupees.');
  return e;
}

/** A card's base rate for the order's loads: a 40 ft container (high cube, else general purpose) on a container card,
 *  otherwise the any-equipment rate, else the lowest rate on the card. */
const cardRate = (c: CardState) => (c.basis === 'container' ? (c.base['40HC'] ?? c.base['40GP'] ?? c.base['*'] ?? null) : (c.base['*'] ?? (Object.keys(c.base).length ? Math.min(...Object.values(c.base)) : null)));
/** The quantity a leg is priced on in a basis: the order's kg, or its containers or trips. */
const qtyIn = (basis: string, o: OrderInputs, x: LandedOption) => (basis === 'kg' ? o.weightKg : basis === 'container' || basis === 'trip' ? x.loads : null);
const MODE_BASIS: Partial<Record<Mode, { basis: string; equipment?: string }>> = { ocean: { basis: 'container', equipment: '40HC' }, air: { basis: 'kg' }, road: { basis: 'trip' } };

/** The freight for a lane from each source that can price every leg of it. */
export function freightQuotes(lane: Lane, x: LandedOption, o: OrderInputs, ctx: FreightContext, importInto: string | null): FreightQuote[] {
  const legs = lane.legs.map((l, i) => ({ ...l, seq: i + 1, domestic: !!importInto && country(l.from) === importInto && country(l.to) === importInto })).filter((l) => l.mode !== 'warehouse');
  const cards = [...ctx.cards];
  const out: FreightQuote[] = [];
  const done = (source: FreightSource, priced: (LegPrice | null)[], notes: string[], simulated: boolean) => {
    if (!priced.length || priced.some((p) => p == null)) return;
    const ps = priced as LegPrice[];
    out.push({ source, inr: ps.reduce((a, p) => a + p.inr, 0), intlInr: ps.filter((p) => !p.domestic).reduce((a, p) => a + p.inr, 0), legs: ps, notes, simulated });
  };
  // contract: the lowest base rate in force on each leg
  let csim = false;
  done(
    'contract',
    legs.map((l) => {
      const best = cards
        .filter((c) => c.from === l.from && c.to === l.to && c.mode === l.mode && c.validFrom <= ctx.now && (c.validTo ?? Infinity) > ctx.now)
        .map((c) => {
          const r = cardRate(c);
          const n = qtyIn(c.basis, o, x);
          return r == null || n == null || !Number.isFinite(r) ? null : { c, inr: conv(r, c.ccy, 'INR') * n, r, n };
        })
        .filter((v): v is NonNullable<typeof v> => !!v)
        .sort((a, b) => a.inr - b.inr)[0];
      if (best?.c.source === SAMPLE_CARD_SOURCE) csim = true;
      return best ? { seq: l.seq, from: l.from, to: l.to, mode: l.mode, inr: best.inr, domestic: l.domestic, how: `${best.c.partyId}'s rate card: ${best.c.ccy} ${best.r.toLocaleString('en-IN')} a ${best.c.basis} × ${best.n}` } : null;
    }),
    ['Base rates only, before surcharges.'],
    false,
  );
  if (csim && out[0]?.source === 'contract') {
    out[0].simulated = true;
    out[0].notes.push('Includes sample rate cards (simulated).');
  }
  // market: the newest figure on each leg in the mode's unit
  const mnotes: string[] = [];
  let msim = false;
  done(
    'market',
    legs.map((l) => {
      const b = MODE_BASIS[l.mode];
      const unit = b ? unitFor(b.basis, b.equipment) : null;
      const n = b ? qtyIn(b.basis, o, x) : null;
      if (!unit || n == null) return null;
      const f = laneFigure(ctx.series, l.from, l.to, unit, ctx.now, ctx.marketSettings);
      if (!f) return null;
      if (f.stale) mnotes.push(`The market figure for ${place(l.from)} to ${place(l.to)} is out of date (${new Date(f.figure.asOf).toISOString().slice(0, 10)}).`);
      if (f.figure.via === 'sample') msim = true;
      const inr = conv(f.figure.value, f.figure.ccy, 'INR') * n;
      return { seq: l.seq, from: l.from, to: l.to, mode: l.mode, inr, domestic: l.domestic, how: `${f.figure.source}${f.figure.via === 'sample' ? ' (practice figure)' : ''}: ${f.figure.ccy} ${f.figure.value.toLocaleString('en-IN')} a ${unit} × ${n}` };
    }),
    msim ? [...mnotes, 'Includes practice market figures (simulated).'] : mnotes,
    msim,
  );
  // should-cost: road legs only, so only a lane that is all road
  if (legs.length && legs.every((l) => l.mode === 'road'))
    done(
      'should-cost',
      legs.map((l) => {
        const e = shouldCost([{ from: l.from, to: l.to }], DEFAULT_TRUCK, ctx.now, ctx.costInputs);
        return e.total == null ? null : { seq: l.seq, from: l.from, to: l.to, mode: l.mode, inr: e.total * x.loads, domestic: l.domestic, how: `Should-cost of a ${e.truck} trip, ₹${r0(e.total)} × ${x.loads}` };
      }),
      ['An estimate of what a truck trip ought to cost, from diesel, tolls and the driver.'],
      false,
    );
  if (x.freight === 'entered' && x.enteredFreightInr != null && x.enteredFreightInr >= 0) {
    // an entered quote is for the whole lane; where part of it runs inside the country of import, the whole of it
    // is counted in the assessable value (an overstatement) and the screen says so
    const any = legs.some((l) => l.domestic);
    out.push({ source: 'entered', inr: x.enteredFreightInr, intlInr: x.enteredFreightInr, legs: [], notes: any ? ['The entered quote is counted whole in the assessable value; the part inside the country is not split out.'] : [], simulated: false });
  }
  return out;
}

const transitOf = (lane: Lane, history: LaneHistory[], planned: (id: string) => number): OptionResult['transit'] => {
  const mode = mainMode({ modes: lane.legs.map((l) => l.mode) });
  const h = history.find((x) => x.id === laneId(country(laneFrom(lane)) || laneFrom(lane), laneTo(lane)));
  const m: ModeHistory | undefined = h?.modes.find((x) => x.mode === mode);
  if (m && m.shipments) return { p10: m.transitP10, p50: m.transitP50, p90: m.transitP90, meanD: m.transitMeanD, sdD: m.transitSdD, shipments: m.shipments, from: 'history' };
  const ms = planned(lane.id);
  return ms > 0 ? { p10: null, p50: ms / 864e5, p90: null, meanD: ms / 864e5, sdD: null, shipments: 0, from: 'plan' } : null;
};

/** Cost each option and find the cheapest. `lanes` looks a lane up; `planned` gives its planned door-to-door time in ms. */
export function compareLanded(
  options: LandedOption[],
  o: OrderInputs,
  ctx: FreightContext & { lane: (id: string) => Lane | undefined; planned: (id: string) => number; history: LaneHistory[]; duty: DutyTable; live: boolean },
): Comparison {
  const errors = orderErrors(o);
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) errors.push(`Compare between ${MIN_OPTIONS} and ${MAX_OPTIONS} options.`);
  const rate = o.holdingRatePct / 100;
  const z = o.serviceLevelPct > 50 && o.serviceLevelPct < 100 ? zFor(o.serviceLevelPct / 100) : 0;
  const results: OptionResult[] = options.map((x) => {
    const lane = ctx.lane(x.laneId) ?? null;
    const errs = optionErrors(x, lane);
    const notes: string[] = [];
    const blank: OptionResult = { option: x, lane, errors: errs, importInto: null, goodsInr: null, freightOffered: [], freight: null, freightPaidInr: null, insuranceInr: null, assessableInr: null, rate: null, dutiesInr: null, landedInr: null, landedPerUnitInr: null, transit: null, pipelineInr: null, spreadInr: null, totalInr: null, notes };
    if (!lane || errors.length) return blank;
    const into = country(laneTo(lane));
    const importInto = into && country(laneFrom(lane)) !== into ? into : null;
    // no price yet: the cost of the goods is not known, so it is left empty like every figure after it (#1427)
    const priced = x.unitPrice > 0 && Number.isFinite(x.unitPrice);
    const goodsInr = priced ? conv(x.unitPrice * o.qty, x.ccy, 'INR') : null;
    const quotes = freightQuotes(lane, x, o, ctx, importInto);
    const freight = quotes.find((q) => q.source === x.freight) ?? null;
    const res: OptionResult = { ...blank, importInto, goodsInr, freightOffered: quotes.map((q) => q.source), freight, transit: transitOf(lane, ctx.history, ctx.planned) };
    if (errs.length || goodsInr == null) return res;
    const paysFreight = BUYER_FREIGHT.includes(x.incoterm);
    const insures = BUYER_INSURES.includes(x.incoterm);
    if (paysFreight && !freight) {
      notes.push(`${FREIGHT_LABEL[x.freight]} cannot price every leg of this lane; pick another source or enter a quote.`);
      return res;
    }
    if (freight) notes.push(...freight.notes);
    res.freightPaidInr = paysFreight && freight ? freight.inr : 0;
    res.insuranceInr = insures ? goodsInr * INSURANCE_SHARE : 0;
    let duties = 0;
    if (importInto && x.incoterm !== 'DDP') {
      // the assessable value: goods plus the international freight and insurance; under CFR, CIF and DAP the price
      // already carries them
      res.assessableInr = goodsInr + (paysFreight && freight ? freight.intlInr : 0) + (insures ? goodsInr * INSURANCE_SHARE : 0);
      if (x.incoterm === 'DAP' && lane.legs.some((l) => country(l.from) === importInto && country(l.to) === importInto)) notes.push('Under DAP the price includes freight inside the country, so the assessable value is overstated.');
      const hs = x.hs.replace(/\D/g, '');
      if (ctx.live && ctx.duty.simulated) {
        notes.push('No duty table is connected for live work, so duties are not estimated.');
        return res;
      }
      if (hs.length < 2) {
        notes.push('Enter an HS code to estimate duties.');
        return res;
      }
      const r = ctx.duty.rate(hs, importInto);
      if (!r) {
        notes.push(`The duty table has no rate for HS ${hs} into ${importInto}.`);
        return res;
      }
      const pref = x.preference ? ctx.duty.preferential?.(hs, importInto, country(laneFrom(lane))) : null;
      if (x.preference && !pref) notes.push('No trade agreement lowers the duty for this origin, so the normal rate is used.');
      const used = pref ? { ...r, bcd: pref.bcd } : r;
      res.rate = { ...used, hs, ...(pref ? { agreement: pref.agreement } : {}) };
      duties = dutyOn(res.assessableInr, used).totalInr;
      res.dutiesInr = duties;
    } else if (importInto) res.dutiesInr = 0;
    res.landedInr = goodsInr + res.freightPaidInr + res.insuranceInr + duties;
    res.landedPerUnitInr = res.landedInr / o.qty;
    const t = res.transit;
    if (t?.meanD != null) res.pipelineInr = res.landedInr * rate * (t.meanD / 365);
    else notes.push('Transit time is not known, so holding in transit is not estimated.');
    if (o.dailyUse != null && t?.meanD != null && t.sdD != null && z > 0) {
      const units = safetyStock(z, o.dailyUse, t.meanD, t.sdD);
      const perYear = units * res.landedPerUnitInr * rate;
      res.spreadInr = perYear * (o.qty / (o.dailyUse * 365));
    } else if (o.dailyUse != null && t?.sdD == null) notes.push('Too few delivered shipments on this lane to measure the transit spread, so its safety stock is not costed.');
    return res;
  });
  const complete = results.filter((r) => r.landedInr != null && r.pipelineInr != null);
  const spreadCounted = complete.length > 0 && complete.every((r) => r.spreadInr != null);
  for (const r of complete) r.totalInr = r.landedInr! + r.pipelineInr! + (spreadCounted ? r.spreadInr! : 0);
  let cheapest: number | null = null;
  results.forEach((r, i) => {
    if (r.totalInr != null && (cheapest == null || r.totalInr < results[cheapest].totalInr!)) cheapest = i;
  });
  const known = (v: number, text: string) => (Number.isFinite(v) ? [text] : []); // a box left empty states nothing
  const assumptions = [
    `Insurance at ${(INSURANCE_SHARE * 100).toFixed(3)}% of the goods where the buyer insures.`,
    ...known(o.holdingRatePct, `Holding at ${o.holdingRatePct}% a year of the stock's landed value.`),
    ...(o.dailyUse != null ? known(o.serviceLevelPct + o.dailyUse, `Safety stock at a ${o.serviceLevelPct}% service level and ${o.dailyUse} units used a day.`) : ['No daily use given, so the safety stock for the transit spread is left out.']),
    `Duties from ${ctx.duty.label}${ctx.duty.simulated ? ' (sample rates, not the tariff)' : ''}.`,
    'Prices are converted to rupees at the app’s exchange rates.',
  ];
  if (complete.length && !spreadCounted && complete.some((r) => r.spreadInr != null)) assumptions.push('The safety stock is left out of every total because some options cannot cost it.');
  return { results, cheapest, spreadCounted, errors, assumptions };
}
