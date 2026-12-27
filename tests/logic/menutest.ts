// The team's menu (#1406): ready-made menus made of paths, what a new team starts with, what an admin's choice and one
// person's own additions do to the bar and the tabs, and that no choice can leave the bar empty.
import { ok, done } from './_ok';
import { hiddenApps, menuError, menuEvent, menuRail, menuTabs, MENU_APPS, MENU_SINCE, packageApps, packageById, packagesFor, packageTabs, PACKAGES, STARTER, teamMenu } from '../../src/kernel/menu';
import { APP_TABS, APPS, pathsFor, PATHS, projectPaths, railApps, splitTabs, type AppId } from '../../src/kernel/paths';
import { shown, TEAM_KINDS } from '../../src/kernel/teamkind';

// ---- the list ----
ok('Home and the Academy are not a choice; every other app is', MENU_APPS.length === APPS.length - 2 && !MENU_APPS.includes('home') && !MENU_APPS.includes('academy'));
ok('ids are unique and Everything is last', new Set(PACKAGES.map((p) => p.id)).size === PACKAGES.length && PACKAGES.at(-1)!.id === 'all');
for (const p of PACKAGES) {
  const apps = packageApps(p);
  ok(`${p.id}: made of paths that exist`, p.paths.length > 0 && p.paths.every((x) => PATHS.some((d) => d.id === x)));
  ok(`${p.id}: what it leaves out is something its paths bring`, (p.without ?? []).every((a) => PATHS.some((d) => p.paths.includes(d.id) && d.apps.includes(a))));
  ok(`${p.id}: a label, a blurb and apps in the bar's order`, !!p.label && p.blurb.length > 20 && apps.length > 0 && apps.join() === MENU_APPS.filter((a) => apps.includes(a)).join());
  if (p.id !== 'all') ok(`${p.id}: is short`, apps.length <= 10, apps.join());
  for (const a of apps) {
    const tabs = packageTabs(p, a);
    ok(`${p.id}: ${a} keeps tabs that exist`, !tabs || (tabs.size > 0 && [...tabs].every((t) => APP_TABS[a]!.includes(t))));
  }
}
ok('Everything is every app and every tab', packageApps(packageById('all')!).join() === MENU_APPS.join() && MENU_APPS.every((a) => packageTabs(packageById('all')!, a) === null));
for (const kind of TEAM_KINDS) {
  ok(`${kind}: the starting menu is offered to it`, packagesFor(kind).some((p) => p.id === STARTER[kind]));
  // no menu and path together leave a person with an empty bar
  for (const p of packagesFor(kind))
    for (const path of pathsFor(kind)) {
      const rail = menuRail({ package: p.id, apps: packageApps(p) }, path.id, kind);
      ok(`${kind}: ${p.id} with the ${path.id} path leaves something to open`, rail === null || rail.some((a) => a !== 'home' && shown(kind, a)));
    }
}
ok('the 4PL menu is not offered to a shipper', !packagesFor('shipper').some((p) => p.id === '4pl'));

