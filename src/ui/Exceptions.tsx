import { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TriageCard } from './Triage';
import { LeadCard, LeadHeld, LeadLine, leadTag, useLead, type Lead } from './LeadDesk';
import { judgementFirst } from '@/kernel/leadqueue';
import { useKernel, useKernelActions, useKernelData } from '@/kernel/kernel';
import { useUi } from './Shell';
import { Btn, Chevron, cx, Empty, PageHead, Sev, SlaClock, Status } from './bits';
import { CLIENT, LOC } from '@/kernel/ref';
import { isBreached, RULES, DERIVED_RULES, ruleName } from '@/kernel/rules';
import { groupExceptions, type ExceptionGroup } from '@/kernel/excgroups';
import { ExcActions } from './ExcActions';
import { Playbook } from './Playbook';
import { EwayRecord } from './EwayForm';
import { ShipmentInstructions } from './Instructions';
import { TriageField } from './TriageField';
import { SavedViews } from './SavedViews';
import { Precedents } from './Precedents';
import { OpenClaim } from './Claims';
import { lastSeen, useHasDraft, useHold, useStay } from './drafts';
import { useState as useStateC } from 'react';
import type { ExceptionState as XS, ShipmentState as SS } from '@/kernel/types';
import { abs, rel, signedH } from './format';

/** below this many, the list alone says it all */
const FIELD_FROM = 4;

type View = 'live' | 'mine' | 'breached' | 'unacked' | 'closed';

