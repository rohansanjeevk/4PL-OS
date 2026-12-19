// Weather warnings on road and port lanes (#418): the checks refuse a warning that cannot be used, the projection
// keeps the latest and drops a withdrawn one, a warning is matched to the lane book by the road legs and ports it
// touches, the shipments due through it are those on a touched stretch inside its window, a warning on a region with
// no lanes does nothing, a sheet of warnings imports, and the twin runs a warning as a scenario on its own dates with
// its assumption stated.
import { ok, done } from './_ok';
import { coveredPlaces, crossesArea, dueThrough, headline, readKind, readLevel, lanesHit, legTouch, practiceWarning, projectWeather, warningErrors, warningId, weatherDef, weatherView, WEATHER_PORT_H, WEATHER_ROAD_SHARE, type WeatherWarning } from '../../src/kernel/weather';
import { readWarnings, sampleWeatherRows } from '../../src/kernel/weathersheet';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { PROFILES } from '../../src/kernel/samplelanes';
import { roleFor } from '../../src/kernel/roles';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { fitSteps } from '../../src/kernel/twin';
import { runStress } from '../../src/kernel/stress';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { Lane } from '../../src/kernel/lanes';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 36e5,
  D = 864e5;
const now = Date.UTC(2026, 11, 16, 4, 30); // Wednesday 16 Dec, 10:00 in India

const base = { region: 'Pune district', places: ['PNQ'], kind: 'rain' as const, level: 'orange' as const, from: now + D, to: now + 4 * D, source: 'IMD Mumbai', issuedAt: now };
const pune: WeatherWarning = { id: warningId(base), ...base };

// ---------- the checks ----------
ok('a sound warning has no errors', warningErrors(pune).length === 0, warningErrors(pune).join(' '));
const bad = (p: Partial<WeatherWarning>, word: string) => warningErrors({ ...pune, ...p }).some((x) => x.toLowerCase().includes(word));
ok('it must cover a known place or an area', bad({ places: [] }, 'choose the places') && bad({ places: ['NOWHERE'] }, 'no place nowhere'));
ok('an area needs a centre and a sensible radius', bad({ places: [], area: { lat: 18.6, lon: 73.8, km: 0 } }, 'radius') && warningErrors({ ...pune, places: [], area: { lat: 18.6, lon: 73.8, km: 60 } }).length === 0);
ok('it must end after it starts, within three weeks', bad({ to: pune.from }, 'end after') && bad({ to: pune.from + 30 * D }, 'up to 21 days'));
ok('it names a known kind and level, and its source', bad({ kind: 'snow' as never }, 'heavy rain') && bad({ level: 'purple' as never }, 'yellow') && bad({ source: '' }, 'who issued'));
ok('the same warning from the same source gets the same id', warningId(base) === warningId({ ...base, region: ' pune DISTRICT ' }) && warningId(base) !== warningId({ ...base, to: base.to + H }));
ok('anyone who runs the day may enter a warning (not admin only)', roleFor('WEATHER_WARNING_SET') === 'contributor');

// ---------- the projection ----------
let n = 1;
const E = (x: Record<string, unknown>) => ({ id: 'w' + n, aggregateId: '_wx', shipmentId: '_wx', occurredAt: n, recordedAt: n++, source: 'manual', actor: 'ops', type: 'WEATHER_WARNING_SET', ...x }) as unknown as KernelEvent;
const other = { ...pune, id: 'wx-other', region: 'Chennai coast', places: ['INMAA'] };
const proj = projectWeather([E({ warning: { ...pune, level: 'yellow' } }), E({ warning: pune, via: 'warnings.xlsx' }), E({ warning: other }), E({ warning: other, removed: true }), E({ warning: { ...pune, id: 'wx-bad', to: 0 } })]);
ok('the latest write of a warning wins', proj.get(pune.id)?.level === 'orange' && proj.get(pune.id)?.via === 'warnings.xlsx' && proj.get(pune.id)?.by === 'ops');
ok('a withdrawn warning is gone, and a broken one is skipped', !proj.has('wx-other') && !proj.has('wx-bad') && proj.size === 1);

