// Narrated tours for every app (#544): every screen has a tour, every step points at something that is in that
// app's code, glossary links are known terms, and the "Start here" role orders tours and tracks.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { APP_TOURS, NOT_APPS } from '../../src/ui/apptours';
import { APP_ORDER, AREA_ORDER, isTourRole, myTourRole, orderApps, orderAreas, orderBy, orderTracks, TOUR_ROLES } from '../../src/kernel/tourroles';
import { glossaryErrors, plainText } from '../../src/kernel/glossary';
import { findLesson } from '../../src/kernel/academy';
import { TRACKS } from '../../src/kernel/lessons';

const UI = join(__dirname, '../../src/ui');
const read = (f: string) => readFileSync(join(UI, f), 'utf8');
const screensSrc = read('screens.tsx');
const shellSrc = read('Shell.tsx');

// screens.tsx: export const X = on(() => import('./File'), 'X')
const LAZY = new Map<string, string>();
for (const m of screensSrc.matchAll(/export const (\w+) = on\(\(\) => import\('\.\/([\w/]+)'\)/g)) LAZY.set(m[1], m[2]);
ok('screens.tsx lists its screens', LAZY.size >= 20, String(LAZY.size));

// the routes, from Shell.tsx
const routes = [...(/const ROUTES: Route\[\] = \[([^\]]+)\]/.exec(shellSrc)?.[1] ?? '').matchAll(/"(\w+)"/g)].map((m) => m[1]);
ok('Shell lists its routes', routes.length >= 15, routes.join());

// every app has exactly one tour
for (const r of routes) ok(`app ${r} has one tour`, APP_TOURS.filter((t) => t.app === r).length === 1);
ok('tour ids are unique', new Set(APP_TOURS.map((t) => t.id)).size === APP_TOURS.length);

// every screen is covered by a tour, or is not an app
const covered = new Set(APP_TOURS.flatMap((t) => t.screens));
for (const name of LAZY.keys()) ok(`screen ${name} has a tour`, covered.has(name) || name in NOT_APPS);
for (const name of ['Overview', 'Shipments']) ok(`first-file screen ${name} has a tour`, covered.has(name));
for (const name of covered) ok(`tour screen ${name} exists`, LAZY.has(name) || name === 'Overview' || name === 'Shipments');

