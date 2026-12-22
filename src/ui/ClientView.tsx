import { fmtKg } from '@/kernel/carbon';
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { AiError, gmailCreateDraft, rewriteNotice } from '@/kernel/ai';
import { CLIENT, CLIENTS, MODE_LABEL } from '@/kernel/ref';
import { buildRows, MEASURE } from '@/kernel/metrics';
import { delayNoticeByRules, noticeAfterH, noticesDue, rewritePrompt, trackingView, weekly, weeklyByRules, type NoticeDue, type TrackRow } from '@/kernel/client';
import { primaryMode } from '@/kernel/analytics';
import { Btn, cx, Empty, ModeIcon } from './bits';
import { MoreTabs, usePathTabs } from './paths';
import { abs, day } from './format';
import { renewals } from '@/kernel/clientcontract';
import { ContractTab, ReviewTab } from './ClientContracts';

type Tab = 'tracking' | 'notices' | 'weekly' | 'log' | 'contract' | 'review';
const lateText = (h: number) => (Math.abs(h) < 1 ? 'on plan' : `${h > 0 ? '+' : '−'}${Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)} d` : `${Math.round(Math.abs(h))} h`}`);

/** Client updates: what a client sees of its own shipments, and the notices drafted for a person to approve. */
export function ClientView() {
  const k = useKernel();
  const [clientId, setClientId] = useState(CLIENTS[0]?.id ?? '');
  const [tab, setTab] = useState<Tab>('tracking');
  const rows = useMemo(() => trackingView(k.list, clientId), [k.list, clientId]);
  const due = useMemo(() => noticesDue(k.list, clientId, k.notices), [k.list, clientId, k.notices]);
  const log = k.notices.filter((n) => n.clientId === clientId);
  const sim = k.workspace === 'sandbox';
  const renewDue = renewals(k.clientContracts, Date.now()).some((r) => r.clientId === clientId && r.state !== 'ok');
  const tabs = [
    ['tracking', `Tracking (${rows.filter((r) => !r.delivered).length} open)`],
    ['notices', `Delay notices${due.length ? ` (${due.length} to review)` : ''}`],
    ['weekly', 'Weekly summary'],
    ['log', `Sent log (${log.length})`],
    ['contract', `Contract${renewDue ? ' (renewal due)' : ''}`],
    ['review', 'Quarterly review'],
  ] as [Tab, string][];
  // the path in view keeps its tabs in front and the rest behind "More" (#729)
  const split = usePathTabs('clients', tabs.map(([t]) => t), tab, setTab);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-4 py-2">
        <h1 className="text-[14px] font-semibold">Client updates</h1>
        <select className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={clientId} onChange={(e) => setClientId(e.target.value)} aria-label="Client">
          {CLIENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap gap-1" role="tablist">
          {tabs.filter(([t]) => split.front.includes(t)).map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', tab === t ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {label}
            </button>
          ))}
          <MoreTabs more={split.more} label={(t) => tabs.find((x) => x[0] === t)?.[1] ?? t} onTab={setTab} />
        </div>
        <span className="ml-auto text-[12px] text-muted">Nothing here is sent automatically: a person approves every message.</span>
      </div>
      {sim && tab !== 'contract' && tab !== 'review' && <div className="border-b border-line bg-amber/10 px-4 py-1.5 text-[12px]">Practice data: these shipments are simulated. Drafts made here say so.</div>}
      <div className={cx('min-h-0 flex-1', tab !== 'review' && 'scroll-y')}>
        {tab === 'tracking' ? (
          <Tracking rows={rows} clientId={clientId} />
        ) : tab === 'notices' ? (
          <Notices due={due} clientId={clientId} />
        ) : tab === 'weekly' ? (
          <WeeklyTab clientId={clientId} />
        ) : tab === 'contract' ? (
          <ContractTab clientId={clientId} />
        ) : tab === 'review' ? (
          <ReviewTab clientId={clientId} />
        ) : (
          <Log clientId={clientId} />
        )}
      </div>
    </div>
  );
}

function Tracking({ rows, clientId }: { rows: TrackRow[]; clientId: string }) {
  const [showDone, setShowDone] = useState(false);
  const shown = rows.filter((r) => showDone || !r.delivered);
  return (
    <div className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-3 text-[12.5px] text-muted">
        <span>The tracking view {CLIENT[clientId]?.short} would see: its own shipments only, with no prices, carriers&apos; rates or other clients. Read-only.</span>
        <label className="ml-auto flex items-center gap-1.5">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show delivered
        </label>
      </div>
      {shown.length === 0 ? (
        <Empty title="No shipments">This client has no {showDone ? '' : 'open '}shipments.</Empty>
      ) : (
        <div className="scroll-x">
        <table className="w-full text-[12.5px]" aria-label="Client tracking view">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 pr-2 font-normal">Shipment</th>
              <th className="pr-2 font-normal">Route</th>
              <th className="pr-2 font-normal">Status</th>
              <th className="pr-2 font-normal">Planned delivery</th>
              <th className="pr-2 font-normal">Expected</th>
              <th className="pr-2 text-right font-normal">Against plan</th>
              <th className="pr-2 text-right font-normal" title="Estimated from distance, weight and indicative factors per mode (ISO 14083 structure), not carrier-reported figures">CO2e (estimate)</th>
              <th className="pr-2 font-normal">Latest update</th>
              <th className="font-normal">References</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b border-line align-top">
                <td className="py-1.5 pr-2">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <ModeIcon m={r.mode} />
                    <span className="mono">{r.ref}</span>
                  </span>
                </td>
                <td className="pr-2">
                  {r.from} → {r.to}
                </td>
                <td className="pr-2">{r.status}</td>
                <td className="tnum pr-2">{abs(r.plannedDelivery)}</td>
                <td className="tnum pr-2">
                  {abs(r.expectedDelivery)}
                  {!r.delivered && <span className="text-muted"> (forecast)</span>}
                </td>
                <td className={cx('tnum pr-2 text-right', r.lateH >= noticeAfterH(r.mode) && 'font-semibold text-red')}>{lateText(r.lateH)}</td>
                <td className="tnum pr-2 text-right">{fmtKg(r.co2Kg)}</td>
                <td className="pr-2">{r.last ? `${r.last.what}, ${r.last.where}, ${abs(r.last.at)}` : <span className="text-muted">none yet</span>}</td>
                <td className="mono text-[11.5px] text-muted" title={Object.entries(r.refs).map(([key, v]) => `${key} ${v}`).join('\n')}>
                  {Object.entries(r.refs)
                    .filter(([key]) => ['PO', 'MBL', 'MAWB', 'Container'].includes(key))
                    .map(([key, v]) => `${key} ${v}`)
                    .join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}

/** A draft a person edits, optionally has Claude rewrite (facts checked), approves, then copies or saves to Gmail. */
function Draft({
  start,
  kind,
  onApprove,
  label,
}: {
  start: { subject: string; body: string };
  kind: 'delay notice' | 'weekly summary';
  onApprove: (d: { subject: string; body: string; by: 'claude' | 'rules' }) => Promise<void>;
  label: string;
}) {
  const [subject, setSubject] = useState(start.subject);
  const [body, setBody] = useState(start.body);
  const [by, setBy] = useState<'claude' | 'rules'>('rules');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{
    ok: boolean;
    t: string;
    url?: string;
  } | null>(null);
  const [approved, setApproved] = useState(false);
  const [to, setTo] = useState('');
  const recipients = to.split(/[,;\s]+/).filter(Boolean);
  const validTo = recipients.length > 0 && recipients.every((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));
  const field = 'w-full rounded-[4px] border border-line bg-bg px-2 text-[16px] sm:text-[12.5px]';
  return (
    <div className="space-y-2" aria-label={label} role="group">
      <input className={cx(field, 'h-7')} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={approved} aria-label="Subject" />
      <textarea className={cx(field, 'py-1.5')} rows={kind === 'weekly summary' ? 16 : 11} value={body} onChange={(e) => setBody(e.target.value)} disabled={approved} aria-label="Message" />
      {!approved ? (
        <div className="flex flex-wrap items-center gap-2">
          <Btn
            kind="ai"
            disabled={!!busy}
            onClick={async () => {
              setBusy('Claude is rewriting…');
              setMsg(null);
              try {
                const r = await rewriteNotice(start, rewritePrompt(start, kind));
                if (r.missing.length)
                  setMsg({
                    ok: false,
                    t: `Claude's version dropped facts (${r.missing.slice(0, 4).join(', ')}), so the rule-based draft is kept.`,
                  });
                else {
                  setSubject(r.subject);
                  setBody(r.body);
                  setBy('claude');
                  setMsg({
                    ok: true,
                    t: 'Rewritten by Claude. Every date, reference and figure was checked against the facts.',
                  });
                }
              } catch (e) {
                setMsg({
                  ok: false,
                  t: e instanceof AiError ? `${e.message} The rule-based draft is ready as it is.` : 'The rewrite failed. The rule-based draft is ready as it is.',
                });
              } finally {
                setBusy(null);
              }
            }}
          >
            Rewrite with Claude
          </Btn>
          <Btn
            kind="solid"
            disabled={!!busy || !body.trim()}
            onClick={async () => {
              setBusy('Recording…');
              try {
                await onApprove({ subject, body, by });
                setApproved(true);
                setMsg({
                  ok: true,
                  t: 'Approved and recorded. Nothing has been sent: copy it or save it as a Gmail draft, then send it yourself.',
                });
              } finally {
                setBusy(null);
              }
            }}
          >
            Approve
          </Btn>
          {busy && <span className="text-[12px] text-ai">{busy}</span>}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Btn
            kind="line"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
                setMsg({ ok: true, t: 'Copied.' });
              } catch {
                setMsg({
                  ok: false,
                  t: 'Copy was blocked here. Select the text and copy it manually.',
                });
              }
            }}
          >
            Copy
          </Btn>
          <input className={cx(field, 'h-7 w-[240px]')} placeholder="Client email for a Gmail draft" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Client email" />
          <Btn
            kind="line"
            disabled={!validTo || !!busy}
            onClick={async () => {
              setBusy('Saving to your Gmail drafts…');
              try {
                const d = await gmailCreateDraft(recipients, subject, body);
                setMsg({
                  ok: true,
                  t: 'Saved to your Gmail drafts. Review and send it from Gmail.',
                  url: d.viewUrl,
                });
              } catch (e) {
                setMsg({
                  ok: false,
                  t: e instanceof AiError ? e.message : 'Saving the draft failed. Check Gmail before trying again.',
                });
              } finally {
                setBusy(null);
              }
            }}
          >
            Save as Gmail draft
          </Btn>
        </div>
      )}
      {msg && (
        <p className={cx('text-[12px]', msg.ok ? 'text-muted' : 'text-amber')}>
          {msg.t}
          {msg.url && (
            <>
              {' '}
              <a className="underline" href={msg.url} target="_blank" rel="noreferrer">
                Open in Gmail
              </a>
            </>
          )}
        </p>
      )}
    </div>
  );
}

