// A path's home (#729): what needs the person now for their job, the path's apps, the Academy tracks that teach
// it and the process pages it leans on; choosing one's paths; and, for an admin, the default path per role or
// person. The paths themselves are kernel/paths.ts.
import { waitingFor } from '@/kernel/agents/book';
import { awaiting } from '@/kernel/evooverview';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { APP_LABEL, NEEDS, defaultError, pathById, SOURCE_TEXT, type AppId, type NeedId, type PathId } from '@/kernel/paths';
import { pathBlurb } from '@/kernel/menu';
import { TOUR_ROLES } from '@/kernel/tourroles';
import { isBreached } from '@/kernel/rules';
import { groupedCount } from '@/kernel/excgroups';
import { renewals } from '@/kernel/clientcontract';
import { useUi, type Route } from './Shell';
import { openTab, usePaths } from './paths';
import { TeamMenuCard } from './TeamMenu';
import { useTeamMenu } from './menu';
import { useTracks } from './useTracks';
import { Btn, cx } from './bits';

/** The Executive path's one-page view (#800), loaded only when that path is open. */
const ExecHome = lazy(() => import('./ExecHome'));
/** What waits in apps the team's menu leaves out (#1406), loaded only when it leaves some out. */
const HiddenWaiting = lazy(() => import('./HiddenWaiting'));

/**
 * Each count reads the same data with the same filter as the badge or tab it opens (Shell's rail badges, the
 * Audit, Orders, Network and Client updates tabs), so the home never shows a second version of a figure.
 */
export function useNeedCounts(): Record<NeedId, number> {
  const k = useKernel();
  return useMemo(() => {
    const now = Date.now();
    const open = k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged');
    const clientsDue = new Set(renewals(k.clientContracts, now).filter((r) => r.state !== 'ok').map((r) => r.clientId));
    return {
      breached: k.exceptions.filter((x) => isBreached(x, k.now)).length,
      exceptions: groupedCount(open),
      mine: open.filter((x) => x.assignee === k.me).length,
      handovers: k.handovers.filter((h) => h.by !== k.me && (!h.to || h.to === k.me) && !h.readBy.has(k.me) && now - h.at < 3 * 864e5).length,
      staged: k.staging.filter((x) => x.status === 'pending').length,
      plans: k.plans.filter((p) => !p.decided && now - p.createdAt < 3 * 864e5).length,
      agents: waitingFor(k.agentBook).length,
      radar: k.radar?.incidents.length ?? 0,
      loads: [...k.loads.values()].filter((l) => l.status === 'Planning' || l.status === 'Tendering' || l.status === 'Covered').length,
      invoices: k.invoices.filter((i) => i.status === 'Review').length,
      clientInvoices: k.clientInvoices.filter((i) => i.status === 'draft').length,
      claims: k.claims.filter((c) => c.status === 'Open' || c.status === 'Notice given' || c.status === 'Filed').length,
      dnd: k.dnd.filter((b) => b.daysToCharge != null && b.daysToCharge <= 2).length,
      renewals: clientsDue.size,
      evolution: awaiting(k.evo).length,
      blocked: k.blockedCarriers.size,
    };
  }, [k.exceptions, k.now, k.me, k.handovers, k.staging, k.plans, k.agentBook, k.radar, k.loads, k.invoices, k.clientInvoices, k.claims, k.dnd, k.clientContracts, k.evo, k.blockedCarriers]);
}

