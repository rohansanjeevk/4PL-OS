// A bounded, read-only batch preview of synthetic ONDC status callbacks.
import { sources } from './sources';
import { findOndcStatusConflicts, type OndcStatusConflict } from './ondcstatusconflicts';
import type { OndcStatusLink } from './ondcstatuspractice';
import type { KernelEvent, ShipmentState } from './types';
import type { Workspace } from './work';

export const ONDC_PRACTICE_BATCH_LIMIT = 20;
type Milestone = Extract<KernelEvent, { type: 'MILESTONE' }>;
export interface OndcBatchPreview {
  simulated: true;
  candidates: Milestone[];
  duplicates: number;
  conflicts: OndcStatusConflict[];
  refused: { callback: number; field: string; reason: string }[];
}

/** Preview only: the existing practice reader validates each callback and nothing is posted. */
export async function previewOndcStatusBatch(ws: Workspace, raws: readonly string[], links: readonly OndcStatusLink[], ships: Map<string, ShipmentState>, now: number): Promise<OndcBatchPreview> {
  if (ws !== 'sandbox') throw new Error('ONDC batch practice is available only in the sandbox.');
  if (raws.length > ONDC_PRACTICE_BATCH_LIMIT) throw new RangeError(`Use at most ${ONDC_PRACTICE_BATCH_LIMIT} practice callbacks.`);
  const reader = await sources.practiceOndcStatus.load();
  const unique = new Map<string, { event: Milestone; signature: string }>();
  const collisions = new Set<string>();
  const refused: OndcBatchPreview['refused'] = [];
  let duplicates = 0;
  raws.forEach((raw, i) => {
    const result = reader.readOndcStatusPractice(ws, raw, links, ships, now);
    for (const r of result.refused) refused.push({ callback: i + 1, ...r });
    for (const event of result.events) {
      if (event.type !== 'MILESTONE' || event.source !== 'sim') { refused.push({ callback: i + 1, field: 'candidate', reason: 'Only simulated milestone candidates can be previewed.' }); continue; }
      const signature = JSON.stringify([event.shipmentId, event.legSeq, event.code, event.classifier, event.at, event.locationId]);
      if (collisions.has(event.id)) { refused.push({ callback: i + 1, field: 'candidate', reason: 'Candidate ID is ambiguous.' }); continue; }
      const previous = unique.get(event.id);
      if (!previous) unique.set(event.id, { event, signature });
      else if (previous.signature === signature) duplicates++;
      else { unique.delete(event.id); collisions.add(event.id); refused.push({ callback: i + 1, field: 'candidate', reason: 'Candidate ID is ambiguous.' }); }
    }
  });
  const candidates = [...unique.values()].map((x) => x.event);
  return { simulated: true, candidates, duplicates, conflicts: findOndcStatusConflicts(ws, candidates, ships), refused };
}

/** Made-up local context and callbacks for the browser demonstration. */
export async function sampleOndcStatusBatch(ws: Workspace) {
  if (ws !== 'sandbox') throw new Error('ONDC batch practice is available only in the sandbox.');
  const reader = await sources.practiceOndcStatus.load();
  const sample = reader.ondcStatusPracticeSample(ws).text;
  const ship = { id: 'practice-shipment', plan: { ref: 'SAMPLE-REF', refs: {}, sim: { seed: 1, profile: 'practice' } }, events: [], legs: [{ seq: 1, mode: 'road', partyId: 'DLV', details: {}, milestones: [{ code: 'PICKED_UP', locationId: 'INNSA', act: null }, { code: 'DEPARTED', locationId: 'INNSA', act: null }, { code: 'DELIVERED', locationId: 'INNSA', act: null }] }] } as unknown as ShipmentState;
  const links: OndcStatusLink[] = [{ transactionId: 'sim-transaction', bppId: 'sim-bpp.example', orderId: 'sim-order', fulfillmentId: 'sim-fulfillment', shipmentId: ship.id, partyId: 'DLV', places: [{ gps: '19.07,72.88', locationId: 'INNSA' }] }];
  return previewOndcStatusBatch(ws, [sample, sample, sample.replace('2026-12-16T06:00:00Z', '2026-12-16T06:01:00Z'), sample.replace('sim-order', 'other-order')], links, new Map([[ship.id, ship]]), Date.UTC(2026, 11, 16, 15));
}
