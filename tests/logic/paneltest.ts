// The network panel (#1021): the simulated wider book of business behind the radar. Journeys have
// stable identities (day, slot) so every viewer sees the same network, and the panel only ever
// reports what the network had reported by `now` — never a journey from the future.
import { ok, done } from './_ok';
import { buildPanel, resetPanel } from '../../src/kernel/panel';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 12);

// A small window: today and yesterday, three slots a day
const panel = await buildPanel(now, 1, 3);
ok('the panel echoes its window', panel.builtAt === now && panel.days === 1 && panel.perDay === 3);
ok('the panel returns no more journeys than the window allows',
  panel.ships.length > 0 && panel.ships.length <= 2 * 3, `${panel.ships.length} ships`);
ok('every journey carries a network ref and a unique id',
  panel.ships.every((s) => /^NET-\d+-\d+$/.test(s.plan.ref)) &&
  new Set(panel.ships.map((s) => s.id)).size === panel.ships.length,
  panel.ships.map((s) => s.plan.ref).join(', '));
ok('nothing is reported from the future',
  panel.ships.every((s) => s.createdAt <= now && s.lastEventAt <= now &&
    s.events.every((e) => e.recordedAt <= now)));

// Stable identities: a rebuild, and a rebuild after reset, see the same journeys
const again = await buildPanel(now, 1, 3);
ok('rebuilding the panel gives the same journeys in the same order',
  again.ships.map((s) => s.id).join() === panel.ships.map((s) => s.id).join() &&
  again.ships.map((s) => s.plan.ref).join() === panel.ships.map((s) => s.plan.ref).join());
resetPanel();
const resimulated = await buildPanel(now, 1, 3);
ok('after resetPanel the re-simulated journeys keep their identities',
  resimulated.ships.map((s) => s.id).join() === panel.ships.map((s) => s.id).join() &&
  resimulated.ships.map((s) => s.createdAt).join() === panel.ships.map((s) => s.createdAt).join());

// An earlier `now` sees an earlier network: yesterday's journeys, none created after it
const yesterday = await buildPanel(now - D, 0, 3);
ok('an earlier panel holds only journeys already created by then',
  yesterday.ships.length <= 3 && yesterday.ships.every((s) => s.createdAt <= now - D));

// Empty windows stay empty rather than inventing traffic
ok('a window with no slots a day returns no ships', (await buildPanel(now, 5, 0)).ships.length === 0);
ok('a window with no days back still covers today only',
  (await buildPanel(now, 0, 2)).ships.length <= 2);

done();
