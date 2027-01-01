import { memo, type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { shown } from '@/kernel/teamkind';
import { appIcon, appKeys, useUi, type Route } from './Shell';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import type { ExceptionState, ShipmentState } from '@/kernel/types';
import { isLate } from '@/kernel/sla';
import { cx, Kbd, ModeIcon, Sev, Status, useDialog } from './bits';
import { APP_TOURS } from './apptours';
import { abs, signedH } from './format';
import { recents } from './recent';
import { pathBlurb } from '@/kernel/menu';
import { APP_LABEL, APPS } from '@/kernel/paths';
import { useTeamMenu } from './menu';
import { usePaths } from './paths';
import { askPassport, readPassportRef } from '@/kernel/passportlink';
import { openControlRoom } from './controlroomOpen';
import { asksFor, DOORS, openDoor, type DoorId } from './useDoor';
import { currentLook, LOOKS, setLook, setScheme } from './look';
import { filterKeptPages, projectPages, type KeptPage } from '@/kernel/pages/kept';

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  status?: Parameters<typeof Status>[0]['s'];
  /** what the preview shows: an app, a shipment, or a line about the command */
  app?: Route;
  ship?: ShipmentState;
  about?: string;
  run: () => void;
}

const Mark = ({ children }: { children?: ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    {children ?? <path d="M6 4l4 4-4 4" />}
  </svg>
);

/** The words that matched, in bold. The text stays whole for a screen reader. */
function Hit({ text, find }: { text: string; find: string }) {
  const at = find ? text.toLowerCase().indexOf(find) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <b className="font-semibold">{text.slice(at, at + find.length)}</b>
      {text.slice(at + find.length)}
    </>
  );
}

function ShipPreview({ s, open }: { s: ShipmentState; open: ExceptionState[] }) {
  return (
    <>
      <div className="mono text-section font-semibold">{s.plan.ref}</div>
      <div className="mt-0.5 text-small text-muted">
        {CLIENT[s.plan.clientId]?.name}
        {s.plan.sim && ' · simulated'}
      </div>
      <ol className="mt-4 space-y-0" aria-label="Legs">
        {s.legs.map((l, n) => {
          const here = !s.actualDelivery && l.seq === s.currentLeg;
          return (
            <li key={l.seq} aria-current={here ? 'step' : undefined} className={cx('relative flex items-center gap-2.5 py-1.5', here ? 'font-medium' : 'text-muted')}>
              {n < s.legs.length - 1 && <span aria-hidden="true" className="absolute left-[11px] top-[26px] h-3 w-px bg-line" />}
              <span className={cx('grid h-[23px] w-[23px] shrink-0 place-items-center rounded-full border', here ? 'border-ai bg-aibg text-ai' : 'border-line bg-raise')}>
                <ModeIcon m={l.mode} />
              </span>
              <span className="truncate">{l.from === l.to ? LOC[l.from]?.name : `${LOC[l.from]?.name} → ${LOC[l.to]?.name}`}</span>
            </li>
          );
        })}
      </ol>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-line2 pt-3 text-small">
        <dt className="text-muted">Status</dt>
        <dd>
          <Status s={s.status} />
        </dd>
        <dt className="text-muted">{s.actualDelivery ? 'Delivered' : 'Predicted'}</dt>
        <dd className="tnum">{abs(s.actualDelivery ?? s.predictedEta)}</dd>
        {!s.actualDelivery && (
          <>
            <dt className="text-muted">Against plan</dt>
            <dd className={cx('tnum', isLate(s) && 'font-medium text-amber')}>{signedH(s.driftH)}</dd>
          </>
        )}
      </dl>
      {open.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t border-line2 pt-3 text-small" aria-label="Open exceptions">
          {open.slice(0, 2).map((x) => (
            <li key={x.id} className="flex items-start gap-2">
              <Sev s={x.severity} />
              <span>{x.title}</span>
            </li>
          ))}
          {open.length > 2 && <li className="text-muted">and {open.length - 2} more</li>}
        </ul>
      )}
    </>
  );
}

function Preview({ it, open }: { it: Item; open: ExceptionState[] }) {
  if (it.ship) return <ShipPreview s={it.ship} open={open} />;
  const keys = it.app && appKeys(it.app);
  return (
    <>
      <span className="grid h-9 w-9 place-items-center rounded-card border border-line bg-raise text-muted shadow-rest">
        <Mark>{it.app && appIcon(it.app)}</Mark>
      </span>
      <div className="mt-3 text-section font-semibold">{it.app ? APP_LABEL[it.app] : it.label}</div>
      <p className="mt-1 text-small text-muted">{it.app ? APP_TOURS.find((t) => t.app === it.app)?.blurb : it.about}</p>
      {keys && (
        <p className="mt-3 text-small text-muted">
          <Kbd>g</Kbd> <Kbd>{keys}</Kbd> opens it from anywhere
        </p>
      )}
    </>
  );
}

