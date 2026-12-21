// Per-projection event-type versions (#675 slice 3): an append of an unrelated type must not move a
// projection's key, an append/removal/replacement of a declared type must, and a shipments map whose
// values are the same objects keeps its identity.
import { ok, done } from './_ok';
import { eventVersions, identityKey, stableMap, typesKey } from '../../src/kernel/projectionmemo';
import type { KernelEvent } from '../../src/kernel/types';

const ev = (id: string, type: string, recordedAt = 1) => ({ id, type, recordedAt, shipmentId: 's1', aggregateId: 's1', occurredAt: recordedAt, source: 'manual', actor: 'me' }) as unknown as KernelEvent;
const base = [ev('a', 'NOTE_ADDED'), ev('b', 'INVOICE_RECEIVED'), ev('c', 'BOARD_PINNED')];
const v0 = eventVersions(base);
const notesKey = typesKey(v0, ['NOTE_ADDED', 'NOTE_EDITED']);
const auditKey = typesKey(v0, ['INVOICE_RECEIVED', 'RATECARD_PUBLISHED']);

const unrelated = eventVersions([...base, ev('d', 'MILESTONE', 2)]);
ok('an unrelated append leaves the key alone', typesKey(unrelated, ['NOTE_ADDED', 'NOTE_EDITED']) === notesKey);
ok('an unrelated append leaves other keys alone', typesKey(unrelated, ['INVOICE_RECEIVED', 'RATECARD_PUBLISHED']) === auditKey);

const related = eventVersions([...base, ev('e', 'NOTE_EDITED', 2)]);
ok('a declared append moves the key', typesKey(related, ['NOTE_ADDED', 'NOTE_EDITED']) !== notesKey);
ok('a declared append does not move other keys', typesKey(related, ['INVOICE_RECEIVED', 'RATECARD_PUBLISHED']) === auditKey);

const removed = eventVersions(base.slice(1));
ok('a removal moves the key', typesKey(removed, ['NOTE_ADDED', 'NOTE_EDITED']) !== notesKey);

const replaced = eventVersions([ev('a2', 'NOTE_ADDED'), base[1], base[2]]);
ok('a same-count replacement moves the key', typesKey(replaced, ['NOTE_ADDED', 'NOTE_EDITED']) !== notesKey);

const boardKey = typesKey(v0, ['BOARD_*']);
ok('a prefix key ignores other families', typesKey(unrelated, ['BOARD_*']) === boardKey);
ok('a prefix key moves on its family', typesKey(eventVersions([...base, ev('f', 'BOARD_SHARED', 2)]), ['BOARD_*']) !== boardKey);
ok('an absent type keys as zero', typesKey(v0, ['GST_SETTINGS_SET']) === typesKey(unrelated, ['GST_SETTINGS_SET']));

const m1 = new Map([['x', { n: 1 }], ['y', { n: 2 }]]);
const same = new Map(m1);
ok('stableMap keeps identity for the same values', stableMap(m1, same) === m1);
const changed = new Map(m1);
changed.set('y', { n: 2 });
ok('stableMap takes the new map when a value is a new object', stableMap(m1, changed) === changed);
ok('stableMap takes the new map when the size changes', stableMap(m1, new Map([['x', m1.get('x')!]])).size === 1);

const obj = {};
ok('identityKey is stable per object', identityKey(obj, 3) === identityKey(obj, 3));
ok('identityKey differs per object', identityKey(obj) !== identityKey({}));
ok('identityKey passes primitives through', identityKey('me', 5, true) !== identityKey('me', 6, true));
done();
