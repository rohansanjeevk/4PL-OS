// The team's menu (#1406): ready-made menus made of paths, what a new team starts with, what an admin's choice and one
// person's own additions do to the bar and the tabs, and that no choice can leave the bar empty.
import { ok, done } from './_ok';
import { hiddenApps, menuError, pathBlurb, menuEvent, menuRail, menuTabs, MENU_APPS, MENU_SINCE, packageApps, packageById, packagesFor, packageTabs, PACKAGES, STARTER, teamMenu } from '../../src/kernel/menu';
import { APP_TABS, APPS, NEEDS, pathsFor, PATHS, projectPaths, railApps, splitTabs, type AppId, type NeedId } from '../../src/kernel/paths';
import { hiddenWaits, otherQueues } from '../../src/kernel/menuwaits';
import { decisionsWaiting } from '../../src/kernel/exechome';
import { PROCESSES } from '../../src/kernel/processes';
import type { ProcessStatus } from '../../src/kernel/processstatus';
import { shown, TEAM_KINDS } from '../../src/kernel/teamkind';

// ---- the list ----
ok('Home and the Academy are not a choice; every other app is', MENU_APPS.length === APPS.length - 2 && !MENU_APPS.includes('home') && !MENU_APPS.includes('academy'));
ok('ids are unique and Everything is last', new Set(PACKAGES.map((p) => p.id)).size === PACKAGES.length && PACKAGES.at(-1)!.id === 'all');
for (const p of PACKAGES) {
  const apps = packageApps(p);
  ok(`${p.id}: made of paths that exist`, p.paths.length > 0 && p.paths.every((x) => PATHS.some((d) => d.id === x)));
  ok(`${p.id}: what it leaves out is something its paths bring`, (p.without ?? []).every((a) => PATHS.some((d) => p.paths.includes(d.id) && d.apps.includes(a))));
  ok(`${p.id}: a label, a blurb and apps in the bar's order`, !!p.label && p.blurb.length > 20 && apps.length > 0 && apps.join() === MENU_APPS.filter((a) => apps.includes(a)).join());
  if (p.id !== 'all') ok(`${p.id}: is short`, apps.length <= 12, apps.join());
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

// ---- a decision waiting in a hidden app still reaches the person ----
ok('a 4PL’s menu keeps the radar and the ops room; those who move their own goods keep the radar', ['radar', 'ops'].every((a) => packageApps(packageById('4pl')!).includes(a as AppId)) && ['maker', 'importer'].every((p) => packageApps(packageById(p)!).includes('radar')));
const one = Object.fromEntries(Object.keys(NEEDS).map((n) => [n, 1])) as Record<NeedId, number>;
const zero = Object.fromEntries(Object.keys(NEEDS).map((n) => [n, 0])) as Record<NeedId, number>;
// every live stage with one decision waiting
const status = new Map(PROCESSES.filter((d) => d.status === 'live').map((d) => [d.id, { stages: d.stages.map((s) => ({ id: s.id, label: s.label, overdue: 0, waiting: 1 })) } as unknown as ProcessStatus]));
const stages = decisionsWaiting(PROCESSES, status);
const queues = otherQueues({ now: 0, events: [], shipments: [], notices: [], clientInvoices: [] }).map((q) => ({ ...q, n: 1 }));
ok('the queues with nothing in them say nothing', hiddenWaits(MENU_APPS, zero, [], otherQueues({ now: 0, events: [], shipments: [], notices: [], clientInvoices: [] })).length === 0);
for (const q of queues) ok(`${q.key} opens a tab that exists`, !q.tab || !APP_TABS[q.app] || APP_TABS[q.app]!.includes(q.tab));
for (const p of PACKAGES)
  for (const kind of TEAM_KINDS) {
    const menu = { package: p.id, apps: packageApps(p) };
    const off = hiddenApps(menu, kind);
    const listed = hiddenWaits(off, one, stages, queues);
    const missed = [...(Object.keys(NEEDS) as NeedId[]).map((n) => NEEDS[n].app), ...stages.map((s) => s.route), ...queues.map((q) => q.app)].filter((a) => off.includes(a as AppId) && !listed.some((w) => w.app === a));
    ok(`${kind}: ${p.id} hides no waiting decision`, missed.length === 0, missed.join());
    ok(`${kind}: ${p.id} has Home in the bar whatever the path`, !off.length || pathsFor(kind).every((d) => menuRail(menu, d.id, kind)!.includes('home')));
  }
const all = hiddenWaits(MENU_APPS, one, stages, queues);
for (const n of Object.keys(NEEDS)) ok(`${n} is listed when its app is hidden`, all.some((w) => w.key === n));
ok('an agent’s proposal and an ops room plan reach a finance team', ['agents', 'plans'].every((n) => hiddenWaits(hiddenApps({ package: 'finance', apps: packageApps(packageById('finance')!) }, '4pl'), one, [], []).some((w) => w.key === n)));
ok('nothing is listed twice', new Set(all.map((w) => w.key)).size === all.length && !all.some((w) => w.key === 'control-tower:plan' || w.key === 'freight-audit:receive'));
ok('an app added back is no longer outside the menu', !hiddenWaits(hiddenApps(m, '4pl', ['ops']), one, stages, queues).some((w) => w.app === 'ops'));

const every = PATHS.find((p) => p.id === 'everything')!;
ok('Everything says what it means under a short menu, and as before otherwise', pathBlurb(every, m, '4pl') === 'Every app in your team’s menu.' && pathBlurb(every, null, '4pl') === every.blurb && pathBlurb(every, { package: 'all', apps: MENU_APPS }, '4pl') === every.blurb && pathBlurb(PATHS[0], m, '4pl') === PATHS[0].blurb);

done();
