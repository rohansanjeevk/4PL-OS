// The check that decides whether the learned arrival model may replace the built-in one: trained on the older
// deliveries, scored once on the final set (learneta.ts says why). Kept apart from learneta.ts because the kernel loads that with the first screen and only a screen needs this (#1392).
import type { ShipmentState } from './types';
import { chooseFinal, partition } from './evolve';
import { LEADS_H, MIN_MODE_N, MIN_TRAIN, mayReplace, predict, train, type Check, type Item, type LeadResult } from './learneta';
import { ETA_MISS, change, predictionRows } from './metrics';

/** Train on everything before the final set, then look at the final set once. Null when there is too little. */
export function runCheck(items: Item[], ships: Map<string, ShipmentState>, lastUntil = -Infinity): { check: Check | null; why?: string } {
  // one final set per shipment's delivery time, so both leads of a shipment fall on the same side
  const byShip = [...new Map(items.map((i) => [i.sid, { deliveredAt: i.deliveredAt }])).values()];
  const fs = chooseFinal(byShip, 'eta', lastUntil);
  if (!fs) return { check: null, why: lastUntil > -Infinity ? 'Too few deliveries since the last check: the final set must be newer than any set already looked at.' : 'Too few deliveries to set any aside for a final test.' };
  const { pool, final } = partition(items, fs);
  const model = train(pool);
  if (!model) return { check: null, why: `Too few deliveries to train on: needs ${MIN_TRAIN} replayed predictions, in modes with ${MIN_MODE_N} or more delivered shipments.` };
  const leads: LeadResult[] = LEADS_H.map((leadH) => {
    const at = final.filter((i) => i.leadH === leadH);
    const pairs = at.map((i) => ({ i, p: predict(model, i.f, leadH) })).filter((x): x is { i: Item; p: number } => x.p != null);
    const s = (id: string) => ships.get(id)!;
    const ok = pairs.filter((x) => ships.has(x.i.sid));
    const learned = predictionRows(ok.map((x) => ({ s: s(x.i.sid), missH: Math.abs(x.p - x.i.targetH) })));
    const builtin = predictionRows(ok.map((x) => ({ s: s(x.i.sid), missH: Math.abs(x.i.builtinErrH) })));
    return { leadH, scored: at.length, covered: pairs.length, builtin: ETA_MISS.calc(builtin), learned: ETA_MISS.calc(learned), change: change(ETA_MISS, learned, builtin) };
  });
  return { check: { key: `learned-eta|${fs.after}|${fs.until}`, after: fs.after, until: fs.until, model, leads, better: mayReplace(leads) } };
}
