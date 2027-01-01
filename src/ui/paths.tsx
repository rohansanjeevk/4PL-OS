// Paths in the frame (#729): which path a person is on, the switch in the top bar, and the "More" menu for tabs a
// path keeps out of the way. The list of paths itself is kernel/paths.ts. Small, because it is in the first file.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { activePath, isPathId, pathById, pathsFor, projectPaths, resolvePaths, splitTabs, type AppId, type PathDef, type PathId, type PathSource, type PathState, type TeamKind } from '@/kernel/paths';
import { isTourRole, myTourRole, type TourRole } from '@/kernel/tourroles';
import { menuTabs, pathBlurb } from '@/kernel/menu';
import { Chevron, cx } from './bits';
import { useTeamMenu } from './menu';

export interface PathApi {
  kind: TeamKind;
  available: PathDef[];
  /** the paths the person works in (empty: none chosen, so Everything) */
  paths: PathId[];
  source: PathSource;
  /** the path switched to */
  active: PathId;
  /** what the rail and tabs follow: Everything while a tour or lesson is open, so they reach every control */
  view: PathId;
  suspended: boolean;
  role: TourRole | undefined;
  state: PathState;
  switchTo: (id: PathId) => void;
  choose: (ids: PathId[]) => Promise<void>;
}

const EMPTY: PathState = { mine: new Map(), byRole: new Map(), byPerson: new Map() };
const FALLBACK: PathApi = {
  kind: '4pl',
  available: pathsFor('4pl'),
  paths: [],
  source: 'none',
  active: 'everything',
  view: 'everything',
  suspended: false,
  role: undefined,
  state: EMPTY,
  switchTo: () => undefined,
  choose: async () => undefined,
};
export const PathCtx = createContext<PathApi | null>(null);
export const usePaths = (): PathApi => useContext(PathCtx) ?? FALLBACK;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, v: string) => {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* storage unavailable */
  }
};

/** The frame's path state. The choice and the admin's defaults are events; the path last switched to, and a
 *  viewer's choice (a viewer cannot write events), are kept in this browser. */
export function usePathState(suspended: boolean): PathApi {
  const k = useKernelData();
  const actions = useKernelActions();
  const kind: TeamKind = (k as { teamKind?: string }).teamKind === 'shipper' ? 'shipper' : '4pl';
  const state = useMemo(() => projectPaths(k.events), [k.events]);
  // the role from "Start here": the event, else this browser's copy (ui/StartHere.tsx keeps the same key)
  const localRole = read(`fourpl-tour-role:${k.me}`);
  const role = myTourRole(k.events, k.me)?.role ?? (isTourRole(localRole) ? localRole : undefined);
  const canWrite = k.can('PATHS_CHOSEN');
  const [localMine, setLocalMine] = useState<PathId[]>(() => {
    try {
      const v = JSON.parse(read(`fourpl-paths:${k.me}`) ?? '[]');
      return Array.isArray(v) ? v.filter(isPathId) : [];
    } catch {
      return [];
    }
  });
  const withLocal: PathState = canWrite || !localMine.length ? state : { ...state, mine: new Map(state.mine).set(k.me, { paths: localMine, at: Date.now() }) };
  const { paths, source } = resolvePaths(withLocal, k.me, role, kind);
  const [last, setLast] = useState<string | null>(() => read(`fourpl-path:${k.me}`));
  const active = activePath(paths, last);
  const pathsRef = useRef(paths);
  pathsRef.current = paths;

  const choose = useCallback(
    async (ids: PathId[]) => {
      const clean = [...new Set(ids.filter(isPathId))];
      setLocalMine(clean);
      write(`fourpl-paths:${k.me}`, JSON.stringify(clean));
      if (canWrite) await actions.record({ type: 'PATHS_CHOSEN', paths: clean }, 'paths', `${k.me}:${Date.now()}`);
    },
    [k.me, canWrite, actions],
  );
  const switchTo = useCallback(
    (id: PathId) => {
      setLast(id);
      write(`fourpl-path:${k.me}`, id);
      // a path picked that is not yet one of the person's becomes one, so it stays in the switch
      if (!pathsRef.current.includes(id)) void choose([...pathsRef.current, id]).catch(() => undefined);
    },
    [k.me, choose],
  );
  return useMemo(
    () => ({ kind, available: pathsFor(kind), paths, source, active, view: suspended ? 'everything' : active, suspended, role, state, switchTo, choose }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, paths.join(), source, active, suspended, role, state, switchTo, choose],
  );
}

// ---- opening a tab from elsewhere (a path's home) ----

