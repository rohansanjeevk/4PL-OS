import { useMemo, useState } from 'react';
import { carrierLaneExposure, CARRIER_LANE_EXPOSURE_DEFINITION } from '@/kernel/metrics';
import type { Filter } from '@/kernel/analytics';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { carrierName } from '@/kernel/carrierscore';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { carrierRateLaneKey, indexCarrierRateCards } from '@/kernel/carrieralternatives';
import { CarrierLaneAlternatives } from './CarrierLaneAlternatives';

export function CarrierLaneExposure({ f }: { f: Filter }) {
  const k = useKernel();
  const ui = useUi();
  const [showAll, setShowAll] = useState(false);
  const cardsByLane = useMemo(() => indexCarrierRateCards(k.rateCards.values()), [k.rateCards]);
  const snapshot = useMemo(() => carrierLaneExposure(k.shipments.values(), { client: f.client, mode: f.mode }), [k.shipments, f.client, f.mode]);
  const open = (ids: string[], label: string) => { ui.setShipFilter({ ids: ids.join(','), idsLabel: label }); ui.go('shipments'); };
  return <section className="border-b border-line bg-bg px-5 py-3" aria-label="Current carrier exposure by lane" data-testid="carrier-lane-exposure">
    <h2 className="text-section font-semibold" title={CARRIER_LANE_EXPOSURE_DEFINITION}>Current carrier exposure by lane{k.workspace === 'sandbox' ? ' (simulated)' : ''}</h2>
    <p className="mt-1 text-small text-muted">Active legs in the current shipment record, by their own lane and mode. The client and mode filters apply; the historical date range does not. A single recorded carrier does not establish whether backups or capacity are available. Check the carrier before acting.</p>
    {snapshot.unlocatedLegs > 0 && <p className="mt-1 text-small text-amber">{snapshot.unlocatedLegs} active leg{snapshot.unlocatedLegs === 1 ? '' : 's'} have no recorded origin or destination and are not grouped below.</p>}
    {!snapshot.lanes.length ? <p className="mt-2 text-small text-muted">No active legs with a recorded lane in this view.</p> : <div className="mt-2 overflow-x-auto"><table className="w-full text-small" aria-label="Active legs by lane and carrier">
      <thead className="text-left text-muted"><tr><th>Lane</th><th>Mode</th><th>Recorded active legs</th><th>Carrier assignments</th><th /></tr></thead>
      <tbody>{snapshot.lanes.slice(0, showAll ? undefined : 12).map((lane) => <tr key={JSON.stringify([lane.from, lane.to, lane.mode])} className="border-t border-line align-top">
        <td className="py-1">{LOC[lane.from]?.name ?? lane.from} → {LOC[lane.to]?.name ?? lane.to}{lane.oneKnownCarrier && <span className="ml-1 text-amber">One recorded carrier</span>}</td>
        <td>{MODE_LABEL[lane.mode] ?? lane.mode}</td><td>{lane.legs}</td>
        <td>{lane.carriers.map((c) => <div key={c.partyId}>{carrierName(c.partyId)}: {c.legs} leg{c.legs === 1 ? '' : 's'}</div>)}{lane.unknownCarrier > 0 && <div>Carrier not recorded: {lane.unknownCarrier} leg{lane.unknownCarrier === 1 ? '' : 's'}</div>}{lane.oneKnownCarrier && <CarrierLaneAlternatives lane={lane} client={f.client} cards={cardsByLane.get(carrierRateLaneKey(lane.from, lane.to, lane.mode)) ?? []} />}</td>
        <td><button type="button" className="underline" onClick={() => open(lane.shipmentIds, 'Active legs on this lane')}>See shipments</button></td>
      </tr>)}</tbody>
    </table>{snapshot.lanes.length > 12 && <button type="button" className="mt-2 underline" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer lanes' : 'Show all lanes'}</button>}</div>}
  </section>;
}
