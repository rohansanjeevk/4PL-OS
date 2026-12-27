// One tracking pass over a team's open live ocean shipments (issue #95), run by the scheduled worker.
// Each leg is asked about roughly every two hours: the worker runs every 15 minutes and each run takes the
// shipments in one of eight buckets, so a carrier sees a steady trickle, not a burst. A carrier that fails
// three times in a run is left alone until the next run.
import { PARTY } from '../../src/kernel/ref';
import { hash } from '../../src/kernel/ids';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { CarrierClient } from './carriers';
import { toMilestones, trackingRef } from './dcsa';

export interface TrackResult {
  events: KernelEvent[];
  calls: number;
  unmatched: number;
  skipped: number;
  errors: string[];
}

export interface TrackOptions {
  slots?: number; // buckets; 1 asks about every shipment every run
  slotMs?: number;
  maxCalls?: number; // per team per run
  signal?: AbortSignal;
}

/** The SCAC of the carrier that runs a leg: the party's code if the team set one, else its id. */
export const scacOf = (partyId: string) => (PARTY[partyId]?.code ?? partyId).toUpperCase();

export async function trackShipments(shipments: Iterable<ShipmentState>, clients: Map<string, CarrierClient>, now: number, opts: TrackOptions = {}): Promise<TrackResult> {
  const out: TrackResult = { events: [], calls: 0, unmatched: 0, skipped: 0, errors: [] };
  if (!clients.size) return out;
  const slots = opts.slots ?? 8;
  const slot = Math.floor(now / (opts.slotMs ?? 15 * 60_000)) % slots;
  const failures = new Map<string, number>();
  for (const s of shipments) {
    if (s.actualDelivery || parseInt(hash(s.id), 36) % slots !== slot) continue;
    for (const leg of s.legs) {
      if (leg.mode !== 'ocean' || leg.milestones.every((m) => m.act != null)) continue;
      const scac = scacOf(leg.partyId);
      const client = clients.get(scac);
      if (!client || (failures.get(scac) ?? 0) >= 3) continue;
      const q = trackingRef(s, leg.seq);
      if (!q) continue;
      if (out.calls >= (opts.maxCalls ?? 60) || opts.signal?.aborted) return out;
      out.calls++;
      try {
        const raw = await client.events(q, opts.signal);
        const m = toMilestones(s, leg.seq, scac, client.carrier.name, raw, now, { plannedAsExpected: client.carrier.plannedAsExpected });
        out.events.push(...m.events);
        out.unmatched += m.unmatched;
        out.skipped += m.skipped;
      } catch (e) {
        failures.set(scac, (failures.get(scac) ?? 0) + 1);
        const msg = String((e as Error)?.message ?? e).slice(0, 120);
        if (!out.errors.includes(msg)) out.errors.push(msg);
      }
    }
  }
  return out;
}
