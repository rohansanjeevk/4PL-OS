// #510: exceptions one radar warning raised fold into one group row in the list (and count once in the
// badge), while each per-shipment exception stays exactly as it was. Non-radar exceptions and
// single-shipment incidents render as single rows, as before.
import { ok, done } from './_ok';
import { groupExceptions, groupedCount } from '../../src/kernel/excgroups';
import { radarHits, type RadarState } from '../../src/kernel/radar';
import type { ExceptionState } from '../../src/kernel/types';

const H = 3600e3;
let n = 0;
const exc = (over: Partial<ExceptionState> = {}): ExceptionState => ({
  id: `exc:s${++n}:RADAR:0`,
  shipmentId: `s${n}`,
  rule: 'RADAR',
  title: 'Carrier risk: Maersk is running behind its peers',
  detail: '',
  severity: 'medium',
  legSeq: 0,
  openedAt: 100 * H,
  ackDueAt: 104 * H,
  resolveDueAt: 124 * H,
  state: 'open',
  comments: [],
  ...over,
});

// twelve shipments on one carrier incident -> one group of twelve
const twelve = Array.from({ length: 12 }, (_, i) => exc({ incidentId: 'inc:carrier:maersk', ackDueAt: (104 + i) * H }));
const g12 = groupExceptions(twelve);
ok('12 shipments on one warning fold into one row', g12.length === 1 && g12[0].kind === 'group');
ok('the group holds all 12 exceptions', g12[0].kind === 'group' && g12[0].group.members.length === 12 && g12[0].group.shipments === 12);
ok('the badge counts the warning once', groupedCount(twelve) === 1);
ok('the group title is the warning, without the per-shipment prefix', g12[0].kind === 'group' && g12[0].group.title === 'Maersk is running behind its peers');
ok('the nearest SLA clock leads the group', g12[0].kind === 'group' && g12[0].group.nearest.id === twelve[0].id);

// worst severity, unacknowledged count, earliest opening
const mixed = [
  exc({ incidentId: 'inc:port:INNSA', title: 'Heading into trouble: Port congestion at Nhava Sheva', severity: 'medium', openedAt: 102 * H, state: 'acknowledged', ackDueAt: 106 * H, resolveDueAt: 130 * H }),
  exc({ incidentId: 'inc:port:INNSA', title: 'Heading into trouble: Port congestion at Nhava Sheva', severity: 'high', openedAt: 100 * H, ackDueAt: 103 * H }),
  exc({ incidentId: 'inc:port:INNSA', title: 'Heading into trouble: Port congestion at Nhava Sheva', severity: 'low', openedAt: 101 * H, ackDueAt: 120 * H }),
];
const gm = groupExceptions(mixed);
ok('port warning title drops its prefix too', gm[0].kind === 'group' && gm[0].group.title === 'Port congestion at Nhava Sheva');
ok('group severity is the worst member severity', gm[0].kind === 'group' && gm[0].group.severity === 'high');
ok('group counts the unacknowledged members', gm[0].kind === 'group' && gm[0].group.unacked === 2);
ok('group opened when its first exception did', gm[0].kind === 'group' && gm[0].group.openedAt === 100 * H);
ok('nearest clock is the earliest due, acknowledged or not', gm[0].kind === 'group' && gm[0].group.nearest.id === mixed[1].id);

// singles stay single: no incident, and an incident touching one shipment in this list
const plain = exc({ rule: 'ETA_DRIFT', title: 'ETA slipped', incidentId: undefined });
const lone = exc({ incidentId: 'inc:road:IN', title: 'Heading into trouble: Road slowdown across India (3 corridors)' });
const singles = groupExceptions([plain, lone]);
ok('a non-radar exception stays a single row', singles[0].kind === 'single');
ok('a single-shipment incident stays a single row', singles[1].kind === 'single');
ok('singles count one each', groupedCount([plain, lone]) === 2);

// two incidents and a plain exception interleaved: each group sits where its first member was,
// members keep the list order they came in
const a1 = exc({ incidentId: 'inc:carrier:maersk', ackDueAt: 101 * H });
const b1 = exc({ incidentId: 'inc:port:INNSA', title: 'Heading into trouble: Port congestion at Nhava Sheva', ackDueAt: 102 * H });
const mid = exc({ rule: 'ETA_DRIFT', title: 'ETA slipped', incidentId: undefined, ackDueAt: 103 * H });
const a2 = exc({ incidentId: 'inc:carrier:maersk', ackDueAt: 104 * H });
const b2 = exc({ incidentId: 'inc:port:INNSA', title: 'Heading into trouble: Port congestion at Nhava Sheva', ackDueAt: 105 * H });
const rows = groupExceptions([a1, b1, mid, a2, b2]);
ok('interleaved incidents form two groups around the single', rows.map((r) => r.kind).join(',') === 'group,group,single');
ok('members keep list order', rows[0].kind === 'group' && rows[0].group.members.map((m) => m.id).join() === [a1.id, a2.id].join());
ok('grouped count folds both warnings', groupedCount([a1, b1, mid, a2, b2]) === 3);
ok('an empty list groups to nothing', groupExceptions([]).length === 0 && groupedCount([]) === 0);

// radarHits stamps the incident id on each exception it raises, so the list can group them
const radar = {
  incidents: [
    {
      id: 'inc:carrier:maersk',
      kind: 'carrier',
      title: 'Maersk is running behind its peers',
      place: 'Maersk',
      excessH: 30,
      n: 40,
      affected: [
        { sid: 'sA', legSeq: 1, addH: 30, advised: false, willGoLate: true, premium: false },
        { sid: 'sB', legSeq: 0, addH: 30, advised: false, willGoLate: true, premium: true },
        { sid: 'sC', legSeq: 0, addH: 30, advised: true, willGoLate: true, premium: false },
      ],
    },
  ],
} as unknown as RadarState;
const hits = radarHits(radar, new Map(), 100 * H);
ok('radar raises one exception per unadvised shipment going late', hits.length === 2);
ok('each raised exception carries the incident id', hits.every((h) => h.hit.incidentId === 'inc:carrier:maersk'));

done();