// the app's code: the route's screen file and every file in src/ui it imports, following screens.tsx by name
const ROUTE_FILE: Record<string, string> = {
  tower: 'Overview', shipments: 'Shipments', exceptions: 'Exceptions', globe: 'Globe', radar: 'Radar', twin: 'Twin', mywork: 'MyWork', ops: 'Ops',
  evolution: 'Evolution', clients: 'ClientView', analytics: 'Analytics', audit: 'Audit', orders: 'Orders', intake: 'Intake', network: 'Network', data: 'SimData', academy: 'Academy', processes: 'Processes',
};
const fileOf = (base: string) => [`${base}.tsx`, `${base}.ts`].find((f) => existsSync(join(UI, f)));
function codeOf(start: string): string {
  const seen = new Set<string>();
  const queue = [start];
  let out = '';
  while (queue.length) {
    const base = queue.shift()!;
    const f = fileOf(base);
    if (!f || seen.has(f)) continue;
    seen.add(f);
    const src = read(f);
    out += src;
    for (const m of src.matchAll(/(?:from |import\()'(?:\.\/|@\/ui\/)([\w/]+)'/g)) {
      if (m[1] === 'screens') continue;
      queue.push(m[1]);
    }
    // named screens taken from screens.tsx
    for (const m of src.matchAll(/import \{([^}]+)\} from '\.\/screens'/g)) for (const n of m[1].split(',').map((x) => x.trim())) if (LAZY.has(n)) queue.push(LAZY.get(n)!);
  }
  return out;
}
const unescape = (s: string) => s.replace(/&amp;/g, '&');
/** A target or tab name is known when its words are in the app's code (or the frame's); `sel:` selectors by their attribute values. */
const KNOWN_SELECTORS = new Set(['main tbody tr', 'main [role="listbox"] [role="option"] button']);
function known(spec: string, code: string): boolean {
  if (spec.startsWith('sel:')) {
    const sel = spec.slice(4);
    if (KNOWN_SELECTORS.has(sel)) return true;
    const vals = [...sel.matchAll(/="([^"]+)"/g)].map((m) => m[1]);
    return vals.length > 0 && vals.every((v) => code.includes(v));
  }
  return unescape(code).includes(spec);
}
for (const t of APP_TOURS) {
  ok(`${t.id}: starts on its own app`, t.steps.every((s) => s.route === t.app));
  ok(`${t.id}: short (2 to 8 steps)`, t.steps.length >= 2 && t.steps.length <= 8, String(t.steps.length)); // 8 since #699 added screens to Analytics
  const code = [ROUTE_FILE[t.app] ?? '', ...t.screens.map((n) => LAZY.get(n) ?? '')].map(codeOf).join('') + shellSrc;
  ok(`${t.id}: its app's code was found`, code.length > shellSrc.length);
  for (const s of t.steps) {
    if (s.target) ok(`${t.id} · ${s.title}: target “${s.target}” is in the app's code`, known(s.target, code));
    for (const c of s.click ?? []) ok(`${t.id} · ${s.title}: tab “${c}” is in the app's code`, known(c, code));
    ok(`${t.id} · ${s.title}: glossary links are known terms`, glossaryErrors(s.body).length === 0, glossaryErrors(s.body).join());
    const capitals = s.title.split(/\s+/).slice(1).filter((w) => /^[A-Z]/.test(w) && !/^(KPI|ETA|SLA|CO2e|OS)$/.test(w));
    ok(`${t.id} · ${s.title}: sentence case, short body`, capitals.length === 0 && plainText(s.body).length <= 400, capitals.join());
  }
  const pointed = t.steps.filter((s) => s.target).length;
  ok(`${t.id}: every step but at most one points at a control`, pointed >= t.steps.length - 1);
  if (t.lesson) ok(`${t.id}: its lesson ${t.lesson} exists`, !!findLesson(TRACKS, t.lesson));
  for (const s of t.steps) if (s.lesson) ok(`${t.id} · ${s.title}: its lesson ${s.lesson} exists`, !!findLesson(TRACKS, s.lesson));
}
ok('the lessons for the features since 20 December are offered on their tour steps (#699)', ['money-findings', 'money-tax-markets', 'money-tariff', 'money-cbam', 'money-carrier-review', 'rd-transit', 'rd-spot', 'ct-learned-delays', 'oa-exporter', 'an-pace', 'ad-connectors', 'ad-security'].every((id) => APP_TOURS.some((t) => t.steps.some((s) => s.lesson === id))));
ok('the Analytics tour covers the IBP monthly cycle within eight steps (#775)', (() => {
  const t = APP_TOURS.find((x) => x.id === 'app-analytics')!;
  const s = t.steps.find((x) => x.lesson === 'ibp-monthly-cycle');
  return t.steps.length === 8 && !!s && s.click?.join() === 'IBP monthly cycle' && /named approver/.test(s.body) && /actuals/.test(s.body) && /simulated/.test(s.body) && /Processes/.test(s.body);
})());
ok('the decarbonisation step opens the programme, with an empty-data fallback', (() => {
  const s = APP_TOURS.find((t) => t.id === 'app-analytics')?.steps.find((step) => step.title === 'Decarbonisation programme');
  return s?.click?.join() === 'Emissions' && s.target === 'Decarbonisation programme' && s.empty === 'No deliveries in this period' && /Measured and estimated emissions stay apart/.test(s.body);
})());
ok('the cost-to-serve step opens its internal screen and keeps estimates separate', (() => {
  const s = APP_TOURS.find((t) => t.id === 'app-analytics')?.steps.find((step) => step.title === 'Cost to serve and tenders');
  return s?.click?.join() === 'Cost to serve' && s.target === 'sel:[aria-label="Cost to serve"]' && s.empty === 'Cost to serve' && /Estimated activity time stays separate/.test(s.body) && /internal/.test(s.body);
})());
ok('tours end with a lesson where one exists', APP_TOURS.filter((t) => t.lesson).length >= 11);
ok('the screen checker would catch a missing target', !known('No such control anywhere 123', codeOf('Overview') + shellSrc));
ok('nothing names the old company', !/rhenus/i.test(JSON.stringify(APP_TOURS)));

