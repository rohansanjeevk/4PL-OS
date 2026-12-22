import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useKernelActions, useKernelData } from '@/kernel/kernel';
import { shown } from '@/kernel/teamkind';
import { useUi, type Route } from './Shell';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { cx, Kbd, Status, useDialog } from './bits';
import { APP_LABEL, APPS } from '@/kernel/paths';
import { usePaths } from './paths';
import { askPassport, readPassportRef } from '@/kernel/passportlink';
import { openControlRoom } from './controlroomOpen';

interface Item {
  id: string;
  group: string;
  label: string;
  hint?: string;
  status?: Parameters<typeof Status>[0]['s'];
  run: () => void;
}

/** Memoised, and on data+commands rather than the whole kernel, so the 20-second clock does not
 *  rebuild its items while it is open (#675). Shell hands it stable callbacks. */
export const Palette = memo(function Palette({ onClose, onAsk, onMeaning }: { onClose: () => void; onAsk?: (q: string) => void; onMeaning?: (q: string) => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernelData();
  const actions = useKernelActions();
  const ui = useUi();
  const paths = usePaths();
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q); // typing stays instant; the fleet search follows (#675 slice 5)
  const [i, setI] = useState(0);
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
    const cmds: Item[] = [
      ...[...nav, ...more].filter(([r]) => shown(k.teamKind, r)).map(([r, l]) => ({ id: `nav-${r}`, group: 'Go to', label: l, run: () => ui.go(r) })),
      ...paths.available.map((d) => ({ id: `path-${d.id}`, group: 'Paths', label: `Switch to the ${d.label} path`, run: () => paths.switchTo(d.id) })),
      { id: 'late', group: 'Views', label: 'Show late shipments', run: () => (ui.setShipFilter({ risk: 'late' }), ui.go('shipments')) },
      { id: 'control-room', group: 'Views', label: 'Open the control room (full-screen wall display)', run: () => openControlRoom() },
      { id: 'customs', group: 'Views', label: 'Show shipments in customs', run: () => (ui.setShipFilter({ status: 'In customs' }), ui.go('shipments')) },
      ...(k.canWrite
        ? [
            { id: 'tick', group: 'Simulator', label: 'Advance the simulator now', run: () => void actions.simTick() },
            { id: 'auto', group: 'Simulator', label: k.autoSim ? 'Pause automatic simulator' : 'Resume automatic simulator', run: () => actions.setAutoSim(!k.autoSim) },
          ]
        : []),
    ];
    const ships: Item[] = [];
    // a passport file's own reference, pasted or typed by a hand scanner (#1037)
    const pass = readPassportRef(deferredQ);
    const passShip = pass && k.canSimulate ? k.list.find((s) => s.id === pass.shipmentId) : undefined;
    if (pass && passShip)
      ships.push({
        id: 'passport',
        group: 'Shipments',
        label: `Open the passport preparation file: ${passShip.plan.ref}, line ${pass.line}`,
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
          ships.push({
            id: s.id,
            group: 'Shipments',
            label: `${s.plan.ref}${hit && hit !== s.plan.ref ? ` · ${hit}` : ''}`,
            hint: `${CLIENT[s.plan.clientId]?.short} · ${LOC[s.plan.origin]?.name} → ${LOC[s.plan.destination]?.name}`,
            status: s.status,
            run: () => ui.select(s.id),
          });
          if (ships.length >= 8) break;
        }
      }
    }
    const c = t ? cmds.filter((x) => x.label.toLowerCase().includes(t)) : cmds;
    const question = deferredQ.trim().endsWith('?') || deferredQ.trim().split(/\s+/).length >= 3;
    const ask: Item[] = onAsk ? [{ id: 'ask', group: 'Ask the OS', label: t ? `Ask: “${deferredQ.trim()}”` : 'Ask a question about your shipments', run: () => onAsk(deferredQ.trim()) }] : [];
    // search by meaning (#315): shipments, exceptions and past cases, by what the words mean
    const seek: Item[] = onMeaning ? [{ id: 'meaning', group: 'Search by meaning', label: t ? `Search by meaning: “${deferredQ.trim()}”` : 'Search shipments, exceptions and past cases by meaning', run: () => onMeaning(deferredQ.trim()) }] : [];
    return question ? [...ask, ...seek, ...ships, ...c] : [...ships, ...c, ...ask, ...seek];
  }, [deferredQ, k.list, k.canWrite, k.canSimulate, k.autoSim, k.teamKind, actions, ui, onAsk, onMeaning, paths]);

  useEffect(() => setI(0), [q]);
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
      <div className="w-[min(620px,94vw)] overflow-hidden rounded-[6px] border border-line bg-raise shadow-2xl" onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Command palette">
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
          className="h-11 w-full border-b border-line bg-transparent px-4 text-[16px] outline-none sm:text-[14px]"
          aria-label="Search"
        />
        <ul className={cx("scroll-y max-h-[52vh] py-1", q !== deferredQ && "pointer-events-none opacity-70")} aria-busy={q !== deferredQ}>
          {items.map((it, idx) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <li key={it.id}>
                {head && <div className="px-4 pb-1 pt-2 text-[11px] font-medium text-faint">{head}</div>}
                <button onMouseMove={() => setI(idx)} /* not enter: a list appearing under a resting pointer must not change what Enter runs */ onClick={() => go(it)} className={cx('flex w-full items-center gap-3 px-4 py-1.5 text-left', idx === i && 'bg-sel')}>
                  <span className={cx('truncate', it.group === 'Shipments' && 'mono')}>{it.label}</span>
                  {it.hint && <span className="truncate text-[12px] text-muted">{it.hint}</span>}
                  {it.status && (
                    <span className="ml-auto text-[12px]">
                      <Status s={it.status} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {!items.length && <li className="px-4 py-3 text-muted">No match.</li>}
        </ul>
        <div className="flex gap-3 border-t border-line px-4 py-1.5 text-[11.5px] text-muted">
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
