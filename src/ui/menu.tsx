// The team's menu in the frame (#1406): the apps the bar shows, and the line on a hidden app that adds it back in one
// click. What is hidden and why is kernel/menu.ts; an admin sets it on Home (TeamMenu.tsx). Small, because it is in the
// first file.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { hiddenApps, MENU_APPS, menuEvent, menuRail, teamMenu, type TeamMenu } from '@/kernel/menu';
import { APP_LABEL, type AppId, type PathId } from '@/kernel/paths';
import { Btn } from './bits';

const CHANGED = 'fourpl-menu-added';
const readAdded = (key: string): AppId[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? MENU_APPS.filter((a) => v.includes(a)) : [];
  } catch {
    return [];
  }
};

export interface MenuApi {
  menu: TeamMenu | null;
  /** hidden by the team's menu and not added back by this person */
  hidden: AppId[];
  added: AppId[];
  /** put an app back for this person only (kept in this browser), or take it out again */
  add: (a: AppId) => void;
  drop: (a: AppId) => void;
  /** put an app back for the whole team; only when `canSet` */
  addForTeam: (a: AppId) => Promise<void>;
  canSet: boolean;
}

export function useTeamMenu(): MenuApi {
  const k = useKernelData();
  const actions = useKernelActions();
  const key = `fourpl.menu.${k.workspace}:${k.me}`;
  const ready = k.status === 'ready';
  const menu = useMemo(() => (ready ? teamMenu(k.events, { live: k.workspace === 'live', kind: k.teamKind }) : null), [ready, k.events, k.workspace, k.teamKind]);
  const [added, setAdded] = useState(() => readAdded(key));
  // the bar, a screen's note and the search box each hold their own copy: a change in one reaches the others
  useEffect(() => {
    const on = () => setAdded(readAdded(key));
    on();
    window.addEventListener(CHANGED, on);
    return () => window.removeEventListener(CHANGED, on);
  }, [key]);
  const keep = useCallback(
    (next: AppId[]) => {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* storage unavailable */
      }
      window.dispatchEvent(new Event(CHANGED));
    },
    [key],
  );
  const canSet = k.can('PATH_DEFAULT_SET');
  return useMemo(
    () => ({
      menu,
      added,
      hidden: hiddenApps(menu, k.teamKind, added),
      add: (a) => keep([...added.filter((x) => x !== a), a]),
      drop: (a) => keep(added.filter((x) => x !== a)),
      addForTeam: async (a) => {
        if (menu) await actions.record(menuEvent({ package: menu.package, apps: MENU_APPS.filter((x) => x === a || menu.apps.includes(x)) }), 'paths', `menu:${Date.now()}`);
      },
      canSet,
    }),
    [menu, added, keep, k.teamKind, actions, canSet],
  );
}

/** For the frame: the menu, and the bar's apps for the path in view. A tour or lesson shows every app. */
export function useMenu(path: { view: PathId; suspended: boolean }): MenuApi & { rail: AppId[] | null } {
  const m = useTeamMenu();
  const { teamKind } = useKernelData();
  return useMemo(() => ({ ...m, hidden: path.suspended ? [] : m.hidden, rail: menuRail(path.suspended ? null : m.menu, path.view, teamKind, m.added) }), [m, path.suspended, path.view, teamKind]);
}

/** On an app the menu leaves out, however it was opened: what that means, and one click to put it in the bar. */
export function OffMenuNote({ menu, route }: { menu: MenuApi; route: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const app = route as AppId;
  if (!menu.hidden.includes(app)) return null;
  return (
    <div role="note" aria-label="Not in your menu" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-panel px-5 py-1.5 text-small">
      <span className="text-muted">{APP_LABEL[app]} is not in your team’s menu. It works as usual here.</span>
      <Btn kind="line" onClick={() => menu.add(app)}>
        Add to my menu
      </Btn>
      {menu.canSet && (
        <Btn onClick={() => void menu.addForTeam(app).then(() => setProblem(null), (e) => setProblem(String((e as Error).message ?? e)))}>Add for the team</Btn>
      )}
      {problem && (
        <span role="alert" className="text-red">
          {problem}
        </span>
      )}
    </div>
  );
}