// ---------- lane matching ----------
const cov = coveredPlaces(pune);
ok('a road leg from or to a covered place is touched', legTouch({ mode: 'road', from: 'PNQ', to: 'INNSA' }, cov)?.how === 'road' && legTouch({ mode: 'road', from: 'BHW', to: 'GGN' }, cov) === null);
const chennai: WeatherWarning = { ...pune, id: 'wx-chn', region: 'Chennai port', places: ['INMAA'] };
const cc = coveredPlaces(chennai);
ok('a sea leg is touched only where it calls at a covered port', legTouch({ mode: 'ocean', from: 'SGSIN', to: 'INMAA' }, cc)?.how === 'port' && legTouch({ mode: 'ocean', from: 'SGSIN', to: 'INNSA' }, cc) === null);
ok('a sea leg is not touched at a covered site that is not a port', legTouch({ mode: 'ocean', from: 'SGSIN', to: 'PNQ' }, cov) === null);
ok('an air leg is touched at a covered airport', legTouch({ mode: 'air', from: 'MAA', to: 'FRA' }, coveredPlaces({ ...chennai, places: ['MAA'] }))?.how === 'port');
ok('a warehouse stay is touched at a covered site', legTouch({ mode: 'warehouse', from: 'BHW', to: 'BHW' }, new Set(['BHW']))?.how === 'site');
// an area over the ghats between Pune and Nhava Sheva, covering neither end
const ghats = { lat: 18.75, lon: 73.4, km: 25 };
ok('a road leg crossing an area is touched though neither end is in it', crossesArea({ lat: 18.62, lon: 73.8 }, { lat: 18.95, lon: 72.95 }, ghats) && legTouch({ mode: 'road', from: 'PNQ', to: 'INNSA' }, coveredPlaces({ ...pune, places: [], area: ghats }), ghats)?.at.length === 0);
ok('a road leg far from an area is not', legTouch({ mode: 'road', from: 'CHN', to: 'BLR' }, new Set(), ghats) === null);
const hit = lanesHit(pune, PROFILES);
ok('heavy rain on Pune touches the lanes that start there by road', hit.map((l) => l.id).sort().join() === 'EXP_AIR_US,EXP_OCEAN_EU' && hit.every((l) => l.legs.every((g) => g.how === 'road')));
const chHit = lanesHit(chennai, PROFILES);
ok('a cyclone on Chennai port touches the lane calling there, by sea and by road', chHit.length === 1 && chHit[0].id === 'IMP_OCEAN_SG' && chHit[0].legs.map((g) => g.how).sort().join() === 'port,road');
const team: Lane[] = [{ id: 'TEAM-1', label: 'Bhiwandi to Gurugram', legs: [{ mode: 'road', from: 'BHW', to: 'GGN', transitH: 40 }] }];
ok('the lane book passed in is the one matched (live: only the team\'s own)', lanesHit(pune, team).length === 0 && lanesHit({ ...pune, places: ['GGN'] }, team).length === 1);

// ---------- the window ----------
const ms = (code: string, at: number, loc: string, act?: number) => ({ code, plannedAt: at, locationId: loc, ...(act != null ? { act } : {}) });
const ship = (id: string, legs: { mode: 'road' | 'ocean'; from: string; to: string; ms: ReturnType<typeof ms>[] }[], extra: Partial<ShipmentState> = {}) =>
  ({ id, plan: { ref: `REF-${id}`, clientId: 'KES' }, driftH: 0, legs: legs.map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, milestones: l.ms, partyId: 'DLV', status: 'planned' })), ...extra }) as unknown as ShipmentState;
