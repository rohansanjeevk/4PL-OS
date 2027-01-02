import { validCounter, type CounterLimits } from './rfqseam';
import type { LaneRanking } from './rfq';

const money = (x: number) => '₹' + Math.round(x).toLocaleString('en-IN');
const pct = (x: number) => Math.round(x * 100) + '%';

// Round up in the bid currency. Never round a rate through the negotiated floor.
export function counterRate(rate: number, limits: CounterLimits, floor = 0, request = limits.stepPct) {
  if (!validCounter(limits) || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(request) || request <= 0 || !Number.isFinite(floor) || floor < 0) return null;
  const target = Math.max(floor, rate * (1 - Math.min(request, limits.maxPct) / 100));
  const rounded = Math.ceil(target * 100) / 100;
  return rounded > 0 && rounded < rate ? rounded : null;
}

export interface LaneReference {
  // Same lane, equipment and shipment basis as the ranking, in INR per shipment.
  marketInr?: number;
  shouldCostInr?: number;
}

export function analyseLane(lr: LaneRanking, name: (id: string) => string, limits: CounterLimits, now: number, reference: LaneReference = {}) {
  const { lane, rows } = lr;
  const facts: string[] = [];
  const drafts: { id: string; carrier: string; text: string }[] = [];
  const selected = rows.filter(x => x.suggested > 1e-9);
  const expired = rows.some(x => x.bid.validTo < now);
  if (selected.length && !expired) {
    facts.push('Suggested split by lowest estimated cost including lateness, within capacity and share limits: ' +
      selected.map(x => name(x.bid.partyId) + ' ' + pct(x.suggested)).join(', ') + '.');
  }
  if (expired) facts.push('A bid has expired. Refresh or withdraw expired bids before using the split or negotiating.');
  if (lr.shortfall > 0.05) facts.push('Uncovered shipments per month: ' + lr.shortfall.toFixed(1) + '. Ask for more capacity or review the share cap.');
  const best = rows[0];
  if (!best) return { facts, drafts };
  const close = rows.filter(x => x.costInr <= best.costInr * 1.05);
  if (close.length > 1) facts.push('Within 5% of the lowest estimated cost: ' + close.map(x => name(x.bid.partyId)).join(', ') + '.');
  const lowest = Math.min(...rows.map(x => x.priceInr));
  const cheapest = rows.find(x => x.priceInr === lowest)!;
  if (best.priceInr > lowest) {
    facts.push(`${name(best.bid.partyId)} costs more up front than ${name(cheapest.bid.partyId)}, but its estimated lateness cost is ${money(best.lateInr)} versus ${money(cheapest.lateInr)} per shipment.`);
  }
  for (const x of rows) {
    const { bid, perf } = x;
    const carrier = name(bid.partyId);
    const service = perf.n ? pct(perf.pLate) + ' late across ' + perf.n + ' legs (' + (x.perfFrom === 'mode' ? lane.mode : 'lane') + ')' : 'no carrier history, mode average used';
    const carbon = x.co2Kg == null ? 'emissions unavailable' : x.co2Kg.toLocaleString('en-IN') + ' kg CO₂e estimated';
    const card = x.currentInr == null ? 'no contract rate' : 'contract ' + money(x.currentInr);
    const market = reference.marketInr == null ? '' : ', market ' + money(reference.marketInr);
    facts.push(`${carrier}: ${money(x.priceInr)} quoted, ${money(x.costInr)} including estimated lateness per shipment (${card}${market}). ${service}. Capacity ${bid.capacity} of ${lane.volume} shipments per month. ${carbon}.`);
    if (expired || !(x.priceInr > 0) || x.maxShare <= 0) continue;
    const aboveCard = x.currentInr != null && x.priceInr > x.currentInr;
    const aboveMarket = reference.marketInr != null && x.priceInr > reference.marketInr;
    if (!aboveCard && !aboveMarket && x.priceInr <= lowest) continue;
    // Convert with the ranking's own currency and units per shipment.
    const floor = (reference.shouldCostInr ?? 0) * bid.rate / x.priceInr;
    const rate = counterRate(bid.rate, limits, floor);
    if (rate == null) continue;
    const reason = aboveCard ? 'above our current contracted rate' : aboveMarket ? 'above the comparable market rate' : 'above another offer on this lane';
    drafts.push({ id: bid.id, carrier, text: `Hello ${carrier}, your quote for ${lane.from} → ${lane.to} (${lane.mode}${lane.equipment === '*' ? '' : ', ' + lane.equipment}) is ${reason}. Could you offer ${bid.ccy} ${rate.toFixed(2)} per ${lane.basis} while keeping the quoted capacity and service terms? Please confirm the revised rate and validity.` });
  }
  return { facts, drafts };
}

// Only verbatim ranked statements can survive review. Even a real value assigned
// to a different bidder is rejected. Never display model text in a carrier draft.
export function checkHighlights(reply: unknown, facts: string[]) {
  const lines = Array.isArray(reply) ? reply : [];
  return [...new Set(lines.filter((s): s is string => typeof s === 'string' && facts.includes(s)))].slice(0, 3);
}
