import { useMemo, useState } from 'react';
import { revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import { CLIENT, PARTY } from '@/kernel/ref';
import { buildRows } from '@/kernel/metrics';
import { scan } from '@/kernel/changes';
import { dataQuality } from '@/kernel/dataquality';
import { projectMTargets, views } from '@/kernel/mtargets';
import { targetFor } from '@/kernel/slabudget';
import { kpiTree } from '@/kernel/kpitree';
import { HISTORY_W } from '@/kernel/mforecast';
import { buildDigest, digestByRules, digestFacts, DIGEST_ROLE_LABEL, filterDigestItems, type DigestQueue, type DigestRole, type DigestTab } from '@/kernel/digest';
import { newNumbers } from '@/kernel/briefing';
import { AiError } from '@/kernel/ai';
import { digestProse } from '@/kernel/aitasks';
import { Btn, cx, Intro, PageHead } from './bits';
import { DOT_SHAPE } from './markshape';

const D = 864e5;
const L = { carrier: (k: string) => PARTY[k]?.name ?? k, lane: (k: string) => k, client: (k: string) => CLIENT[k]?.short ?? k };

/** Analytics → Digests (#211): the weekly digest for each role, previewed; every line opens its screen. */
export function DigestsView({ ships, onOpen }: { ships: Map<string, ShipmentState>; onOpen: (tab: DigestTab) => void }) {
  const k = useKernel();
  const now = k.now;
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(() => buildRows({ from: now - (HISTORY_W + 1) * 7 * D, to: now }, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [now, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const [role, setRole] = useState<DigestRole>(k.role === 'admin' ? 'leadership' : 'ops');
  const findings = useMemo(() => scan(rows, now, { internal: true }), [rows, now]);
  const p = useMemo(() => projectMTargets(k.events), [k.events]);
  const targets = useMemo(() => {
    const clients = [...new Set(rows.map((r) => r.s.plan.clientId))].map((c) => ({ clientId: c, ...targetFor(c, k.targets) }));
    return views(rows, p.targets, clients.map((c) => ({ clientId: c.clientId, value: c.value, source: c.source })), now);
  }, [rows, p.targets, k.targets, now]);
  const dq = useMemo(() => dataQuality(ships.values(), now), [ships, now]);
  const tree = useMemo(() => {
    const week = rows.filter((r) => r.deliveredAt >= now - 7 * D);
    const prior = rows.filter((r) => r.deliveredAt >= now - 14 * D && r.deliveredAt < now - 7 * D);
    return kpiTree(week, prior, 'internal', L);
  }, [rows, now]);
  const viewer = k.role === 'viewer';
  const eff: DigestRole = viewer && role === 'leadership' ? 'ops' : role;
  const d = useMemo(() => buildDigest({ role: eff, now, simulated: k.workspace === 'sandbox', findings, targets, carriers: dq.carrier, clients: dq.client, tree, label: { client: L.client, carrier: L.carrier }, kind: k.teamKind }), [eff, now, k.workspace, findings, targets, dq, tree, k.teamKind]);
  const facts = digestFacts(d);
  const [queue, setQueue] = useState<DigestQueue>('all');
  const totalLines = d.sections.reduce((n, s) => n + s.items.length, 0);
  const shownLines = d.sections.reduce((n, s) => n + filterDigestItems(s.items, queue).length, 0);
  const [claude, setClaude] = useState<{ text: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const write = async () => {
    setBusy(true);
    setErr(null);
    try {
      const text = await digestProse(facts);
      const extra = newNumbers(facts, text);
      if (extra.length) setErr(`Claude's wording brought in figures that are not in the digest (${extra.slice(0, 3).join(', ')}), so the rule-written text is shown.`);
      else setClaude({ text, key: facts });
    } catch (e) {
      setErr(e instanceof AiError ? `${e.message} The rule-written text is shown.` : 'The digest could not be reworded. The rule-written text is shown.');
    } finally {
      setBusy(false);
    }
  };
  const prose = claude && claude.key === facts ? claude.text : digestByRules(d);
  const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <div className="scroll-y h-full text-body" aria-label="Digests">
      <PageHead
        title="Weekly digests"
        sub={
          <>
            <Intro className="" more="It draws on what changed, targets at risk, data quality and the KPI tree. Sending it by email, Slack or Teams goes through the alert channels in the standalone app.">
              The digest each role gets every week, built by rules. Every line opens the screen it comes from. Previewed here; nothing is sent from this page.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-1">
        {(Object.keys(DIGEST_ROLE_LABEL) as DigestRole[]).map((r) => (
          <button key={r} disabled={viewer && r === 'leadership'} title={viewer && r === 'leadership' ? 'The leadership digest carries cost' : undefined} className={cx('rounded-[4px] px-2 py-1 disabled:opacity-40', eff === r ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setRole(r)}>
            {DIGEST_ROLE_LABEL[r]}
          </button>
        ))}
      </div>
      <article className="mt-3 max-w-[820px] rounded-[6px] border border-line bg-raise p-5" aria-label={`Digest for ${DIGEST_ROLE_LABEL[eff]}`}>
        <div className="text-[11.5px] text-muted">Week ending {day(now)} · for {DIGEST_ROLE_LABEL[eff].toLowerCase()}</div>
        <h2 className="mt-1 text-section font-semibold">Your week at the 4PL</h2>
        {totalLines > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: digest lines needing attention'],
                ['good', 'Good news', 'Queue: digest lines with good news'],
                ['other', 'Other lines', 'Queue: other digest lines'],
                ['all', 'All lines', 'Queue: every digest line'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              {shownLines} of {totalLines} shown
            </span>
          </div>
        )}
        {totalLines > 0 && shownLines === 0 && <p className="mt-2 text-[12.5px] text-muted">No lines in this queue.</p>}
        {d.sections.map((s) => (
          <section key={s.title} className="mt-4">
            <div className="flex items-baseline gap-2">
              <h3 className="font-semibold">{s.title}</h3>
              <button className="text-[11.5px] text-ai hover:underline" onClick={() => onOpen(s.tab)}>
                open
              </button>
            </div>
            {s.items.length === 0 ? (
              <p className="mt-1 text-muted">{s.empty}</p>
            ) : filterDigestItems(s.items, queue).length === 0 ? (
              <p className="mt-1 text-muted">No lines in this queue here.</p>
            ) : (
              <ul className="mt-1 space-y-1">
                {filterDigestItems(s.items, queue).map((x) => (
                  <li key={x.key} className="flex gap-2">
                    <i aria-hidden data-shape={x.tone === 'warn' ? 'triangle' : 'circle'} className={cx('mt-[6px] inline-block h-1.5 w-1.5 shrink-0 rounded-full', x.tone === 'warn' ? `bg-red ${DOT_SHAPE.triangle}` : x.tone === 'ok' ? 'bg-ok' : 'bg-muted')} />
                    <button className="tnum text-left hover:underline" onClick={() => onOpen(x.tab)}>
                      {x.text}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        <div className="mt-5 border-t border-line pt-3">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">As a message</h3>
            <span className="text-[11.5px] text-muted">{claude && claude.key === facts ? 'Worded by Claude, checked against the figures above' : 'Worded by rules'}</span>
            <Btn busy={!!busy} className="ml-auto" disabled={busy} onClick={write}>
              {busy ? 'Wording…' : 'Word it with Claude'}
            </Btn>
          </div>
          {err && <p className="mt-2 text-amber">{err}</p>}
          <div className="mt-2 whitespace-pre-line text-[13px] leading-relaxed" data-testid="digest-text">
            {prose}
          </div>
        </div>
      </article>
      </div>
    </div>
  );
}
