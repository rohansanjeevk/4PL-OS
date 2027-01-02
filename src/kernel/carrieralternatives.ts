// Recorded rate-card leads for a current lane; a rate card is not a capacity or suitability check.
import { SAMPLE_CARD_SOURCE, type CardState, type RateCard } from './audit';
import { canonicalRef } from './ref';
import type { Mode } from './types';
import type { Workspace } from './work';

type PublishedCard = RateCard & { publishedAt: number; publishedBy: string };
export interface CarrierLaneForAlternatives { from: string; to: string; mode: Mode; unknownCarrier: number; oneKnownCarrier: boolean; carriers: readonly { partyId: string }[] }
export interface CarrierAlternative { partyId: string; kind: 'recorded' | 'sample' }
const sample = (v: PublishedCard) => v.publishedBy === 'system' || v.source === SAMPLE_CARD_SOURCE;
const published = (v: PublishedCard, now: number) => typeof v.publishedBy === 'string' && !!v.publishedBy.trim() && Number.isFinite(v.publishedAt) && v.publishedAt <= now;
const valid = (v: PublishedCard, now: number) => Number.isFinite(v.validFrom) && Number.isFinite(v.validTo) && v.validFrom <= now && now <= v.validTo;

/** Index each card under the lanes appearing in any of its versions, so a large book is not rescanned for every visible lane. */
export function carrierRateLaneKey(from: string, to: string, mode: Mode): string {
  return JSON.stringify([canonicalRef('location', from), canonicalRef('location', to), mode]);
}
export function indexCarrierRateCards(cards: Iterable<CardState>): Map<string, CardState[]> {
  const out = new Map<string, CardState[]>();
  for (const card of cards) {
    const versions = [...(card.versions?.length ? card.versions : [card]), ...(card.earlier ?? [])];
    const keys = new Set(versions.filter((v) => typeof v.from === 'string' && !!v.from && typeof v.to === 'string' && !!v.to && !!v.mode).map((v) => carrierRateLaneKey(v.from, v.to, v.mode)));
    for (const key of keys) { const rows = out.get(key) ?? []; rows.push(card); out.set(key, rows); }
  }
  return out;
}

/** Names only. No inferred equipment fit, rate amount, capacity or carrier consent. */
export function carrierRateAlternatives(cards: Iterable<CardState>, lane: CarrierLaneForAlternatives, now: number, workspace: Workspace, client?: string): CarrierAlternative[] {
  if (!Number.isFinite(now) || !lane.oneKnownCarrier || lane.unknownCarrier !== 0 || lane.carriers.length !== 1 || !lane.from || !lane.to || !lane.carriers[0].partyId) return [];
  const current = canonicalRef('party', lane.carriers[0].partyId);
  const from = canonicalRef('location', lane.from), to = canonicalRef('location', lane.to);
  const requestedClient = client ? canonicalRef('client', client) : undefined;
  const out = new Map<string, CarrierAlternative>();
  for (const card of cards) {
    const source = card.versions?.length ? card.versions : [card];
    const publishedPrimary = source.filter((v) => published(v, now));
    const publishedEarlier = (card.earlier ?? []).filter((v) => published(v, now));
    const scope = (versions: PublishedCard[]) => {
      const own = requestedClient ? versions.filter((v) => !!v.clientId && canonicalRef('client', v.clientId) === requestedClient) : [];
      return own.length ? own : versions.filter((v) => !v.clientId);
    };
    const fits = (v: PublishedCard) => valid(v, now) && !!v.base && Object.values(v.base).some((amount) => typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) && v.mode === lane.mode && typeof v.partyId === 'string' && !!v.partyId.trim() && canonicalRef('party', v.partyId) !== current && canonicalRef('location', v.from) === from && canonicalRef('location', v.to) === to && (workspace === 'sandbox' || !sample(v));
    // Match the card reader's client preference before checking validity; an expired client-specific card is not a general one.
    const primary = scope(publishedPrimary).filter((v) => valid(v, now)).sort((a, b) => b.version - a.version || b.publishedAt - a.publishedAt);
    const earlier = scope(publishedEarlier).filter((v) => valid(v, now)).sort((a, b) => b.publishedAt - a.publishedAt || b.version - a.version);
    const v = primary[0] ?? earlier[0];
    if (!v || !fits(v)) continue;
    const partyId = canonicalRef('party', v.partyId);
    const kind = sample(v) ? 'sample' : 'recorded';
    // Preserve both labels if separate cards for the same carrier differ in provenance.
    out.set(JSON.stringify([partyId, kind]), { partyId, kind });
  }
  return [...out.values()].sort((a, b) => a.partyId.localeCompare(b.partyId) || a.kind.localeCompare(b.kind));
}
