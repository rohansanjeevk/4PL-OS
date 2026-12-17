// Lane heatmaps (#210): each lane's value is the catalogue measure over the shipments that used it, coloured in
// five steps from best to worst whichever way the measure is better; thin lanes are grey.
import { ok, done } from './_ok';
import { laneHeat, HEAT_MEASURES, MIN_LANE_N } from '../../src/kernel/laneheat';
import { MEASURE } from '../../src/kernel/metrics';

let id = 0;
const ship = (legs: [string, string, string][], delayH: number, n: number) =>
  Array.from({ length: n }, () => ({ id: `s${id++}`, s: { plan: { clientId: 'KES', origin: legs[0][0], destination: legs[legs.length - 1][1], legs: legs.map(([from, to, mode], i) => ({ seq: i + 1, from, to, mode })) } }, onTime: delayH <= 0, delayH, costInr: 100, kg: 10, co2Kg: 1, tkm: 10, exceptions: delayH > 0 ? 1 : 0, mode: 'ocean', carrier: 'X', deliveredAt: 0 })) as any[];
const rows = [
  ...ship([['PNQ', 'INNSA', 'road'], ['INNSA', 'NLRTM', 'ocean']], 30, 6),
  ...ship([['PNQ', 'INNSA', 'road'], ['INNSA', 'CNSHA', 'ocean']], -2, 6),
  ...ship([['BLR', 'INMAA', 'road'], ['INMAA', 'SGSIN', 'ocean']], 5, 6),
  ...ship([['GGN', 'DEL', 'road'], ['DEL', 'DXB', 'air']], 10, 6),
  ...ship([['BHW', 'GGN', 'road']], 0, 6),
  ...ship([['CHN', 'BLR', 'road']], 50, 2),
];
const { lanes, scale } = laneHeat(rows, 'delay');
const L = (k: string) => lanes.find((l) => l.key === k)!;
ok('every leg is a lane, keyed as the globe draws it', lanes.length === 9 && !!L('INNSA>NLRTM|ocean'));
ok('a shipment counts on every lane it used', L('PNQ>INNSA|road').sids.length === 12);
ok('a lane’s value is the catalogue’s measure over its shipments', JSON.stringify(L('PNQ>INNSA|road').cell) === JSON.stringify(MEASURE.delay.calc(rows.filter((r) => L('PNQ>INNSA|road').sids.includes(r.id)))));
ok('the worst lane gets the brightest step and the best the dimmest, in even steps', L('INNSA>NLRTM|ocean').step === 4 && L('INNSA>CNSHA|ocean').step === 0 && L('INMAA>SGSIN|ocean').step === 1);
ok('a lane with too few shipments is not coloured', L('CHN>BLR|road').step === null && MIN_LANE_N === 3);
ok('the scale runs from the best to the worst lane with enough shipments', scale!.lo === -2 && scale!.hi === 30 && scale!.worseHigh);
const ot = laneHeat(rows, 'onTime');
ok('where higher is better, the worst step goes to the lowest value', ot.lanes.find((l) => l.key === 'INNSA>NLRTM|ocean')!.step === 4 && ot.lanes.find((l) => l.key === 'INNSA>CNSHA|ocean')!.step === 0 && !ot.scale!.worseHigh);
ok('every measure offered has a direction', HEAT_MEASURES.every((m) => !!MEASURE[m].better));
ok('no rows, no scale', laneHeat([], 'delay').scale === null);
done();
