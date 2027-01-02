import { useMemo } from 'react';
import { carrierRateAlternatives, type CarrierLaneForAlternatives } from '@/kernel/carrieralternatives';
import { carrierName } from '@/kernel/carrierscore';
import { useKernel } from '@/kernel/kernel';
import type { CardState } from '@/kernel/audit';

/** Leads to check, not a recommendation or a capacity assertion. */
export function CarrierLaneAlternatives({ lane, client, cards }: { lane: CarrierLaneForAlternatives; client?: string; cards: readonly CardState[] }) {
  const k = useKernel();
  const alternatives = useMemo(() => carrierRateAlternatives(cards, lane, k.now, k.workspace, client), [cards, lane, k.now, k.workspace, client]);
  if (!lane.oneKnownCarrier || lane.unknownCarrier !== 0 || lane.carriers.length !== 1) return null;
  return <details className="mt-1 text-small" data-testid="carrier-lane-alternatives">
    <summary className="cursor-pointer font-medium">Other carriers with recorded rate cards{k.workspace === 'sandbox' ? ' (practice)' : ''}</summary>
    <p className="text-muted">Only cards currently valid and already published are shown. {client ? 'Cards for the selected client or all clients.' : 'Only cards available to all clients are shown; select a client to include its cards.'} A card does not establish equipment fit, capacity or willingness. Check with the carrier; nothing is booked.</p>
    {alternatives.length ? <ul>{alternatives.map((a) => <li key={JSON.stringify([a.partyId, a.kind])}>{carrierName(a.partyId)}{a.kind === 'sample' ? ' · simulated sample rate' : k.workspace === 'sandbox' ? ' · practice workspace rate card' : ' · recorded rate card'}</li>)}</ul> : <p>No other current rate card recorded for this scope. Other carriers may still be available.</p>}
  </details>;
}