function Notices({ due, clientId }: { due: NoticeDue[]; clientId: string }) {
  const k = useKernel();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [kept, setKept] = useState<NoticeDue[]>([]); // approved in this visit: stay on screen to copy or save
  const sim = k.workspace === 'sandbox';
  const shown = [...due, ...kept.filter((x) => x.s.plan.clientId === clientId && !due.some((d) => d.s.id === x.s.id))];
  return (
    <div className="space-y-2 px-4 py-3">
      <p className="text-[12.5px] text-muted">
        A notice is offered when a shipment&apos;s expected delivery is past its plan by twice the internal delay threshold:{' '}
        {(['ocean', 'air', 'road'] as const).map((m) => `${MODE_LABEL[m].toLowerCase()} ${noticeAfterH(m)} h`).join(', ')}. That threshold is an assumption until it is agreed per client. A shipment is offered again if it
        slips that much further.
      </p>
      {shown.length === 0 && <Empty title="No delays to report">No open shipment of {CLIENT[clientId]?.short} is past its notice threshold, or each one has been noticed already.</Empty>}
      {shown.map((d) => (
        <section key={d.s.id} className="rounded-[4px] border border-line bg-raise" aria-label={`Delay notice for ${d.s.plan.ref}`}>
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-[12.5px]">
            <ModeIcon m={primaryMode(d.s)} />
            <span className="mono font-medium">{d.s.plan.ref}</span>
            <span className="tnum font-semibold text-red">{lateText(d.driftH)} against plan</span>
            <span className="text-muted">
              threshold {d.thresholdH} h{d.previous ? ` · last ${d.previous.kind === 'skipped' ? 'skipped' : 'noticed'} at ${lateText(d.previous.driftH ?? 0)}, ${day(d.previous.at)}` : ''}
            </span>
            {open !== d.s.id && k.canWrite && (
              <span className="ml-auto flex gap-2">
                <Btn kind="line" onClick={() => setOpen(d.s.id)}>
                  Draft notice
                </Btn>
                <Btn onClick={() => k.skipNotice(d.s.id, clientId, d.driftH, 'Not needed at this level')}>Skip</Btn>
              </span>
            )}
          </div>
          {open === d.s.id && (
            <div className="border-t border-line px-3 py-2.5">
              <Draft
                label={`Notice for ${d.s.plan.ref}`}
                kind="delay notice"
                start={delayNoticeByRules(d.s, sim)}
                onApprove={async (x) => {
                  setKept((v) => [...v, d]);
                  await k.approveNotice(d.s.id, {
                    clientId,
                    kind: 'delay',
                    driftH: d.driftH,
                    ...x,
                  });
                }}
              />
              {!kept.some((x) => x.s.id === d.s.id) && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    className="h-7 min-w-0 flex-1 rounded-[4px] border border-line bg-bg px-2 text-[16px] sm:text-[12.5px]"
                    placeholder="Why skip (optional)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    aria-label="Why skip"
                  />
                  <Btn
                    onClick={async () => {
                      await k.skipNotice(d.s.id, clientId, d.driftH, note);
                      setOpen(null);
                      setNote('');
                    }}
                  >
                    Skip this notice
                  </Btn>
                </div>
              )}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function WeeklyTab({ clientId }: { clientId: string }) {
  const k = useKernel();
  const [end] = useState(() => k.now);
  const w = useMemo(() => {
    const rows = buildRows({ from: end - 7 * 24 * 3600_000, to: end, client: clientId }, k.list, k.exceptions, k.contractFor, k.orders, k.loads);
    return weekly(k.list, clientId, end, k.notices, MEASURE.onTime.calc(rows));
  }, [k.list, k.exceptions, k.contractFor, k.orders, k.loads, k.notices, clientId, end]);
  const start = useMemo(() => weeklyByRules(w, k.workspace === 'sandbox'), [w, k.workspace]);
  return (
    <div className="grid gap-4 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div>
        <p className="mb-2 text-[12.5px] text-muted">
          Built from the event log for {day(w.from)} to {day(w.to)}. The on-time rate uses the catalogue&apos;s definition, with its likely range. No prices appear.
        </p>
        <Draft
          key={`${clientId}|${w.to}`}
          label="Weekly summary"
          kind="weekly summary"
          start={start}
          onApprove={(x) =>
            k.approveNotice('_client', {
              clientId,
              kind: 'weekly',
              periodFrom: w.from,
              periodTo: w.to,
              ...x,
            })
          }
        />
      </div>
      <dl className="h-fit space-y-1 rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
        <Row k="Delivered" v={w.delivered.length} />
        <Row k="On time" v={w.onTime?.value != null && w.onTime.n ? `${Math.round(w.onTime.value * 100)}% (${Math.round((w.onTime.lo ?? 0) * 100)}–${Math.round((w.onTime.hi ?? 0) * 100)}%)` : 'not measured'} />
        <Row k="New bookings" v={w.booked.length} />
        <Row k="In transit" v={w.inTransit.length} />
        <Row k="Running late" v={w.late.length} />
        <Row k="Delay notices approved" v={w.noticesSent} />
      </dl>
    </div>
  );
}
const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
  <div className="flex justify-between gap-2">
    <dt className="text-muted">{k}</dt>
    <dd className="tnum">{v}</dd>
  </div>
);

function Log({ clientId }: { clientId: string }) {
  const k = useKernel();
  const log = k.notices.filter((n) => n.clientId === clientId);
  const ref = (sid: string) => k.shipments.get(sid)?.plan.ref ?? sid;
  if (!log.length) return <Empty title="Nothing approved yet">Approved notices and weekly summaries are recorded here, with who approved them.</Empty>;
  return (
    <ul className="space-y-1.5 px-4 py-3 text-[12.5px]">
      {log.map((n, i) => (
        <li key={i} className="rounded-[4px] border border-line bg-raise px-3 py-2">
          <div className="flex flex-wrap gap-2">
            <span className="font-medium">{n.kind === 'weekly' ? 'Weekly summary' : n.kind === 'delay' ? 'Delay notice' : 'Notice skipped'}</span>
            {n.shipmentId !== '_client' && <span className="mono">{ref(n.shipmentId)}</span>}
            <span className="text-muted">
              {abs(n.at)} · {k.nameOf(n.actor)}
              {n.driftH != null && ` · at ${lateText(n.driftH)}`}
            </span>
          </div>
          {n.subject && <div className="mt-0.5">{n.subject}</div>}
          {n.note && <div className="mt-0.5 text-muted">{n.note}</div>}
        </li>
      ))}
    </ul>
  );
}
