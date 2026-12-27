// The scheduled purge of personal data (#392): a driver's phone, a delivery photo, signature, name and location, and
// sensor readings are removed once older than the team's periods, the rest is left, files are deleted first, the
// history still verifies (in the app and with tools/verify-log.mjs), a seal made before purging was possible is
// renewed first, and the record says what kinds and how many, never the data.
import { ok, done } from './_ok';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chainOf, commitment, isPurged, linkText, logExport, makeSeal, purgedFields, verify, type Seal } from '../../src/kernel/chain';
import { DEFAULT_DAYS, fieldsDue, projectRetention } from '../../src/kernel/privacy';
import { podCaptures } from '../../src/kernel/podlink';
import { purgePass, type PurgeStore } from '../../server/privacy/purge';
import { runAll, type WorkerStore } from '../../server/worker/run';
import { ADMIN_ONLY } from '../../src/kernel/roles';
import type { RawDoc } from '../../src/kernel/store';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 20, 6);
const base = (id: string, sid: string, type: string, at: number, extra: object) => ({ id, aggregateId: sid, shipmentId: sid, type, occurredAt: at, recordedAt: at, source: 'link', actor: 'carrier:P1', ws: 'live', ...extra }) as unknown as KernelEvent;
const old = now - 400 * D;
const recent = now - 10 * D;
const pod = (id: string, sid: string, at: number) => base(id, sid, 'POD_CAPTURED', at, { nonce: `n-${id}`, legSeq: 1, captureId: `c-${id}`, signedBy: 'Asha Rao', capturedAt: at, receivedAt: at, photo: { path: `team/${sid}/1/c-${id}-photo.jpg`, sha256: 'a'.repeat(64) }, signature: { path: `team/${sid}/1/c-${id}-signature.png`, sha256: 'b'.repeat(64) }, geo: { lat: 19.07, lon: 72.87, accuracyM: 12 }, milestone: 'recorded' });
const tender = (id: string, sid: string, at: number) => base(id, sid, 'TENDER_RESPONSE', at, { nonce: `n-${id}`, tenderId: 't1', loadId: sid, response: 'accepted', via: 'link', vehicle: 'MH12AB1234', driverPhone: '+91 98200 12345' });
const sensors = (id: string, sid: string, at: number) => base(id, sid, 'SENSOR_READINGS', at, { deviceId: 'd1', provider: 'generic', readings: { t: [at], tempC: [4.2] } });
const ms = (id: string, sid: string, at: number) => base(id, sid, 'MILESTONE', at, { classifier: 'ACT', code: 'DELIVERED', legSeq: 1, at, locationId: 'INBOM' });

// ---- the chain
const t0 = tender('e-t0', 'S1', old);
ok('an event with no personal field has the same link text in both versions', (await linkText(ms('m', 'S1', old), 1)) === (await linkText(ms('m', 'S1', old), 2)));
ok('a personal field is covered by a commitment salted with the nonce', (await linkText(t0, 2)).includes('"driverPhone":{"$purged":"') && !(await linkText(t0, 2)).includes('98200'));
ok('the same phone in another event gives another commitment', (await commitment(t0, '+91 98200 12345')) !== (await commitment({ ...t0, nonce: 'other' } as KernelEvent, '+91 98200 12345')));

// ---- retention
const r = projectRetention([]);
ok('the defaults apply with no setting', r.days.driverPhone === DEFAULT_DAYS.driverPhone && r.days.photo === DEFAULT_DAYS.photo);
const set = projectRetention([{ type: 'RETENTION_SET', recordedAt: 1, actor: 'admin', days: { driverPhone: 30, photo: 0, location: 99999 } } as never]);
ok('a period is held to 1 to 3,650 days', set.days.driverPhone === 30 && set.days.photo === 1 && set.days.location === 3650 && set.days.signature === DEFAULT_DAYS.signature);
ok('both new event types are admin-only', ADMIN_ONLY.has('RETENTION_SET') && ADMIN_ONLY.has('PERSONAL_DATA_PURGED'));
ok('a recent phone is not due, an old one is', fieldsDue(tender('x', 'S', recent), r, now).length === 0 && fieldsDue(tender('x', 'S', old), r, now)[0]?.field === 'driverPhone');