export function Exceptions() {
  const k = useKernel();
  const ui = useUi();
  const [view, setView] = useState<View>('live');
  const [rule, setRule] = useState('');
  const [resolveSig, setResolveSig] = useState(0);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // tab/rule clicks are discrete, so they filter at once: deferring them left the previous
  // tab's rows on screen under the new tab (#675 slice 5). The cap is the perf win here:
  // only the first 100 rows draw until asked for more (selection always kept in view below)
  const [limit, setLimit] = useState(100);
  const listRef = useRef<HTMLUListElement>(null);
  const byKey = useRef(true);

  const counts = useMemo(() => {
    const live = k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged');
    return {
      live: live.length,
      mine: live.filter((x) => x.assignee === k.me).length,
      breached: live.filter((x) => isBreached(x, k.now)).length,
      unacked: live.filter((x) => x.state === 'open').length,
      closed: k.exceptions.length - live.length,
    };
  }, [k.exceptions, k.me, k.now]);

  const inView = useMemo(
    () =>
      k.exceptions.filter((x) => {
        const live = x.state === 'open' || x.state === 'acknowledged';
        if (rule && x.rule !== rule) return false;
        if (view === 'live') return live;
        if (view === 'mine') return live && x.assignee === k.me;
        if (view === 'breached') return isBreached(x, k.now);
        if (view === 'unacked') return x.state === 'open';
        return !live;
      }),
    // the clock only changes this list in the breached view; elsewhere the rows keep their
    // identity across ticks so the memoised rows below can bail out (#675). The SLA countdown
    // on each row still reads the ticking clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [k.exceptions, view, rule, k.me, view === 'breached' ? k.now : 0],
  );
  // picked in the triage field (#1080): the list narrows to them, and one that leaves the view leaves the selection
  const [picks, setPicked] = useState<ReadonlySet<string>>(new Set());
  const picked = useMemo(() => (picks.size ? new Set(inView.filter((x) => picks.has(x.id)).map((x) => x.id)) : picks), [picks, inView]);
  const lead = useLead();
  const [leadFirst, setLeadFirst] = useState(true);
  const rows = useMemo(() => {
    const list = picked.size ? inView.filter((x) => picked.has(x.id)) : inView;
    // once the Tower lead shows its proposals (#1182), what needs a person's judgement leads; the clock orders the rest
    return leadFirst && view !== 'closed' && lead.calls.size ? judgementFirst(list, lead.calls) : list;
  }, [inView, picked, leadFirst, view, lead.calls]);
  const hasField = view !== 'closed' && inView.length >= FIELD_FROM;
  // one radar warning, one row (#510): the exceptions it raised fold into a group the person can open;
  // filters and tabs above still count and select the per-shipment exceptions themselves
  const display = useMemo(() => groupExceptions(rows), [rows]);
  const selDisplayIdx = display.findIndex((row) => (row.kind === 'single' ? row.x.id === ui.excSel : row.group.members.some((m) => m.id === ui.excSel)));
  const shown = Math.max(limit, selDisplayIdx + 1);
  const listedIdx = rows.findIndex((x) => x.id === ui.excSel);
  // one that left the list while someone was writing about it stays in the panel until they pick another (#1164)
  const gone = listedIdx < 0 ? lastSeen(k.exceptions.find((x) => x.id === ui.excSel), ui.excSel) : undefined;
  const stay = useStay(k, gone ? { kind: 'exception', id: gone.id } : null, false) && !!gone;
  const selIdx = stay ? -1 : Math.max(0, listedIdx);
  const sel: XS | undefined = stay ? gone : lastSeen(rows[selIdx], null);

  const toggleGroup = useCallback((incidentId: string) => {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(incidentId)) next.delete(incidentId);
      else next.add(incidentId);
      return next;
    });
  }, []);
  const setExcSel = ui.setExcSel;
  const selectShip = ui.select;
  // below 1,024 px there is no room beside the list: a tap opens the exception over it, and Back returns to the list (#1546).
  // It is remembered by id, so one that is resolved and leaves the list closes by itself
  const [openedId, setOpenedId] = useState<string | null>(null);
  const opened = !!sel && openedId === sel.id && !ui.selected;
  const back = useRef<HTMLButtonElement>(null);
  const pick = useCallback((id: string) => (setExcSel(id), setOpenedId(id)), [setExcSel]);
  const close = () => {
    setOpenedId(null);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[aria-selected="true"] button')?.focus());
  };
  useEffect(() => {
    if (opened) back.current?.focus(); // shown only on a narrow screen; elsewhere this does nothing
  }, [opened]);
  // one that is resolved, by a person or by itself, closes without Back, and a row can leave the list while the keyboard is on
  // it: the keyboard then goes to the selected row (#879). Someone who moved it away themselves is left alone: that is a blur,
  // and React reports none for a part it takes away
  const kept = useRef<{ el: HTMLElement; row: boolean } | null>(null);
  const wasOpened = useRef(false);
  useEffect(() => {
    const at = kept.current;
    const closed = wasOpened.current && !opened;
    wasOpened.current = opened;
    if (!at || opened || ui.selected || !(closed || at.row)) return;
    const on = document.activeElement;
    if (on === document.body ? !at.el.isConnected : on === at.el && !at.el.getClientRects().length)
      listRef.current?.querySelector<HTMLElement>('[aria-selected="true"] button')?.focus();
  });

  // moving the selection into a group with j/k opens it, so the selected row is visible; the first
  // selection on arrival does not (the group starts folded), and collapsing by hand sticks until
  // the selection moves again
  const prevSel = useRef<string | null>(null);
  useEffect(() => {
    if (sel && prevSel.current && sel.id !== prevSel.current && sel.incidentId)
      setExpanded((cur) => (cur.has(sel.incidentId!) ? cur : new Set(cur).add(sel.incidentId!)));
    prevSel.current = sel?.id ?? null;
  }, [sel]);

  useEffect(() => {
    if (!stay && rows.length && (!ui.excSel || !rows.some((x) => x.id === ui.excSel))) setExcSel(rows[0].id);
  }, [rows, ui.excSel, setExcSel, stay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey) return;
      if (!rows.length && !sel) return;
      if (document.querySelector('[aria-modal="true"]')) return; // a dialog is open: the list behind it must not move
      if ((e.key === 'j' || e.key === 'k') && !rows.length) return;
      if (e.key === 'j' || e.key === 'k') byKey.current = true;
      if (e.key === 'j') setExcSel(rows[Math.min(rows.length - 1, selIdx + 1)].id);
      else if (e.key === 'k') setExcSel(rows[Math.max(0, selIdx - 1)].id);
      else if (e.key === 'Enter' && sel) selectShip(sel.shipmentId);
      else if (e.key === 'Escape' && opened) close();
      else if (e.key === 'e' && sel?.state === 'open' && k.canWrite) k.ack(sel.id, sel.shipmentId);
      else if (e.key === 'm' && sel && k.canWrite && sel.state !== 'resolved' && sel.state !== 'cleared') k.assign(sel.id, sel.shipmentId, k.me);
      else if (e.key === 'r' && sel) setResolveSig((n) => n + 1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, selIdx, sel, opened, k.canWrite, k.ack, k.assign, k.me, setExcSel, selectShip]);

  // keep the selected row in view. Where the field scrolls with the list (a phone, a low window), only on arrival and for
  // the keys: picking a mark must not scroll the field away from under the finger
  useEffect(() => {
    const ul = listRef.current;
    if (!ul || (!byKey.current && ul.scrollHeight <= ul.clientHeight)) return;
    const row = ul.querySelector('[aria-selected="true"]');
    if (byKey.current && selIdx === 0) ul.parentElement!.scrollTop = ul.scrollTop = 0;
    else row?.scrollIntoView({ block: 'nearest' });
    if (row) byKey.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.excSel]);

  const tabs: [View, string][] = [
    ['live', 'Open'],
    ['unacked', 'Not acknowledged'],
    ['breached', 'Past SLA'],
    ['mine', 'Mine'],
    ['closed', 'Resolved & cleared'],
  ];

  return (
    <div
      className={cx('relative flex h-full flex-col', opened && 'max-lg:[&>*:not(:last-child)]:invisible')}
      onFocus={(e) => (kept.current = { el: e.target, row: !!listRef.current?.contains(e.target) })}
      onBlur={() => (kept.current = null)}
    >
      <PageHead title={!counts.live ? 'No open exceptions' : `${counts.live} open exception${counts.live === 1 ? '' : 's'}, ${counts.breached || 'none'} past SLA`} />
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-panel px-5 py-2">
        {tabs.map(([v, l]) => (
          <button key={v} onClick={() => (setView(v), setPicked(new Set()))} className={cx('h-7 rounded-control px-2.5 text-body', view === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {l} <span className={cx('tnum', view === v ? 'opacity-70' : v === 'breached' && counts.breached ? 'font-semibold text-red' : 'text-muted')}>{counts[v]}</span>
          </button>
        ))}
        <span className="ml-auto">
          <SavedViews page="exceptions" current={{ view: view === 'live' ? undefined : view, rule: rule || undefined }} apply={(f) => (setView((f.view as View) ?? 'live'), setRule(f.rule ?? ''))} />
        </span>
        <select value={rule} onChange={(e) => setRule(e.target.value)} className="h-7 rounded-control border border-line bg-raise px-1.5 text-body" aria-label="Rule">
          <option value="">All rules</option>
          {[...RULES, ...DERIVED_RULES].map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <LeadLine lead={lead} first={leadFirst} onFirst={setLeadFirst} />
      {!rows.length && !stay ? (
        <Empty title={view === 'live' ? 'No open exceptions' : 'Nothing here'}>Exceptions are raised by rules as soon as a shipment's data crosses a threshold: late milestones, ETA drift, silent trucks, customs dwell, expiring e-way bills and missing PODs.</Empty>
      ) : (
        <div className={cx('grid min-h-0 flex-1', !ui.selected && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]')}>
          {/* the field stays above the list on a wide screen; on a phone or a low window both scroll together */}
          <div className={cx('scroll-y flex min-h-0 flex-col border-r border-line lg:[@media(min-height:760px)]:overflow-hidden', opened && 'max-lg:invisible')}>
          {hasField && <TriageField rows={inView} sel={sel?.id} onSelect={setExcSel} onRow={pick} onOpen={selectShip} picked={picked} onPick={setPicked} />}
          <ul ref={listRef} className="lg:[@media(min-height:760px)]:min-h-0 lg:[@media(min-height:760px)]:flex-1 lg:[@media(min-height:760px)]:overflow-y-auto" style={{ scrollbarWidth: 'thin' }} role="listbox" aria-label="Exceptions">
            {display.slice(0, shown).map((row) =>
              row.kind === 'single' ? (
                <ExcRow
                  key={row.x.id}
                  x={row.x}
                  s={k.shipments.get(row.x.shipmentId)!}
                  selected={row.x.id === sel?.id}
                  assigneeName={row.x.assignee ? k.nameOf(row.x.assignee) : undefined}
                  tag={leadTag(lead.byExc.get(row.x.id))}
                  now={k.now}
                  onSelect={pick}
                  onOpen={selectShip}
                />
              ) : (
                <GroupRow
                  key={row.group.incidentId}
                  group={row.group}
                  open={expanded.has(row.group.incidentId)}
                  onToggle={toggleGroup}
                  selId={row.group.members.some((m) => m.id === sel?.id) ? sel?.id : undefined}
                  shipments={k.shipments}
                  nameOf={k.nameOf}
                  now={k.now}
                  onSelect={setExcSel}
                  onRow={pick}
                  onOpen={selectShip}
                />
              ),
            )}
              {display.length > shown && (
                <li className="px-5 py-2.5 text-body text-muted">
                  Showing {shown.toLocaleString('en-IN')} of {display.length.toLocaleString('en-IN')}.{' '}
                  <button className="text-ink underline" onClick={() => startTransition(() => setLimit((l) => l + 400))}>
                    Show {Math.min(400, display.length - shown).toLocaleString('en-IN')} more
                  </button>{' '}
                  or narrow the filters.
                </li>
              )}
          </ul>
          </div>
          {sel && !ui.selected && (
            <div className={cx('scroll-y min-h-0 bg-panel', opened ? 'max-lg:absolute max-lg:inset-0 max-lg:z-20' : 'max-lg:hidden')}>
              <div className="sticky top-0 z-10 border-b border-line bg-panel px-3 py-1.5 lg:hidden">
                <button ref={back} onClick={close} className="h-8 rounded-control px-2 text-body font-medium hover:bg-hover">
                  ‹ Back to the list
                </button>
              </div>
              <ExcPanel key={sel.id} x={sel} left={stay} resolveSig={resolveSig} lead={lead} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** One exception in the list. Inside a radar group the warning title is already on the group row,
 *  so the shipment leads instead. Memoised on its props (no kernel subscription, #675), so moving
 *  the selection redraws the two rows that changed; the SLA clock still gets the ticking `now`. */
const ExcRow = memo(function ExcRow({
  x,
  s,
  selected,
  inGroup = false,
  assigneeName,
  tag,
  now,
  onSelect,
  onOpen,
}: {
  x: XS;
  s: SS;
  selected: boolean;
  inGroup?: boolean;
  assigneeName?: string;
  /** what the Tower lead has for it, when it shows its proposals (#1182) */
  tag?: string;
  now: number;
  onSelect: (id: string) => void;
  onOpen: (shipmentId: string) => void;
}) {
  const ship = (
    <>
      <span className="mono">{s.plan.ref}</span> · {CLIENT[s.plan.clientId]?.short}
    </>
  );
  const route = (
    <>
      {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name}
      {assigneeName ? ` · ${assigneeName}` : ''}
    </>
  );
  return (
    <li role="option" aria-selected={selected}>
      <button onClick={() => onSelect(x.id)} onDoubleClick={() => onOpen(x.shipmentId)} className={cx('grid w-full grid-cols-[62px_minmax(0,1fr)] max-sm:gap-y-0.5 sm:grid-cols-[62px_minmax(0,1fr)_auto] items-start gap-3 border-b border-line2 py-2.5 pr-5 text-left', inGroup ? 'pl-10' : 'pl-5', selected ? 'bg-sel shadow-[inset_3px_0_0_var(--ink)]' : 'hover:bg-hover')}>
        <Sev s={x.severity} />
        <span className="min-w-0">
          <span className="block truncate font-medium max-sm:line-clamp-2 max-sm:whitespace-normal">{inGroup ? ship : x.title}</span>
          <span className="block truncate text-small text-muted max-sm:line-clamp-2 max-sm:whitespace-normal">
            {tag && <span className="font-medium text-ai">{tag} · </span>}
            {inGroup ? route : <>{ship} · {route}</>}
          </span>
        </span>
        <span className="whitespace-nowrap text-small max-sm:col-start-2 sm:text-right">
          <SlaClock x={x} now={now} />
          <span className={cx('block max-sm:hidden', selected ? 'text-muted' : 'text-faint')}>opened {rel(x.openedAt, now)}</span>
        </span>
      </button>
    </li>
  );
});

/** The exceptions one radar warning raised, as one row (#510): the warning, how many shipments it
 *  touches, the worst severity and the nearest SLA clock, opening to the shipments themselves. */
const GroupRow = memo(function GroupRow({
  group,
  open,
  onToggle,
  selId,
  shipments,
  nameOf,
  now,
  onSelect,
  onRow,
  onOpen,
}: {
  group: ExceptionGroup;
  open: boolean;
  onToggle: (incidentId: string) => void;
  selId?: string;
  shipments: Map<string, SS>;
  nameOf: (id?: string) => string;
  now: number;
  onSelect: (id: string) => void;
  /** one of its members pressed: the person wants that exception, not only to see where it is */
  onRow: (id: string) => void;
  onOpen: (shipmentId: string) => void;
}) {
  const holdsSel = selId != null;
  return (
    <li>
      <button
        aria-expanded={open}
        onClick={() => {
          onToggle(group.incidentId);
          if (!open && !holdsSel) onSelect(group.nearest.id);
        }}
        className={cx('grid w-full grid-cols-[62px_minmax(0,1fr)] max-sm:gap-y-0.5 sm:grid-cols-[62px_minmax(0,1fr)_auto] items-start gap-3 border-b border-line2 px-5 py-2.5 text-left', holdsSel && !open ? 'bg-sel' : 'hover:bg-hover')}
      >
        <Sev s={group.severity} />
        <span className="min-w-0">
          <span className="block truncate font-medium max-sm:line-clamp-2 max-sm:whitespace-normal">
            <Chevron open={open} className="mr-1.5 align-[-1px]" />
            {group.title}
          </span>
          <span className="block truncate text-small text-muted max-sm:line-clamp-2 max-sm:whitespace-normal">
            One radar warning · {group.shipments} shipments
            {group.unacked ? ` · ${group.unacked} not acknowledged` : ''}
          </span>
        </span>
        <span className="whitespace-nowrap text-small max-sm:col-start-2 sm:text-right">
          <SlaClock x={group.nearest} now={now} />
          <span className={cx('block max-sm:hidden', holdsSel && !open ? 'text-muted' : 'text-faint')}>opened {rel(group.openedAt, now)}</span>
        </span>
      </button>
      {open && (
        <>
          <GroupActions group={group} />
          <ul>
            {group.members.map((x) => (
              <ExcRow
                key={x.id}
                x={x}
                s={shipments.get(x.shipmentId)!}
                selected={x.id === selId}
                inGroup
                assigneeName={x.assignee ? nameOf(x.assignee) : undefined}
                now={now}
                onSelect={onRow}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </>
      )}
    </li>
  );
});

/** Working a whole warning at once. Each action is the existing per-exception command, once per
 *  shipment, so every exception keeps its own owner, clock and history. */
function GroupActions({ group }: { group: ExceptionGroup }) {
  const k = useKernelData();
  const actions = useKernelActions();
  const ui = useUi();
  const unacked = group.members.filter((x) => x.state === 'open');
  const assignable = group.members.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && x.assignee !== k.me);
  const onRadar = !!k.radar?.incidents.some((i) => i.id === group.incidentId);
  if (!unacked.length && !assignable.length && !onRadar) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-line2 bg-panel py-1.5 pl-10 pr-5">
      {unacked.length > 0 && (
        <Btn kind="line" disabled={!k.canWrite} onClick={() => unacked.forEach((x) => void actions.ack(x.id, x.shipmentId))}>
          Acknowledge all {unacked.length}
        </Btn>
      )}
      {assignable.length > 0 && (
        <Btn kind="line" disabled={!k.canWrite} onClick={() => assignable.forEach((x) => void actions.assign(x.id, x.shipmentId, k.me))}>
          Assign all {assignable.length} to me
        </Btn>
      )}
      {onRadar && (
        <Btn
          kind="line"
          onClick={() => {
            ui.setRadarSel(group.incidentId);
            ui.go('radar');
          }}
        >
          Open on Radar
        </Btn>
      )}
    </div>
  );
}

function ExcPanel({ x, left, resolveSig, lead }: { x: XS; left: boolean; resolveSig: number; lead: Lead }) {
  const k = useKernel();
  const ui = useUi();
  const unsaved = useHasDraft(k, { kind: 'exception', id: x.id });
  const s = k.shipments.get(x.shipmentId) ?? k.archived.get(x.shipmentId);
  if (!s) return null;
  const rule = RULES.find((r) => r.id === x.rule);
  return (
    <div className="space-y-5 px-5 py-4" data-exception={x.id}>
      {left && (
        <p role="status" className="rounded-[4px] border border-line bg-amberbg px-3 py-2 text-body text-amber">
          {x.state === 'cleared' ? 'This exception has cleared.' : x.state === 'resolved' ? 'This exception has been resolved.' : 'This exception is no longer in the list shown.'}{' '}
          {unsaved ? 'It stays here because you have not finished writing about it. Your text is kept, and saves to this exception only.' : 'Pick another from the list to move on.'}
        </p>
      )}
      <div>
        <div className="flex items-center gap-2">
          <Sev s={x.severity} />
          <span className="text-small text-muted">
            {rule ? `${rule.name} · rule v${rule.version}` : ruleName(x.rule)}
          </span>
        </div>
        <h2 className="mt-1.5 text-section font-semibold">{x.title}</h2>
        <p className="mt-1 text-muted">{x.detail}</p>
      </div>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-y-1 text-body">
        <dt className="text-muted">SLA</dt>
        <dd>
          <SlaClock x={x} now={k.now} />
        </dd>
        <dt className="text-muted">Opened</dt>
        <dd className="tnum">{abs(x.openedAt)}</dd>
        <dt className="text-muted">Acknowledge by</dt>
        <dd className="tnum">{abs(x.ackDueAt)} {x.clockSource && `· ${x.clockSource.ack}`}</dd>
        <dt className="text-muted">Resolve by</dt>
        <dd className="tnum">{abs(x.resolveDueAt)} {x.clockSource && `· ${x.clockSource.resolve}`}</dd>
        <dt className="text-muted">Client tier</dt>
        <dd className="capitalize">{CLIENT[s.plan.clientId]?.sla}</dd>
      </dl>
      <LeadCard x={x} p={lead.byExc.get(x.id)} />
      <LeadHeld p={lead.heldBy.get(x.id)} />
      <TriageCard x={x} />
      <ExcActions x={x} resolveSignal={resolveSig} />
      <ShipmentInstructions s={s} legSeq={x.legSeq} canWrite={k.canWrite} />
      {x.rule === 'EWAY_EXPIRY' && x.state !== 'cleared' && <EwayRecord s={s} leg={s.legs.find((l) => l.seq === x.legSeq)} />}
      <Playbook x={x} />
      <ClaimLink x={x} s={s} />
      <Precedents x={x} s={s} />
      <div className="rounded-card border border-line bg-raise p-3 shadow-rest">
        <div className="flex items-center justify-between">
          <span className="mono font-semibold">{s.plan.ref}</span>
          <Btn kind="line" onClick={() => ui.select(s.id)}>
            Open shipment ↵
          </Btn>
        </div>
        <div className="mt-1 text-body text-muted">
          {CLIENT[s.plan.clientId]?.name} · {LOC[s.plan.origin]?.name} → {LOC[s.plan.destination]?.name}
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-body">
          <div>
            <div className="text-small text-muted">Status</div>
            <Status s={s.status} />
          </div>
          <div>
            <div className="text-small text-muted">Predicted</div>
            <span className="tnum">{abs(s.predictedEta)}</span>
          </div>
          <div>
            <div className="text-small text-muted">Drift</div>
            <span className="tnum">{signedH(s.driftH)}</span>
          </div>
        </div>
      </div>
      <p className="text-small text-faint">Keys: j/k move · e acknowledge · m assign to me · r resolve · Enter open shipment</p>
    </div>
  );
}

/** A claim against the carrier, opened from this exception; or the one already open. */
function ClaimLink({ x, s }: { x: XS; s: SS }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useStateC(false);
  useHold(k, { kind: 'exception', id: x.id }, 'claim', open);
  const existing = k.claims.find((c) => c.exceptionId === x.id);
  return (
    <div className="flex flex-wrap items-center gap-2 text-body">
      {existing ? (
        <>
          <span>
            Claim {existing.id}: {existing.status.toLowerCase()}
          </span>
          <Btn onClick={() => ui.go('audit')}>Open the claims desk</Btn>
        </>
      ) : (
        <Btn kind="line" disabled={!k.canWrite} onClick={() => setOpen(true)}>
          Open a claim against the carrier
        </Btn>
      )}
      {open && <OpenClaim s={s} x={x} onClose={() => setOpen(false)} />}
    </div>
  );
}
