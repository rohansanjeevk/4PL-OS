// Synthetic ONDC logistics 1.2 on_search catalog reader; no network or booking.
// Catalog prices are discovery candidates, not confirmed or accepted quotes.
import { evtId } from './ids';
import { PARTY } from './ref';
import type { MarketRequest } from './marketplace';
import type { Workspace } from './work';

export type OndcPracticeRequest = MarketRequest & { sample: boolean; closed: boolean };
export interface OndcSearchLink { transactionId: string; requestId: string; lane: number; bppId: string; providerId: string; partyId: string }
export interface OndcQuoteCandidate { id: string; requestId: string; lane: number; partyId: string; bppId: string; providerId: string; itemId: string; fulfillmentId: string; currency: 'INR'; amount: string; observedAt: number; simulated: true; indicative: true }
const obj = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('ONDC search practice is available only in the sandbox.'); }
function timestamp(v: unknown, now: number) {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(v)) return;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t < 946684800000 || t > now || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19)) return;
  return t;
}
export function ondcSearchPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ context: { domain: 'nic2004:60232', action: 'on_search', core_version: '1.2.0', bpp_id: 'sim-bpp.example', transaction_id: 'sim-transaction', message_id: 'sim-message', timestamp: '2026-12-16T06:00:00Z' }, message: { catalog: { 'bpp/providers': [{ id: 'sim-provider', items: [{ id: 'sim-item', fulfillment_id: 'sim-fulfillment', price: { currency: 'INR', value: '175.50' } }] }] } } }) };
}
export function readOndcSearchPractice(ws: Workspace, raw: string, requests: readonly OndcPracticeRequest[], links: readonly OndcSearchLink[], now: number) {
  sandbox(ws);
  const out: { simulated: true; candidates: OndcQuoteCandidate[]; refused: { field: string; reason: string }[] } = { simulated: true, candidates: [], refused: [] };
  const no = (field: string, reason: string) => out.refused.push({ field, reason });
  if (!Number.isFinite(now)) { no('clock', 'A valid reference time is required.'); return out; }
  if (new TextEncoder().encode(raw).length > 1_000_000) { no('payload', 'Payload is too large.'); return out; }
  let p: Record<string, unknown> | undefined; try { p = obj(JSON.parse(raw)); } catch { no('payload', 'Invalid JSON.'); return out; }
  const ctx = obj(p?.context), message = obj(p?.message), catalog = obj(message?.catalog);
  if (!ctx || ctx.action !== 'on_search' || ctx.domain !== 'nic2004:60232' || ctx.core_version !== '1.2.0' || !str(ctx.transaction_id) || !str(ctx.message_id) || !str(ctx.bpp_id)) { no('context', 'Expected a complete ONDC logistics 1.2 on_search context.'); return out; }
  const at = timestamp(ctx.timestamp, now); if (at == null) { no('context.timestamp', 'A valid non-future UTC timestamp is required.'); return out; }
  const providers = catalog?.['bpp/providers'];
  if (!Array.isArray(providers) || !providers.length || providers.length > 200) { no('catalog', 'Expected 1 to 200 provider entries.'); return out; }
  const providerIds = providers.map(v => obj(v)?.id);
  providers.forEach((v, pi) => {
    const provider = obj(v), providerId = provider?.id, items = provider?.items;
    if (!str(providerId) || providerIds.filter(id => id === providerId).length !== 1 || !Array.isArray(items) || !items.length || items.length > 200) { no(`providers[${pi}]`, 'Provider ID and item list are required.'); return; }
    const matches = links.filter(l => l.transactionId === ctx.transaction_id && l.bppId === ctx.bpp_id && l.providerId === providerId);
    const link = matches.length === 1 ? matches[0] : undefined;
    const reqs = link ? requests.filter(r => r.id === link.requestId) : [], request = reqs.length === 1 ? reqs[0] : undefined;
    if (!link || !request?.sample || request.closed || !Number.isInteger(link.lane) || !request.lanes[link.lane] || request.lanes[link.lane].mode !== 'road' || !Object.hasOwn(PARTY, link.partyId) || PARTY[link.partyId].kind !== 'road') { no(`providers[${pi}]`, 'Provider and transaction must uniquely match a simulated road lane and carrier.'); return; }
    const itemIds = items.map(item => obj(item)?.id);
    items.forEach((item, ii) => {
      const x = obj(item), price = obj(x?.price), itemId = x?.id, fulfillmentId = x?.fulfillment_id;
      const field = `providers[${pi}].items[${ii}]`;
      if (!str(itemId) || !str(fulfillmentId) || price?.currency !== 'INR' || typeof price.value !== 'string' || !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(price.value) || Number(price.value) <= 0) { no(field, 'Item and fulfillment IDs and an explicit positive INR amount are required.'); return; }
      if (itemIds.filter(id => id === itemId).length !== 1) { no(field, 'Duplicate provider item.'); return; }
      out.candidates.push({ id: evtId('ondcsearch', JSON.stringify([ctx.transaction_id, ctx.bpp_id, providerId, itemId, fulfillmentId, price.value, ctx.timestamp])), requestId: request.id, lane: link.lane, partyId: link.partyId, bppId: ctx.bpp_id as string, providerId, itemId, fulfillmentId, currency: 'INR', amount: price.value, observedAt: at, simulated: true, indicative: true });
    });
  });
  return out;
}
