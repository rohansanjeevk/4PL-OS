// Paths: views by job (#729). The app has many apps and dozens of tabs; a path shows only the ones a job needs.
//
// One list of paths, here. A path names the apps it shows in the left bar (in order for the job), the tabs it keeps
// in front inside those apps (the others sit behind "More"), the items its home page counts under "What needs you
// now", the Academy tracks that teach it and the process pages it links. Nothing is hidden for good: the command
// palette, the g-key shortcuts and "Everything" still reach every screen.
//
// Who sees which path is worked out from events, never stored:
//   PATHS_CHOSEN      { paths }                written by the person: the paths they work in (empty = follow defaults)
//   PATH_DEFAULT_SET  { scope, key, paths }    written by an admin: the default for a role chosen under "Start
//                                              here" (#544) or for one person; paths null clears it
// The person's own choice wins, then the admin's default for that person, then for their role, then the path
// that matches the role they picked under "Start here", then Everything. Pure: no React, no storage.
import type { FamilyId } from './eventfamily';
import type { TourRole } from './tourroles';

export type PathId = 'operations' | 'planning' | 'finance' | 'commercial' | 'sustainability' | 'risk' | 'admin' | 'executive' | 'everything';

export type PathEvent =
  | { type: 'PATHS_CHOSEN'; paths: PathId[] }
  | { type: 'PATH_DEFAULT_SET'; scope: 'role' | 'person'; key: string; paths: PathId[] | null }
  | { type: 'PATH_DEFAULT_SET'; scope: 'team'; key: 'menu'; paths: null; menu: MenuChoice | null }; // the team's menu, read by menu.ts (#1406)

/** The apps a team keeps in the bar, and the ready-made menu it started from (menu.ts). */
export interface MenuChoice {
  package: string;
  apps: AppId[];
}

/** Security-pack family of each PathEvent (#487): a new type above does not type-check until it is mapped here. */
export const PATH_EVENT_FAMILY: Record<PathEvent['type'], FamilyId> = {
  PATHS_CHOSEN: 'workspace',
  PATH_DEFAULT_SET: 'workspace',
};

/** Every app in the left bar, in the bar's own order. `home` is a path's home page. Kept in step with
 *  `ROUTES` in ui/Shell.tsx by tests/logic/pathstest.ts. */
export const APPS = ['home', 'tower', 'mywork', 'globe', 'radar', 'twin', 'ops', 'shipments', 'exceptions', 'intake', 'network', 'data', 'orders', 'audit', 'clients', 'processes', 'analytics', 'evolution', 'academy'] as const;
export type AppId = (typeof APPS)[number];

export const APP_LABEL: Record<AppId, string> = {
  home: 'Home',
  tower: 'Tower',
  mywork: 'My work',
  globe: 'Globe',
  radar: 'Radar',
  twin: 'Twin',
  ops: 'Ops room',
  shipments: 'Shipments',
  exceptions: 'Exceptions',
  intake: 'Intake',
  network: 'Network',
  data: 'Sim & data',
  orders: 'Orders',
  audit: 'Audit',
  clients: 'Client updates',
  processes: 'Processes',
  analytics: 'Analytics',
  evolution: 'Evolution',
  academy: 'Academy',
};

