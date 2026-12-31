// Current simulated tenders for the read-only practice EDI preview.
import type { LoadState } from './orders';
import { PARTY } from './ref';

export function practiceEdiTenders(loads: Iterable<LoadState>, now: number, canSimulate: boolean) {
  if (!canSimulate || !Number.isFinite(now)) return [];
  return [...loads].filter(l => l.simulated && l.status === 'Tendering').flatMap(load => load.legs.flatMap(leg =>
    leg.tenders.filter(t => t.status === 'sent' && t.expiresAt > now && PARTY[t.partyId]?.code)
      .map(tender => ({ load, tender, key: JSON.stringify([load.id, tender.id]) }))));
}
