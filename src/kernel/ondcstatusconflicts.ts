// Compare only simulated ONDC milestone candidates; no candidate is selected or posted.
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';

type Milestone = Extract<KernelEvent, { type: 'MILESTONE' }>;
export interface OndcStatusConflict {
  shipmentId: string;
  legSeq: number;
  code: Milestone['code'];
  classifier: Milestone['classifier'];
  alternatives: Milestone[];
}

/** Different reported times or locations for the same simulated milestone need review. */
export function findOndcStatusConflicts(ws: Workspace, candidates: readonly Milestone[], ships: ReadonlyMap<string, ShipmentState>): OndcStatusConflict[] {
  if (ws !== 'sandbox') throw new Error('ONDC conflict practice is available only in the sandbox.');
  const groups = new Map<string, Milestone[]>();
  for (const e of candidates) {
    const ship = ships.get(e.shipmentId);
    if (e.type !== 'MILESTONE' || e.source !== 'sim' || !ship?.plan.sim || ship.events.some((event) => event.ws === 'live') || !Number.isFinite(e.at)) throw new Error('Only valid simulated milestone candidates for practice shipments can be compared.');
    const key = JSON.stringify([e.shipmentId, e.legSeq, e.code, e.classifier]);
    const group = groups.get(key) ?? [];
    if (!group.some((v) => v.at === e.at && v.locationId === e.locationId)) group.push(e);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.length > 1).map((group) => ({ shipmentId: group[0].shipmentId, legSeq: group[0].legSeq, code: group[0].code, classifier: group[0].classifier, alternatives: group }));
}