/** The tabs of the apps that have many, by the id each app uses. The test checks each id is in its app's code. */
export const APP_TABS: Partial<Record<AppId, readonly string[]>> = {
  audit: ['invoices', 'before', 'desk', 'accruals', 'cards', 'diesel', 'shouldcost', 'fx', 'dnd', 'papers', 'bills', 'claims', 'recoveries', 'eucarbon', 'billing', 'pay', 'acct', 'comply', 'prospect'],
  orders: ['orders', 'loads', 'oneplan', 'booking', 'shared', 'trips', 'replan', 'parcels', 'carriers', 'quotes', 'market', 'space', 'loading', 'stock', 'lanecost', 'landed', 'returns', 'brandreturns', 'instructions'],
  analytics: ['dash', 'tree', 'digest', 'changes', 'dq', 'fc', 'targets', 'peers', 'providers', 'explore', 'sql', 'explain', 'factors', 'month', 'demand', 'supply', 'desk', 'ibp', 'money', 'horizon', 'stockpolicy', 'quality', 'capa', 'opps', 'carriers', 'tenders', 'serve', 'spend', 'budget', 'ownindex', 'board', 'process', 'value', 'co2', 'cbam', 'contracts', 'soe', 'lifecycle', 'report', 'gen', 'apps', 'ml'],
  network: ['map', 'lanes', 'master', 'docks', 'warehouse', 'storage', 'partners', 'suppliers', 'risk'],
  clients: ['tracking', 'notices', 'weekly', 'log', 'contract', 'review'],
  ops: ['room', 'agents', 'teach', 'year'],
};

/** What a path's home counts under "What needs you now". Each is read by the home page from the same data and
 *  the same filter as the screen it opens (its badge or tab count), never worked out a second way. */
export type NeedId = 'agents' | 'breached' | 'exceptions' | 'mine' | 'handovers' | 'staged' | 'plans' | 'radar' | 'loads' | 'invoices' | 'clientInvoices' | 'claims' | 'dnd' | 'renewals' | 'evolution' | 'blocked';
export const NEEDS: Record<NeedId, { label: string; app: AppId; tab?: string; none: string }> = {
  breached: { label: 'Exceptions past their deadline', app: 'exceptions', none: 'No exception is past its deadline.' },
  exceptions: { label: 'Open exceptions', app: 'exceptions', none: 'No open exceptions.' },
  mine: { label: 'Open with me', app: 'mywork', none: 'Nothing is assigned to you.' },
  handovers: { label: 'Handovers waiting for you', app: 'mywork', none: 'No handover is waiting.' },
  staged: { label: 'Intake waiting for a person', app: 'intake', none: 'Nothing waits in intake.' },
  agents: { label: 'Agent proposals waiting for a decision', app: 'ops', tab: 'agents', none: 'No agent waits for a decision.' },
  plans: { label: 'Ops room plans waiting for a decision', app: 'ops', none: 'No plan waits for a decision.' },
  radar: { label: 'Radar warnings', app: 'radar', none: 'No radar warnings.' },
  loads: { label: 'Loads being planned, tendered or covered', app: 'orders', tab: 'loads', none: 'No load is in progress.' },
  invoices: { label: 'Carrier invoices to review', app: 'audit', tab: 'invoices', none: 'No carrier invoice waits for review.' },
  clientInvoices: { label: 'Client invoices to approve', app: 'audit', tab: 'billing', none: 'No client invoice waits for approval.' },
  claims: { label: 'Open claims against carriers', app: 'audit', tab: 'claims', none: 'No open claims.' },
  dnd: { label: 'Containers within 2 days of demurrage or detention', app: 'audit', tab: 'dnd', none: 'No container is close to its free time running out.' },
  renewals: { label: 'Client contracts due for renewal', app: 'clients', tab: 'contract', none: 'No client contract is due for renewal.' },
  evolution: { label: 'Self-written modules waiting for promotion', app: 'evolution', none: 'No module waits for promotion.' },
  blocked: { label: 'Carriers blocked for a lapsed document', app: 'network', tab: 'partners', none: 'No carrier is blocked.' },
};

export interface PathDef {
  id: PathId;
  label: string;
  blurb: string;
  /** apps in the left bar, in order for the job; Home comes first for every path but Everything */
  apps: AppId[];
  /** tabs kept in front, per app; an app not listed here shows all its tabs */
  tabs: Partial<Record<AppId, string[]>>;
  /** what the home page counts, most urgent first */
  needs: NeedId[];
  /** Academy track ids that teach this job */
  tracks: string[];
  /** process pages and other places worth a link from the home page */
  links: { label: string; app: AppId; tab?: string }[];
}

