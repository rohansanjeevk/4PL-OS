// Damage on driver photos (#187, part 1): nothing is raised until a person decides; confirmed damage raises a DAMAGE
// exception on the shipment and the latest decision counts; the photos and decisions are a damage claim's evidence,
// not a delay claim's; only a photo the driver sent on the shipment can be judged.
import { ok, done } from './_ok';
import { creationEvent, makePlan } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { deriveExceptions, ruleName } from '../../src/kernel/rules';
import { damageError, damageHits, photoEvidence, projectDamage } from '../../src/kernel/damage';
import { evidenceFor } from '../../src/kernel/claims';
import { PLAYBOOKS } from '../../src/kernel/playbooks';
import type { KernelEvent } from '../../src/kernel/types';

const H = 36e5;
const now = Date.UTC(2026, 11, 20, 9);
const p = makePlan(3, 1870, now - 5 * 24 * H, 40);
const sid = 'PDMG1';
const legSeq = p.plan.legs[p.plan.legs.length - 1].seq;
const base = (t: number, by = 'u-ops') => ({ aggregateId: sid, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual', actor: by, ws: 'live' });
const capture = { ...base(now - 3 * H, 'driver:link-ab12cd34'), id: 'pod-cap-1', source: 'driver', type: 'POD_CAPTURED', legSeq, captureId: 'cap-0001', signedBy: 'R. Patil', capturedAt: now - 3 * H, receivedAt: now - 3 * H, photo: { path: `team/${sid}/${legSeq}/cap-0001-photo.jpg`, sha256: 'a'.repeat(64) }, signature: { path: `team/${sid}/${legSeq}/cap-0001-signature.png`, sha256: 'b'.repeat(64) }, milestone: 'recorded' } as KernelEvent;
const decide = (t: number, damaged: boolean, note?: string) => ({ ...base(t), id: `dmg-${t}`, type: 'DAMAGE_DECIDED', captureId: 'cap-0001', legSeq, damaged, ...(note ? { note } : {}) }) as KernelEvent;
const created = creationEvent(sid, { ...p.plan, ref: '4PL-2612-0187' }, p.createdAt);

const at = (events: KernelEvent[]) => {
  const ships = project(events, now);
  return { ships, hits: damageHits(ships, projectDamage(events)), exc: deriveExceptions(ships, events, now, Infinity, damageHits(ships, projectDamage(events))) };
};

const before = at([created, capture]);
ok('a photo nobody has judged raises nothing', before.hits.length === 0 && !before.exc.some((x) => x.rule === 'DAMAGE'));
const s0 = before.ships.get(sid)!;
ok('evidence says the photo is not yet looked at', photoEvidence(s0, legSeq).some((e) => /not yet looked at/.test(e.what)));

const yes = at([created, capture, decide(now - 2 * H, true, 'Two cartons crushed at one corner.')]);
const x = yes.exc.find((e) => e.rule === 'DAMAGE');
ok('confirmed damage raises a high DAMAGE exception on the leg', !!x && x.shipmentId === sid && x.severity === 'high' && x.legSeq === legSeq && x.state === 'open', JSON.stringify(x));
ok('the exception carries the note', /crushed/.test(x?.detail ?? ''));
ok('the rule has a name and a playbook', ruleName('DAMAGE') !== 'DAMAGE' && (PLAYBOOKS.DAMAGE?.length ?? 0) > 0);
const s1 = yes.ships.get(sid)!;
const dmgEv = evidenceFor(s1, legSeq, 'damage');
ok('a damage claim lists the photo and the decision', dmgEv.some((e) => /Driver photo, signed by R\. Patil: damage confirmed: Two cartons crushed/.test(e.what)));
ok('a delay claim does not', !evidenceFor(s1, legSeq, 'delay').some((e) => /Driver photo/.test(e.what)));

const changed = at([created, capture, decide(now - 2 * H, true, 'Crushed?'), decide(now - H, false)]);
ok('a later "no damage" takes the exception away', changed.hits.length === 0 && !changed.exc.some((e) => e.rule === 'DAMAGE' && e.state === 'open'));
ok('and the evidence says no damage seen', photoEvidence(changed.ships.get(sid)!, legSeq).some((e) => /no damage seen/.test(e.what)));
const outOfOrder = projectDamage([decide(now - H, true), decide(now - 2 * H, false)]);
ok('the latest decision counts whatever order the events arrive in', outOfOrder.get('cap-0001')?.damaged === true);

ok('only a photo the driver sent can be judged', damageError(s1, 'cap-9999', undefined) !== null && damageError(s1, 'cap-0001', undefined) === null);
ok('a long note is refused', damageError(s1, 'cap-0001', 'x'.repeat(301)) !== null);
ok('a decision makes no shipment of its own', project([created, capture, decide(now - H, true)], now).size === 1);
done();