let pendingTab: { app: AppId; tab: string } | null = null;
const tabBus = new EventTarget();
/** Ask an app to open one of its tabs; the app takes it when it mounts, or at once if it is open. */
export function openTab(app: AppId, tab: string) {
  pendingTab = { app, tab };
  tabBus.dispatchEvent(new Event('tab'));
}

/**
 * An app's tabs for the path in view: those in front and those behind "More". Also takes a tab asked for by
 * `openTab`. `ids` is the app's full list of tab ids.
 */
export function usePathTabs<T extends string>(app: AppId, ids: readonly T[], open: T, setTab: (t: T) => void): { front: T[]; more: T[] } {
  const p = usePaths();
  const set = useRef(setTab);
  set.current = setTab;
  const idsRef = useRef(ids);
  idsRef.current = ids;
  useEffect(() => {
    const take = () => {
      if (pendingTab?.app !== app) return;
      const t = pendingTab.tab as T;
      pendingTab = null;
      if (idsRef.current.includes(t)) set.current(t);
    };
    take();
    tabBus.addEventListener('tab', take);
    return () => tabBus.removeEventListener('tab', take);
  }, [app]);
  const { menu } = useTeamMenu();
  return menuTabs(p.suspended ? null : menu, app, splitTabs(p.view, app, ids, open, p.kind), open);
}

/** Which tabs belong together, in the order they are listed. A tab named in no group is listed last, under "Other". */
export const TAB_GROUPS: Partial<Record<AppId, readonly (readonly [string, readonly string[]])[]>> = {
  analytics: [
    ['Overview', ['dash', 'tree', 'changes', 'digest', 'board', 'value']],
    ['Performance', ['targets', 'peers', 'providers', 'carriers', 'tenders', 'process', 'opps', 'capa']],
    ['Planning', ['ibp', 'desk', 'demand', 'supply', 'stockpolicy', 'money', 'horizon', 'soe', 'fc', 'quality']],
    ['Predict', ['ml']],
    ['Cost', ['spend', 'budget', 'serve', 'ownindex', 'month']],
    ['Clients', ['lifecycle', 'contracts', 'report']],
    ['Carbon', ['co2', 'cbam']],
    ['Explore the data', ['explore', 'explain', 'factors', 'sql', 'gen', 'apps', 'dq']],
  ],
  audit: [
    ['Carrier bills', ['invoices', 'prospect', 'before', 'desk', 'accruals', 'dnd', 'claims', 'recoveries', 'eucarbon']],
    ['Rates', ['cards', 'diesel', 'shouldcost', 'fx']],
    ['Clients', ['billing']],
    ['Payments and records', ['pay', 'acct', 'comply', 'papers', 'bills']],
  ],
  orders: [
    ['Orders and loads', ['orders', 'loads', 'oneplan', 'booking', 'shared', 'trips', 'replan', 'loading', 'parcels', 'instructions']],
    ['Carriers and prices', ['carriers', 'quotes', 'market', 'space']],
    ['Stock', ['stock', 'lanecost', 'landed']],
    ['Returns', ['returns', 'brandreturns']],
  ],
  evolution: [['Evolution', ['overview', 'versions', 'data', 'strategy']]],
};
function grouped<T extends string>(app: AppId, tabs: readonly T[]): [string, T[]][] {
  const groups = TAB_GROUPS[app] ?? [];
  const known = new Set(groups.flatMap(([, ts]) => ts));
  return [...groups.map(([g, ts]): [string, T[]] => [g, ts.filter((t): t is T => tabs.includes(t as T))]), ['Other', tabs.filter((t) => !known.has(t))] as [string, T[]]].filter(([, ts]) => ts.length > 0);
}

/** An app's tabs (#826), one set of buttons at every size: a grouped list down the side from 1280 px, a wrapping row
 *  below that, and one drop-down below 768 px (#807), since a row would cover most of a phone. Put it first in a
 *  `flex-col xl:flex-row` box with the screen after it. `note` stays in view with the tabs. */
