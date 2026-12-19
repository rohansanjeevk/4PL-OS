// Notes with @mentions (#379): a contributor adds a note on a shipment, an exception or a claim mentioning a
// colleague; the colleague sees it in My work until they open it; edits keep the history; and notes never reach
// anything a client sees: the client-safe copy (an allowlist in supabase/migrations), the portal and its export, the
// client feed, client updates and the shipment states that report packs are built from.
import { readdirSync, readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { mentionable, mentionsFor, NOTE_MAX, NOTE_SHIPMENT, NOTE_TYPES, noteAggregate, noteErrors, notesFor, peopleFromLog, projectNotes, type Person } from '../../src/kernel/notes';
import { portalCsv, portalEvents, portalSheet, portalView, PORTAL_EVENT_TYPES } from '../../src/kernel/portal';
import { buildFeed, clientBook } from '../../src/kernel/feed';
import { delayNoticeByRules, projectNotices, trackingView, weekly } from '../../src/kernel/client';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { allows, refused } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5,
  now = Date.UTC(2026, 11, 19, 10);
const A = 'user-asha',
  B = 'user-ben',
  C = 'user-chen';

let seq = 0;
const ev = (actor: string, body: Record<string, unknown>, at = now - D + seq * 1000): KernelEvent => {
  seq++;
  const noteId = String(body.noteId);
  return { id: `e${seq}`, aggregateId: noteAggregate(noteId), shipmentId: NOTE_SHIPMENT, occurredAt: at, recordedAt: at, source: 'manual', actor, ws: 'live', ...body } as unknown as KernelEvent;
};

// ---------- the done-when: A mentions B, B sees it until they open it ----------
const log: KernelEvent[] = [ev(A, { type: 'NOTE_ADDED', noteId: 'n1', target: { kind: 'shipment', id: 'S1' }, text: 'Ben, can you call the carrier about the missed cut-off?', mentions: [B] })];
let notes = projectNotes(log);
ok('a contributor may write a note, an edit and an open; a viewer none of them', NOTE_TYPES.every((t) => allows('contributor', t) && !allows('viewer', t)));
ok('the kernel refuses a viewer’s note', refused('viewer', { kind: 'event', event: { type: 'NOTE_ADDED', actor: A } }) !== null);
ok('the note is on its shipment', notesFor(notes, { kind: 'shipment', id: 'S1' }).length === 1 && notesFor(notes, { kind: 'shipment', id: 'S2' }).length === 0);
ok('the mentioned colleague has it in My work', mentionsFor(notes, B, { unopened: true }).map((n) => n.id).join() === 'n1');
ok('the author and someone not mentioned do not', mentionsFor(notes, A, { unopened: true }).length === 0 && mentionsFor(notes, C, { unopened: true }).length === 0);
log.push(ev(C, { type: 'NOTE_OPENED', noteId: 'n1' }));
notes = projectNotes(log);
ok('someone else opening it does not clear it for the colleague', mentionsFor(notes, B, { unopened: true }).length === 1);
log.push(ev(B, { type: 'NOTE_OPENED', noteId: 'n1' }));
notes = projectNotes(log);
ok('once the colleague opens it, it leaves their My work', mentionsFor(notes, B, { unopened: true }).length === 0);
ok('and it still lists among the notes that mention them', mentionsFor(notes, B).length === 1);

// ---------- notes on exceptions and claims ----------
log.push(ev(A, { type: 'NOTE_ADDED', noteId: 'n2', target: { kind: 'exception', id: 'X1' }, text: 'Customs asked for the packing list.', mentions: [B, C, B, A] }));
log.push(ev(B, { type: 'NOTE_ADDED', noteId: 'n3', target: { kind: 'claim', id: 'CL1' }, text: 'Photos of the damage are in the shared folder.', mentions: [A] }));
notes = projectNotes(log);
ok('a note on an exception and one on a claim', notesFor(notes, { kind: 'exception', id: 'X1' }).length === 1 && notesFor(notes, { kind: 'claim', id: 'CL1' }).length === 1);
ok('mentions are kept once each, never the author', notes.get('n2')!.mentions.join() === `${B},${C}`);
ok('newest first in My work', mentionsFor(notes, B, { unopened: true }).map((n) => n.id).join() === 'n2' && mentionsFor(notes, A, { unopened: true }).map((n) => n.id).join() === 'n3');

// ---------- edits are new events; the history stays; only the author edits ----------
log.push(ev(A, { type: 'NOTE_EDITED', noteId: 'n2', text: 'Customs asked for the packing list and the invoice.', mentions: [C] }));
log.push(ev(B, { type: 'NOTE_EDITED', noteId: 'n2', text: 'Rewritten by someone else', mentions: [] }));
notes = projectNotes(log);
const n2 = notes.get('n2')!;
ok('an edit by the author changes the text', n2.text === 'Customs asked for the packing list and the invoice.' && !!n2.editedAt);
ok('and keeps the earlier version in the history', n2.history.length === 2 && n2.history[0].text === 'Customs asked for the packing list.');
ok('an edit by anyone else is ignored', !n2.history.some((v) => v.text.startsWith('Rewritten')));
ok('an edit that drops a person takes it off their My work', mentionsFor(notes, B, { unopened: true }).length === 0 && mentionsFor(notes, C, { unopened: true }).length === 1);

// ---------- plain text up to 2,000 characters, in the kernel ----------
const long = 'x'.repeat(NOTE_MAX + 1);
ok('a note over 2,000 characters is refused by the command', noteErrors(long, []).some((m) => /2,000/.test(m)));
ok('an empty note is refused', noteErrors('   ', []).length === 1);
ok('a note of exactly 2,000 characters is fine', noteErrors('y'.repeat(NOTE_MAX), []).length === 0);
log.push(ev(A, { type: 'NOTE_ADDED', noteId: 'n4', target: { kind: 'shipment', id: 'S1' }, text: long, mentions: [B] }));
log.push(ev(A, { type: 'NOTE_EDITED', noteId: 'n1', text: long, mentions: [B] }));
log.push(ev(A, { type: 'NOTE_ADDED', noteId: 'n5', target: { kind: 'invoice', id: 'I1' }, text: 'not a target notes go on', mentions: [] }));
notes = projectNotes(log);
ok('a stored note over the limit is ignored by the projection too', !notes.has('n4') && notes.get('n1')!.history.length === 1);
ok('a note on anything but a shipment, exception or claim is ignored', !notes.has('n5'));
const people: Person[] = [
  { id: A, name: 'Asha', role: 'admin' },
  { id: B, name: 'Ben', role: 'contributor' },
  { id: C, name: 'Chen', role: 'viewer' },
];
ok('viewers are not offered for mentions (they cannot open a note)', mentionable(people).map((p) => p.id).join() === `${A},${B}`);
ok('mentioning someone not on the team, or a viewer, is refused', noteErrors('hi', ['stranger'], people).length === 1 && noteErrors('hi', [C], people).length === 1 && noteErrors('hi', [B], people).length === 0);
ok('an edit or open recorded before its note still counts', (() => {
  const early = [ev(B, { type: 'NOTE_OPENED', noteId: 'z' }, now - 5000), ev(A, { type: 'NOTE_ADDED', noteId: 'z', target: { kind: 'shipment', id: 'S9' }, text: 'clock skew', mentions: [B] }, now - 4000)];
  return mentionsFor(projectNotes(early), B, { unopened: true }).length === 0;
})());
ok('without a roster, mentions offer the people in the log, never the simulator, the system or practice names', (() => {
  const ps = peopleFromLog([{ actor: A }, { actor: 'sim' }, { actor: 'system' }, { actor: 'practice:asha' }, { actor: 'sensor:1' }, { actor: B }], A, (id) => id);
  return ps.map((p) => p.id).sort().join() === [A, B].sort().join();
})());
ok('a single local user has nobody to mention', peopleFromLog([{ actor: 'local-user' }], 'local-user', (id) => id).filter((p) => p.id !== 'local-user').length === 0);

// ---------- notes never reach a client ----------
const SECRET = 'INTERNAL-ONLY margin talk 7731';
const shipmentEvents = (i: number, seed: number) => {
  const { id, plan, createdAt } = makePlan(i, seed, now, 60);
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
  return out.map((e) => ({ ...e, ws: 'live' }) as KernelEvent);
};
const base: KernelEvent[] = [];
for (let i = 0; i < 40; i++) base.push(...shipmentEvents(i, 4242));
const first = [...project(base, now).values()][0];
const clientId = first.plan.clientId;
// notes on a real shipment, an exception and a claim of that client, in the live workspace
const noted: KernelEvent[] = [...base];
for (const [i, target] of [
  { kind: 'shipment', id: first.id },
  { kind: 'exception', id: `${first.id}:late` },
  { kind: 'claim', id: 'CLM-1' },
].entries()) {
  noted.push(ev(A, { type: 'NOTE_ADDED', noteId: `s${i}`, target, text: SECRET, mentions: [B] }));
  noted.push(ev(A, { type: 'NOTE_EDITED', noteId: `s${i}`, text: `${SECRET} (edited)`, mentions: [B] }));
  noted.push(ev(B, { type: 'NOTE_OPENED', noteId: `s${i}` }));
}
// the store hands events over by time; notes interleave with the shipments' own
const byTime = (a: KernelEvent, b: KernelEvent) => a.recordedAt - b.recordedAt || a.id.localeCompare(b.id);
base.sort(byTime);
noted.sort(byTime);
const has = (x: unknown) => JSON.stringify(x, (_k, v) => (v instanceof Set ? [...v] : v instanceof Map ? [...v] : v)).includes('INTERNAL-ONLY');
const same = (a: unknown, b: unknown) => JSON.stringify(a, (_k, v) => (v instanceof Set ? [...v] : v instanceof Map ? [...v] : v)) === JSON.stringify(b, (_k, v) => (v instanceof Set ? [...v] : v instanceof Map ? [...v] : v));

ok('the portal’s event types hold no note', !PORTAL_EVENT_TYPES.some((t) => t.startsWith('NOTE')));
ok('the portal drops note events it is handed', portalEvents(noted).every((e) => !e.type.startsWith('NOTE')));
ok('the portal page is the same with or without notes', same(portalView(noted, clientId, now), portalView(base, clientId, now)) && !has(portalView(noted, clientId, now)));
ok('the portal’s export carries no note', portalCsv(noted, clientId, now) === portalCsv(base, clientId, now) && !portalCsv(noted, clientId, now).includes('INTERNAL-ONLY'));
const sheet = portalSheet(noted, clientId, now);
ok('the client sheet (audience client) carries no note', sheet.audience === 'client' && !has(sheet));
const feedOf = (evs: KernelEvent[]) => buildFeed(clientBook(evs, clientId, now), { from: now - 60 * D, to: now, now, scope: { kind: 'client', clientId } });
ok('the client feed is the same with or without notes', same(feedOf(noted).tables, feedOf(base).tables) && !has(feedOf(noted)));
const ships0 = project(base, now);
const ships1 = project(noted, now);
ok('shipment states (behind client updates, tracking and report packs) are the same with notes', same([...ships1.values()], [...ships0.values()]));
ok('and no note is on any shipment’s events', [...ships1.values()].every((s) => s.events.every((e) => !e.type.startsWith('NOTE'))));
ok('client tracking carries no note', !has(trackingView(ships1.values(), clientId)));
ok('a delay notice drafted by the rules carries no note', !has(delayNoticeByRules(first, false)) && !has(delayNoticeByRules(ships1.get(first.id)!, false)));
ok('the weekly client summary carries no note', !has(weekly([...ships1.values()], clientId, now, projectNotices(noted))));
ok('exceptions (and their comments) are the same with notes', same(deriveExceptions(ships1, noted, now), deriveExceptions(ships0, base, now)));
ok('notes are written against their own aggregate, never the shipment', noted.filter((e) => e.type.startsWith('NOTE')).every((e) => e.shipmentId === NOTE_SHIPMENT && e.aggregateId.startsWith('_note:')));

// the server's client-safe copy is an allowlist: the newest definition of client_safe must not name a note
const dir = 'supabase/migrations';
const defs = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
  .filter((s) => /function public\.client_safe\(/.test(s));
const newest = defs[defs.length - 1] ?? '';
const body = newest.slice(newest.search(/function public\.client_safe\(/));
const fn = body.slice(0, body.indexOf('$$;') + 3);
ok('the client-safe copy is defined in a migration', defs.length > 0 && fn.length > 100);
ok('it is an allowlist (anything not named becomes null)', /else null/.test(fn));
ok('and it names no note event', !/NOTE_(ADDED|EDITED|OPENED)/.test(fn) && !/'NOTE/.test(fn));
const copies = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
  .filter((s) => /function public\.copy_client_events\(/.test(s));
const lastCopy = copies[copies.length - 1] ?? '';
const copyFn = lastCopy.slice(lastCopy.search(/function public\.copy_client_events\(/));
ok('nor does the copy into client_events name a note', copies.length > 0 && !/NOTE_(ADDED|EDITED|OPENED)/.test(copyFn.slice(0, copyFn.indexOf('end $$;'))));

done();
