// Paths: views by job (#729). Every screen belongs to at least one path, every path's links resolve (apps, tabs,
// home items, Academy tracks), the shipper edition's paths leave out the 4PL layer, and who sees which path is
// worked out from events in the stated order.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { activePath, APP_LABEL, APP_TABS, APPS, defaultError, NEEDS, PATH_EVENT_FAMILY, PATHS, pathsFor, projectPaths, railApps, resolvePaths, ROLE_PATH, SHIPPER_HIDDEN, SHIPPER_PATHS, splitTabs, type AppId } from '../../src/kernel/paths';
import { TRACKS } from '../../src/kernel/lessons';
import { ADMIN_ONLY, ADMIN_ONLY_AWAITING_DB, roleFor } from '../../src/kernel/roles';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { TOUR_ROLES } from '../../src/kernel/tourroles';

const UI = join(__dirname, '../../src/ui');
const read = (f: string) => readFileSync(join(UI, f), 'utf8');
const shellSrc = read('Shell.tsx');
const screensSrc = read('screens.tsx');

// the routes in Shell.tsx are the apps here
const routes = [...(/const ROUTES: Route\[\] = \[([^\]]+)\]/.exec(shellSrc)?.[1] ?? '').matchAll(/"(\w+)"/g)].map((m) => m[1]);
ok('Shell lists its routes', routes.length >= 17, routes.join());
ok('every route is an app in kernel/paths.ts', routes.every((r) => (APPS as readonly string[]).includes(r)), routes.filter((r) => !(APPS as readonly string[]).includes(r)).join());
ok('every app in kernel/paths.ts is a route', APPS.every((a) => routes.includes(a)), APPS.filter((a) => !routes.includes(a)).join());
ok('every app has a label', APPS.every((a) => !!APP_LABEL[a]));
ok('the home screen loads on demand', /export const PathHome = on\(\(\) => import\('\.\/PathHome'\)/.test(screensSrc));

// every screen belongs to at least one path other than Everything; the Academy is a button in the top bar on every path
const named = PATHS.filter((p) => p.id !== 'everything');
for (const a of APPS) {
  if (a === 'academy') continue;
  ok(`app ${a} is in some path`, named.some((p) => p.apps.includes(a)));
}
ok('Everything shows every app but Home and the Academy', APPS.every((a) => a === 'home' || a === 'academy' || PATHS.find((p) => p.id === 'everything')!.apps.includes(a)));

// every tab of a tabbed app is in its app's code, and is kept in front by some path (or the app is in a path that keeps all)
const FILE: Partial<Record<AppId, string>> = { audit: 'Audit.tsx', orders: 'Orders.tsx', analytics: 'Analytics.tsx', network: 'Network.tsx', clients: 'ClientView.tsx', ops: 'Ops.tsx' };
for (const [app, ids] of Object.entries(APP_TABS) as [AppId, string[]][]) {
  const src = read(FILE[app]!);
  ok(`${app}: its screen splits tabs by path`, src.includes(`usePathTabs('${app}'`) && /<(MoreTabs|TabNav|TabRow)\b[^>]*more=\{split\.more\}/.test(src));
  for (const t of ids) {
    ok(`${app} tab ${t} is in its screen's code`, src.includes(`['${t}',`));
    ok(`${app} tab ${t} is in front on some path`, named.some((p) => p.apps.includes(app) && (!p.tabs[app] || p.tabs[app]!.includes(t))));
  }
}

// each grouped tab is a tab of its app, in one group only, and no tab is left out (#826)
const nav = read('paths.tsx');
for (const app of ['analytics', 'audit', 'orders'] as const) {
  const block = new RegExp(`\\n  ${app}: \\[\\n([\\s\\S]*?)\\n  \\],`).exec(nav)?.[1] ?? '';
  const inGroups = [...block.matchAll(/, \[([^\]]*)\]\]/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((x) => x[1]));
  ok(`${app}: every tab is in one group`, [...inGroups].sort().join() === [...APP_TABS[app]!].sort().join(), `${inGroups.length} grouped, ${APP_TABS[app]!.length} tabs`);
}