// ---- a team's store: S1 sealed before version 2 with old personal data, S2 unsealed and recent, S3 broken
const v1Seal = async (sid: string, evs: KernelEvent[], at: number): Promise<KernelEvent> => {
  const links = await chainOf(evs, 'genesis', 1);
  const seal: Seal = { shipmentId: sid, at, count: links.length, head: links[links.length - 1].hash, links: links.map((l) => l.hash.slice(0, 16)), ids: links.map((l) => l.id), prevSeal: null };
  return { id: `seal-${sid}`, aggregateId: `chain:${sid}`, shipmentId: sid, type: 'CHAIN_SEALED', seal, occurredAt: at, recordedAt: at, source: 'system', actor: 'u', ws: 'live' } as KernelEvent;
};
const s1 = [t0, pod('e-p1', 'S1', old + 1000), sensors('e-s1', 'S1', old + 2000), ms('e-m1', 'S1', old + 3000)];
const s1seal = await v1Seal('S1', s1, old + 5 * D);
const s2 = [tender('e-t2', 'S2', recent), pod('e-p2', 'S2', recent + 1000)];
const s3 = [tender('e-t3', 'S3', old), ms('e-m3', 'S3', old + 1)];
const s3seal = await v1Seal('S3', s3, old + 5 * D);
const s3tampered = { ...s3[1], locationId: 'INMAA' } as KernelEvent; // changed after its seal
const docs: { events: RawDoc[]; archive: RawDoc[] } = {
  events: [
    { id: 'live_e-t0', data: { kind: 'event', event: t0 } },
    { id: 'b1', data: { kind: 'batch', events: [s1[1], s1[2], s1[3], s1seal] } },
    ...s2.map((e) => ({ id: `live_${e.id}`, data: { kind: 'event', event: e } })),
    { id: 'b3', data: { kind: 'batch', events: [s3[0], s3tampered, s3seal] } },
  ],
  archive: [{ id: 'arch-S1', data: { kind: 'batch', events: [t0, ...s1.slice(1), s1seal] } }],
};
const all = () => [...new Map([...docs.events, ...docs.archive].flatMap((d) => ((d.data as { event?: KernelEvent; events?: KernelEvent[] }).event ? [(d.data as { event: KernelEvent }).event] : ((d.data as { events?: KernelEvent[] }).events ?? []))).map((e) => [e.id, e])).values()];
ok('before: S1 verifies against its version 1 seal, S3 is broken', (await verify('S1', all().filter((e) => e.shipmentId === 'S1'))).status === 'intact' && (await verify('S3', all().filter((e) => e.shipmentId === 'S3'))).status === 'broken');

const inserted: KernelEvent[] = [];
const removed: string[] = [];
let failFiles = false;
const store: PurgeStore = {
  insertEvents: async (_t, e) => {
    inserted.push(...e);
    docs.events.push(...e.map((x) => ({ id: `live_${x.id}`, data: { kind: 'event', event: x } as Record<string, unknown> })));
  },
  updateDocs: async (_t, coll, ds) => {
    for (const d of ds) docs[coll].find((x) => x.id === d.id)!.data = d.data;
  },
  removeFiles: async (paths) => {
    if (failFiles) throw new Error('storage 503');
    removed.push(...paths);
  },
};
const res = await purgePass(store, 'team', docs, now);
const after = all();
const get = (id: string) => after.find((e) => e.id === id) as unknown as Record<string, unknown>;
ok('the old phone, name, signature, photo, location and readings are purged', isPurged(get('e-t0').driverPhone) && ['signedBy', 'signature', 'photo', 'geo'].every((f) => isPurged(get('e-p1')[f])) && isPurged(get('e-s1').readings), JSON.stringify(res.counts));
ok('the rest of each event is left as it was', get('e-t0').vehicle === 'MH12AB1234' && get('e-p1').captureId === 'c-e-p1' && get('e-m1').code === 'DELIVERED');
ok('recent personal data is left', get('e-t2').driverPhone === '+91 98200 12345' && get('e-p2').signedBy === 'Asha Rao');
ok('the copy in the archive is purged too', isPurged(((docs.archive[0].data as { events: Record<string, unknown>[] }).events.find((e) => e.id === 'e-t0') as Record<string, unknown>).driverPhone));
ok('the old photo and signature files are deleted, the recent ones are not', removed.length === 2 && removed.every((p) => p.includes('c-e-p1')), removed.join());
ok('nothing personal is left anywhere in the store', !JSON.stringify([docs.events.filter((d) => !d.id.includes('S2') && !d.id.includes('e-t2') && !d.id.includes('e-p2')), docs.archive]).match(/98200|Asha Rao|19\.07|c-e-p1-photo/));
ok('each event is counted once, though it sat in two documents', res.events === 4 && res.counts.driverPhone === 2 && res.counts.photo === 1 && res.counts.signature === 2 && res.counts.location === 1 && res.counts.sensorReadings === 1, JSON.stringify(res));
const s1after = after.filter((e) => e.shipmentId === 'S1');
const v = await verify('S1', s1after);
ok('S1 was sealed again at version 2 first, and still verifies after the purge', res.resealed === 1 && v.status === 'intact' && v.covered === 4, `${v.status} ${v.firstBreak?.what ?? ''}`);
ok('the broken S3 is purged but not sealed over', res.broken === 1 && isPurged(get('e-t3').driverPhone) && !inserted.some((e) => e.type === 'CHAIN_SEALED' && e.shipmentId === 'S3'));
const rec = inserted.find((e) => e.type === 'PERSONAL_DATA_PURGED') as unknown as Record<string, unknown>;
ok('the record says kinds and how many, and holds none of the data', !!rec && rec.ws === 'live' && rec.events === 4 && rec.files === 2 && !JSON.stringify(rec).match(/98200|Asha|c-e-p1|19\.07/));
ok('a purged capture reads as removed on screen', (() => {
  const c = podCaptures({ events: s1after } as unknown as ShipmentState)[0];
  return /removed after its retention period/.test(c.signedBy) && c.photo.path === '' && c.geo === undefined;
})());

