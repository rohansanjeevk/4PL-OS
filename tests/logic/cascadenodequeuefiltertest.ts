// Risk cascade table queue filter (#2090): needs attention is a node that has run out or whose
// cover is not recorded on the day shown; run out, cover not recorded, drawing on cover and
// lost/recovering/back to normal partition the nodes, by the same statusAt state each row states.
import { ok, done } from './_ok';
import { filterCascadeNodes, statusAt, type Cascade, type CascadeNode } from '../../src/kernel/cascade';

const node = (key: string, hop: 0 | 1 | 2, extra: Partial<CascadeNode> = {}): CascadeNode => ({
  key, scope: hop === 2 ? 'client' : 'site', subject: key, hop, shared: 1, ttsDays: null, coverBasis: null, runsOutDay: null, ...extra,
});
const lost = node('lost', 0);
const nodes = [
  lost,
  node('out', 1, { runsOutDay: 2 }),
  node('unknown', 1, { unrecorded: 1, items: 2 }),
  node('drawing', 1, { runsOutDay: 20 }),
  node('client-out', 2),
  node('client-drawing', 2),
];
const c: Cascade = {
  failed: lost, nodes, shockDays: 2, ttrDays: 10, hidden: 0, shipments: 3, unit: 'shipments',
  edges: [
    { from: 'out', to: 'client-out', shipments: 1 },
    { from: 'drawing', to: 'client-drawing', shipments: 1 },
  ],
};
const ids = (q: Parameters<typeof filterCascadeNodes>[1], t: number) => filterCascadeNodes(c, q, t).map((n) => n.key).join();

ok('all keeps every node in order', ids('all', 3) === 'lost,out,unknown,drawing,client-out,client-drawing');
ok('needs attention is run out or cover not recorded', ids('attention', 3) === 'out,unknown,client-out');
ok('run out follows the node a client depends on', ids('out', 3) === 'out,client-out');
ok('cover not recorded is unknown only', ids('unknown', 3) === 'unknown');
ok('drawing on cover includes its client', ids('drawing', 3) === 'drawing,client-drawing');
ok('the lost node recovering is in the other queue', ids('other', 3) === 'lost');
ok('the four queues partition the nodes',
  (['out', 'unknown', 'drawing', 'other'] as const).reduce((n, q) => n + filterCascadeNodes(c, q, 3).length, 0) === nodes.length);
ok('every node is in exactly one of the four queues',
  nodes.every((n) => (['out', 'unknown', 'drawing', 'other'] as const)
    .filter((q) => filterCascadeNodes(c, q, 3).includes(n)).length === 1));
ok('before it runs out a node is drawing, not attention', ids('attention', 0) === 'unknown' && ids('drawing', 0).includes('out'));
ok('exactly on its run-out day a node has run out', ids('out', 2).includes('out'));
ok('once flow is back every node is in the other queue', ids('other', 10) === ids('all', 10) && ids('attention', 10) === '');
ok('filter and row state never disagree',
  nodes.every((n) => filterCascadeNodes(c, 'attention', 3).includes(n) === (statusAt(c, n, 3) === 'out' || statusAt(c, n, 3) === 'unknown')));
ok('an empty cascade stays empty in every queue',
  (['attention', 'out', 'unknown', 'drawing', 'other', 'all'] as const)
    .every((q) => filterCascadeNodes({ ...c, nodes: [] }, q, 3).length === 0));
done();
