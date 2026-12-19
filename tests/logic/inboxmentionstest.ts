// Mentions in the alerts inbox (#408, after #378 and #379): a note that mentions a person and they have not opened is
// an inbox item next to their plan alerts; the bell counts both; marking it read or opening it is a NOTE_OPENED event,
// never this browser's read set, so the bell and My work agree; and once opened it leaves the bell.
import { ok, done } from './_ok';
import { fromAlerts, fromMentions, inboxItems, markRead, splitRead, unreadCount, MENTION_SUBJECT_MAX } from '../../src/kernel/inbox';
import { mentionsFor, noteAggregate, NOTE_SHIPMENT, projectNotes, type Note } from '../../src/kernel/notes';
import type { MyAlert } from '../../src/kernel/alertsettings';
import type { KernelEvent } from '../../src/kernel/types';

const t0 = Date.UTC(2026, 11, 19, 6);
const ME = 'user-ben',
  ASHA = 'user-asha';
const alert = (id: string, mins: number): MyAlert => ({ id, kind: 'plan', ref: `plan-${id}`, subject: `Ops plan waiting: ${id}`, status: 'held', createdAt: t0 + mins * 60_000, sendAfter: t0 + mins * 60_000, detail: null });
let seq = 0;
const ev = (actor: string, body: Record<string, unknown>, mins: number): KernelEvent =>
  ({ id: `e${++seq}`, aggregateId: noteAggregate(String(body.noteId)), shipmentId: NOTE_SHIPMENT, occurredAt: t0 + mins * 60_000, recordedAt: t0 + mins * 60_000, source: 'manual', actor, ws: 'live', ...body }) as unknown as KernelEvent;

const log: KernelEvent[] = [
  ev(ASHA, { type: 'NOTE_ADDED', noteId: 'n1', target: { kind: 'shipment', id: 'S1' }, text: 'Ben, call the carrier about the cut-off.', mentions: [ME] }, 15),
  ev(ASHA, { type: 'NOTE_ADDED', noteId: 'n2', target: { kind: 'claim', id: 'C1' }, text: 'x'.repeat(400), mentions: [ME] }, 25),
  ev(ASHA, { type: 'NOTE_ADDED', noteId: 'n3', target: { kind: 'shipment', id: 'S2' }, text: 'Not for Ben.', mentions: [] }, 26),
];
const who = (id: string) => (id === ASHA ? 'Asha' : 'Someone');
const on = (n: Note) => `${n.target.kind} ${n.target.id}`;
const bell = (events: KernelEvent[], alerts: MyAlert[] | null, read: Set<string>) => {
  const items = inboxItems(alerts ? fromAlerts(alerts) : null, fromMentions(mentionsFor(projectNotes(events), ME, { unopened: true }), who, on));
  return { items, n: items ? unreadCount(items, read) : 0 };
};

const alerts = [alert('a', 0), alert('b', 20)];
let b = bell(log, alerts, new Set());
ok('the bell counts unread plans and unopened mentions together', b.n === 4, String(b.n));
ok('one list, newest first, across kinds', b.items!.map((x) => x.key).join() === 'mention:n2,plan:b,mention:n1,plan:a');
ok('a mention says who and what it is on', b.items!.find((x) => x.key === 'mention:n1')!.subject === 'Asha mentioned you on shipment S1: Ben, call the carrier about the cut-off.');
ok('a long note is cut in the subject', b.items![0].subject.length <= MENTION_SUBJECT_MAX && b.items![0].subject.endsWith('…'));
ok('a mention opens its note and has no delivery status', b.items![0].ref === 'n2' && b.items![0].kind === 'mention' && b.items![0].status === null);
ok('a note that does not mention me is not in my bell', !b.items!.some((x) => x.ref === 'n3'));

// a plan read in this browser drops by one; mentions are not held in the browser's set
const { browser, notes } = splitRead(['plan:a', 'mention:n1']);
ok('marking read splits plans (browser) from mentions (note ids for NOTE_OPENED)', browser.join() === 'plan:a' && notes.join() === 'n1');
const read = markRead(new Set(), browser, b.items!);
b = bell(log, alerts, read);
ok('after reading a plan, the count drops by one', b.n === 3);
ok('the browser set never holds a mention', ![...read].some((k) => k.startsWith('mention:')));

// opening the mention is an event: it leaves the bell (and My work)
log.push(ev(ME, { type: 'NOTE_OPENED', noteId: 'n1' }, 30));
b = bell(log, alerts, read);
ok('once the note is opened, it leaves the bell', b.n === 2 && !b.items!.some((x) => x.key === 'mention:n1'));
log.push(ev(ASHA, { type: 'NOTE_OPENED', noteId: 'n2' }, 31));
ok('the author opening it does not clear it for me', bell(log, alerts, read).items!.some((x) => x.key === 'mention:n2'));

// while alerts load, mentions still show; with neither, the list is loading
ok('while alerts load, the bell already counts mentions', bell(log, null, new Set()).n === 1);
ok('with no alerts yet and no mention, the list is still loading', inboxItems(null, []) === null);
ok('with alerts and no mention, the list is just the alerts', inboxItems(fromAlerts(alerts), [])!.length === 2);

done();
