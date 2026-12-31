// The AI-per-client queue filter (#1980): AI off and AI on partition the list by the same own-switch and
// team-wide facts each row states; a client off only by the team-wide switch is not in the own-switch queue.
import { ok, done } from './_ok';
import { filterAiClients, projectAiSettings, type AiClientQueue } from '../../src/kernel/aipolicy';
import type { KernelEvent } from '../../src/kernel/types';

const ev = (clientId: string, ai: boolean, at: number) =>
  ({ id: `e${at}`, aggregateId: '_ai:x', shipmentId: '_ai', occurredAt: at, recordedAt: at, source: 'manual', actor: 'u-admin', type: 'CLIENT_AI_SET', clientId, ai }) as unknown as KernelEvent;
const rows = [{ id: 'VEL' }, { id: 'KES' }, { id: 'MAR' }];
const ids = (settings: ReturnType<typeof projectAiSettings>, q: AiClientQueue) => filterAiClients(rows, settings, q).map((c) => c.id).join(',');

const own = projectAiSettings([ev('VEL', false, 1)]);
ok('all clients shows every row', ids(own, 'all') === 'VEL,KES,MAR');
ok('AI off is the client whose own switch is off', ids(own, 'off') === 'VEL');
ok('own switch off matches AI off when the team-wide switch is on', ids(own, 'own') === 'VEL');
ok('AI on is everyone else', ids(own, 'on') === 'KES,MAR');
ok('AI off and AI on partition the list', filterAiClients(rows, own, 'off').length + filterAiClients(rows, own, 'on').length === rows.length);

const teamWide = projectAiSettings([ev('VEL', false, 1), ev('*', false, 2)]);
ok('team-wide off puts every client in AI off', ids(teamWide, 'off') === 'VEL,KES,MAR');
ok('a client off only team-wide is not in the own-switch queue', ids(teamWide, 'own') === 'VEL');
ok('nobody is AI on while the team-wide switch is off', ids(teamWide, 'on') === '');
ok('AI off and AI on still partition the list team-wide', filterAiClients(rows, teamWide, 'off').length + filterAiClients(rows, teamWide, 'on').length === rows.length);

const none = projectAiSettings([]);
ok('with no settings everyone is AI on', ids(none, 'on') === 'VEL,KES,MAR' && ids(none, 'off') === '' && ids(none, 'own') === '');
ok('an empty list stays empty in every queue', (['off', 'own', 'on', 'all'] as const).every((q) => filterAiClients([], teamWide, q).length === 0));
done();