const road = (id: string, start: number, hours: number, act?: number) => ship(id, [{ mode: 'road', from: 'PNQ', to: 'INNSA', ms: [ms('PICKED_UP', start, 'PNQ', act), ms('ARRIVED', start + hours * H, 'INNSA')] }]);
ok('a truck on the Pune leg inside the window is due through it', dueThrough(road('a', now + 2 * D, 8), pune, cov)?.legSeq === 1);
ok('a truck that sets off before the window and is still driving when it starts is due through it', !!dueThrough(road('b', pune.from - 4 * H, 8), pune, cov));
ok('a truck that arrives before the window is not', dueThrough(road('c', now, 8), pune, cov) === null);
ok('a truck that sets off after the window is not', dueThrough(road('d', pune.to + H, 8), pune, cov) === null);
ok('a delivered shipment is not', dueThrough({ ...road('e', now + 2 * D, 8), actualDelivery: now } as ShipmentState, pune, cov) === null);
ok('a leg already driven is not, even inside the window', dueThrough(ship('f', [{ mode: 'road', from: 'PNQ', to: 'INNSA', ms: [ms('PICKED_UP', now + 2 * D, 'PNQ', now + 2 * D), ms('ARRIVED', now + 2.3 * D, 'INNSA', now + 2.3 * D)] }]), pune, cov) === null);
ok('the delay known now moves a shipment into the window', dueThrough(road('g', now - 20 * H, 8), pune, cov) === null && !!dueThrough({ ...road('g', now - 20 * H, 8), driftH: 40 } as ShipmentState, pune, cov));
const vessel = (at: number) => ship('v', [{ mode: 'ocean', from: 'SGSIN', to: 'INMAA', ms: [ms('DEPARTED', now - 5 * D, 'SGSIN', now - 5 * D), ms('ARRIVED', at, 'INMAA'), ms('DISCHARGED', at + 12 * H, 'INMAA')] }]);
ok('a vessel is due through a port warning by its time at the port', !!dueThrough(vessel(now + 2 * D), chennai, cc) && dueThrough(vessel(now + 6 * D), chennai, cc) === null);
ok('a carrier\'s revised estimate counts over the plan', !!dueThrough(ship('v2', [{ mode: 'ocean', from: 'SGSIN', to: 'INMAA', ms: [ms('DEPARTED', now - 5 * D, 'SGSIN', now - 5 * D), { ...ms('ARRIVED', now + 6 * D, 'INMAA'), est: now + 2 * D } as never] }]), chennai, cc));

// ---------- the view and nothing on a region with no lanes ----------
const entry = (w: WeatherWarning) => ({ ...w, by: 'ops', at: now, via: 'typed in' });
const ships = [road('a', now + 2 * D, 8), road('b', pune.from - 4 * H, 8), road('c', now, 8), vessel(now + 2 * D)];
const view = weatherView([entry(pune)], PROFILES, ships, now);
ok('the view lists the shipments due through it, soonest first', view.length === 1 && view[0].due.map((d) => d.sid).join() === 'b,a' && view[0].daysAhead === 1 && !view[0].started && !view[0].idle);
ok('the forward warning reads in plain words', /^Heavy rain warning \(orange\) on the Pune district road legs: 2 shipments due through it, Thu 17 Dec to Sun 20 Dec$/.test(headline(view[0])), headline(view[0]));
const nowhere: WeatherWarning = { ...pune, id: 'wx-none', region: 'Hamburg', places: ['DEHAM'] };
const quiet = weatherView([entry(nowhere)], PROFILES, ships, now)[0];
ok('a warning on a region with no lanes does nothing', quiet.idle && quiet.lanes.length === 0 && quiet.due.length === 0 && weatherDef(quiet, ships) === null);
ok('a warning that has ended is dropped', weatherView([entry({ ...pune, from: now - 3 * D, to: now - D })], PROFILES, ships, now).length === 0);
ok('a warning under way says so', weatherView([entry({ ...pune, from: now - D })], PROFILES, ships, now)[0].started);

// ---------- from a sheet ----------
const rows = [
  ['Region', 'Places', 'Kind', 'Level', 'Valid from', 'Valid to', 'Source', 'Issued'],
  ['Pune district', 'PNQ', 'Heavy rainfall', 'Orange', '17-12-2026', '19-12-2026', 'IMD Mumbai', '16-12-2026 10:00'],
  ['Chennai', '', 'Cyclonic storm', 'Red alert', '18-12-2026', '20-12-2026', 'IMD Chennai', ''],
  ['Mars', 'OLYMPUS', 'Dust', 'Purple', 'someday', '19-12-2026', 'Nobody', ''],
  ['Pune district', 'PNQ', 'Heavy rainfall', 'Orange', '17-12-2026', '19-12-2026', 'IMD Mumbai', '16-12-2026 10:00'],
];
const map = guessMapping(toRecords(rows).headers, 'weather');
const read = readWarnings(rows, map, now);
ok('a sheet of warnings maps its columns by name', map.region === 'Region' && map.kind === 'Kind' && map.level === 'Level' && map.from === 'Valid from' && map.source === 'Source');
ok('good rows import, with words read as kinds and levels', read.warnings.length === 2 && read.warnings[0].kind === 'rain' && read.warnings[0].level === 'orange' && read.warnings[1].kind === 'cyclone' && read.warnings[1].level === 'red');
ok('a date with no time runs to the end of that day', read.warnings[0].to - read.warnings[0].from === 3 * D);
ok('a region with no places is matched by name, and the preview says so', read.warnings[1].places.sort().join() === 'INMAA,MAA' && read.named['Chennai']?.length === 2);
ok('a bad row and a repeated one are reported by row', read.errors.some((e) => e.row === 4 && /no place/.test(e.msg)) && read.errors.some((e) => e.row === 4 && /unknown kind/.test(e.msg)) && read.errors.some((e) => e.row === 5 && /twice/.test(e.msg)));
const sample = readWarnings(sampleWeatherRows(now), guessMapping(toRecords(sampleWeatherRows(now)).headers, 'weather'), now);
ok('the practice sheet imports cleanly and says it is made up', sample.errors.length === 0 && sample.warnings.length === 3 && sample.warnings.every((w) => /made up/i.test(w.source)), JSON.stringify(sample.errors));
ok('the practice warning is sound and says it is made up', warningErrors(practiceWarning(now)).length === 0 && /made up/i.test(practiceWarning(now).source));