// every path's links resolve
ok('path ids are unique', new Set(PATHS.map((p) => p.id)).size === PATHS.length);
ok('nine paths, Everything last', PATHS.length === 9 && PATHS.at(-1)!.id === 'everything');
for (const p of PATHS) {
  ok(`${p.id}: has a label and a blurb`, !!p.label && p.blurb.length > 20);
  ok(`${p.id}: apps are known and listed once`, p.apps.every((a) => (APPS as readonly string[]).includes(a)) && new Set(p.apps).size === p.apps.length);
  if (p.id !== 'everything') ok(`${p.id}: Home comes first`, p.apps[0] === 'home');
  for (const [app, ids] of Object.entries(p.tabs) as [AppId, string[]][]) {
    ok(`${p.id}: keeps tabs only for its own apps (${app})`, p.apps.includes(app));
    ok(`${p.id}: ${app} tabs exist`, !!APP_TABS[app] && ids.every((t) => APP_TABS[app]!.includes(t)), ids.filter((t) => !APP_TABS[app]?.includes(t)).join());
  }
  ok(`${p.id}: home items are known`, p.needs.every((n) => n in NEEDS));
  ok(`${p.id}: home items open apps that exist`, p.needs.every((n) => APPS.includes(NEEDS[n].app) && (!NEEDS[n].tab || APP_TABS[NEEDS[n].app]!.includes(NEEDS[n].tab!))));
  ok(`${p.id}: Academy tracks exist`, p.tracks.every((t) => TRACKS.some((x) => x.id === t)), p.tracks.join());
  ok(`${p.id}: links resolve`, p.links.every((l) => APPS.includes(l.app) && (!l.tab || APP_TABS[l.app]!.includes(l.tab))));
}
ok('every home item is used by some path', (Object.keys(NEEDS) as (keyof typeof NEEDS)[]).every((n) => named.some((p) => p.needs.includes(n))));
ok('nothing names the old company', !/rhenus/i.test(JSON.stringify(PATHS)));

// the shipper edition (#494): no client layer
ok('shipper paths drop Commercial', !SHIPPER_PATHS.some((p) => p.id === 'commercial') && pathsFor('shipper') === SHIPPER_PATHS && pathsFor('4pl') === PATHS);
ok('shipper paths drop Client updates', SHIPPER_PATHS.every((p) => !p.apps.includes('clients')));
ok('shipper paths drop client billing, cost to serve and quotes', SHIPPER_PATHS.every((p) => Object.entries(p.tabs).every(([app, ids]) => ids.every((t) => !(SHIPPER_HIDDEN.tabs[app as AppId] ?? []).includes(t)))));
ok('shipper homes count no client invoices', SHIPPER_PATHS.every((p) => !p.needs.includes('clientInvoices') && !p.needs.includes('renewals')));
ok('a shipper team still has a path for every app it has', APPS.filter((a) => a !== 'academy' && !SHIPPER_HIDDEN.apps.includes(a)).every((a) => SHIPPER_PATHS.some((p) => p.id !== 'everything' && p.apps.includes(a))));

// the rail and the tabs
ok('Everything shows the whole rail', railApps('everything') === null);
ok('Finance shows Home, Audit, Analytics and Orders', railApps('finance')!.join() === 'home,audit,analytics,orders');
const auditTabs = APP_TABS.audit!;
const fin = splitTabs('finance', 'audit', auditTabs, 'invoices');
ok('Finance keeps compliance behind More', fin.more.includes('comply') && !fin.front.includes('comply'));
ok('a tab behind More stays in front while it is open', splitTabs('finance', 'audit', auditTabs, 'comply').front.includes('comply'));
ok('an app a path does not narrow shows every tab', splitTabs('operations', 'audit', auditTabs, 'invoices').more.length === 0);
ok('Everything shows every tab', splitTabs('everything', 'analytics', APP_TABS.analytics!, 'dash').more.length === 0);
ok('front and More together are every tab, once', (() => {
  const s = splitTabs('planning', 'analytics', APP_TABS.analytics!, 'dash');
  return s.front.length + s.more.length === APP_TABS.analytics!.length && new Set([...s.front, ...s.more]).size === APP_TABS.analytics!.length;
})());

