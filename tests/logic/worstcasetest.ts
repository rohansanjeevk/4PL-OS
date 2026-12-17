// Worst-case search (#248): candidates come only from what the shipments in flight use, and a found set is a
// stress-test scenario with its effects written out.
import { ok, done } from './_ok';
import { atoms, defOf, DAYS, SIZE, BEAM } from '../../src/kernel/worstcase';

const D = 864e5;
const leg = (from: string, to: string, mode: string, partyId: string, status = 'active', customs = false) => ({ from, to, mode, partyId, status, milestones: customs ? [{ code: 'CUSTOMS_CLEARED' }] : [{ code: 'DEPARTED' }] });
const ships = [
  { id: 'a', legs: [leg('PNQ', 'INNSA', 'road', 'VRL', 'done'), leg('INNSA', 'NLRTM', 'ocean', 'MAEU', 'active', true)] },
  { id: 'b', legs: [leg('BLR', 'MAA', 'road', 'TCI'), leg('MAA', 'DXB', 'air', 'EK')] },
  { id: 'c', actualDelivery: 1, legs: [leg('GGN', 'CNSHA', 'ocean', 'ONE')] },
] as any[];
const at = atoms(ships);
const ids = at.map((a) => a.id);
ok('ports, customs, airports and carriers in flight are candidates', ['port:INNSA', 'port:NLRTM', 'customs:NLRTM', 'aircap:MAA', 'aircap:DXB', 'carrier:MAEU', 'carrier:TCI', 'carrier:EK'].every((x) => ids.includes(x)), ids.join());
ok('a finished leg or a delivered shipment adds nothing', !ids.includes('carrier:VRL') && !ids.includes('carrier:ONE') && !ids.includes('port:CNSHA'));
ok('no candidate twice', new Set(ids).size === ids.length);
const def = defOf([at.find((a) => a.id === 'port:INNSA')!, at.find((a) => a.id === 'carrier:TCI')!]);
const eff = def.effects({ start: 100 });
ok('a found set is a stress scenario with every effect written out', eff.length === 2 && eff[0].kind === 'port' && (eff[0] as any).loc === 'INNSA' && eff[1].kind === 'carrier' && eff[0].start === 100 && eff[0].end === 100 + DAYS * D);
ok('it names what it assumes and each disruption', def.assumes.length === 2 && def.params({ start: 0 }).length === 2 && /2 disruptions together/.test(def.shape));
ok('the search is bounded', SIZE === 3 && BEAM >= 1);
done();