// the auditor's file, checked with no code from the app
const exp = await logExport('Live workspace', [{ id: 'S1', ref: 'R1', events: s1after }], now);
ok('the export says which events were purged', exp.shipments[0].purged.length === 3 && exp.shipments[0].chain === 2 && purgedFields(s1after.find((e) => e.id === 'e-p1')!).length === 4);
const dir = mkdtempSync(join(tmpdir(), 'purge-'));
writeFileSync(join(dir, 'export.json'), JSON.stringify(exp));
let out = '';
try {
  out = execFileSync(process.execPath, ['tools/verify-log.mjs', join(dir, 'export.json')], { encoding: 'utf8' });
} catch (e) {
  out = String((e as { stdout?: string }).stdout ?? e);
}
ok('tools/verify-log.mjs passes the export taken after the purge', /PASSED/.test(out) && /3 events had personal data purged/.test(out), out);
const forged = JSON.parse(JSON.stringify(exp));
forged.shipments[0].events.find((e: { id: string }) => e.id === 'e-t0').vehicle = 'MH01ZZ9999';
forged.digest = undefined;
let out2 = '';
writeFileSync(join(dir, 'f.json'), JSON.stringify(forged));
try {
  out2 = execFileSync(process.execPath, ['tools/verify-log.mjs', join(dir, 'f.json')], { encoding: 'utf8' });
} catch (e) {
  out2 = String((e as { stdout?: string }).stdout ?? '');
}
ok('a purged event changed afterwards is still caught by the verifier', /BROKEN/.test(out2), out2);

// ---- again: nothing new to do
const before = inserted.length;
const again = await purgePass(store, 'team', docs, now + 15 * 60e3);
ok('a second run finds nothing and writes nothing', again.events === 0 && inserted.length === before);

// a file that cannot be deleted keeps its field, so the next run tries again
const s4 = [pod('e-p4', 'S4', old)];
const docs4 = { events: [{ id: 'live_e-p4', data: { kind: 'event', event: s4[0] } as Record<string, unknown> }], archive: [] };
failFiles = true;
let threw = false;
try {
  await purgePass({ ...store, updateDocs: async (_t, _c, ds) => void ds.forEach((d) => (docs4.events.find((x) => x.id === d.id)!.data = d.data)) }, 'team', docs4, now);
} catch {
  threw = true;
}
ok('when storage fails, nothing in the event is changed and the run says so', threw && !isPurged(((docs4.events[0].data as { event: Record<string, unknown> }).event).photo));
failFiles = false;

// a practice-data setting never shortens the live periods
const short = { ...base('rs', '_retention', 'RETENTION_SET', now - D, { days: { driverPhone: 1 } }), ws: undefined } as unknown as KernelEvent;
const docs5 = { events: [{ id: 'rs', data: { kind: 'event', event: short } as Record<string, unknown> }, { id: 'live_e-t5', data: { kind: 'event', event: tender('e-t5', 'S5', now - 20 * D) } as Record<string, unknown> }], archive: [] };
ok('a period set in the sandbox does not apply to live data', (await purgePass(store, 'team', docs5, now)).events === 0);

// ---- through the worker
const wdocs = [{ id: 'live_e-t9', data: { kind: 'event', event: tender('e-t9', 'S9', old) } }];
const written: KernelEvent[] = [];
const wstore: WorkerStore = { teams: async () => ['t1'], docs: async (_t, c) => (c === 'events' ? wdocs : []), insertEvents: async (_t, e) => void written.push(...e), recordRun: async () => {} };
const [row] = await runAll(wstore, () => null, { now, maxPlans: 0, purge: { updateDocs: async (_t, _c, ds) => void ds.forEach((d) => (wdocs.find((x) => x.id === d.id)!.data = d.data as never)), removeFiles: async () => {} } });
ok('the worker purges and says so in its run row', row.status === 'ok' && /Purged personal data from 1 events/.test(row.detail ?? '') && isPurged((wdocs[0].data.event as unknown as Record<string, unknown>).driverPhone), row.detail);
const [row2] = await runAll(wstore, () => null, { now, maxPlans: 0 });
ok('without a purge store the worker purges nothing', row2.status === 'ok' && !/Purged/.test(row2.detail ?? ''));
void makeSeal;
done();
