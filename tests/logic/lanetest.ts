// Lanes the team defines (#370): REF_LANE_SET is projected like the other reference data, the checks refuse a lane
// that cannot be planned on, and the lane book gives the sandbox the simulator's lanes and the live workspace only
// the team's own. Orders, quotes and portal requests read the same book.
import { ok, done } from './_ok';
import { allLanes, applyLanes, isSampleLane, laneById, laneDuration, laneErrors, laneLegTemplates, lanesFor, profileLabel, type Lane } from '../../src/kernel/lanes';
import { PROFILES } from '../../src/kernel/samplelanes';
import { projectReference, inWorkspace } from '../../src/kernel/work';
import { applyReference } from '../../src/kernel/ref';
import { requestErrors, requestRoutes, newRequestId, type QuoteRequest } from '../../src/kernel/portalquote';
import { buildEquipment } from '../../src/kernel/orders';
import { bookLegs } from '../../src/kernel/sim';
import { roleFor } from '../../src/kernel/roles';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 18, 10);
let t = now;
const ev = (lane: Lane, removed = false, live = true) =>
  ({ id: `l${t}`, aggregateId: '_ref', shipmentId: '_ref', occurredAt: t, recordedAt: (t += 1000), source: 'manual', actor: 'admin', type: 'REF_LANE_SET', lane, ...(removed ? { removed } : {}), ...(live ? { ws: 'live' } : {}) }) as unknown as KernelEvent;

// ---------- the checks ----------
ok('every sample lane passes the checks', PROFILES.every((p) => laneErrors(p).length === 0), PROFILES.map((p) => `${p.id}: ${laneErrors(p).join(' ')}`).filter((x) => !x.endsWith(': ')).join(' | '));
const lane: Lane = {
  id: 'NSA-PNQ',
  label: 'Import ocean Shanghai to Pune',
  legs: [
    { mode: 'ocean', from: 'CNSHA', to: 'INNSA', transitH: 380, customs: true },
    { mode: 'road', from: 'INNSA', to: 'PNQ', transitH: 14 },
  ],
};
ok('a sound lane has no errors', laneErrors(lane).length === 0, laneErrors(lane).join(' '));
const bad = (p: Partial<Lane>, word: string) => laneErrors({ ...lane, ...p }).some((x) => x.includes(word));
const legs2 = (a: Partial<Lane['legs'][number]>, b: Partial<Lane['legs'][number]> = {}) => [{ ...lane.legs[0], ...a }, { ...lane.legs[1], ...b }];
ok('every leg end must be a known site', bad({ legs: legs2({ from: 'XXNOPE' }) }, 'known place') && bad({ legs: legs2({}, { to: '' }) }, 'known place'));
ok('the legs must join up', bad({ legs: legs2({}, { from: 'BOM' }) }, 'the leg before ends at'));
ok('transit hours must be above zero', bad({ legs: legs2({ transitH: 0 }) }, 'transit time') && bad({ legs: legs2({ transitH: -5 }) }, 'transit time') && bad({ legs: legs2({ transitH: NaN }) }, 'transit time'));
ok('a moving leg must go somewhere', bad({ legs: [{ mode: 'road', from: 'PNQ', to: 'PNQ', transitH: 3 }] }, 'same place'));
ok('a warehouse stay stays at one site, for a number of hours', bad({ legs: [{ mode: 'warehouse', from: 'BHW', to: 'GGN', transitH: 0, dwellH: 24 }, { mode: 'road', from: 'GGN', to: 'DEL', transitH: 3 }] }, 'same site') && bad({ legs: [{ mode: 'warehouse', from: 'BHW', to: 'BHW', transitH: 0 }, { mode: 'road', from: 'BHW', to: 'GGN', transitH: 20 }] }, 'stay'));
ok('a lane needs a name, an id and a leg', bad({ label: ' ' }, 'name') && bad({ id: 'a b' }, 'id') && bad({ legs: [] }, 'at least one leg'));
ok('a lane may not end where it starts', bad({ legs: [...lane.legs, { mode: 'road', from: 'PNQ', to: 'INNSA', transitH: 6 }, { mode: 'ocean', from: 'INNSA', to: 'CNSHA', transitH: 300 }] }, 'ends where it starts'));
ok('a lane for a client names a known client', bad({ clients: ['NOBODY'] }, 'no client') && laneErrors({ ...lane, clients: ['KES'] }).length === 0);
ok('only an admin defines lanes', roleFor('REF_LANE_SET') === 'admin');

// ---------- the projection ----------
const team2: Lane = { id: 'PNQ-GGN', label: 'Domestic Pune to Gurugram', clients: ['ACME'], legs: [{ mode: 'road', from: 'PNQ', to: 'GGN', transitH: 30 }] };
const events = [
  ev({ ...lane, label: 'first name' }),
  ev(lane),
  ev(team2),
  ev({ ...team2, id: 'GONE' }),
  ev({ ...team2, id: 'GONE' }, true),
  ev({ ...lane, id: 'SANDBOX-ONLY' }, false, false),
];
const live = events.filter((e) => inWorkspace(e, 'live'));
const ref = projectReference(live);
ok('the latest write of a lane wins', ref.lanes.find((l) => l.id === 'NSA-PNQ')?.label === lane.label);
ok('a removed lane is kept, marked removed', ref.lanes.find((l) => l.id === 'GONE')?.removed === true);
ok('a sandbox lane stays out of the live workspace', !ref.lanes.some((l) => l.id === 'SANDBOX-ONLY') && projectReference(events.filter((e) => inWorkspace(e, 'sandbox'))).lanes.map((l) => l.id).join() === 'SANDBOX-ONLY');

