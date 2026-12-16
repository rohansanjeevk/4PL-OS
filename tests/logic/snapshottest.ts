// Projection snapshots (#100): a snapshot plus newer events gives the same state as a full replay, delivered
// shipments are reused only while their events are unchanged, and a change of configuration starts afresh.
import { ok, done } from './_ok';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { project } from '../../src/kernel/projector';
import { snapshot, projectWith, projectFrom } from '../../src/kernel/snapshot';
import { active } from '../../src/kernel/config';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Math.floor(Date.now() / D) * D;
const W = new World({ ...DEFAULT_WORLD, seed: 3 });
const all: KernelEvent[] = [];
for (let i = 0; i < 300; i++) {
  const { id, plan, createdAt } = makePlan(i, 11, now, 90);
  all.push(creationEvent(id, plan, createdAt), ...script(id, plan, [], W));
}
all.sort((a, b) => a.recordedAt - b.recordedAt);
const same = (a: Map<string, unknown>, b: Map<string, unknown>) => a.size === b.size && [...a].every(([k, v]) => JSON.stringify(v) === JSON.stringify(b.get(k)));

const cut = Math.floor(all.length * 0.8);
const snap = snapshot(all.slice(0, cut), now);
ok('the snapshot keeps only delivered shipments', [...snap.folded.values()].every((x) => !!x.state.actualDelivery) && snap.folded.size > 50, String(snap.folded.size));
ok('snapshot plus newer events equals a full replay', same(projectFrom(snap, all, now), project(all, now)));
ok('a later clock gives the same as a full replay at that clock', same(projectFrom(snap, all, now + 3 * D), project(all, now + 3 * D)));
const full = snapshot(all, now);
const r = projectWith(full, all, now + D);
ok('with nothing new, every delivered shipment is reused', r.reused === full.folded.size);
// a late correction on a delivered shipment: its state must be folded again
const [sid, x] = [...full.folded.entries()][0];
const extra = { ...all.find((e) => e.shipmentId === sid && e.type === 'MILESTONE')!, id: 'late-correction', recordedAt: now + 1 } as KernelEvent;
const withExtra = [...all, extra];
const r2 = projectWith(full, withExtra, now);
ok('a new event on a delivered shipment refolds it', r2.reused === full.folded.size - 1 && same(r2.ships, project(withExtra, now)), `${r2.reused} vs ${full.folded.size}`);
ok('the reused state is the very object from the snapshot', projectWith(full, all, now).ships.get(sid) === x.state);
const cfg2 = { ...active() };
ok('a different configuration reuses nothing', projectWith(full, all, now, cfg2).reused === 0);
done();