ok('a thunderstorm is rain, not a cyclone; a cyclonic storm is a cyclone', readKind('Thunderstorm and lightning') === 'rain' && readKind('Cyclonic storm') === 'cyclone' && readKind('Deep depression') === 'cyclone');
ok('a colour wins over the word warning', readLevel('Yellow warning') === 'yellow' && readLevel('Amber warning') === 'orange' && readLevel('Red alert') === 'red' && readLevel('Warning') === 'red' && readLevel('Watch') === 'yellow');

// ---------- the definitions ----------
ok('the figures are defined once, with the delay assumption stated', /due through a weather warning/i.test(OTHER_DEFINITIONS.weatherDue?.name ?? '') && /assumption/i.test(OTHER_DEFINITIONS.weatherDelay?.definition ?? '') && /25%/.test(OTHER_DEFINITIONS.weatherDelay?.definition ?? ''));
ok('heavier warnings assume more delay', Object.values(WEATHER_ROAD_SHARE).every((r) => r.yellow <= r.orange && r.orange <= r.red) && Object.values(WEATHER_PORT_H).every((r) => r.yellow <= r.orange && r.orange <= r.red));

// ---------- the twin runs it as a scenario ----------
const sim: KernelEvent[] = [];
const t0 = Date.UTC(2026, 11, 15, 10);
for (let i = 0; i < 220; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, t0, i < 110 ? 60 : 0);
  const c = creationEvent(id, plan, createdAt);
  sim.push(c);
  let st = project([c], t0).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, t0);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(sim.filter((e) => e.shipmentId === id), t0).get(id)!;
  }
}
sim.sort((a, b) => a.recordedAt - b.recordedAt);
const book = [...project(sim, t0).values()];
const model = fitSteps(book, t0);
const wide: WeatherWarning = { ...pune, id: 'wx-wide', region: 'Western India', places: ['PNQ', 'INNSA', 'BHW', 'BOM'], level: 'red', from: t0, to: t0 + 10 * D };
const wv = weatherView([entry(wide)], PROFILES, book, t0)[0];
const def = weatherDef(wv, book)!;
ok('a warning becomes a twin scenario with its assumption stated', !!def && def.assumes.some((a) => /assumption/.test(a)) && def.params({ start: t0 }).some((p) => p.label === 'Roads') && def.params({ start: t0 }).some((p) => p.label === 'Ports'));
ok('its effects sit on the warning\'s own dates, whatever start is chosen', def.effects({ start: t0 + 30 * D }).every((e) => e.start === wide.from && e.end === wide.to));
const r = runStress(model, book, t0, def, { start: t0 }, [], 200);
console.log(`     ${wv.due.length} due through it; twin: +${r.extraLate.toFixed(1)} late (${r.extraLateRange[0]} to ${r.extraLateRange[1]}), ${r.hit} touched`);
ok('the twin finds shipments the warning touches and makes some later', wv.due.length > 0 && r.hit > 0 && r.extraDays > 0);
ok('it never makes things better than the baseline', r.extraLate >= -0.05 && r.extraDays >= -0.05);
const after = runStress(model, book, t0, weatherDef(weatherView([entry({ ...wide, from: t0 + 60 * D, to: t0 + 62 * D })], PROFILES, book, t0)[0], book)!, { start: t0 }, [], 200);
ok('a warning after everything has landed touches nothing', after.hit === 0 && after.extraLate < 0.05);

done();
