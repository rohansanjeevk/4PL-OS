// Sandbox-only marketplace awards and referral statements. No payment, live marketplace writes or provider contact.
import { projectMarket, quoteErrors, type MarketRequest, type MarketQuote } from './marketplace';
import type { FamilyId } from './eventfamily';

export type PracticeMarketEvent =
  | { type: 'PRACTICE_MARKET_AWARDED'; requestId: string; quoteId: string; feePct: number; gstPct: number }
  | { type: 'PRACTICE_FEE_APPROVED'; provider: string; month: string; awardIds: string[] };
export const PRACTICE_MARKET_EVENT_FAMILY: Record<PracticeMarketEvent['type'], FamilyId> = { PRACTICE_MARKET_AWARDED: 'quotes', PRACTICE_FEE_APPROVED: 'quotes' };
export interface PracticeAward { id: string; requestId: string; quoteId: string; provider: string; kind: MarketRequest['kind']; at: number; amount: number; feePct: number; fee: number; gstPct: number; gst: number; assumption: string }
export interface PracticeStatement { provider: string; month: string; awards: PracticeAward[]; approvedBy: string; approvedAt: number }
type Ev = { id: string; type: string; actor: string; recordedAt: number; ws?: string } & Record<string, unknown>;
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const rateOk = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100;
const unit: Record<string, string> = { trips: 'trip', tonnes: 'tonne', containers: 'container', kg: 'kg' };
/** A synthetic quotation, extrapolated at most 365 days; it is never actual spend. */
export function practiceAwardValue(r: MarketRequest, q: MarketQuote): { amount: number; assumption: string } | null {
  if (q.sample !== true || q.requestId !== r.id || !Array.isArray(q.lines) || quoteErrors(q.lines, r).length || q.lines.length !== r.lanes.length) return null;
  const a = Date.parse(`${r.starts}T00:00:00Z`), b = Date.parse(`${r.ends}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || new Date(a).toISOString().slice(0, 10) !== r.starts || new Date(b).toISOString().slice(0, 10) !== r.ends) return null;
  const days = Math.min(365, Math.floor((b - a) / 864e5) + 1);
  let amount = 0;
  for (const line of q.lines) {
    const lane = r.lanes[line.lane];
    if (!lane || !Number.isFinite(lane.volume) || lane.volume <= 0 || unit[lane.unit] !== line.unit || !['once', 'week', 'month'].includes(lane.per)) return null;
    if (r.kind === 'spot' && lane.per !== 'once') return null;
    const periods = lane.per === 'once' ? 1 : lane.per === 'week' ? days / 7 : days * 12 / 365;
    amount += line.rateInr * lane.volume * periods;
  }
  if (!Number.isFinite(amount) || amount > Number.MAX_SAFE_INTEGER / 100) return null;
  return { amount: cents(amount), assumption: r.kind === 'spot' ? 'Simulated spot quote × requested quantities; estimated, no payment.' : `Estimated first ${days} days (maximum 365): quoted rate × requested volume, weekly or monthly volumes prorated; no payment.` };
}
/** Rebuild awards and approved statement snapshots from practice events. Live events are ignored. */
export function projectPracticeMarket<T extends { type: string; id: string; actor: string; recordedAt: number; ws?: string }>(events: readonly T[]) {
  const history: Ev[] = [], awards = new Map<string, PracticeAward>(), statements: PracticeStatement[] = [];
  const awardedRequests = new Set<string>(), approvedMonths = new Set<string>();
  for (const raw of events) {
    const e = raw as Ev;
    if (e.ws === 'live') continue;
    if (e.type === 'PRACTICE_MARKET_AWARDED') {
      if (!e.id || (typeof e.actor !== 'string' || !e.actor.trim()) || (!Number.isFinite(e.recordedAt) || Math.abs(e.recordedAt) >= 8640000000000000) || typeof e.requestId !== 'string' || typeof e.quoteId !== 'string' || !rateOk(e.feePct) || !rateOk(e.gstPct) || awardedRequests.has(e.requestId)) continue;
      const state = projectMarket(history), request = state.requests.get(e.requestId), quote = state.received.get(e.requestId)?.find(q => q.id === e.quoteId);
      if (!request || !request.sample || request.closed || !quote || !Number.isFinite(quote.validTo) || quote.validTo < e.recordedAt || state.received.get(e.requestId)?.some(q => q.provider === quote.provider && q.version > quote.version)) continue;
      const value = practiceAwardValue(request, quote); if (!value) continue;
      const fee = cents(value.amount * e.feePct / 100), gst = cents(fee * e.gstPct / 100);
      awards.set(e.id, { id: e.id, requestId: e.requestId, quoteId: e.quoteId, provider: quote.provider, kind: request.kind, at: e.recordedAt, amount: value.amount, feePct: e.feePct, fee, gstPct: e.gstPct, gst, assumption: value.assumption });
      awardedRequests.add(e.requestId);
    } else if (e.type === 'PRACTICE_FEE_APPROVED') {
      if ((typeof e.actor !== 'string' || !e.actor.trim()) || typeof e.provider !== 'string' || typeof e.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(e.month) || (!Number.isFinite(e.recordedAt) || Math.abs(e.recordedAt) >= 8640000000000000) || !Array.isArray(e.awardIds) || !e.awardIds.length || new Set(e.awardIds).size !== e.awardIds.length) continue;
      const key = `${e.provider}|${e.month}`; if (approvedMonths.has(key)) continue;
      const selected = e.awardIds.map(id => awards.get(String(id)));
      if (selected.some(a => !a || a.provider !== e.provider || new Date(a.at).toISOString().slice(0, 7) !== e.month || a.at > e.recordedAt)) continue;
      statements.push({ provider: e.provider, month: e.month, awards: selected as PracticeAward[], approvedBy: e.actor, approvedAt: e.recordedAt }); approvedMonths.add(key);
    }
    history.push(e);
  }
  return { awards, statements };
}
