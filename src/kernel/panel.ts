// The network panel: the wider book of business moving through the same ports, simulated at scale
// under the live world model. It is what gives the radar enough traffic to see a disruption forming.
// Journeys have stable identities (day, slot), so every viewer sees the same network. In memory only.
import type { KernelEvent, ShipmentState } from './types';
import { creationEvent, makePlan, script } from './sim';
import { project } from './projector';
import { D } from './ids';
import { LIVE_WORLD } from './world';

export interface Panel {
  ships: ShipmentState[];
  builtAt: number;
  days: number;
  perDay: number;
  ms: number;
}
const PANEL_SEED = 880_001;
const scripts = new Map<string, { id: string; evs: KernelEvent[] }>();

/** the world changed (someone triggered an event): every journey's future must be re-simulated */
export const resetPanel = () => scripts.clear();

function journey(day: number, slot: number) {
  const key = `${day}:${slot}`;
  let j = scripts.get(key);
  if (!j) {
    const frac = ((Math.imul(day ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(slot + 1, 0xc2b2ae35)) >>> 0) / 4294967296;
    const { id, plan, createdAt } = makePlan(day * 64 + slot, PANEL_SEED, 0, 0, (day + frac) * D);
    plan.ref = `NET-${day % 1000}-${slot}`;
    const evs = [creationEvent(`N${id}`, plan, createdAt), ...script(`N${id}`, plan, [], LIVE_WORLD)].sort((a, b) => a.recordedAt - b.recordedAt);
    j = { id: `N${id}`, evs };
    scripts.set(key, j);
    if (scripts.size > 12000) scripts.delete(scripts.keys().next().value as string);
  }
  return j;
}

/** Everything the network has reported up to `now`, for journeys that started in the last `days`. */
export async function buildPanel(now: number, days = 120, perDay = 30): Promise<Panel> {
  const t0 = performance.now();
  const ships: ShipmentState[] = [];
  const today = Math.floor(now / D);
  let i = 0;
  for (let d = today - days; d <= today; d++)
    for (let sl = 0; sl < perDay; sl++) {
      if (++i % 300 === 0) await new Promise((r) => setTimeout(r, 0));
      const j = journey(d, sl);
      const known = j.evs.filter((e) => e.recordedAt <= now);
      if (!known.length || known[0].type !== 'SHIPMENT_CREATED') continue;
      const st = project(known, now).get(j.id);
      if (st) ships.push(st);
    }
  return { ships, builtAt: now, days, perDay, ms: Math.round(performance.now() - t0) };
}
