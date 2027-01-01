// The lane list queue filter (#1964): team and sample partition the list by source, and for-a-client and
// any-client partition it by scope — a lane naming clients is never in the any-client queue.
import { ok, done } from './_ok';
import { allLanes, applyLanes, filterLanes, isSampleLane, type Lane } from '../../src/kernel/lanes';

applyLanes([], true);
const sample = allLanes()[0];
ok('the first sandbox lane is a sample lane', isSampleLane(sample.id));
const teamAny: Lane = { id: 'TEAM-ANY', label: 'Team any', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 48 }] };
const teamClient: Lane = { id: 'TEAM-CLIENT', label: 'Team client', legs: [{ mode: 'road', from: 'BHW', to: 'PNQ', transitH: 12 }], clients: ['KES'] };
const lanes = [sample, teamAny, teamClient];
const ids = (q: Parameters<typeof filterLanes>[1]) => filterLanes(lanes, q).map((l) => l.id).join(',');
ok('all lanes shows every lane', ids('all') === [sample.id, 'TEAM-ANY', 'TEAM-CLIENT'].join(','));
ok('sample is only the simulator lanes', ids('sample') === sample.id);
ok('added by the team is the rest', ids('team') === 'TEAM-ANY,TEAM-CLIENT');
ok('team and sample partition the list', filterLanes(lanes, 'team').length + filterLanes(lanes, 'sample').length === lanes.length);
ok('for a client is the lanes naming clients', ids('client') === 'TEAM-CLIENT');
ok('any client is the lanes naming none, sample lanes included', ids('any') === [sample.id, 'TEAM-ANY'].join(','));
ok('any client and for a client partition the list', filterLanes(lanes, 'any').length + filterLanes(lanes, 'client').length === lanes.length);
ok('a lane naming clients is never any-client', !filterLanes(lanes, 'any').some((l) => l.clients?.length));
ok('an empty list stays empty in every queue', (['team', 'sample', 'client', 'any', 'all'] as const).every((q) => filterLanes([], q).length === 0));
done();
