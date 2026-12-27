// The client portal (#12): a client user's page is worked out from the client-safe copy of the live log. It
// shows only that client's shipments, drops anything else it is handed (practice data, other event types,
// another client's updates), carries no money, and its figures are the app's own measures with their ranges.
import { ok, done } from './_ok';
import { portalCsv, portalEvents, portalView, withRange, PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import { buildRows, MEASURE } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';
import { CLIENT } from '../../src/kernel/ref';

const D = 864e5,
  now = Date.UTC(2026, 11, 15, 10);

const shipmentEvents = (i: number, seed: number, live: boolean, historyDays = 90) => {
  const { id, plan, createdAt } = makePlan(i, seed, now, historyDays);
  const out: KernelEvent[] = [creationEvent(id, plan, createdAt)];
  let st = project(out, now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    out.push(...due);
    st = project(out, now).get(id)!;
  }
  return out.map((e) => (live ? ({ ...e, ws: 'live' } as KernelEvent) : e));
};

const live: KernelEvent[] = [];
for (let i = 0; i < 120; i++) live.push(...shipmentEvents(i, 777, true));
const counts = new Map<string, number>();
for (const s of project(live, now).values()) counts.set(s.plan.clientId, (counts.get(s.plan.clientId) ?? 0) + 1);
const clientId = [...counts].sort((a, b) => b[1] - a[1])[0][0];
// and a few just booked for this client, still on their way
for (let i = 120; i < 126; i++) {
  const { id, plan } = makePlan(i, 777, now, 1);
  live.push({ ...creationEvent(id, { ...plan, clientId }, now - 6 * 3600_000), ws: 'live' } as KernelEvent);
}
const all = project(live, now);
const other = [...counts.keys()].find((c) => c !== clientId)!;
const mine = [...all.values()].filter((s) => s.plan.clientId === clientId);
const podOf = (s: (typeof mine)[number]) => s.legs.some((l) => l.milestones.some((m) => m.code === 'DELIVERED' && m.pod));
// a delivered shipment whose proof of delivery comes as an upload, if there is one without it
const done3 = mine.filter((s) => s.actualDelivery && s.actualDelivery < now - 3 * D);
const delivered = done3.find((s) => !podOf(s)) ?? done3[0];
const lastLeg = delivered.legs[delivered.legs.length - 1];

const base = (id: string, shipmentId: string, at: number) => ({ id, aggregateId: shipmentId, shipmentId, occurredAt: at, recordedAt: at, source: 'manual', actor: 'ops@team.test', ws: 'live' });
const notice = (id: string, client: string, shipmentId: string, at: number, kind: 'delay' | 'weekly', subject: string) =>
  ({ ...base(id, shipmentId, at), type: 'CLIENT_NOTICE_APPROVED', clientId: client, kind, subject, body: `${subject}.\nSecond line.`, by: 'rules' }) as unknown as KernelEvent;
const extras: KernelEvent[] = [
  { ...base('pod-1', delivered.id, delivered.actualDelivery! + 3600_000), type: 'POD_UPLOADED', legSeq: lastLeg.seq } as unknown as KernelEvent,
  notice('n-1', clientId, delivered.id, now - 3 * D, 'delay', 'Your shipment is running late'),
  notice('n-2', clientId, '_client', now - 2 * D, 'weekly', 'Your week'),
  notice('n-3', other, '_client', now - D, 'weekly', 'Another client’s week'),
];

// what the trigger copies for this client: its creations and steps, the upload and its own updates
const mineIds = new Set(mine.map((s) => s.id));
const copy = [...live.filter((e) => mineIds.has(e.shipmentId) && (e.type === 'SHIPMENT_CREATED' || e.type === 'MILESTONE' || e.type === 'POD_UPLOADED')), ...extras];
// and things that must never show even if they were handed over: practice data, another client, other types
const practice = shipmentEvents(500, 4141, false).map((e) => ({ ...e, id: `sbx-${e.id}`, shipmentId: `SBX-${e.shipmentId}`, aggregateId: `SBX-${e.aggregateId}`, ...(e.type === 'SHIPMENT_CREATED' ? { plan: { ...e.plan, clientId } } : {}) }) as KernelEvent);
const otherClient = live.filter((e) => !mineIds.has(e.shipmentId));
const tender = { ...base('t-1', delivered.id, now - D), type: 'TENDER_SENT', legSeq: 1, partyId: 'X', rate: 123456 } as unknown as KernelEvent;
const handed = [...copy, ...practice, ...otherClient, tender];

const v = portalView(handed, clientId, now, 90);

// ---------- only this client, only live ----------
ok('the page names the client', v.clientName === (CLIENT[clientId]?.name ?? clientId));
ok('every shipment of the client is listed', v.rows.length === mine.length && v.rows.every((r) => mineIds.has(r.id)));
ok('no practice shipment, even one marked as this client', !v.rows.some((r) => r.id.startsWith('SBX-')));
ok('no other client’s shipment', !v.rows.some((r) => !mineIds.has(r.id)));
ok('only the copied event types pass', portalEvents(handed).every((e) => (PORTAL_EVENT_TYPES as readonly string[]).includes(e.type) && e.ws === 'live'));
ok('a tender event handed over is dropped', !portalEvents(handed).some((e) => e.type === ('TENDER_SENT' as string)));
ok('open count is the shipments not delivered', v.open === mine.filter((s) => !s.actualDelivery).length && v.open > 0);

// ---------- the figures are the app's ----------
const appRows = buildRows({ from: now - 90 * D, to: now + 1, client: clientId }, project(copy.filter((e) => e.type !== 'CLIENT_NOTICE_APPROVED'), now).values(), [], () => ({ shipmentId: '', legSeq: 0, partyId: '', source: 'none', allIn: false, expected: [], evidenceMissing: [], delivered: false }), new Map(), new Map());
const same = (a: { value: number | null; lo?: number; hi?: number; n: number }, b: { value: number | null; lo?: number; hi?: number; n: number }) => a.value === b.value && a.n === b.n && a.lo === b.lo && a.hi === b.hi;
ok('delivered count is the measure', same(v.delivered, MEASURE.shipments.calc(appRows)) && (v.delivered.value ?? 0) > 5);
ok('on-time rate is the measure, with its range', same(v.onTime, MEASURE.onTime.calc(appRows)) && v.onTime.lo != null && v.onTime.hi != null);
ok('median against plan is the measure, with its range', same(v.delay, MEASURE.delay.calc(appRows)));
ok('emissions are the measure, which is marked as an estimate', same(v.co2, MEASURE.co2.calc(appRows)) && MEASURE.co2.estimate === true);
ok('the same as the whole log would give for this client', MEASURE.onTime.calc(buildRows({ from: now - 90 * D, to: now + 1, client: clientId }, all.values(), [], () => ({ shipmentId: '', legSeq: 0, partyId: '', source: 'none', allIn: false, expected: [], evidenceMissing: [], delivered: false }), new Map(), new Map())).value === v.onTime.value);
ok('a rate is shown with its range', /^\d+(\.\d)?% \(likely \d+(\.\d)?% to \d+(\.\d)?%\)$/.test(withRange('onTime', v.onTime)), withRange('onTime', v.onTime));
ok('no deliveries reads as none yet', withRange('onTime', { value: null, n: 0 }) === 'none yet');
const empty = portalView([], clientId, now);
ok('an empty copy gives an empty page, not an error', empty.rows.length === 0 && empty.onTime.value === null && empty.updates.length === 0 && empty.latestAt === 0);

// ---------- updates and proof of delivery ----------
ok('only this client’s updates, newest first', v.updates.map((u) => u.id).join() === 'n-2,n-1');
ok('an update about a shipment carries its reference', v.updates.find((u) => u.id === 'n-1')?.shipmentRef === delivered.plan.ref && v.updates.find((u) => u.id === 'n-2')?.shipmentRef === undefined);
ok('the body is kept as written', v.updates.find((u) => u.id === 'n-1')?.body.includes('\n') === true);
ok('a proof of delivery is shown, uploaded or recorded with the delivery', v.pod.has(delivered.id) && [...v.pod].every((id) => mineIds.has(id)) && v.pod.size === mine.filter(podOf).length + (podOf(delivered) ? 0 : 1));
ok('newest event time is known', v.latestAt === Math.max(...copy.map((e) => e.recordedAt)));

// ---------- no money anywhere ----------
const money = /cost|revenue|margin|rate_?inr|price|invoice|tender/i;
const text = JSON.stringify({ ...v, pod: [...v.pod] });
ok('the page holds no money field', !money.test(Object.keys(v).join()) && !/"(cost|revenue|margin|price)[A-Za-z_]*"\s*:/i.test(text));
ok('and nothing from the tender event', !text.includes('123456'));
const csv = portalCsv(handed, clientId, now);
const header = csv.split('\r\n')[0];
ok('the CSV has the client feed’s shipment columns, no money and no exceptions', header.startsWith('shipment_id,ref,client_id') && !money.test(header) && !/exceptions/.test(header), header);
ok('the CSV lists only this client', csv.split('\r\n').slice(1).filter(Boolean).every((l) => l.split(',')[2] === clientId));
ok('the CSV has no practice shipment', !csv.includes('SBX-'));

// ---------- a shipment taken out of an import leaves the client's page (#1213) ----------
const withdrawn = mine.find((s) => !s.actualDelivery) ?? mine[0];
const withdrawnEvent = { ...base('wd-1', withdrawn.id, now - 3600_000), type: 'SHIPMENT_WITHDRAWN', reason: 'wrong spreadsheet, do not show' } as unknown as KernelEvent;
const afterWithdrawn = [...handed, withdrawnEvent];
ok('a withdrawn event passes the portal filter', portalEvents(afterWithdrawn).some((e) => e.type === ('SHIPMENT_WITHDRAWN' as string)));
const v2 = portalView(afterWithdrawn, clientId, now, 90);
ok('the withdrawn shipment is no longer listed', !v2.rows.some((r) => r.id === withdrawn.id) && v2.rows.length === v.rows.length - 1);
ok('the reason it was taken out is never shown', !JSON.stringify({ ...v2, pod: [...v2.pod] }).includes('wrong spreadsheet'));
ok('and it leaves the CSV (the analytics feed table) too', !portalCsv(afterWithdrawn, clientId, now).split('\r\n').slice(1).some((l) => l.split(',')[0] === withdrawn.id));

done();
