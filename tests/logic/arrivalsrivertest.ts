// The arrivals river (#1074): which day a shipment is due, its course, what a choice of days shows, and the geometry.
import { done, ok } from './_ok';
import { chosen, inStretch, PAST, RIVER_DAYS, riskReasons, riverData, riverDays, stretch, tally } from '../../src/kernel/arrivalsriver';
import { isLate } from '../../src/kernel/sla';
import type { Calibration } from '../../src/kernel/conformal';
import { dayAt, layoutRiver, nearest, xOf } from '../../src/ui/viz/riverLayout';

const H = 3600_000;
const D = 24 * H;
const now = new Date(2026, 5, 10, 15, 0).getTime();
const today = new Date(2026, 5, 10).getTime();
const ship = (id: string, due: number, driftH = 0, mode = 'ocean', delivered?: number) =>
  ({ id, plan: { ref: id.toUpperCase(), clientId: 'c', origin: 'o', destination: 'd' }, legs: [], modes: [mode], plannedEta: due, predictedEta: due + driftH * H, driftH, actualDelivery: delivered }) as any;

const days = riverDays(now);
ok('fifteen midnights: fourteen days and the end of the last', days.length === RIVER_DAYS + 1 && days[0] === today && days.every((t) => new Date(t).getHours() === 0));

const ships = [
  ship('past', today - 2 * D, 60),
  ship('earlier', today + 2 * H, 1, 'road'), // due earlier today, not delivered: still today
  ship('ontime', today + 3 * D + H),
  ship('late', today + 3 * D + 2 * H, 48),
  ship('risk', today + 5 * D, 2),
  ship('beyond', today + 12 * D, 100),
  ship('later', today + 14 * D),
  ship('done', today + D, 0, 'ocean', now - H),
  ship('noeta', NaN),
];
const reasons = riskReasons(
  [
    { state: 'cleared', shipmentId: 'ontime', title: 'Old' },
    { state: 'open', shipmentId: 'risk', title: 'Customs hold' },
    { state: 'open', shipmentId: 'late', title: 'Delay' },
  ],
  [{ title: 'Port slow', affected: [{ sid: 'risk', alreadyLate: false }, { sid: 'late', alreadyLate: true }] }],
);
ok('a cleared exception is no risk, and an open one is named before the radar warning', !reasons.has('ontime') && reasons.get('risk') === 'Customs hold');
const data = riverData(ships, now, reasons, null);
const by = new Map(data.items.map((i) => [i.id, i]));
ok('delivered shipments and those with no date are left out', !by.has('done') && !by.has('noeta') && data.items.length === 7);
ok('days by the due date', by.get('past')!.day === PAST && by.get('earlier')!.day === 0 && by.get('ontime')!.day === 3 && by.get('beyond')!.day === 12 && by.get('later')!.day === RIVER_DAYS);
ok('late is the shared definition', data.items.every((i) => (i.course === 'late') === isLate(ships.find((s) => s.id === i.id))));
ok('late wins over at risk; only at risk carries a reason', by.get('late')!.course === 'late' && by.get('late')!.reason === undefined && by.get('risk')!.course === 'risk' && by.get('risk')!.reason === 'Customs hold');
ok('no range is made up without a calibration', data.items.every((i) => i.lo === undefined && i.hi === undefined));
const cal: Calibration = { coverage: 0.8, bands: new Map([['ocean|*', { loH: -5, hiH: 30, n: 40, from: 'mode' as const }]]) };
const ranged = riverData(ships, now, reasons, cal).items;
ok('a range comes from the calibration, for the modes that have one', ranged.find((i) => i.id === 'late')!.hi === ships[3].predictedEta + 30 * H && ranged.find((i) => i.id === 'earlier')!.hi === undefined);

ok('no choice is past due and the two weeks, not later', chosen(data.items, null, null).length === 6 && !inStretch(RIVER_DAYS, null));
ok('a stretch reads either way and includes both ends', chosen(data.items, stretch(5, 3), null).map((i) => i.id).join() === 'ontime,late,risk');
ok('a status narrows it', chosen(data.items, stretch(3, 5), 'late').map((i) => i.id).join() === 'late');
const t = tally(chosen(data.items, null, null));
ok('the tally adds up', t.total === t.ok + t.late + t.risk && t.total === 6);

const o = { days, x0: 100, x1: 1500, stream: 200 };
ok('a column per day', xOf(days[3], o) === 400 && xOf(days[0] - D, o) === 100 && xOf(days[14] + D, o) === 1500 && dayAt(450, o) === 3 && dayAt(20, o) === PAST && dayAt(9999, o) === 13);
const l = layoutRiver(ranged, o);
const marks = l.bands.flatMap((b) => b.marks);
const mk = (id: string) => marks.find((m) => m.item.id === id)!;
ok('a mark for every shipment shown, none for later ones', marks.length === 6 && l.bands[0].later.length === 1);
ok('on time and at risk stand on the due date, late on the expected arrival', mk('ontime').x === xOf(by.get('ontime')!.due, o) && mk('risk').x === mk('risk').dueX && mk('late').x === xOf(by.get('late')!.expected, o));
ok('an arrival after the last day runs off the edge and says so', mk('beyond').beyond && mk('beyond').x === o.x1 && !mk('late').beyond);
ok('late and at risk leave the stream', ['late', 'risk', 'past', 'beyond'].every((id) => mk(id).y > mk('ontime').y));
ok('a stream counts those still to come; past due ones are open beside it', l.bands[0].mode === 'ocean' && l.bands[0].stream === 5 && l.bands[0].open === 6);
ok('the nearest mark within reach, among those shown', nearest(l.bands, mk('late').x + 3, mk('late').y, 13, () => true)?.item.id === 'late' && nearest(l.bands, mk('late').x, mk('late').y, 13, (i) => i.course === 'ok')?.item.id !== 'late' && nearest(l.bands, 1400, -200, 13, () => true) === null);

const named = layoutRiver(ranged, { ...o, label: 130 }).bands.flatMap((b) => b.marks);
ok('a late shipment is named where there is room after it, and only a late one', named.find((m) => m.item.id === 'late')!.labelX! > mk('late').bar![1] && named.find((m) => m.item.id === 'beyond')!.labelX === undefined && named.every((m) => m.labelX === undefined || m.item.course === 'late'));

// a crowd: rows never overlap, what has no row is counted, and the picture stays bounded
const crowd = riverData(Array.from({ length: 900 }, (_, i) => ship('s' + i, today + ((i * 37) % 336) * H, i % 4 ? 0 : 30 + (i % 50))), now, new Map(), null).items;
const c = layoutRiver(crowd, o);
const late = c.bands[0].marks.filter((m) => m.item.course === 'late');
ok('every late shipment is drawn or counted as left out', late.length + c.bands[0].hidden === crowd.filter((i) => i.course === 'late').length && c.bands[0].hidden > 0);
ok('no two share a stretch of a row', late.every((a) => late.every((b) => a === b || a.y !== b.y || a.x < b.dueX || b.x < a.dueX)));
ok('too many to tell apart are one shape, and the height holds', !c.strands && c.height < 420, String(c.height));
ok('nothing to show is an empty picture', layoutRiver([], o).bands.length === 0);
done();
