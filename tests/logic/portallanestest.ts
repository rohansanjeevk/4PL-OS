// Portal quotes on the team's own lanes (#380): the client portal page folds in what `portal_reference` gives a
// client user, offers only those lanes, and refuses any other route the same way the database function does.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { applyPortalReference, newRequestId, readPortalReference, requestErrors, requestRoutes, type QuoteRequest } from '../../src/kernel/portalquote';
import { allLanes } from '../../src/kernel/lanes';
import { CLIENT, LOC } from '../../src/kernel/ref';

const D = 864e5;
const now = Date.UTC(2026, 11, 19, 10);

// before anything is folded in, the page holds the module's default book (the sample lanes)
ok('the module starts with the sample lanes', allLanes().length > 0);

const reply = {
  lanes: [
    { id: 'PLANT-RTM', legs: [{ mode: 'road', from: 'ACME-PLANT', to: 'INNSA' }, { mode: 'ocean', from: 'INNSA', to: 'NLRTM' }] },
    { id: 'BAD', legs: [{ mode: 'teleport', from: 'A', to: 'B' }] },
    { id: 'EMPTY', legs: [] },
    { legs: [{ mode: 'road', from: 'PNQ', to: 'GGN' }] },
  ],
  places: [{ id: 'ACME-PLANT', name: 'Acme plant, Chakan', kind: 'plant', country: 'IN', lat: 18.76, lon: 73.86, tz: 'Asia/Kolkata' }, { id: 'X' }],
  client: { id: 'ACME', name: 'Acme Foods' },
};
const ref = readPortalReference(reply);
ok('only well-formed lanes are kept', ref.lanes.map((l) => l.id).join() === 'PLANT-RTM');
ok('only named places are kept', ref.places.map((p) => p.id).join() === 'ACME-PLANT');
ok('nothing comes of an empty or broken reply', readPortalReference(null).lanes.length === 0 && readPortalReference({ lanes: 'x' }).lanes.length === 0);

applyPortalReference(ref);
ok('the portal offers only the team lanes it was given', allLanes().length === 1 && requestRoutes('ACME').map((r) => `${r.mode}:${r.from}>${r.to}`).join() === 'ocean:ACME-PLANT>NLRTM');
ok("the team's own place is known by name", LOC['ACME-PLANT']?.name === 'Acme plant, Chakan');
ok("the client's own name is shown", CLIENT.ACME?.name === 'Acme Foods');
ok('a lane is labelled from its places, never a label from the database', allLanes()[0].label === `Acme plant, Chakan to ${LOC.NLRTM.name}`);

const req: QuoteRequest = { id: newRequestId(now, () => 0.5), clientId: 'ACME', mode: 'ocean', from: 'ACME-PLANT', to: 'NLRTM', readyAt: now + 3 * D, requiredAt: now + 35 * D, description: 'Canned tomatoes', pieces: 20, weightKg: 18000, volumeCbm: 30, incoterm: 'FOB' };
ok('a request on a lane open to the client passes', requestErrors(req, now).length === 0, requestErrors(req, now).join(' '));
const refused = (p: Partial<QuoteRequest>) => requestErrors({ ...req, ...p }, now).some((x) => x.includes('no lane'));
ok('a sample route is refused', refused({ from: 'CNSHA', to: 'BHW' }));
ok('the same route by another main mode is refused', refused({ mode: 'road' }));

applyPortalReference({ lanes: [], places: [] });
ok('with no lanes open to the client there are no routes', requestRoutes('ACME').length === 0 && refused({ from: 'INNSA' }) && !LOC['ACME-PLANT']);

// the database function says the same thing for the same cases (supabase/migrations/…_portal_lanes.sql)
const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261219000000_portal_lanes.sql'), 'utf8');
const msg = requestErrors({ ...req, from: 'CNSHA', to: 'BHW' }, now).find((x) => x.includes('no lane'))!;
ok('the refusal reads the same in the database', sql.includes(`raise exception '${msg}'`), msg);
ok('the main mode is worked out the same way (sea, then air, then road)', /when legs @> '\[\{"mode": "ocean"\}\]' then 'ocean' when legs @> '\[\{"mode": "air"\}\]' then 'air' else 'road'/.test(sql));
ok('a lane with no clients named is open to every client', sql.includes("jsonb_typeof(lane -> 'clients') is distinct from 'array' or jsonb_array_length(lane -> 'clients') = 0 or (lane -> 'clients') ? client"));
ok('the client gets no lane label, transit times or list of clients', sql.includes("public.pick(l, array['mode', 'from', 'to'])") && !/'label', r\.data/.test(sql));
ok('the request bounds still agree', sql.includes("'^qr_[a-z0-9]{6,40}$'") && sql.includes('>= 20') && sql.includes("('EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP')"));

done();
