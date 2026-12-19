// Routed road km everywhere (#536): the simulator's km(), should-cost and road carbon read the generated table for
// places the road network covers, and the straight line × 1.3 elsewhere, saying which.
import { ok, done } from './_ok';
import { km, kmBasis } from '../../src/kernel/samplelanes';
import { ROAD_KM } from '../../src/kernel/roadkm.gen';
import { legKm as carbonKm } from '../../src/kernel/carbon';
import { legKm as costKm } from '../../src/kernel/shouldcost';
import { LOC } from '../../src/kernel/ref';
import { straightKm } from '../../src/kernel/roads';

const IN = Object.values(LOC).filter((l) => l.country === 'IN').map((l) => l.id);
ok('every pair of places in India is in the table', IN.every((a) => IN.every((b) => a >= b || ROAD_KM[`${a}|${b}`] != null)));
ok('km() reads the table, both ways', km('BHW', 'BLR') === ROAD_KM['BHW|BLR'] && km('BLR', 'BHW') === ROAD_KM['BHW|BLR']);
ok('the same place is 0 km', km('BHW', 'BHW') === 0);
ok('routed is longer than the straight line', IN.every((a) => IN.every((b) => a >= b || ROAD_KM[`${a}|${b}`] >= straightKm(LOC[a], LOC[b]))));
ok('basis says routed', kmBasis('BHW', 'PNQ').routed && /OpenStreetMap/.test(kmBasis('BHW', 'PNQ').note));
const abroad = Object.values(LOC).filter((l) => l.country !== 'IN').map((l) => l.id);
const [x, y] = abroad;
ok('places off the network are estimated and say so', !kmBasis(x, y).routed && /× 1\.3/.test(kmBasis(x, y).note) && km(x, y) > 0);
ok('road carbon uses the routed km', carbonKm('road', 'BHW', 'GGN') === ROAD_KM['BHW|GGN']);
ok('should-cost uses the routed km', costKm({ from: 'GGN', to: 'BHW' }, 1.3) === ROAD_KM['BHW|GGN']);
ok('Bhiwandi to Gurugram is a real road distance (1,200 to 1,500 km)', ROAD_KM['BHW|GGN'] > 1200 && ROAD_KM['BHW|GGN'] < 1500, String(ROAD_KM['BHW|GGN']));
done();