// events: map, permissions
ok('both events are in the security pack', EVENT_FAMILY.PATHS_CHOSEN === PATH_EVENT_FAMILY.PATHS_CHOSEN && EVENT_FAMILY.PATH_DEFAULT_SET === 'workspace');
ok('choosing your own paths needs only a contributor', roleFor('PATHS_CHOSEN') === 'contributor');
ok('a default is admin only, in the database too (#1042)', roleFor('PATH_DEFAULT_SET') === 'admin' && ADMIN_ONLY.has('PATH_DEFAULT_SET') && !ADMIN_ONLY_AWAITING_DB.has('PATH_DEFAULT_SET'));

// who sees which path
let t = 0;
const ev = (actor: string, x: Record<string, unknown>) => ({ actor, recordedAt: ++t, ...x }) as { type: string; actor: string; recordedAt: number };
const log = [
  ev('admin1', { type: 'PATH_DEFAULT_SET', scope: 'role', key: 'management', paths: ['planning'] }),
  ev('admin1', { type: 'PATH_DEFAULT_SET', scope: 'person', key: 'u2', paths: ['risk', 'finance'] }),
  ev('u1', { type: 'PATHS_CHOSEN', paths: ['finance', 'operations', 'nonsense'] }),
  ev('u3', { type: 'PATHS_CHOSEN', paths: ['finance'] }),
  ev('u3', { type: 'PATHS_CHOSEN', paths: [] }),
];
const st = projectPaths(log);
ok('your own choice wins, unknown paths dropped', resolvePaths(st, 'u1', 'management').paths.join() === 'finance,operations' && resolvePaths(st, 'u1', 'management').source === 'mine');
ok('then the default for you', resolvePaths(st, 'u2', 'management').paths.join() === 'risk,finance' && resolvePaths(st, 'u2', undefined).source === 'person');
ok('then the default for your role', resolvePaths(st, 'u4', 'management').paths.join() === 'planning' && resolvePaths(st, 'u4', 'management').source === 'role');
ok('an empty choice follows the defaults again', resolvePaths(st, 'u3', 'management').source === 'role');
ok('then the path for the role picked under Start here', resolvePaths(st, 'u4', 'finance').paths.join() === 'finance' && resolvePaths(st, 'u4', 'finance').source === 'start');
ok('every Start here role has a path', TOUR_ROLES.every((r) => PATHS.some((p) => p.id === ROLE_PATH[r.id])));
ok('else nothing, which shows everything', resolvePaths(st, 'u4', undefined).source === 'none' && activePath([], null) === 'everything');
const cleared = projectPaths([...log, ev('admin1', { type: 'PATH_DEFAULT_SET', scope: 'role', key: 'management', paths: null })]);
ok('a cleared role default no longer applies', resolvePaths(cleared, 'u4', 'management').source === 'start' && resolvePaths(cleared, 'u4', 'management').paths.join() === 'executive');
ok('an older default does not replace a newer one', projectPaths([log[0], { ...log[0], recordedAt: 0, paths: ['finance'] } as typeof log[0]]).byRole.get('management')!.paths.join() === 'planning');
const shipperState = projectPaths([ev('u5', { type: 'PATHS_CHOSEN', paths: ['commercial', 'finance'] })]);
ok('a shipper team drops a path it does not have', resolvePaths(shipperState, 'u5', undefined, 'shipper').paths.join() === 'finance');
ok('the active path is the last switched to, if still yours', activePath(['finance', 'operations'], 'operations') === 'operations' && activePath(['finance', 'operations'], 'risk') === 'finance');
ok('a default needs a key and known paths', !!defaultError('role', '', ['finance']) && !!defaultError('role', 'finance', ['bogus']) && !defaultError('role', 'management', ['planning']) && !!defaultError('person', 'u1', ['commercial'], 'shipper'));

done();