export function TabNav<T extends string>({ app, front, more, open, label, onTab, note, name }: { app: AppId; front: readonly T[]; more: readonly T[]; open: T; label: (t: T) => string; onTab: (t: T) => void; note?: string; name: string }) {
  const groups = grouped(app, front);
  const nav = useRef<HTMLElement>(null);
  // a tab opened from another screen may be further down the list
  useEffect(() => {
    const b = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!b || !nav.current) return;
    const n = nav.current.getBoundingClientRect();
    const r = b.getBoundingClientRect();
    if (r.bottom > n.bottom || r.top < n.top) nav.current.scrollTop += r.top - n.top - n.height / 2;
  }, [open]);
  return (
    <nav ref={nav} aria-label={name} className="shrink-0 border-b border-line bg-panel px-5 py-2 scroll-y xl:w-[212px] xl:border-b-0 xl:border-r xl:px-2.5 xl:py-3">
      <select value={open} onChange={(e) => onTab(e.target.value as T)} aria-label="Tab" className="h-8 w-full rounded-control border border-line bg-raise px-2 text-[16px] font-medium sm:text-body md:hidden">
        {groups.map(([g, ts]) => (
          <optgroup key={g} label={g}>
            {ts.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </optgroup>
        ))}
        {more.length > 0 && (
          <optgroup label="More">
            {more.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {/* the row below is hidden on a phone, and its note must not go with it (#1513) */}
      {note && <p className="mt-1.5 text-small text-muted md:hidden">{note}</p>}
      <div className="flex flex-wrap items-center gap-1 max-md:hidden xl:flex-col xl:flex-nowrap xl:items-stretch xl:gap-4">
        {groups.map(([g, ts]) => (
          <div key={g} className="contents xl:block">
            <div data-tab-group className="hidden px-2.5 pb-1 text-label font-semibold text-muted xl:block">
              {g}
            </div>
            {ts.map((t) => (
              <button
                key={t}
                onClick={() => onTab(t)}
                aria-current={open === t ? 'page' : undefined}
                className={cx('min-h-7 rounded-control px-2.5 text-left text-body max-xl:whitespace-nowrap xl:block xl:w-full xl:py-1 xl:leading-tight', open === t ? 'bg-ink text-bg' : 'hover:bg-hover')}
              >
                {label(t)}
              </button>
            ))}
          </div>
        ))}
        <MoreTabs more={more} label={label} onTab={onTab} />
        {note && <p className="text-small text-muted max-xl:ml-auto xl:border-t xl:border-line xl:px-2.5 xl:pt-3">{note}</p>}
      </div>
    </nav>
  );
}

/** The tabs of an app with eight or fewer (#826): one row in the look of `TabNav`, since these screens need the width
 *  for a map or a chart, and one drop-down below 768 px. With `tablist` the buttons carry the tab role. */
export function TabRow<T extends string>({ tabs, more = [], open, onTab, name, note, tablist }: { tabs: readonly (readonly [T, string])[]; more?: readonly T[]; open: T; onTab: (t: T) => void; name: string; note?: string; tablist?: boolean }) {
  const front = tabs.filter(([t]) => !more.includes(t));
  const label = (t: T) => tabs.find(([x]) => x === t)?.[1] ?? t;
  const option = ([t, l]: readonly [T, string]) => (
    <option key={t} value={t}>
      {l}
    </option>
  );
  return (
    <nav aria-label={name} className="shrink-0 border-b border-line bg-panel px-5 py-2">
      <select value={open} onChange={(e) => onTab(e.target.value as T)} aria-label="Tab" className="h-8 w-full rounded-control border border-line bg-raise px-2 text-[16px] font-medium sm:text-body md:hidden">
        {front.map(option)}
        {more.length > 0 && <optgroup label="More">{tabs.filter(([t]) => more.includes(t)).map(option)}</optgroup>}
      </select>
      <div className="flex flex-wrap items-center gap-1 max-md:hidden">
        <div className="contents" role={tablist ? 'tablist' : undefined}>
          {front.map(([t, l]) => (
            <button
              key={t}
              onClick={() => onTab(t)}
              role={tablist ? 'tab' : undefined}
              aria-selected={tablist ? open === t : undefined}
              aria-current={!tablist && open === t ? 'page' : undefined}
              className={cx('h-7 whitespace-nowrap rounded-control px-2.5 text-body', open === t ? 'bg-ink text-bg' : 'hover:bg-hover')}
            >
              {l}
            </button>
          ))}
        </div>
        <MoreTabs more={more} label={label} onTab={onTab} />
        {note && <span className="ml-auto text-small text-muted">{note}</span>}
      </div>
    </nav>
  );
}

/** The "More" button for tabs the path keeps out of the way. Renders nothing when there are none. */
export function MoreTabs<T extends string>({ more, label, onTab }: { more: readonly T[]; label: (t: T) => string; onTab: (t: T) => void }) {
  const [open, setOpen] = useState(false);
  // the tabs are a strip or a side list that scrolls by itself and would cut the menu off, so the menu is placed on the window
  const [at, setAt] = useState<{ left: number; top: number; width: number; maxHeight: number }>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const away = () => setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', away);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', away);
    };
  }, [open]);
  const toggle = () => {
    const b = box.current?.getBoundingClientRect();
    if (b) {
      const [w, h] = [window.innerWidth, window.innerHeight];
      const width = Math.min(more.length > 8 ? 440 : 220, w - 16);
      const whole = Math.ceil(more.length / (more.length > 8 ? 2 : 1)) * 32 + 10;
      const under = h - b.bottom - 12;
      // no room under it, as in the side list of a wide window: beside the button, as far up as the menu needs
      if (under < Math.min(whole, 320) && b.right + width + 16 <= w) {
        const top = Math.max(8, Math.min(b.top, h - whole - 8));
        setAt({ left: b.right + 8, top, width, maxHeight: h - top - 8 });
      } else setAt({ left: Math.max(8, Math.min(b.left, w - width - 8)), top: b.bottom + 4, width, maxHeight: Math.max(160, under) });
    }
    setOpen((o) => !o);
  };
  if (!more.length) return null;
  return (
    <div className="relative" ref={box}>
      <button
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Tabs outside your path or your team’s menu"
        className="h-7 whitespace-nowrap rounded-control px-2.5 text-left text-body text-muted hover:bg-hover xl:w-full"
      >
        More ({more.length}) <Chevron open className="align-[-1px]" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="More tabs"
          style={at}
          className={cx('fixed z-40 overflow-y-auto rounded-card border border-line bg-raise py-1 shadow-float', more.length > 8 && 'grid grid-cols-2')}
        >
          {more.map((t) => (
            <button
              key={t}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onTab(t);
              }}
              className="block w-full px-3 py-1.5 text-left text-[12.5px] hover:bg-hover"
            >
              {label(t)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The path switch in the top bar: the person's paths as one-click buttons, and a menu of every path. */
export function PathSwitch({ onManage }: { onManage: () => void }) {
  const p = usePaths();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const { menu } = useTeamMenu();
  const mine = p.paths.length > 1 ? p.paths : [];
  const label = (id: PathId) => pathById(id, p.kind)?.label ?? id;
  const short = (id: PathId) => (id === 'commercial' ? 'Commercial' : id === 'risk' ? 'Risk' : label(id));
  return (
    <div className="relative flex h-7 items-center max-sm:static" ref={box} role="group" aria-label="Your path">
      {mine.length > 0 && (
        <div className="mr-1 hidden h-7 items-center overflow-hidden rounded-[4px] border border-line text-[12.5px] lg:flex">
          {mine.map((id) => (
            <button
              key={id}
              onClick={() => p.switchTo(id)}
              aria-pressed={p.active === id}
              title={`Switch to the ${label(id)} path`}
              className={cx('h-full px-2', p.active === id ? 'bg-sel font-semibold' : 'text-muted hover:bg-hover')}
            >
              {short(id)}
            </button>
          ))}
        </div>
      )}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Choose a path"
        title={p.suspended ? 'Every app shows while a tour or lesson is open' : 'Paths show only the apps and tabs a job needs'}
        className="h-7 whitespace-nowrap rounded-[4px] border border-line px-2.5 text-[12.5px] hover:bg-hover"
      >
        <span className="text-muted max-sm:hidden">Path:</span> <span className="font-medium">{short(p.active)}</span> <Chevron open className="align-[-1px]" />
      </button>
      {open && (
        <div role="menu" aria-label="Paths" className="scroll-y absolute right-0 top-8 z-50 max-h-[calc(100dvh-60px)] w-[300px] whitespace-normal max-sm:inset-x-2 max-sm:top-full max-sm:max-h-[70dvh] max-sm:w-auto rounded-[5px] border border-line bg-raise py-1 shadow-lg">
          {p.available.map((d) => (
            <button
              key={d.id}
              role="menuitemradio"
              aria-checked={p.active === d.id}
              onClick={() => {
                setOpen(false);
                p.switchTo(d.id);
              }}
              className={cx('block w-full px-3 py-1.5 text-left hover:bg-hover', p.active === d.id && 'bg-sel')}
            >
              <div className="text-[12.5px] font-medium">
                {d.label}
                {p.paths.includes(d.id) && <span className="ml-1.5 text-[11px] font-normal text-muted">one of yours</span>}
              </div>
              <div className="text-[11.5px] leading-[1.3] text-muted">{pathBlurb(d, menu, p.kind)}</div>
            </button>
          ))}
          <div className="mt-1 border-t border-line2 px-3 pb-1 pt-1.5">
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onManage();
              }}
              className="text-[12.5px] font-medium text-ai hover:underline"
            >
              Manage my paths
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