/** Memoised, and on data+commands rather than the whole kernel, so the 20-second clock does not
 *  rebuild its items while it is open (#675). Shell hands it stable callbacks. */
export const Palette = memo(function Palette({ onClose, onAsk, onMeaning, onWelcome, onOpenPage }: { onClose: () => void; onAsk?: (q: string) => void; onMeaning?: (q: string) => void; onWelcome?: () => void; onOpenPage?: (p: KeptPage) => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernelData();
  const actions = useKernelActions();
  const ui = useUi();
  const paths = usePaths();
  const { menu, hidden, add, canSet } = useTeamMenu();
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q); // typing stays instant; the fleet search follows (#675 slice 5)
  const [i, setI] = useState(0);
  const keptPages = useMemo(() => projectPages(k.events, k.me), [k.events, k.me]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const items = useMemo(() => {
    const t = deferredQ.trim().toLowerCase();
    const nav: [Route, string][] = [
      ['tower', 'Go to Tower'],
      ['shipments', 'Go to Shipments'],
      ['exceptions', 'Go to Exceptions'],
      ['orders', 'Go to Orders, loads and tenders'],
      ['audit', 'Go to Freight audit (invoices, accruals, rate cards)'],
      ['analytics', k.teamKind === 'shipper' ? 'Go to Analytics' : 'Go to Analytics and client report packs'],
      ['intake', 'Go to Intake (import files, documents, email)'],
      ['network', 'Go to Network map'],
      ['data', 'Go to Sim & data'],
    ];
    // every screen stays one search away whatever the path (#729), and every path one command away
    const more = APPS.filter((a) => !nav.some(([r]) => r === a)).map((a) => [a as Route, `Go to ${APP_LABEL[a]}`] as [Route, string]);
    // what a newcomer most often wants, by what they call it (#1624); the practice ones only where there is practice data
    const doors = (Object.keys(DOORS) as DoorId[]).filter((d) => d === 'invoices' || (k.canSimulate && k.canWrite)).map((d): Item & { door: DoorId } => ({ id: `door-${d}`, group: 'Things to do', label: DOORS[d].label, about: DOORS[d].about, door: d, run: () => openDoor(d) }));
    const wanted = t ? doors.filter((d) => asksFor(d.door, t)) : [];
    const cmds: Item[] = [
      ...doors.filter((d) => !wanted.includes(d)),
      ...[...nav, ...more].filter(([r]) => shown(k.teamKind, r)).map(([r, l]) => ({ id: `nav-${r}`, group: 'Go to', label: l, app: r, hint: (hidden as string[]).includes(r) ? 'Not in your menu' : undefined, run: () => ui.go(r) })),
      ...(canSet ? [{ id: 'menu', group: 'Your menu', label: 'Choose your team’s menu', about: 'Which apps the team sees in the bar on the left. Under “Your team’s menu” on Home.', run: () => ui.go('home') }] : []),
      ...hidden.map((a) => ({ id: `menu-${a}`, group: 'Your menu', label: `Add ${APP_LABEL[a]} to my menu`, about: 'Puts an app your team’s menu leaves out back in the bar on the left, for you, in this browser.', run: () => add(a) })),
      ...paths.available.map((d) => ({ id: `path-${d.id}`, group: 'Paths', label: `Switch to the ${d.label} path`, about: pathBlurb(d, menu, k.teamKind), run: () => paths.switchTo(d.id) })),
      { id: 'late', group: 'Views', label: 'Show late shipments', about: 'The Shipments list, only those predicted to arrive late.', run: () => (ui.setShipFilter({ risk: 'late' }), ui.go('shipments')) },
      { id: 'control-room', group: 'Views', label: 'Open the control room (full-screen wall display)', about: 'The globe, exceptions, radar warnings and decisions waiting, for a screen on the wall. Esc returns.', run: () => openControlRoom() },
      { id: 'customs', group: 'Views', label: 'Show shipments in customs', about: 'The Shipments list, only those waiting for clearance.', run: () => (ui.setShipFilter({ status: 'In customs' }), ui.go('shipments')) },
      ...LOOKS.filter((l) => l.id !== currentLook()).map((l) => ({ id: `look-${l.id}`, group: 'Looks', label: `Look: ${l.name}`, about: `${l.about} Changes at once, and only in this browser.`, run: () => void setLook(l.id).catch(() => undefined) })),
      ...([['light', 'Light'], ['dark', 'Dark'], ['auto', 'As my device']] as const).map(([id, name]) => ({ id: `scheme-${id}`, group: 'Looks', label: `Light or dark: ${name}`, about: 'Only in this browser.', run: () => setScheme(id) })),
      ...(onWelcome ? [{ id: 'welcome', group: 'Views', label: 'Show the welcome', about: 'What 4PL OS does, in one screen.', run: onWelcome }] : []),
      ...(k.canWrite
        ? [
            { id: 'tick', group: 'Simulator', label: 'Advance the simulator now', about: 'Moves the practice shipments on by one step.', run: () => void actions.simTick() },
            { id: 'auto', group: 'Simulator', label: k.autoSim ? 'Pause automatic simulator' : 'Resume automatic simulator', about: 'Whether practice shipments move by themselves while this page is open.', run: () => actions.setAutoSim(!k.autoSim) },
          ]
        : []),
    ];
    const shipItem = (s: ShipmentState, group: string, hit?: string): Item => ({
      id: `${group}-${s.id}`,
      group,
      label: `${s.plan.ref}${hit && hit !== s.plan.ref ? ` · ${hit}` : ''}`,
      hint: `${CLIENT[s.plan.clientId]?.short} · ${LOC[s.plan.origin]?.name} → ${LOC[s.plan.destination]?.name}`,
      status: s.status,
      ship: s,
      run: () => ui.select(s.id),
    });
    // with nothing typed: what this person opened last, then everything else
    const last: Item[] = t
      ? []
      : recents(k.workspace)
          .flatMap((r): Item[] => {
            if (r.kind === 'ship') {
              const s = k.shipments.get(r.id);
              return s && r.id !== ui.selected ? [shipItem(s, 'Recent')] : [];
            }
            const nav = cmds.find((c) => c.app === r.id);
            return nav && r.id !== ui.route ? [{ ...nav, group: 'Recent' }] : [];
          })
          .slice(0, 5);
    const ships: Item[] = [];
    // a passport file's own reference, pasted or typed by a hand scanner (#1037)
    const pass = readPassportRef(deferredQ);
    const passShip = pass && k.canSimulate ? k.list.find((s) => s.id === pass.shipmentId) : undefined;
    if (pass && passShip)
      ships.push({
        id: 'passport',
        group: 'Shipments',
        label: `Open the passport preparation file: ${passShip.plan.ref}, line ${pass.line}`,
        ship: passShip,
        run: () => {
          askPassport(pass);
          ui.select(passShip.id);
        },
      });
    if (t.length >= 2) {
      for (const s of k.list) {
        const refs = [s.plan.ref, ...Object.values(s.plan.refs)];
        const hit = refs.find((r) => r.toLowerCase().includes(t));
        const other = !hit && [CLIENT[s.plan.clientId]?.name, LOC[s.plan.origin]?.name, LOC[s.plan.destination]?.name, ...s.legs.map((l) => PARTY[l.partyId]?.name)].join(' ').toLowerCase().includes(t);
        if (hit || other) {
          ships.push(shipItem(s, 'Shipments', hit));
          if (ships.length >= 8) break;
        }
      }
    }
    const c = t ? cmds.filter((x) => x.label.toLowerCase().includes(t)) : cmds.filter((x) => !last.some((y) => y.id === x.id));
    const kept: Item[] = onOpenPage ? filterKeptPages(keptPages, deferredQ).map((p) => ({ id: `kept-${p.id}`, group: 'Pages you kept', label: `Kept page: ${p.question}`, about: 'Your kept page, opened with current workspace data.', run: () => onOpenPage(p) })) : [];
    const question = deferredQ.trim().endsWith('?') || deferredQ.trim().split(/\s+/).length >= 3;
    const ask: Item[] = onAsk ? [{ id: 'ask', group: 'Ask the OS', about: 'An answer from this workspace that names the shipments it rests on.', label: t ? `Ask: “${deferredQ.trim()}”` : 'Ask a question about your shipments', run: () => onAsk(deferredQ.trim()) }] : [];
    // search by meaning (#315): shipments, exceptions and past cases, by what the words mean
    const seek: Item[] = onMeaning ? [{ id: 'meaning', group: 'Search by meaning', about: 'Finds shipments, exceptions and past cases by what the words mean, not only how they are spelled.', label: t ? `Search by meaning: “${deferredQ.trim()}”` : 'Search shipments, exceptions and past cases by meaning', run: () => onMeaning(deferredQ.trim()) }] : [];
    if (wanted.length) return [...wanted, ...kept, ...ships, ...c, ...ask, ...seek];
    return question ? [...kept, ...ask, ...seek, ...ships, ...c] : [...last, ...kept, ...ships, ...c, ...ask, ...seek];
  }, [deferredQ, keptPages, k.list, k.shipments, k.workspace, k.canWrite, k.canSimulate, k.autoSim, k.teamKind, actions, ui, onAsk, onMeaning, onWelcome, onOpenPage, paths, menu, hidden, add, canSet]);

  useEffect(() => setI(0), [q]);
  const at = items[i] as Item | undefined;
  const atShip = at?.ship?.id;
  const open = useMemo(() => (atShip ? k.exceptions.filter((x) => x.shipmentId === atShip && (x.state === 'open' || x.state === 'acknowledged')) : []), [k.exceptions, atShip]);
  // the arrows move the list with them
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    // in braces: newer browsers return a promise here, which React would take for a clean-up function and stop on
    list.current?.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' });
  }, [i, items]);
  const go = (it?: Item) => {
    if (!it) return;
    it.run();
    onClose();
  };
  // Enter pressed while the deferred search is still catching up is queued, not dropped:
  // it runs the fresh top result once the search lands (dropping it read as a dead key,
  // and flaked ask.spec under CI load when fill+Enter raced the deferred update)
  const [pendingEnter, setPendingEnter] = useState(false);
  useEffect(() => {
    if (!pendingEnter || q !== deferredQ) return;
    setPendingEnter(false);
    go(items[i]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingEnter, q, deferredQ, items, i]);

  let lastGroup = '';
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-[10vh]" onClick={onClose}>
      <div className="w-[min(860px,94vw)] overflow-hidden rounded-card border border-line bg-raise shadow-float" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Command palette">
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setI((x) => Math.min(items.length - 1, x + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setI((x) => Math.max(0, x - 1));
            } else if (e.key === 'Enter') { e.preventDefault(); /* closing hands focus back, and the same key press would click that button */ if (q === deferredQ) go(items[i]); else setPendingEnter(true); } // never run a stale result; queue until fresh
            else if (e.key === 'Escape') onClose();
          }}
          placeholder="Shipment ref, container, AWB, PO, carrier, a command… or a question"
          className="h-12 w-full border-b border-line bg-transparent px-5 text-[16px] outline-none focus-visible:outline-none sm:text-section"
          aria-label="Search"
        />
        <div className="flex h-[min(52vh,440px)]">
          <ul ref={list} className={cx('scroll-y min-w-0 flex-1 px-2 pb-2', q !== deferredQ && 'pointer-events-none opacity-70')} aria-busy={q !== deferredQ}>
            {items.map((it, idx) => {
              const head = it.group !== lastGroup ? it.group : null;
              lastGroup = it.group;
              return (
                <li key={it.id} data-at={idx === i || undefined} className="scroll-mt-8">
                  {head && <div className="px-3 pb-1 pt-3 text-label font-medium text-faint">{head}</div>}
                  {/* on a move, not on entering: the list scrolling under a still pointer must not take the choice */}
                  <button onMouseMove={() => idx !== i && setI(idx)} onClick={() => go(it)} className={cx('flex min-h-8 w-full items-center gap-3 rounded-control px-3 py-1.5 text-left', idx === i && 'bg-sel')}>
                    <span aria-hidden="true" className={cx('grid w-4 shrink-0 place-items-center', idx === i ? 'text-ink' : 'text-muted')}>
                      {it.ship ? <ModeIcon m={it.ship.modes.find((m) => m !== 'warehouse') ?? 'warehouse'} /> : <Mark>{it.app && appIcon(it.app)}</Mark>}
                    </span>
                    <span className={cx('truncate', it.status && 'mono shrink-0')}>
                      <Hit text={it.label} find={deferredQ.trim().toLowerCase()} />
                    </span>
                    {it.hint && <span className="truncate text-small text-muted">{it.hint}</span>}
                    {it.status && (
                      <span className="ml-auto text-small max-sm:hidden">
                        <Status s={it.status} />
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            {!items.length && <li className="px-3 py-3 text-muted">No match.</li>}
          </ul>
          {at && (
            <aside aria-label="Preview" className="scroll-y hidden w-[290px] shrink-0 border-l border-line bg-panel p-5 md:block">
              <Preview it={at} open={open} />
            </aside>
          )}
        </div>
        <div className="flex gap-3 border-t border-line px-5 py-2 text-small text-muted">
          <span>
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> move
          </span>
          <span>
            <Kbd>↵</Kbd> open
          </span>
          <span>
            <Kbd>esc</Kbd> close
          </span>
        </div>
      </div>
    </div>
  );
});
