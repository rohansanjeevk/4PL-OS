// The log export for an auditor (kernel/chain.ts logExport, tools/verify-log.mjs, issue #108): every shipment's
// chained history and seals in one file, checked by a script that uses none of the app's code. A changed event is
// caught, and so is one whose links alone were recomputed. The seals ride in the same file, though: someone who
// rewrites the seals too, or removes a shipment, makes a file that passes on its own, and only the digest sent
// separately shows it. Seals guard against changes made in the store after sealing, not after export.
import { ok, done } from './_ok';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makePlan, creationEvent } from '../../src/kernel/sim';
import { chainOf, logExport, makeSeal } from '../../src/kernel/chain';
import type { KernelEvent } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 17, 6);
const H = 3600_000;
const ships = [0, 1, 2].map((i) => {
  const p = makePlan(i, 44, now - 5 * 864e5);
  const events: KernelEvent[] = [creationEvent(p.id, p.plan, now - 5 * 864e5)];
  for (let k = 1; k <= 3; k++) events.push({ id: `evt_m_${p.id}_${k}`, aggregateId: p.id, shipmentId: p.id, type: 'MILESTONE', classifier: 'ACT', code: 'DEPARTED', legSeq: 1, at: now - (10 - k) * H, locationId: p.plan.origin, occurredAt: now - (10 - k) * H, recordedAt: now - (10 - k) * H, source: 'manual', actor: 'u1' } as KernelEvent);
  return { id: p.id, ref: p.plan.ref || p.id, events };
});
// seal the first two shipments; the third stays unsealed
for (const s of ships.slice(0, 2)) {
  const seal = (await makeSeal(s.id, s.events, null, now))!;
  s.events.push({ id: `evt_seal_${s.id}`, aggregateId: s.id, shipmentId: s.id, type: 'CHAIN_SEALED', seal, occurredAt: now, recordedAt: now, source: 'system', actor: 'system' } as KernelEvent);
}
// one more event after the seal, not yet covered
ships[0].events.push({ id: `evt_late_${ships[0].id}`, aggregateId: ships[0].id, shipmentId: ships[0].id, type: 'POD_UPLOADED', legSeq: 1, occurredAt: now + H, recordedAt: now + H, source: 'manual', actor: 'u1' } as KernelEvent);

const exp = await logExport('team-1', ships, now);
const dir = mkdtempSync(join(tmpdir(), 'logexport-'));
const run = (x: unknown) => {
  const f = join(dir, `e${Math.random().toString(36).slice(2)}.json`);
  writeFileSync(f, JSON.stringify(x));
  try {
    return { code: 0, out: execFileSync(process.execPath, ['tools/verify-log.mjs', f], { encoding: 'utf8' }) };
  } catch (e) {
    const err = e as { status: number; stdout: string };
    return { code: err.status, out: err.stdout };
  }
};
const clone = () => JSON.parse(JSON.stringify(exp));
// the export sorts shipments by id: find a sealed one and the unsealed one
const sealedAt = exp.shipments.findIndex((p) => p.seals.length > 0);
const unsealedAt = exp.shipments.findIndex((p) => p.seals.length === 0);

const good = run(exp);
ok('an untouched export passes the standalone check', good.code === 0 && /PASSED/.test(good.out), good.out);
ok('it reports what the seals cover and what came after', /3 shipments, 13 events checked; 8 covered by seals; 2 shipments have events recorded after their latest seal/.test(good.out), good.out);
ok('it prints the digest to compare with the one sent separately', good.out.includes(exp.digest));

const changed = clone();
changed.shipments[sealedAt].events[1].at += 3 * H;
const c = run(changed);
ok('a changed event is caught, naming the shipment and link', c.code === 1 && /BROKEN/.test(c.out) && /link 2/.test(c.out), c.out);

// recomputing the links and the digest but not the seal: the seal still holds the old links
const careful = clone();
careful.shipments[sealedAt].events[1].at += 3 * H;
careful.shipments[sealedAt].links = (await chainOf(careful.shipments[sealedAt].events)).map((l) => l.hash);
const { createHash } = await import('node:crypto');
const { canon } = await import('../../src/kernel/chain');
careful.digest = createHash('sha256').update(canon(careful.shipments)).digest('hex');
const cc = run(careful);
ok('recomputing only the links is caught: the seal no longer matches', cc.code === 1 && /does not match the seal/.test(cc.out), cc.out);

// a tamperer who also rewrites the seal makes a file that passes on its own; only the digest sent separately shows it
const resealed = clone();
const rs = resealed.shipments[sealedAt];
rs.events[1].at += 3 * H;
rs.links = (await chainOf(rs.events)).map((l) => l.hash);
const old = rs.seals[rs.seals.length - 1];
rs.seals[rs.seals.length - 1] = (await makeSeal(old.shipmentId, rs.events, null, old.at))!;
resealed.digest = createHash('sha256').update(canon(resealed.shipments)).digest('hex');
const rr = run(resealed);
ok('rewriting the seal as well passes on its own: the file proves itself only with the digest sent separately', rr.code === 0 && !rr.out.includes(exp.digest), rr.out);

const removed = clone();
removed.shipments.splice(unsealedAt, 1);
removed.digest = createHash('sha256').update(canon(removed.shipments)).digest('hex');
const r = run(removed);
ok('a removed shipment passes on its own but its digest differs from the one sent', r.code === 0 && !r.out.includes(exp.digest), r.out);

// on an unsealed shipment the same careful change cannot be caught: that is what sealing is for
const open = clone();
open.shipments[unsealedAt].events[1].at += 3 * H;
open.shipments[unsealedAt].links = (await chainOf(open.shipments[unsealedAt].events)).map((l) => l.hash);
open.digest = createHash('sha256').update(canon(open.shipments)).digest('hex');
const o = run(open);
ok('an unsealed shipment changed with care passes on its own; only the separately sent digest shows it', o.code === 0 && !o.out.includes(exp.digest));

const lied = clone();
lied.digest = '0'.repeat(64);
ok('a digest that does not match the file fails', run(lied).code === 1);
done();