export function PathHome() {
  const k = useKernel();
  const ui = useUi();
  const p = usePaths();
  const def = pathById(p.active, p.kind) ?? p.available[p.available.length - 1];
  const counts = useNeedCounts();
  const tracks = useTracks();
  const { menu, hidden } = useTeamMenu();
  const open = (app: AppId, tab?: string) => {
    if (tab) openTab(app, tab);
    ui.go(app as Route);
  };
  const waiting = def.needs.filter((n) => counts[n] > 0);
  const clear = def.needs.filter((n) => counts[n] === 0);
  const sim = k.workspace === 'sandbox';
  const myTracks = def.tracks.map((id) => tracks.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t);

  return (
    <div className="scroll-y h-full">
      <div className="mx-auto max-w-[1100px] space-y-4 p-4">
        <header>
          <div className="text-[12px] text-muted">Your path</div>
          <h1 className="text-[18px] font-semibold">{def.label}</h1>
          <p className="text-[13px] text-muted">{pathBlurb(def, menu, p.kind)}</p>
          <p className="mt-1 text-[12px] text-muted">
            {p.source === 'none' && hidden.length ? 'Nothing chosen yet, so you see your team’s whole menu.' : SOURCE_TEXT[p.source]} The search box (Ctrl K) still reaches every screen, {hidden.length ? 'including those your team’s menu leaves out.' : 'and “Everything” shows every app.'}
            {p.suspended && ' A tour or lesson is open, so every app shows in the bar until it closes.'}
          </p>
        </header>

        {def.id === 'executive' && (
          <Suspense fallback={<p className="text-[12.5px] text-muted">Loading the headline measures…</p>}>
            <ExecHome />
          </Suspense>
        )}

        <section aria-label="What needs you now" className="rounded-[5px] border border-line bg-raise p-3">
          <h2 className="text-[14px] font-semibold">What needs you now</h2>
          {sim && <p className="text-[12px] text-amber">Sandbox: these counts are from simulated shipments and practice records.</p>}
          {!def.needs.length ? (
            <p className="mt-1 text-[12.5px] text-muted">Nothing on this path waits in a queue. Start from the screens below.</p>
          ) : (
            <>
              {waiting.length ? (
                <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                  {waiting.map((n) => (
                    <li key={n}>
                      <button onClick={() => open(NEEDS[n].app, NEEDS[n].tab)} className="flex w-full items-center gap-3 rounded-[4px] border border-line bg-panel px-3 py-2 text-left hover:border-ai">
                        <span className={cx('tnum min-w-[2.5ch] text-[18px] font-semibold', n === 'breached' ? 'text-red' : '')}>{counts[n]}</span>
                        <span className="text-[13px]">
                          {NEEDS[n].label}
                          <span className="block text-[11.5px] text-muted">
                            Opens {APP_LABEL[NEEDS[n].app]}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[12.5px] text-ok">Nothing waits for you on this path right now.</p>
              )}
              {clear.length > 0 && waiting.length > 0 && (
                <p className="mt-2 text-[12px] text-muted">Clear: {clear.map((n) => NEEDS[n].none.replace(/\.$/, '').toLowerCase()).join('; ')}.</p>
              )}
            </>
          )}
        </section>

        {hidden.length > 0 && (
          <Suspense fallback={<p className="text-small text-muted">Looking in the apps outside your menu…</p>}>
            <HiddenWaiting hidden={hidden} counts={counts} above={def.needs} />
          </Suspense>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <section aria-label="Screens in this path" className="rounded-[5px] border border-line bg-raise p-3">
            <h2 className="text-[14px] font-semibold">Screens in this path</h2>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {def.apps
                .filter((a) => a !== 'home')
                .map((a) => (
                  <Btn key={a} kind="line" onClick={() => open(a)}>
                    {APP_LABEL[a]}
                  </Btn>
                ))}
            </div>
            {def.links.length > 0 && (
              <>
                <h3 className="mt-3 text-[12.5px] font-semibold">Processes and places</h3>
                <ul className="mt-1 space-y-0.5">
                  {def.links.map((l) => (
                    <li key={l.label}>
                      <button onClick={() => open(l.app, l.tab)} className="text-left text-[12.5px] text-ai hover:underline">
                        {l.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section aria-label="Learn this path" className="rounded-[5px] border border-line bg-raise p-3">
            <h2 className="text-[14px] font-semibold">Learn this path</h2>
            {myTracks.length ? (
              <ul className="mt-1.5 space-y-1.5">
                {myTracks.map((t) => (
                  <li key={t.id} className="text-[12.5px]">
                    <span className="font-medium">{t.title}</span> <span className="text-muted">· {t.lessons.length} lessons</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-[12.5px] text-muted">Every track in the Academy applies.</p>
            )}
            <div className="mt-2">
              <Btn kind="line" onClick={() => ui.go('academy')}>
                Open the Academy
              </Btn>
            </div>
          </section>
        </div>

        <ChoosePaths />
        <TeamMenuCard />
        {k.can('PATH_DEFAULT_SET') && <TeamDefaults />}
      </div>
    </div>
  );
}

/** The person's own paths: several may be ticked, and the switch in the top bar moves between them in one click. */
function ChoosePaths() {
  const p = usePaths();
  const { menu } = useTeamMenu();
  const [picked, setPicked] = useState<PathId[] | null>(null);
  const now = picked ?? (p.source === 'mine' ? p.paths : []);
  const [msg, setMsg] = useState<string | null>(null);
  const toggle = (id: PathId) => setPicked(now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  const save = async (ids: PathId[]) => {
    try {
      await p.choose(ids);
      if (ids.length) p.switchTo(ids[0]);
      setPicked(null);
      setMsg(ids.length ? `Saved. Your paths: ${ids.map((id) => pathById(id, p.kind)?.label).join(', ')}.` : 'Saved. You follow the team’s default now.');
    } catch (e) {
      setMsg(String((e as Error).message ?? e));
    }
  };
  return (
    <section aria-label="Choose your paths" className="rounded-[5px] border border-line bg-raise p-3">
      <h2 className="text-[14px] font-semibold">Choose your paths</h2>
      <p className="text-[12.5px] text-muted">Tick the jobs you do. With more than one, the top bar switches between them in one click.</p>
      <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
        {p.available.map((d) => (
          <label key={d.id} className={cx('flex cursor-pointer gap-2 rounded-[5px] border px-2.5 py-1.5', now.includes(d.id) ? 'border-ai bg-aibg' : 'border-line bg-panel')}>
            <input type="checkbox" className="mt-[2px] h-3.5 w-3.5" checked={now.includes(d.id)} onChange={() => toggle(d.id)} aria-label={d.label} />
            <span>
              <span className="block text-[13px] font-semibold">{d.label}</span>
              <span className="block text-[12px] leading-[1.35] text-muted">{pathBlurb(d, menu, p.kind)}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn onClick={() => void save(now)} disabled={!now.length}>
          Save my paths
        </Btn>
        <Btn kind="line" onClick={() => void save([])} disabled={p.source !== 'mine'}>
          Use the team default
        </Btn>
        {msg && <span className="text-[12.5px] text-muted" role="status">{msg}</span>}
      </div>
    </section>
  );
}

/** An admin's default path for a role (from "Start here") or for one person. A person's own choice still wins. */
function TeamDefaults() {
  const k = useKernel();
  const p = usePaths();
  const [scope, setScope] = useState<'role' | 'person'>('role');
  const [key, setKey] = useState<string>(TOUR_ROLES[0].id);
  const [paths, setPaths] = useState<PathId[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const people = k.mentionCandidates;
  const keyLabel = (sc: 'role' | 'person', id: string) => (sc === 'role' ? TOUR_ROLES.find((r) => r.id === id)?.label ?? id : k.nameOf(id));
  const save = async (list: PathId[] | null) => {
    const err = defaultError(scope, key, list ?? [], p.kind);
    if (err) return setMsg(err);
    if (list && !list.length) return setMsg('Tick at least one path, or clear the default.');
    try {
      await k.record({ type: 'PATH_DEFAULT_SET', scope, key, paths: list }, 'paths', `default:${scope}:${key}:${Date.now()}`);
      setMsg(list ? `Saved: ${list.map((id) => pathById(id, p.kind)?.label).join(', ')} for ${keyLabel(scope, key)}.` : `Cleared the default for ${keyLabel(scope, key)}.`);
    } catch (e) {
      setMsg(String((e as Error).message ?? e));
    }
  };
  const rows = [
    ...[...p.state.byRole].map(([id, v]) => ({ sc: 'role' as const, id, v })),
    ...[...p.state.byPerson].map(([id, v]) => ({ sc: 'person' as const, id, v })),
  ].filter((r) => r.v.paths.length);
  return (
    <section aria-label="Default paths for the team" className="rounded-[5px] border border-line bg-raise p-3">
      <h2 className="text-[14px] font-semibold">Default paths for the team</h2>
      <p className="text-[12.5px] text-muted">Admins only. The default applies to people who have not chosen their own paths. A role is the one each person picks under “Start here” in the Academy.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
        <select
          aria-label="Default for"
          value={scope}
          onChange={(e) => {
            const sc = e.target.value as 'role' | 'person';
            setScope(sc);
            setKey(sc === 'role' ? TOUR_ROLES[0].id : people[0]?.id ?? '');
          }}
          className="h-7 rounded-[4px] border border-line bg-panel px-2"
        >
          <option value="role">A role</option>
          <option value="person">A person</option>
        </select>
        <select aria-label={scope === 'role' ? 'Role' : 'Person'} value={key} onChange={(e) => setKey(e.target.value)} className="h-7 rounded-[4px] border border-line bg-panel px-2">
          {scope === 'role'
            ? TOUR_ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))
            : people.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1" role="group" aria-label="Default paths">
        {p.available.map((d) => (
          <label key={d.id} className="flex items-center gap-1.5 text-[12.5px]">
            <input type="checkbox" checked={paths.includes(d.id)} onChange={() => setPaths(paths.includes(d.id) ? paths.filter((x) => x !== d.id) : [...paths, d.id])} />
            {d.label}
          </label>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn onClick={() => void save(paths)}>Save default</Btn>
        <Btn kind="line" onClick={() => void save(null)}>
          Clear default
        </Btn>
        {msg && <span className="text-[12.5px] text-muted" role="status">{msg}</span>}
      </div>
      {rows.length > 0 && (
        <table className="mt-3 w-full text-[12.5px]" aria-label="Defaults set">
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1 font-normal">For</th>
              <th className="py-1 font-normal">Paths</th>
              <th className="py-1 font-normal">Set by</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.sc}:${r.id}`} className="border-t border-line2">
                <td className="py-1">{r.sc === 'role' ? `Role: ${keyLabel('role', r.id)}` : keyLabel('person', r.id)}</td>
                <td className="py-1">{r.v.paths.map((id) => pathById(id, p.kind)?.label ?? id).join(', ')}</td>
                <td className="py-1 text-muted">{k.nameOf(r.v.by)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
