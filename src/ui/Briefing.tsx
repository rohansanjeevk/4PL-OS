import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError } from '@/kernel/ai';
import { briefingProse } from '@/kernel/aitasks';
import { BRIEF_ROLE_LABEL, briefingByRules, briefingFacts, briefingFrom, buildBriefing, defaultBriefRole, newNumbers, type BriefItem, type BriefRole } from '@/kernel/briefing';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { useUi, type Route } from './Shell';
import { Btn, cx } from './bits';
import { abs, rel } from './format';

// The daily briefing (#185), on the Tower: what changed since the person last read it, what waits on
// a decision today for their role, and what the OS did on its own. Each figure opens the screen it comes from.
// When and how a person read it is kept in this browser only.
const store = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, v: string) {
    try {
      localStorage.setItem(key, v);
    } catch {
      /* storage unavailable */
    }
  },
};
const ROLES: BriefRole[] = ['ops', 'account', 'admin'];
const H = 36e5;

export function Briefing() {
  const k = useKernel();
  const ui = useUi();
  const readKey = `fourpl.briefing.read.${k.me}`;
  const roleKey = `fourpl.briefing.role.${k.me}`;
  const [lastRead, setLastRead] = useState<number | null>(() => Number(store.get(readKey)) || null);
  const [role, setRoleState] = useState<BriefRole>(() => {
    const v = store.get(roleKey);
    return v === 'ops' || v === 'account' || v === 'admin' ? v : defaultBriefRole(k.role);
  });
  const [open, setOpen] = useState(() => !lastRead || Date.now() - lastRead >= 2 * H);
  const [claude, setClaude] = useState<{ text: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [defOpen, setDefOpen] = useState(false);

  const { from, sinceLastRead } = briefingFrom(k.now, lastRead);
  // the window only moves on the hour, so the briefing does not change under the reader every tick
  const fromKey = Math.floor(from / H);
  const b = useMemo(
    () =>
      buildBriefing({
        role,
        from,
        now: k.now,
        me: k.me,
        events: k.events,
        shipments: k.shipments.values(),
        exceptions: k.exceptions,
        plans: k.plans,
        staging: k.staging,
        tendersSent: k.tenders.filter((t) => t.status === 'sent').length,
        handoversUnread: k.handovers.filter((h) => h.by !== k.me && (!h.to || h.to === k.me) && !h.readBy.has(k.me) && k.now - h.at < 72 * H).length,
        notices: k.notices,
        carrierInvoices: k.invoices,
        clientInvoices: k.clientInvoices,
        claims: k.claims,
        rfqsOpen: [...k.rfqs.values()].filter((r) => r.status === 'open').length,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, fromKey, Math.floor(k.now / 6e4), k.me, k.events, k.shipments, k.exceptions, k.plans, k.staging, k.tenders, k.handovers, k.notices, k.invoices, k.clientInvoices, k.claims, k.rfqs],
  );
  const simulated = k.workspace !== 'live';
  const since = sinceLastRead ? `since you last read it (${abs(from)})` : 'in the last 16 hours';
  const facts = briefingFacts(b, since, simulated);
  const rules = briefingByRules(b, since, simulated);
  const prose = claude && claude.key === facts ? claude.text : null;

  const setRole = (r: BriefRole) => {
    setRoleState(r);
    store.set(roleKey, r);
  };
  const markRead = () => {
    const t = Date.now();
    store.set(readKey, String(t));
    setLastRead(t);
    setOpen(false);
  };
  const openItem = (x: BriefItem) => {
    if (x.route === 'shipments' && x.ids) ui.setShipFilter({ ids: x.ids.join(','), idsLabel: `Briefing: ${x.n} ${x.label}` });
    ui.go(x.route as Route);
  };
  const write = async () => {
    setBusy(true);
    setErr(null);
    try {
      const text = await briefingProse(facts);
      const extra = newNumbers(facts, text);
      if (extra.length) setErr(`Claude's wording brought in figures that are not in the briefing (${extra.slice(0, 3).join(', ')}), so the rule-written text is shown.`);
      else setClaude({ text, key: facts });
    } catch (e) {
      setErr(e instanceof AiError ? `${e.message} The rule-written text is shown.` : 'The briefing could not be rewritten. The rule-written text is shown.');
    } finally {
      setBusy(false);
    }
  };

  if (!open)
    return (
      <div className="flex items-center gap-3 border-b border-line bg-panel px-5 py-1.5 text-[12.5px] text-muted" data-testid="briefing">
        <span>Daily briefing{lastRead ? ` read ${rel(lastRead, k.now)}` : ''}.</span>
        {b.decide.length > 0 && (
          <span>
            {b.decide.length} {b.decide.length === 1 ? 'thing waits' : 'things wait'} on a decision today.
          </span>
        )}
        <button className="text-ink underline" onClick={() => setOpen(true)}>
          Open the briefing
        </button>
      </div>
    );

  const Section = ({ title, items, empty }: { title: string; items: BriefItem[]; empty: string }) => (
    <div className="min-w-0">
      <h3 className="mb-1 text-[11.5px] font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {items.length ? (
        <ul className="space-y-0.5">
          {items.map((x) => (
            <li key={x.key}>
              <button className="group flex w-full items-baseline gap-2 text-left" onClick={() => openItem(x)} title={`Open ${x.where}`}>
                <span className={cx('tnum min-w-[2.2em] text-right font-semibold', x.tone === 'warn' ? 'text-amber' : x.tone === 'ok' ? 'text-ok' : 'text-ink')}>{x.n}</span>
                <span className="group-hover:underline">{x.label}</span>
                <span className="ml-auto whitespace-nowrap text-[11.5px] text-muted">{x.where} →</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">{empty}</p>
      )}
    </div>
  );

  return (
    <section className="border-b border-line bg-panel px-5 py-3 text-[13px]" data-testid="briefing" aria-label="Daily briefing">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-[14px] font-semibold">Daily briefing</h2>
        <span className="text-[12px] text-muted">{since}</span>
        {simulated && <span className="rounded-[3px] bg-hover px-1.5 text-[11px] text-muted">Simulated: sandbox data</span>}
        <div className="ml-auto flex items-center gap-1">
          <span className="text-[12px] text-muted">For</span>
          {ROLES.map((r) => (
            <button key={r} onClick={() => setRole(r)} className={cx('h-6 rounded-[4px] px-2 text-[12px]', role === r ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {BRIEF_ROLE_LABEL[r]}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-1 max-w-[80ch] leading-relaxed">{prose ?? rules}</p>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
        <span>{prose ? 'Worded by Claude from the figures below; every figure is from the list.' : 'Written by rules from the figures below.'}</span>
        <Btn busy={!!busy} kind="ai" disabled={busy} onClick={write}>
          {busy ? 'Writing…' : prose ? 'Word it again with Claude' : 'Word it with Claude'}
        </Btn>
        <Btn kind="line" onClick={markRead}>
          Mark as read
        </Btn>
        <button className="underline" onClick={() => setDefOpen((v) => !v)}>
          How these are counted
        </button>
        {err && <span className="text-red">{err}</span>}
      </div>
      {defOpen && <p className="mb-3 max-w-[100ch] text-[12px] text-muted">{OTHER_DEFINITIONS.briefing.definition}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        <Section title="What changed" items={b.changed} empty="Nothing new in this period." />
        <Section title="Waiting on a decision today" items={b.decide} empty="Nothing waits on a decision." />
        <Section title="Done by the OS on its own" items={b.alone} empty="No automatic steps in this period." />
      </div>
    </section>
  );
}
