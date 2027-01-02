// Additional evidence on the existing sourcing calendar: bounded gaps between recorded validity periods.
import { SAMPLE_CARD_SOURCE, type CardState, type RateCard } from './audit';
import type { CalendarRow } from './category';
import { canonicalRef } from './ref';
import type { Mode } from './types';
import type { Workspace } from './work';

type Version = RateCard & { publishedAt: number; publishedBy: string };
type Provenance = 'recorded' | 'sample' | 'unknown';
export interface SourcingGapScope { calendarKey: string; cardId: string; partyId: string; from: string; to: string; mode: Mode; clientId?: string; clientScopeUnknown?: boolean; provenance: Provenance }
export interface SourcingGap extends SourcingGapScope { previousEndsAt: number; nextStartsAt: number }
export interface SourcingGaps { gaps: SourcingGap[]; unchecked: SourcingGapScope[] }
const stamp = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && Math.abs(n) <= 8_640_000_000_000_000;
const text = (x: unknown): x is string => typeof x === 'string' && !!x.trim();
const sample = (v: Version) => v.source === SAMPLE_CARD_SOURCE || v.publishedBy === 'system';

/** Only lanes already on the supplied sourcing calendar. Dates describe records, not usable prices or availability. */
export function sourcingVersionGaps(calendar: readonly Pick<CalendarRow, 'key'>[], cards: Iterable<CardState>, now: number, workspace: Workspace): SourcingGaps | null {
  if (!stamp(now)) return null;
  const lanes = new Set(calendar.map((r) => r.key));
  const groups = new Map<string, { scope: SourcingGapScope; periods: { start: number; end: number }[]; invalid: boolean; identity: string; cardIdentity: string }>();
  const uncertain = new Set<string>();
  const uncertainCards = new Set<string>();
  for (const card of cards) {
    if (!text(card.id) || !text(card.partyId) || !text(card.from) || !text(card.to) || !['road', 'air', 'ocean', 'warehouse'].includes(card.mode)) continue;
    const calendarKey = `${card.mode}|${card.from}→${card.to}`;
    if (!lanes.has(calendarKey)) continue;
    const partyId = canonicalRef('party', card.partyId), from = canonicalRef('location', card.from), to = canonicalRef('location', card.to);
    const versions = [...(card.versions?.length ? card.versions : [card]), ...(card.earlier ?? [])];
    for (const v of versions) {
      if (stamp(v.publishedAt) && v.publishedAt > now) continue;
      const kind: Provenance = sample(v) ? 'sample' : text(v.publishedBy) ? 'recorded' : 'unknown';
      if (workspace === 'live' && kind === 'sample') continue;
      const invalidClient = v.clientId !== undefined && typeof v.clientId !== 'string';
      const clientId = text(v.clientId) ? canonicalRef('client', v.clientId) : undefined;
      const cardIdentity = JSON.stringify([calendarKey, card.id, partyId, from, to, card.mode]);
      if (invalidClient) uncertainCards.add(cardIdentity);
      const identity = JSON.stringify([cardIdentity, invalidClient ? 'unknown-client' : clientId ?? null]);
      const id = JSON.stringify([identity, kind]);
      const scope: SourcingGapScope = { calendarKey, cardId: card.id, partyId, from, to, mode: card.mode, ...(clientId ? { clientId } : {}), ...(invalidClient ? { clientScopeUnknown: true } : {}), provenance: kind };
      const group = groups.get(id) ?? { scope, periods: [], invalid: false, identity, cardIdentity };
      if (kind === 'unknown') uncertain.add(identity);
      const same = text(v.partyId) && text(v.from) && text(v.to) && canonicalRef('party', v.partyId) === partyId && canonicalRef('location', v.from) === from && canonicalRef('location', v.to) === to && v.mode === card.mode;
      if (!same || !stamp(v.publishedAt) || !stamp(v.validFrom) || !stamp(v.validTo) || v.validFrom > v.validTo || kind === 'unknown' || invalidClient) group.invalid = true;
      else group.periods.push({ start: v.validFrom, end: v.validTo });
      groups.set(id, group);
    }
  }
  const gaps: SourcingGap[] = [], unchecked: SourcingGapScope[] = [];
  for (const g of groups.values()) {
    if (g.invalid || uncertain.has(g.identity) || uncertainCards.has(g.cardIdentity)) { unchecked.push(g.scope); continue; }
    const periods = [...g.periods].sort((a, b) => a.start - b.start || a.end - b.end);
    let end = periods[0]?.end;
    if (end == null) continue;
    for (const next of periods.slice(1)) {
      if (next.start <= end + 1) { end = Math.max(end, next.end); continue; }
      // A gap already ended before or at the snapshot is history, not a current or future handover to act on.
      if (next.start > now) gaps.push({ ...g.scope, previousEndsAt: end, nextStartsAt: next.start });
      end = next.end;
    }
  }
  gaps.sort((a, b) => a.previousEndsAt - b.previousEndsAt || a.calendarKey.localeCompare(b.calendarKey) || a.cardId.localeCompare(b.cardId));
  unchecked.sort((a, b) => a.calendarKey.localeCompare(b.calendarKey) || a.cardId.localeCompare(b.cardId));
  return { gaps, unchecked };
}
