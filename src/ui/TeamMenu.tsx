// The team's menu, on Home (#1406). An admin starts from a ready-made menu for the team's business and ticks the apps
// the team uses; everyone else sees what is hidden and what they added back. The rules are kernel/menu.ts.
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { MENU_APPS, menuError, menuEvent, packageApps, packageById, packagesFor, STARTER } from '@/kernel/menu';
import { APP_LABEL, type AppId, type MenuChoice } from '@/kernel/paths';
import { shown } from '@/kernel/teamkind';
import { useTeamMenu } from './menu';
import { Btn, cx } from './bits';
import { day } from './format';

const names = (apps: readonly AppId[]) => apps.map((a) => APP_LABEL[a]).join(', ');

export function TeamMenuCard() {
  const k = useKernel();
  const m = useTeamMenu();
  const all = MENU_APPS.filter((a) => shown(k.teamKind, a));
  const saved: MenuChoice = m.menu ?? { package: 'all', apps: MENU_APPS };
  const [draft, setDraft] = useState<MenuChoice | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const now = draft ?? saved;
  const has = (a: AppId) => now.apps.includes(a);
  const err = menuError(now.apps, k.teamKind);
  const change = (d: MenuChoice | null) => {
    setMsg(null);
    setDraft(d);
  };
  const save = async () => {
    setBusy(true);
    try {
      await k.record(menuEvent({ package: now.package, apps: now.apps }), 'paths', `menu:${Date.now()}`);
      setDraft(null);
      setMsg({ text: `Saved. The team’s menu has ${all.filter(has).length} of ${all.length} apps.` });
    } catch (e) {
      setMsg({ text: String((e as Error).message ?? e), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const from = m.menu && packageById(m.menu.package)!.label;

  return (
    <section aria-label="Your team’s menu" className="rounded-card border border-line bg-raise p-3">
      <h2 className="text-section font-semibold">Your team’s menu</h2>
      <p className="mt-0.5 max-w-[80ch] text-body text-muted">
        Hide the apps your team does not use. This only tidies the menu; it is not a permission. Search, links and the Academy still open every app, and each person’s role still decides what they may do. Anything waiting for a decision in a hidden app is listed on Home.
      </p>
      {k.workspace === 'sandbox' && <p className="mt-1 text-small text-amber">Sandbox: this sets the practice menu. The live workspace has its own.</p>}
      <p className="mt-1 text-small text-muted">
        {!m.menu ? 'Every app shows now.' : m.menu.by ? `Set by ${k.nameOf(m.menu.by)} on ${day(m.menu.at!)}, starting from “${from}”.` : `A new team starts with “${from}”. An admin can change it.`}
      </p>

      {m.canSet && (
        <>
          <h3 className="mt-3 text-body font-semibold" id="menu-start">
            Start from
          </h3>
          <div className="mt-1 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-labelledby="menu-start">
            {packagesFor(k.teamKind).map((p) => (
              <label key={p.id} className={cx('flex cursor-pointer gap-2 rounded-control border px-2.5 py-1.5', now.package === p.id ? 'border-ai bg-aibg' : 'border-line bg-panel')}>
                <input type="radio" name="menu-package" className="mt-[3px] h-3.5 w-3.5 shrink-0" checked={now.package === p.id} onChange={() => change({ package: p.id, apps: packageApps(p) })} aria-label={p.label} />
                <span>
                  <span className="block text-body font-semibold">{p.label}</span>
                  <span className="block text-small text-muted">{p.blurb}</span>
                  {STARTER[k.teamKind] === p.id && <span className="block text-small text-muted">What a new team starts with.</span>}
                </span>
              </label>
            ))}
          </div>
          <fieldset className="mt-3">
            <legend className="text-body font-semibold">Apps in the menu</legend>
            <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3 lg:grid-cols-4">
              {all.map((a) => (
                <label key={a} className="flex min-h-6 items-center gap-2 text-body">
                  <input type="checkbox" className="h-3.5 w-3.5" checked={has(a)} onChange={() => change({ package: now.package, apps: MENU_APPS.filter((x) => (x === a ? !has(a) : has(x))) })} />
                  {APP_LABEL[a]}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-small text-muted">Inside an app, the tabs your starting menu leaves out are under “More”.</p>
          </fieldset>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Btn kind="solid" busy={busy} disabled={busy || !draft || !!err} onClick={() => void save()}>
              Save the team’s menu
            </Btn>
            {draft && (
              <Btn kind="line" onClick={() => change(null)}>
                Undo changes
              </Btn>
            )}
            <span role="status" className={cx('text-small', err || msg?.bad ? 'text-red' : 'text-muted')}>
              {err ?? msg?.text}
            </span>
          </div>
        </>
      )}

      {m.menu && !m.canSet && <p className="mt-2 text-body">{m.hidden.length ? `Hidden: ${names(m.hidden)}. Search for one with Ctrl K, open it, and add it to your own menu.` : 'Nothing is hidden for you.'}</p>}
      {m.added.length > 0 && m.menu && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line2 pt-2 text-small">
          <span className="text-muted">You added, in this browser:</span>
          {m.added.map((a) => (
            <Btn key={a} kind="line" title={`Take ${APP_LABEL[a]} out of my menu`} onClick={() => m.drop(a)}>
              {APP_LABEL[a]} · Remove
            </Btn>
          ))}
        </div>
      )}
    </section>
  );
}