const ALL_NEEDS = Object.keys(NEEDS) as NeedId[];

export const PATHS: PathDef[] = [
  {
    id: 'operations',
    label: 'Operations',
    blurb: 'Run shipments day to day: the control tower, exceptions, orders and trips, intake and the ops room.',
    apps: ['home', 'tower', 'mywork', 'exceptions', 'shipments', 'intake', 'orders', 'ops', 'radar', 'globe', 'clients', 'processes'],
    tabs: {
      orders: ['orders', 'loads', 'oneplan', 'booking', 'shared', 'trips', 'replan', 'parcels', 'loading', 'returns', 'brandreturns', 'instructions'],
      clients: ['tracking', 'notices', 'weekly', 'log'],
    },
    needs: ['breached', 'mine', 'handovers', 'exceptions', 'staged', 'plans', 'agents', 'radar', 'loads'],
    tracks: ['first-day', 'tower', 'road', 'ocean-air'],
    links: [
      { label: 'Process map: the paths shipments actually took', app: 'analytics', tab: 'process' },
      { label: 'Docks and appointments', app: 'network', tab: 'docks' },
      { label: 'Your apps: small screens made for your team', app: 'analytics', tab: 'apps' },
      { label: 'Customs papers: imports with something missing before they arrive', app: 'audit', tab: 'papers' },
      { label: 'Bills of lading at arrival: surrendered or not', app: 'audit', tab: 'bills' },
    ],
  },
  {
    id: 'planning',
    label: 'Planning',
    blurb: 'Plan ahead: demand and supply, forecasts, stock, network design, the twin and what-ifs.',
    apps: ['home', 'analytics', 'processes', 'orders', 'twin', 'network', 'radar', 'tower'],
    tabs: {
      analytics: ['demand', 'soe', 'supply', 'desk', 'ibp', 'stockpolicy', 'money', 'horizon', 'fc', 'targets', 'month', 'quality', 'explore', 'sql', 'gen', 'apps', 'process', 'ml'],
      orders: ['space', 'stock', 'lanecost', 'landed', 'oneplan', 'trips', 'replan', 'loading'],
      network: ['map', 'lanes', 'warehouse', 'storage', 'docks', 'suppliers'],
    },
    needs: ['plans', 'radar', 'loads'],
    tracks: ['analytics-planning'],
    links: [
      { label: 'Demand planning', app: 'analytics', tab: 'demand' },
      { label: 'S&OE weekly bridge', app: 'analytics', tab: 'soe' },
      { label: 'Inventory policy', app: 'analytics', tab: 'stockpolicy' },
      { label: 'Supply planning', app: 'analytics', tab: 'supply' },
      { label: 'Planning desk', app: 'analytics', tab: 'desk' },
      { label: 'IBP monthly cycle', app: 'analytics', tab: 'ibp' },
      { label: 'Plan in money against budget', app: 'analytics', tab: 'money' },
      { label: 'Long horizon', app: 'analytics', tab: 'horizon' },
      { label: 'Process map', app: 'analytics', tab: 'process' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    blurb: 'Check carrier invoices and recover what is owed, pay carriers, bill clients, export to accounts and watch cost.',
    apps: ['home', 'audit', 'analytics', 'orders'],
    tabs: {
      audit: ['invoices', 'before', 'desk', 'accruals', 'cards', 'diesel', 'shouldcost', 'fx', 'dnd', 'claims', 'recoveries', 'eucarbon', 'billing', 'pay', 'acct', 'prospect'],
      analytics: ['dash', 'spend', 'budget', 'money', 'serve', 'opps', 'contracts', 'month', 'ownindex', 'value', 'explain'],
      orders: ['quotes', 'lanecost', 'landed'],
    },
    needs: ['invoices', 'clientInvoices', 'claims', 'dnd'],
    tracks: ['money'],
    links: [
      { label: 'Cost to serve', app: 'analytics', tab: 'serve' },
      { label: 'Freight spend', app: 'analytics', tab: 'spend' },
      { label: 'Processes: procure to pay, order to cash, freight audit', app: 'processes' },
    ],
  },
  {
    id: 'commercial',
    label: 'Commercial and client management',
    blurb: 'Look after clients: updates and reviews, contracts, quotes, tenders and rates, and the value delivered.',
    apps: ['home', 'clients', 'analytics', 'orders', 'audit', 'tower'],
    tabs: {
      analytics: ['report', 'value', 'contracts', 'lifecycle', 'tenders', 'carriers', 'serve', 'peers', 'providers'],
      orders: ['quotes', 'market', 'carriers'],
      audit: ['billing', 'cards', 'prospect'],
    },
    needs: ['renewals', 'clientInvoices'],
    tracks: ['clients-carriers'],
    links: [
      { label: 'Value delivered', app: 'analytics', tab: 'value' },
      { label: 'Client report pack', app: 'analytics', tab: 'report' },
      { label: 'Contracts: renewals, obligations and missed value', app: 'analytics', tab: 'contracts' },
      { label: 'Client lifecycle: design to run, QBRs and change requests', app: 'analytics', tab: 'lifecycle' },
    ],
  },
  {
    id: 'sustainability',
    label: 'Sustainability',
    blurb: 'Emissions by client, lane and mode, targets and pathways, BRSR and CBAM reporting.',
    apps: ['home', 'analytics', 'twin', 'network', 'audit'],
    tabs: {
      analytics: ['co2', 'cbam', 'targets'],
      audit: ['eucarbon', 'recoveries'],
      network: ['map', 'lanes'],
    },
    needs: [],
    tracks: ['money'],
    links: [
      { label: 'Emissions, targets, pathways and BRSR', app: 'analytics', tab: 'co2' },
      { label: 'CBAM pack', app: 'analytics', tab: 'cbam' },
      { label: 'EU carbon surcharges on ocean freight', app: 'audit', tab: 'eucarbon' },
    ],
  },
  {
    id: 'risk',
    label: 'Risk and quality',
    blurb: 'See trouble coming and learn from it: the radar, stress tests, supplier risk, claims, compliance and data quality.',
    apps: ['home', 'radar', 'exceptions', 'twin', 'network', 'analytics', 'audit'],
    tabs: {
      network: ['suppliers', 'risk', 'partners', 'map'],
      analytics: ['changes', 'dq', 'quality', 'capa', 'factors', 'ml'],
      audit: ['claims', 'comply', 'dnd', 'papers', 'bills', 'recoveries'],
    },
    needs: ['radar', 'breached', 'claims', 'dnd', 'blocked'],
    tracks: ['tower'],
    links: [
      { label: 'Data quality', app: 'analytics', tab: 'dq' },
      { label: 'What changed this week', app: 'analytics', tab: 'changes' },
      { label: 'Risk and resilience: register, playbooks and stress tests', app: 'network', tab: 'risk' },
      { label: 'Quality improvement: cases, actions and effectiveness checks', app: 'analytics', tab: 'capa' },
    ],
  },
  {
    id: 'admin',
    label: 'Administration',
    blurb: 'Set the OS up: master data and partners, people and roles, inputs, data sharing and security.',
    apps: ['home', 'data', 'network', 'intake', 'evolution'],
    tabs: {
      network: ['master', 'partners', 'docks', 'warehouse'],
    },
    needs: ['staged', 'evolution', 'blocked'],
    tracks: ['admin'],
    links: [{ label: 'Master data', app: 'network', tab: 'master' }],
  },
  {
    id: 'executive',
    label: 'Executive',
    blurb: 'The whole business on a page: measures with their ranges, processes, risks and the decisions waiting.',
    apps: ['home', 'tower', 'analytics', 'processes', 'radar', 'globe', 'ops'],
    tabs: {
      analytics: ['dash', 'tree', 'digest', 'changes', 'targets', 'value', 'process', 'board', 'money'],
    },
    needs: ['breached', 'plans', 'clientInvoices', 'renewals', 'radar'],
    tracks: ['analytics-planning'],
    links: [
      { label: 'Dashboard: measures with their ranges', app: 'analytics', tab: 'dash' },
      { label: 'Processes: one card per process, with live status', app: 'processes' },
      { label: 'KPI tree', app: 'analytics', tab: 'tree' },
    ],
  },
  {
    id: 'everything',
    label: 'Everything',
    blurb: 'Every app and every tab, as before paths. For people who use the whole OS.',
    apps: APPS.filter((a) => a !== 'home' && a !== 'academy'),
    tabs: {},
    needs: ALL_NEEDS,
    tracks: [],
    links: [{ label: 'Process map', app: 'analytics', tab: 'process' }],
  },
];

export type TeamKind = '4pl' | 'shipper';
/** A shipper team (#494) runs its own freight: no clients to bill, quote or update. Its paths drop those apps and
 *  tabs, and the Commercial path, which is about clients. Mirrors the hide table of the shipper edition. */
export const SHIPPER_HIDDEN: { apps: AppId[]; tabs: Partial<Record<AppId, string[]>>; paths: PathId[] } = {
  apps: ['clients'],
  tabs: { audit: ['billing', 'prospect'], analytics: ['serve', 'value', 'report'], orders: ['quotes', 'shared'], ops: ['year'] },
  paths: ['commercial'],
};
const SHIPPER_NEEDS_HIDDEN: NeedId[] = ['clientInvoices', 'renewals'];

function forShipper(p: PathDef): PathDef {
  const tabs: PathDef['tabs'] = {};
  for (const [app, ids] of Object.entries(p.tabs) as [AppId, string[]][]) tabs[app] = ids.filter((t) => !(SHIPPER_HIDDEN.tabs[app] ?? []).includes(t));
  return {
    ...p,
    apps: p.apps.filter((a) => !SHIPPER_HIDDEN.apps.includes(a)),
    tabs,
    needs: p.needs.filter((n) => !SHIPPER_NEEDS_HIDDEN.includes(n) && !SHIPPER_HIDDEN.apps.includes(NEEDS[n].app)),
    links: p.links.filter((l) => !SHIPPER_HIDDEN.apps.includes(l.app) && !(l.tab && (SHIPPER_HIDDEN.tabs[l.app] ?? []).includes(l.tab))),
  };
}
export const SHIPPER_PATHS: PathDef[] = PATHS.filter((p) => !SHIPPER_HIDDEN.paths.includes(p.id)).map(forShipper);

/** The paths a team of this kind can choose from. */
export const pathsFor = (kind: TeamKind = '4pl'): PathDef[] => (kind === 'shipper' ? SHIPPER_PATHS : PATHS);
export const pathById = (id: string, kind: TeamKind = '4pl'): PathDef | undefined => pathsFor(kind).find((p) => p.id === id);
export const isPathId = (x: unknown): x is PathId => PATHS.some((p) => p.id === x);

/** The path that matches each role under "Start here" (#544), when nobody has chosen or set one. */
export const ROLE_PATH: Record<TourRole, PathId> = { operations: 'operations', finance: 'finance', management: 'executive', admin: 'admin' };

// ---- projection ----

type Ev = { type: string; actor: string; recordedAt: number } & Record<string, unknown>;
export interface PathState {
  /** each person's own choice, latest wins (an empty list means "follow the defaults") */
  mine: Map<string, { paths: PathId[]; at: number }>;
  /** an admin's default per role chosen under "Start here", and per person */
  byRole: Map<string, { paths: PathId[]; by: string; at: number }>;
  byPerson: Map<string, { paths: PathId[]; by: string; at: number }>;
}

const cleanPaths = (x: unknown): PathId[] => (Array.isArray(x) ? [...new Set(x.filter(isPathId))] : []);

export function projectPaths(events: readonly { type: string; recordedAt: number; actor: string }[]): PathState {
  const s: PathState = { mine: new Map(), byRole: new Map(), byPerson: new Map() };
  for (const e0 of events) {
    const e = e0 as Ev;
    if (e.type === 'PATHS_CHOSEN') {
      const was = s.mine.get(e.actor);
      if (!was || e.recordedAt >= was.at) s.mine.set(e.actor, { paths: cleanPaths(e.paths), at: e.recordedAt });
    } else if (e.type === 'PATH_DEFAULT_SET') {
      const key = String(e.key ?? '');
      const map = e.scope === 'role' ? s.byRole : e.scope === 'person' ? s.byPerson : null;
      if (!map || !key) continue;
      const was = map.get(key);
      if (was && e.recordedAt < was.at) continue;
      const paths = e.paths === null ? [] : cleanPaths(e.paths);
      map.set(key, { paths, by: e.actor, at: e.recordedAt });
    }
  }
  return s;
}

export type PathSource = 'mine' | 'person' | 'role' | 'start' | 'none';
export const SOURCE_TEXT: Record<PathSource, string> = {
  mine: 'Your own choice.',
  person: 'Set for you by an admin.',
  role: 'Your role’s default, set by an admin.',
  start: 'From the role you picked under “Start here”.',
  none: 'Nothing chosen yet, so you see everything.',
};

/** The paths a person works in, and where that came from. Paths a team of this kind does not have are dropped. */
export function resolvePaths(state: PathState, me: string, role: TourRole | undefined, kind: TeamKind = '4pl'): { paths: PathId[]; source: PathSource } {
  const have = new Set(pathsFor(kind).map((p) => p.id));
  const keep = (ps: PathId[]) => ps.filter((p) => have.has(p));
  const mine = keep(state.mine.get(me)?.paths ?? []);
  if (mine.length) return { paths: mine, source: 'mine' };
  const person = keep(state.byPerson.get(me)?.paths ?? []);
  if (person.length) return { paths: person, source: 'person' };
  const byRole = role ? keep(state.byRole.get(role)?.paths ?? []) : [];
  if (byRole.length) return { paths: byRole, source: 'role' };
  if (role && have.has(ROLE_PATH[role])) return { paths: [ROLE_PATH[role]], source: 'start' };
  return { paths: [], source: 'none' };
}

/** The path in use: the one last switched to if it is still one of the person's, else their first, else Everything. */
export const activePath = (paths: readonly PathId[], last: string | null | undefined): PathId => (last && paths.includes(last as PathId) ? (last as PathId) : (paths[0] ?? 'everything'));

/** The apps in the left bar for a path (null: every app, as before paths). */
export function railApps(id: PathId, kind: TeamKind = '4pl'): AppId[] | null {
  if (id === 'everything') return null;
  return pathById(id, kind)?.apps ?? null;
}

/** An app's tabs split into those in front and those behind "More". The open tab always stays in front. */
export function splitTabs<T extends string>(id: PathId, app: AppId, tabs: readonly T[], open?: string, kind: TeamKind = '4pl'): { front: T[]; more: T[] } {
  const keep = pathById(id, kind)?.tabs[app];
  if (!keep || id === 'everything') return { front: [...tabs], more: [] };
  const front = tabs.filter((t) => keep.includes(t) || t === open);
  if (!front.length) return { front: [...tabs], more: [] };
  return { front, more: tabs.filter((t) => !front.includes(t)) };
}

/** Why an admin's default cannot be saved, or null. */
export function defaultError(scope: string, key: string, paths: readonly string[], kind: TeamKind = '4pl'): string | null {
  if (scope !== 'role' && scope !== 'person') return 'Choose a role or a person.';
  if (!key.trim()) return scope === 'role' ? 'Choose a role.' : 'Choose a person.';
  const have = new Set(pathsFor(kind).map((p) => p.id));
  if (paths.some((p) => !have.has(p as PathId))) return 'One of the paths is not one this team has.';
  return null;
}