// ---- which menu is in force ----
const live = { live: true, kind: '4pl' as const };
const ev = (at: number, x: object = { type: 'SHIPMENT_CREATED' }, actor = 'admin1') => ({ recordedAt: at, actor, ...x }) as { type: string; recordedAt: number; actor: string };
const D = 864e5;
ok('an empty live workspace starts short', teamMenu([], live)!.package === '4pl' && teamMenu([], live)!.by === undefined);
ok('it stays short once the team brings its data in', teamMenu([ev(MENU_SINCE + 5 * D)], live)!.package === '4pl');
ok('a shipper starts with its own', teamMenu([], { live: true, kind: 'shipper' })!.package === 'maker');
ok('a team from before the menu keeps every app', teamMenu([ev(MENU_SINCE + D), ev(MENU_SINCE - D)], live) === null);
ok('the sandbox keeps every app until an admin chooses', teamMenu([], { live: false, kind: '4pl' }) === null);
const set = (at: number, apps: AppId[] | null) => ev(at, menuEvent(apps && { package: 'finance', apps }));
const chosen = teamMenu([set(MENU_SINCE + 2 * D, ['audit', 'tower']), set(MENU_SINCE + D, ['radar'])], live)!;
ok('the latest choice wins, whatever order events arrive in', chosen.apps.join() === 'tower,audit' && chosen.by === 'admin1' && chosen.at === MENU_SINCE + 2 * D);
ok('clearing it shows everything, for a new team too', teamMenu([set(MENU_SINCE + D, ['audit']), set(MENU_SINCE + 2 * D, null)], live) === null);
ok('a choice that cannot be read shows everything', teamMenu([ev(MENU_SINCE, { type: 'PATH_DEFAULT_SET', scope: 'team', key: 'menu', menu: { package: 'nope', apps: ['tower'] } })], live) === null && teamMenu([set(MENU_SINCE, ['bogus' as AppId])], live) === null);
ok('a menu of client apps only shows a shipper everything', teamMenu([set(MENU_SINCE, ['clients'])], { live: true, kind: 'shipper' }) === null);
const st = projectPaths([set(MENU_SINCE, ['audit'])]);
ok('the paths projection leaves the menu alone', st.byRole.size === 0 && st.byPerson.size === 0);

// ---- the bar ----
const m = { package: 'finance', apps: ['audit', 'orders'] as AppId[] };
ok('no menu: the path decides, as before', menuRail(null, 'finance', '4pl')!.join() === railApps('finance')!.join() && menuRail(null, 'everything', '4pl') === null);
ok('a menu on Everything: Home and its apps', menuRail(m, 'everything', '4pl')!.join() === 'home,orders,audit');
ok('a menu on a path: what is in both, in the path’s order', menuRail(m, 'finance', '4pl')!.join() === 'home,audit,orders');
ok('an app a person added back is in the bar on every path', menuRail(m, 'everything', '4pl', ['radar'])!.includes('radar') && menuRail(m, 'finance', '4pl', ['radar'])!.at(-1) === 'radar');
ok('a path the menu would empty is shown whole', menuRail({ package: 'finance', apps: ['audit'] }, 'planning', '4pl')!.join() === railApps('planning')!.join());
ok('hidden apps are the rest, less those added back', hiddenApps(m, '4pl', ['radar']).length === MENU_APPS.length - 3 && hiddenApps(null, '4pl').length === 0);
ok('a shipper’s own hidden app is never offered to add back', !hiddenApps(m, 'shipper').includes('clients') && !menuRail(m, 'everything', 'shipper', ['clients'])!.includes('clients'));

// ---- tabs ----
const audit = APP_TABS.audit!;
const whole = splitTabs('everything', 'audit', audit, 'invoices');
const t = menuTabs(m, 'audit', whole, 'invoices');
ok('tabs outside the starting menu go behind More, none lost', t.more.includes('comply') && t.front.includes('claims') && [...t.front, ...t.more].sort().join() === [...audit].sort().join());
ok('a tab opened from behind More stays in front', menuTabs(m, 'audit', whole, 'comply').front.includes('comply'));
ok('no menu, or Everything: every tab as before', menuTabs(null, 'audit', whole, 'invoices') === whole && menuTabs({ package: 'all', apps: MENU_APPS }, 'audit', whole, 'invoices') === whole);
ok('an app with no tab in the starting menu keeps its own', menuTabs(m, 'clients', splitTabs('everything', 'clients', APP_TABS.clients!, 'tracking'), 'tracking').more.length === 0);

ok('a menu needs one app the team can open', !!menuError([], '4pl') && !!menuError(['clients'], 'shipper') && !!menuError(['bogus'], '4pl') && menuError(['tower'], '4pl') === null);

done();
