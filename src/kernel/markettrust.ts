// Marketplace trust in practice only. These checks do not verify a real GSTIN, carrier or document.
import type { FamilyId } from './eventfamily';
import { projectMarket, quoteErrors } from './marketplace';
import { wilson } from './metrics';
import { onTime as isOnTime } from './analytics';
import type { ShipmentState } from './types';

export type PracticeTrustEvent =
  | { type: 'PRACTICE_LISTING_CHECKED'; provider: string; gstSample: boolean; insuranceUntil: number; licenceUntil: number }
  | { type: 'PRACTICE_AWARD_SHIPMENT_LINKED'; awardId: string; shipmentId: string };
/** A made-up 30-day check based on the supplied sandbox clock, never a real verification. */
export function practiceTrustCheck(provider: string, at: number): Extract<PracticeTrustEvent, { type: 'PRACTICE_LISTING_CHECKED' }> {
  const until = at + 30 * 864e5;
  return { type: 'PRACTICE_LISTING_CHECKED', provider, gstSample: true, insuranceUntil: until, licenceUntil: until };
}
export const PRACTICE_TRUST_EVENT_FAMILY: Record<PracticeTrustEvent['type'], FamilyId> = { PRACTICE_LISTING_CHECKED: 'quotes', PRACTICE_AWARD_SHIPMENT_LINKED: 'quotes' };
type Event = { id: string; type: string; actor: string; recordedAt: number; ws?: string } & Record<string, unknown>;
export interface PracticeRating { provider: string; count: number; onTime: number; lo: number; hi: number; shipmentIds: string[] }
/** A practice delivery is usable only when its actual milestone was already recorded at the review time. */
export function practiceTrustShipmentEligible(s: ShipmentState, at: number): boolean {
  return Number.isFinite(at) && !!s.plan.sim && s.events.length > 0 && s.events.every(x => x.ws !== 'live') &&
    s.actualDelivery != null && Number.isFinite(s.actualDelivery) && s.actualDelivery <= at &&
    s.events.some(x => x.type === 'MILESTONE' && x.classifier === 'ACT' && x.at === s.actualDelivery && x.recordedAt <= at) && Number.isFinite(s.plannedEta);
}

/** The sandbox picker offers only eligible shipments not already used by any practice provider. */
export function practiceTrustLinkableShipments(ships: Iterable<ShipmentState>, ratings: readonly PracticeRating[], at: number, canSimulate: boolean): ShipmentState[] {
  if (!canSimulate) return [];
  const linked = new Set(ratings.flatMap(r => r.shipmentIds));
  return [...ships].filter(s => !linked.has(s.id) && practiceTrustShipmentEligible(s, at));
}
/** Only sample listings and sample awards, linked explicitly to completed simulated shipments, contribute. */
export function projectPracticeTrust<T extends { id: string; type: string; actor: string; recordedAt: number; ws?: string }>(events: readonly T[], ships: ReadonlyMap<string, ShipmentState>, now: number) {
  const history: Event[] = [], knownProviders = new Set<string>(), checks = new Map<string, { gst: boolean; insurance: number; licence: number }>();
  const awards = new Map<string, { provider: string; at: number; requestId: string }>(), linked = new Map<string, string>(), linkedShipments = new Set<string>();
  for (const raw of events) {
    const e = raw as Event;
    if (e.ws === 'live' || !e.id || typeof e.actor !== 'string' || !e.actor.trim() || !Number.isFinite(e.recordedAt) || e.recordedAt > now) continue;
    if (e.type === 'MARKET_QUOTE_RECEIVED') {
      const state = projectMarket([...history, e]);
      for (const [id, quotes] of state.received) if (state.requests.get(id)?.sample) for (const q of quotes) if (q.sample && q.provider?.trim()) knownProviders.add(q.provider);
    } else if (e.type === 'PRACTICE_LISTING_CHECKED') {
      if (typeof e.provider === 'string' && knownProviders.has(e.provider) && typeof e.gstSample === 'boolean' && Number.isFinite(e.insuranceUntil) && Number.isFinite(e.licenceUntil)) checks.set(e.provider, { gst: e.gstSample, insurance: e.insuranceUntil as number, licence: e.licenceUntil as number });
    } else if (e.type === 'PRACTICE_MARKET_AWARDED') {
      const state = projectMarket(history), requestId = typeof e.requestId === 'string' ? e.requestId : '', quoteId = typeof e.quoteId === 'string' ? e.quoteId : '';
      const r = state.requests.get(requestId), q = state.received.get(requestId)?.find(x => x.id === quoteId);
      const pct = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;
      const units: Record<string, string> = { trips: 'trip', tonnes: 'tonne', containers: 'container', kg: 'kg' };
      const datesValid = !!r && [r.starts, r.ends].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d) && r.ends >= r.starts;
      const days = r && datesValid ? Math.min(365, Math.floor((Date.parse(`${r.ends}T00:00:00Z`) - Date.parse(`${r.starts}T00:00:00Z`)) / 864e5) + 1) : 0;
      const amount = r && q ? q.lines.reduce((sum, line) => { const lane = r.lanes[line.lane]; if (!lane) return Infinity; return sum + line.rateInr * lane.volume * (lane.per === 'once' ? 1 : lane.per === 'week' ? days / 7 : days * 12 / 365); }, 0) : Infinity;
      if (r?.sample && !r.closed && q?.sample && (r.kind === 'spot' || r.kind === 'contract') && Number.isFinite(amount) && amount <= Number.MAX_SAFE_INTEGER / 100 && datesValid && pct(e.feePct) && pct(e.gstPct) && Number.isFinite(q.validTo) && q.validTo >= e.recordedAt && q.lines.length === r.lanes.length && !quoteErrors(q.lines, r).length && q.lines.every(l => { const lane = r.lanes[l.lane]; return !!lane && Number.isFinite(lane.volume) && lane.volume > 0 && units[lane.unit] === l.unit && ['once', 'week', 'month'].includes(lane.per) && (r.kind !== 'spot' || lane.per === 'once'); }) && !state.received.get(requestId)?.some(other => other.provider === q.provider && other.version > q.version) && ![...awards.values()].some(a => a.requestId === requestId)) awards.set(e.id, { provider: q.provider, at: e.recordedAt, requestId });
    } else if (e.type === 'PRACTICE_AWARD_SHIPMENT_LINKED') {
      const awardId = typeof e.awardId === 'string' ? e.awardId : '', shipmentId = typeof e.shipmentId === 'string' ? e.shipmentId : '', a = awards.get(awardId), s = ships.get(shipmentId);
      if (a && a.at <= e.recordedAt && s && practiceTrustShipmentEligible(s, e.recordedAt) && !linkedShipments.has(shipmentId)) { linked.set(shipmentId, a.provider); linkedShipments.add(shipmentId); }
    }
    history.push(e);
  }
  const listings = [...knownProviders].sort().map(provider => { const c = checks.get(provider); return { provider, verified: !!c?.gst && c.insurance >= now && c.licence >= now, insuranceUntil: c?.insurance, licenceUntil: c?.licence }; });
  const ratings: PracticeRating[] = listings.map(({ provider }) => {
    const shipmentIds = [...linked].filter(([, p]) => p === provider).map(([id]) => id);
    const count = shipmentIds.length, onTime = shipmentIds.filter(id => isOnTime(ships.get(id)!)).length;
    const [lo, hi] = wilson(onTime, count); return { provider, count, onTime, lo, hi, shipmentIds };
  });
  return { listings, awards, ratings };
}
