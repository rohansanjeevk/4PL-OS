// The electric planner queue filter (#1978): needs attention is a leg with no distance, no feasible charging
// plan or no diesel price; the savings queues are strictly above zero, so exactly zero is in neither.
import { ok, done } from './_ok';
import { filterElectricLanes, type ElectricLane } from '../../src/kernel/electric';

const lane = (to: string, km: number | null, feasible: boolean, diesel: object | null, savedInr: number | null, savedKg: number | null) =>
  ({ from: 'AAA', to, km, feasible, diesel, savedInr, savedKg }) as unknown as ElectricLane;
const price = { inrPerL: 90 };
const good = lane('BBB', 300, true, price, 1200, 80);
const costly = lane('CCC', 300, true, price, -500, 40);
const dirty = lane('DDD', 300, true, price, 300, -20);
const zero = lane('EEE', 300, true, price, 0, 0);
const noPrice = lane('FFF', 300, true, null, null, 60);
const stuck = lane('GGG', 900, false, price, null, null);
const noDistance = lane('HHH', null, false, null, null, null);
const rows = [good, costly, dirty, zero, noPrice, stuck, noDistance];
const tos = (q: Parameters<typeof filterElectricLanes>[1]) => filterElectricLanes(rows, q).map((r) => r.to).join(',');

ok('all shows every leg', tos('all') === 'BBB,CCC,DDD,EEE,FFF,GGG,HHH');
ok('needs attention is no distance, not feasible or no diesel price', tos('attention') === 'FFF,GGG,HHH');
ok('feasible needs a distance and a feasible charging plan', tos('feasible') === 'BBB,CCC,DDD,EEE,FFF');
ok('saves money is a saving above zero', tos('savesMoney') === 'BBB,DDD');
ok('saves carbon is a saving above zero', tos('savesCarbon') === 'BBB,CCC,FFF');
ok('a leg saving exactly zero is in neither savings queue', !filterElectricLanes(rows, 'savesMoney').includes(zero) && !filterElectricLanes(rows, 'savesCarbon').includes(zero));
ok('a leg with no diesel price can still save carbon but never money', filterElectricLanes(rows, 'savesCarbon').includes(noPrice) && !filterElectricLanes(rows, 'savesMoney').includes(noPrice));
ok(
  'an empty list stays empty in every queue',
  (['attention', 'feasible', 'savesMoney', 'savesCarbon', 'all'] as const).every((q) => filterElectricLanes([], q).length === 0),
);
done();