// ---------- the book, live ----------
applyReference({ ...ref, clients: [{ id: 'ACME', name: 'Acme Foods', short: 'Acme', sla: 'standard' }] }, false);
applyLanes(ref.lanes, false);
ok('live lists only the team\'s lanes', allLanes().map((l) => l.id).sort().join() === 'NSA-PNQ,PNQ-GGN', allLanes().map((l) => l.id).join());
ok('a sample lane is not offered in live but its name still resolves', lanesFor('CNSHA', 'BHW').length === 0 && profileLabel('IMP_OCEAN_CN') === 'Import ocean CN→IN');
ok('a removed lane leaves lists, and old loads keep its name', !allLanes().some((l) => l.id === 'GONE') && laneById('GONE')?.label === team2.label);
ok('orders find the team lane by its ends', lanesFor('CNSHA', 'PNQ')[0]?.id === 'NSA-PNQ' && !isSampleLane('NSA-PNQ') && isSampleLane('IMP_OCEAN_CN'));
ok('a lane for one client is offered to that client only', lanesFor('PNQ', 'GGN', 'ACME').length === 1 && lanesFor('PNQ', 'GGN', 'KES').length === 0 && lanesFor('PNQ', 'GGN').length === 1);
ok('leg templates and duration come from the team lane', laneLegTemplates('NSA-PNQ').map((l) => `${l.mode}:${l.from}>${l.to}`).join() === 'ocean:CNSHA>INNSA,road:INNSA>PNQ' && laneDuration('NSA-PNQ') > (380 + 14) * 36e5 && laneDuration('NOPE') === 0);
ok('equipment is planned on a team lane', buildEquipment('NSA-PNQ', 9000, 40).mode === 'ocean');
const booked = bookLegs('NSA-PNQ', now, ['MAEU', 'DLV'], 7);
ok('a load on a team lane books its legs in order', booked.legs.length === 2 && booked.legs[1].from === 'INNSA' && booked.legs[1].milestones[booked.legs[1].milestones.length - 1].code === 'DELIVERED');

const req: QuoteRequest = { id: newRequestId(now, () => 0.5), clientId: 'ACME', mode: 'ocean', from: 'CNSHA', to: 'PNQ', readyAt: now + 3 * D, requiredAt: now + 40 * D, description: 'Tinned tomatoes', pieces: 900, weightKg: 18000, volumeCbm: 30, incoterm: 'FOB' };
ok('portal routes are the team lanes open to the client', requestRoutes('ACME').map((r) => `${r.mode}:${r.from}>${r.to}`).sort().join() === 'ocean:CNSHA>PNQ,road:PNQ>GGN' && requestRoutes('KES').length === 1);
ok('a quote request on a team lane is accepted', requestErrors(req, now).length === 0, requestErrors(req, now).join(' '));
ok('a quote request on a sample lane is refused in live', requestErrors({ ...req, from: 'CNSHA', to: 'BHW' }, now).some((x) => x.includes('no lane')));
applyLanes([], false);
ok('a live workspace with no lanes offers no routes', allLanes().length === 0 && requestRoutes().length === 0);

// ---------- the book, sandbox ----------
applyReference({ clients: [], parties: [], locations: [], lanes: [] }, true);
applyLanes([{ ...lane, id: 'SANDBOX-ONLY' }], true);
ok('the sandbox keeps every sample lane, plus its own', PROFILES.every((p) => laneById(p.id) && allLanes().includes(p)) && allLanes().length === PROFILES.length + 1);
ok('sample lanes are open to every client, as before', lanesFor('CNSHA', 'BHW', 'AUR').length === 1 && requestRoutes('AUR').length === requestRoutes().length);
applyLanes([], true);
ok('back to the sample lanes alone', allLanes().length === PROFILES.length);
// the by-ends index (#1472) gives exactly the lanes a scan of the whole book gives, in book order, client or not
{
  const ends = [...new Set(allLanes().flatMap((l) => [l.legs[0].from, l.legs[l.legs.length - 1].to]))];
  let same = true;
  for (const a of ends)
    for (const b of ends)
      for (const c of [undefined, 'AUR', 'NOPE']) {
        const scan = allLanes().filter((l) => l.legs[0].from === a && l.legs[l.legs.length - 1].to === b && (!c || !l.clients?.length || l.clients.includes(c)));
        if (lanesFor(a, b, c).map((l) => l.id).join() !== scan.map((l) => l.id).join()) same = false;
      }
  ok('lanesFor by index matches a full scan for every pair of ends', same);
}
done();
