// Paths in the frame (#729): which path a person is on, the switch in the top bar, and the "More" menu for tabs a
// path keeps out of the way. The list of paths itself is kernel/paths.ts. Small, because it is in the first file.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { activePath, isPathId, pathById, pathsFor, projectPaths, resolvePaths, splitTabs, type AppId, type PathDef, type PathId, type PathSource, type PathState, type TeamKind } from '@/kernel/paths';
import { isTourRole, myTourRole, type TourRole } from '@/kernel/tourroles';
import { cx } from './bits';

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
  return splitTabs(p.view, app, ids, open, p.kind);
}

/** An app's tabs on a narrow window (#807): a long row of tabs would wrap over most of the screen, so below 768 px they are
 *  one list, those outside the path under "More". Give the row of buttons `max-md:hidden` beside it. */
export function TabSelect<T extends string>({ front, more, open, label, onTab }: { front: readonly T[]; more: readonly T[]; open: T; label: (t: T) => string; onTab: (t: T) => void }) {
  const options = (ts: readonly T[]) =>
    ts.map((t) => (
      <option key={t} value={t}>
        {label(t)}
      </option>
    ));
  return (
    <select value={open} onChange={(e) => onTab(e.target.value as T)} aria-label="Tab" className="h-8 w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] font-medium sm:text-[13px] md:hidden">
      {options(front)}
      {more.length > 0 && <optgroup label="More">{options(more)}</optgroup>}
    </select>
  );
}

/** The "More" button for tabs the path keeps out of the way. Renders nothing when there are none. */
export function MoreTabs<T extends string>({ more, label, onTab }: { more: readonly T[]; label: (t: T) => string; onTab: (t: T) => void }) {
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
  if (!more.length) return null;
  return (
    <div className="relative" ref={box}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Tabs outside your path"
        className="h-7 whitespace-nowrap rounded-[4px] px-2.5 text-[12.5px] text-muted hover:bg-hover"
      >
        More ({more.length}) ▾
      </button>
      {open && (
        <div role="menu" aria-label="More tabs" className="absolute left-0 top-8 z-40 min-w-[200px] rounded-[5px] border border-line bg-raise py-1 shadow-lg">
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
        <span className="text-muted max-sm:hidden">Path:</span> <span className="font-medium">{short(p.active)}</span> ▾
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
              <div className="text-[11.5px] leading-[1.3] text-muted">{d.blurb}</div>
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
