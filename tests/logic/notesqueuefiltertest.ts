// The Team notes queue filter (#2008): needs attention is a note mentioning me that I have not seen yet,
// mentions is any note mentioning someone, edited is a note with an earlier version.
import { ok, done } from './_ok';
import { filterNotes, type NoteQueue } from '../../src/kernel/notes';

const notes = [
  { id: 'for-me', by: 'ana', mentions: ['me'], editedAt: undefined, openedBy: new Set<string>() },
  { id: 'seen', by: 'ana', mentions: ['me'], editedAt: 5, openedBy: new Set(['me']) },
  { id: 'other', by: 'me', mentions: ['ana'], editedAt: undefined, openedBy: new Set<string>() },
  { id: 'plain', by: 'ana', mentions: [] as string[], editedAt: 9, openedBy: new Set<string>() },
];
const ids = (q: NoteQueue) => filterNotes(notes, q, 'me').map((n) => n.id).join(',');

ok('all shows every note', ids('all') === 'for-me,seen,other,plain');
ok('needs attention is only the unseen note mentioning me', ids('attention') === 'for-me');
ok('a note I have seen leaves needs attention', !filterNotes(notes, 'attention', 'me').some((n) => n.id === 'seen'));
ok('mentions is every note mentioning someone', ids('mentions') === 'for-me,seen,other');
ok('edited is every note with an earlier version', ids('edited') === 'seen,plain');
ok('needs attention sits inside mentions', filterNotes(notes, 'attention', 'me').every((n) => n.mentions.length > 0));
ok('my own note never needs my attention', filterNotes([{ by: 'me', mentions: ['me'], editedAt: undefined, openedBy: new Set<string>() }], 'attention', 'me').length === 0);
ok('an empty list stays empty in every queue', (['attention', 'mentions', 'edited', 'all'] as const).every((q) => filterNotes([], q, 'me').length === 0));
done();
