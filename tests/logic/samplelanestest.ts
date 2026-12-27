// Direct boundary checks for the simulator's sample lanes (src/kernel/samplelanes.ts). roadkmtest.ts covers the
// routed/estimated km table and lanetest.ts uses PROFILES as a fixture; these pin the profile invariants neither
// asserts: unique ids, weights and shippers, leg continuity, customs only where goods cross a border, the road
// transit floor, and km/kmBasis at the same-place and estimated-pair edges.
import { ok, done } from './_ok';
import { PROFILES, km, kmBasis } from '../../src/kernel/samplelanes';

ok('there are nine sample lanes with unique, well-formed ids and labels', PROFILES.length === 9 && new Set(PROFILES.map((p) => p.id)).size === 9 && PROFILES.every((p) => /^[A-Z_]+$/.test(p.id) && p.label.length > 3));
ok('weights are positive shares summing to 96', PROFILES.every((p) => p.weight > 0) && PROFILES.reduce((s, p) => s + p.weight, 0) === 96);
ok('every lane names its sample shippers once, from the four sample clients, and stays open to every client', PROFILES.every((p) => p.shippers.length > 0 && new Set(p.shippers).size === p.shippers.length && !('clients' in p)) && [...new Set(PROFILES.flatMap((p) => p.shippers))].sort().join() === 'AUR,KES,NWA,VEL');
ok('legs join up end to end on every lane', PROFILES.every((p) => p.legs.length > 0 && p.legs.every((l, i) => i === 0 || p.legs[i - 1].to === l.from)));
ok('only ocean and air legs clear customs', PROFILES.every((p) => p.legs.every((l) => !l.customs || l.mode === 'ocean' || l.mode === 'air')) && PROFILES.some((p) => p.legs.some((l) => l.customs)));
ok('road legs take at least five hours and no leg runs backwards in time', PROFILES.every((p) => p.legs.every((l) => l.transitH >= 0 && (l.mode !== 'road' || l.transitH >= 5))));
ok('the warehouse stay dwells where it stands', PROFILES.flatMap((p) => p.legs).filter((l) => l.mode === 'warehouse').every((l) => l.from === l.to && (l.dwellH ?? 0) > 0));

ok('the same place is 0 km and its basis is the estimate, not a routed road', km('PNQ', 'PNQ') === 0 && !kmBasis('PNQ', 'PNQ').routed && /× 1\.3/.test(kmBasis('PNQ', 'PNQ').note));
ok('an estimated pair is the same distance both ways and says it is estimated', km('CNSHA', 'NLRTM') > 0 && km('CNSHA', 'NLRTM') === km('NLRTM', 'CNSHA') && !kmBasis('CNSHA', 'NLRTM').routed && !kmBasis('NLRTM', 'CNSHA').routed);
ok('a routed pair reads the same both ways with a routed basis', km('BHW', 'GGN') === km('GGN', 'BHW') && kmBasis('BHW', 'GGN').routed && kmBasis('GGN', 'BHW').routed);

done();