// role ordering
ok('four roles', TOUR_ROLES.map((r) => r.id).join() === 'operations,finance,management,admin');
for (const r of TOUR_ROLES) {
  ok(`${r.id}: every app once`, APP_ORDER[r.id].length === routes.length && routes.every((x) => APP_ORDER[r.id].includes(x)));
  ok(`${r.id}: the Academy's tour comes last`, APP_ORDER[r.id].at(-1) === 'academy');
  ok(`${r.id}: the story comes first`, AREA_ORDER[r.id][0] === 'story');
  ok(`${r.id}: ordered app tours keep every tour`, orderApps(APP_TOURS, r.id).length === APP_TOURS.length);
}
const first = (role: Parameters<typeof orderApps>[1]) => orderApps(APP_TOURS, role).slice(0, 3).map((t) => t.app);
ok('operations starts at the tower, then my work and shipments', first('operations').join() === 'tower,mywork,shipments');
ok('finance meets the audit before shipments', first('finance').indexOf('audit') >= 0 && orderApps(APP_TOURS, 'finance').findIndex((t) => t.app === 'audit') < orderApps(APP_TOURS, 'finance').findIndex((t) => t.app === 'shipments'));
ok('management meets analytics second', first('management')[1] === 'analytics');
ok('admin starts with sim and data', first('admin')[0] === 'data');
ok('no role keeps the written order', orderApps(APP_TOURS, undefined).map((t) => t.id).join() === APP_TOURS.map((t) => t.id).join());
const areas = ['story', 'day', 'disruption', 'money', 'carriers', 'commercial', 'clients', 'analytics', 'setup'].map((id) => ({ id }));
ok('finance gets the money tour second', orderAreas(areas, 'finance')[1].id === 'money');
ok('admin gets setup second', orderAreas(areas, 'admin')[1].id === 'setup');
ok('orderBy keeps unlisted items after, in order', orderBy(['x', 'b', 'y', 'a'], (s) => s, ['a', 'b']).join() === 'a,b,x,y');
const tracks = [
  { id: 'first-day', title: 'First day' },
  { id: 'business', title: 'Money and billing' },
  { id: 'setup', title: 'Setting up' },
];
ok('operations: first day first', orderTracks(tracks, 'operations')[0].id === 'first-day');
ok('finance: money track first', orderTracks(tracks, 'finance')[0].id === 'business');
ok('admin: setup first, the rest in order', orderTracks(tracks, 'admin').map((t) => t.id).join() === 'setup,first-day,business');
ok('finance gets the money track first', orderTracks(TRACKS, 'finance')[0].id === 'money');
ok('admin gets the admin track first', orderTracks(TRACKS, 'admin')[0].id === 'admin');
ok('real tracks keep every track for every role', TOUR_ROLES.every((r) => orderTracks(TRACKS, r.id).length === TRACKS.length));

// the remembered choice: latest by the person wins; others' choices and bad values are ignored
const ev = (actor: string, role: string, at: number) => ({ type: 'TOUR_ROLE_SET', role, actor, recordedAt: at });
const log = [ev('u1', 'finance', 1), ev('u2', 'admin', 5), ev('u1', 'management', 3), ev('u1', 'boss', 9), { type: 'OTHER', actor: 'u1', recordedAt: 10 }];
ok('the latest choice by the person wins', myTourRole(log, 'u1')?.role === 'management');
ok('another person’s choice is theirs', myTourRole(log, 'u2')?.role === 'admin');
ok('no choice yet', myTourRole(log, 'u3') === undefined);
ok('isTourRole refuses others', isTourRole('finance') && !isTourRole('boss') && !isTourRole(undefined));

done();
