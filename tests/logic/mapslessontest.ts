// The Academy lesson on reading the maps (#732): it is in the Road operations track and on the Network tour's map step,
// its practice case gives both a road lane to look at and orders to plan, and what it says is simplified or estimated is
// what the road code and the road files really do.
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { ok, done } from './_ok';
import { findLesson, planLessonStart, txt } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { MAPS_LESSON, mapsCase } from '../../src/kernel/lessons/maps';
import { APP_TOURS } from '../../src/ui/apptours';
import { decodeRoads, roadRoute, ROAD_FACTOR, SNAP_KM } from '../../src/kernel/roads';
import { ROADS_MIN_ZOOM, byClassText } from '../../src/kernel/maplabels';
import { LOC } from '../../src/kernel/ref';
import { project } from '../../src/kernel/projector';
import { networkMap } from '../../src/kernel/netmap';
import { projectOrders } from '../../src/kernel/orders';

const NOW = Date.UTC(2026, 11, 27, 8, 0);
ok('the tracks are sound with it', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('it is in the Road operations track', findLesson(TRACKS, 'rd-maps')?.track.id === 'road');
const net = APP_TOURS.find((t) => t.id === 'app-network')!;
ok('the Network tour offers it on the map step, within 8 steps', net.steps.some((s) => s.lesson === 'rd-maps' && s.target === 'Lanes map') && net.steps.length <= 8);

const s = { learner: 'u1', lessonId: 'rd-maps', attempt: 1, now: NOW };
const c = mapsCase(s);
ok('the same input gives the same case', JSON.stringify(c) === JSON.stringify(mapsCase(s)));
ok('its events are older than the start, simulated and unique', c.events.every((e) => e.recordedAt < NOW && e.source === 'sim' && e.ws === undefined) && new Set(c.events.map((e) => e.id)).size === c.events.length);
ok('it is refused outside the sandbox', !planLessonStart(MAPS_LESSON, 'road', { ...s, canSimulate: false }).ok);
const ships = project(c.events, NOW);
const lanes = networkMap([...ships.values()], null).lanes;
ok('the truck gives the lanes map one road lane from the site the lesson names', lanes.length === 1 && lanes[0].mode === 'road' && LOC[lanes[0].from].name === c.facts.from);
ok('the four orders are open and leave the same site', [...projectOrders(c.events, ships, NOW).orders.values()].filter((o) => o.status === 'Open' && LOC[o.origin].name === c.facts.from).length === 4);

// what it says, against the code
const text = JSON.stringify(MAPS_LESSON.steps.map((x) => [txt(x.do, c.facts), txt(x.hint, c.facts), txt(x.done, c.facts)])) + txt(MAPS_LESSON.wrap, c.facts);
ok('the factor and the distance to a main road are the ones in use', text.includes(`straight line × ${ROAD_FACTOR}`) && text.includes(`more than ${SNAP_KM} km from a main road`));
const files = readdirSync('src/assets').filter((f) => /^roads.*\.wasm$/.test(f));
const nets = files.map((f) => decodeRoads(new Uint8Array(gunzipSync(readFileSync(`src/assets/${f}`)))));
ok('every road file merges junctions on a 0.002 degree grid, about 220 m north to south', text.includes('about 220 m') && nets.length === 11 && nets.every((g) => (g.meta as { snapDeg?: number }).snapDeg === 0.002) && Math.round((0.002 * 111_195) / 10) * 10 === 220);
ok('roads need zooming in, as the hint allows for', ROADS_MIN_ZOOM === 5);
const india = nets[files.indexOf('roads.gz.wasm')];
const r = roadRoute(india, LOC[lanes[0].from], LOC[lanes[0].to]);
ok('the practice trip is routed, with its ends estimated apart', r.routed && (r.byClass.estimated ?? 0) >= 0.5 && /at the ends estimated \(straight line × 1\.3\)/.test(byClassText(r.byClass)), byClassText(r.byClass));
let drawn = 0;
const km = (a: [number, number], b: [number, number]) => { const p = Math.PI / 180, x = (b[1] - a[1]) * p * Math.cos(((a[0] + b[0]) / 2) * p), y = (b[0] - a[0]) * p; return 6371 * Math.hypot(x, y); };
for (let i = 1; i < r.path.length; i++) drawn += km(r.path[i - 1], r.path[i]);
ok('its km are measured along the road: more than the straight links drawn', r.km > drawn * 1.005, `${Math.round(r.km)} km against ${Math.round(drawn)} drawn`);
done();
