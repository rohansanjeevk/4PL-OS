// Audit → Customs papers (#1186): imports still on their way, what customs will want that is missing or disagrees, the
// time left, who holds it and the message to them. A person sends the message; nothing is filed from here.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { answersIn, askedEvent, askedFor, basisText, customsReadiness, filterReadyRows, projectAsked, READY_DAYS, SOURCES, type AskedState, type ChaseDraft, type Gap, type ReadyRow, type ReadyRowQueue, type Waiting } from '@/kernel/customsready';
import { comparedCases, isStopped, modeOf, projectAgents, waitingFor, type AgentBook } from '@/kernel/agents/book';
import { projectBills } from '@/kernel/etrade';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { CLIENT, LOC } from '@/kernel/ref';
import { dutyTable } from '@/kernel/sources';
import { tariffBook } from '@/kernel/tariff';
import { useUi } from './Shell';
import { Btn, Chevron, cx, Empty, Intro, ModeIcon, PageHead, Stat } from './bits';
import { Def } from './Explore';
import { absAt, day } from './format';

const DUTY = 'customs.readiness' as const;
const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const left = (d: number) => (d <= 0 ? 'Past the date' : d < 2 ? n(Math.max(1, Math.round(d * 24)), 'hour') : n(Math.floor(d), 'day'));
const whoIs = (h: Gap['holder']) => (h.role === 'carrier' ? `the carrier${h.name ? `, ${h.name}` : ''}` : h.role === 'bill holder' ? `the bill’s holder, ${h.name}` : h.name ? `the supplier, ${h.name}` : 'the supplier, whom no paper names');

/** The papers not here in one phrase, then what else is open. */
const summary = (gaps: Gap[]) => {
  const gone = gaps.filter((g) => g.kind === 'missing').map((g) => g.title.replace(/ not here$/, '').toLowerCase());
  return [...(gone.length ? [`Missing: ${gone.join(', ')}`] : []), ...gaps.filter((g) => g.kind !== 'missing').map((g) => g.title)].join(' · ');
};

/** Where the requests on this line stand, in a few words. */
const standing = (r: ReadyRow) => (r.drafts.some((d) => d.reminds != null) ? 'No answer yet: remind them' : r.waiting.some((w) => w.itemId) ? 'Answered: the reply waits in Intake' : r.waiting.length ? 'Asked, waiting for an answer' : '');

export function CustomsReady() {
  const k = useKernel();
  const live = k.workspace === 'live';
  // a practice day is three minutes, so the sandbox looks more often
  const slot = live ? 60_000 : 10_000;
  const minute = Math.floor(k.now / slot) * slot;
  const asked = useMemo(() => projectAsked(k.events), [k.events]);
  const rows = useMemo(
    () => customsReadiness({ ships: k.list, docs: k.docs, decisions: k.docDecisions, now: minute, live, boxes: k.dnd, bills: k.canSimulate ? projectBills(k.events) : undefined, duty: dutyTable({ events: k.events, live }), tariff: tariffBook(k.events, live).current, asked, answers: answersIn(k.staging) }),
    [asked, k.staging, k.list, k.docs, k.docDecisions, k.dnd, k.events, k.canSimulate, minute, live],
  );
  // only what waits for a person: while the desk is in shadow mode its choices stay out of sight
  const book = useMemo(() => projectAgents(k.events), [k.events]);
  const proposed = useMemo(() => new Map(waitingFor(book, DUTY).map((p) => [String(p.params?.message), p.id])), [book]);
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const [queue, setQueue] = useState<ReadyRowQueue>('all');
  const shownRows = filterReadyRows(rows, queue);
  const wait = rows.filter((r) => !r.ready);
  const none = wait.filter((r) => r.gaps.some((g) => g.kind === 'none')).length;
  const shown = open === undefined ? rows[0]?.shipmentId : open;
  const notAsked = wait.filter((r) => r.gaps.some((g) => !g.optional && !askedFor(g.id, asked.get(r.shipmentId) ?? []))).length;
  return (
    <div className="scroll-y h-full text-body" data-testid="customs-ready">
      <PageHead title={!rows.length ? 'No import is due' : wait.length ? `${rows.length - wait.length} of ${n(rows.length, 'import')} ready for customs` : 'Every import is ready for customs'} sub={`Due within ${READY_DAYS} days and not yet arrived.${k.canSimulate ? ' Practice data: shipments are simulated.' : ''}`} />
      <DeskLine book={book} waiting={proposed.size} />
      {rows.length ? (
        <>
          <div className="stat-row border-b border-line bg-panel">
            <Stat label="To settle" value={String(wait.length)} sub={none ? `a paper is missing or differs; ${none} with none yet` : 'a paper is missing or differs'} tone={wait.length ? 'amber' : undefined} />
            <Stat label="Least time left" value={wait.length ? left(wait[0].daysLeft) : '—'} sub={wait.length ? wait[0].ref : 'nothing open'} tone={wait.length && wait[0].daysLeft < 2 ? 'red' : undefined} />
            <Stat label="Not asked for yet" value={String(notAsked)} sub="imports nobody has asked about" />
          </div>
          <div className="border-b border-line px-5 py-3">
            <Intro more={<HowItWorks />}>Nothing is filed with customs from here and no customs code is chosen. A person sends each message.</Intro>
          </div>
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-5 py-2" role="group" aria-label="Imports by queue">
            {(
              [
                ['attention', 'Needs attention', 'Queue: imports still to settle'],
                ['none', 'No papers yet', 'Queue: imports with no papers on record'],
                ['waiting', 'Asked, waiting', 'Queue: imports asked and waiting'],
                ['ready', 'Ready', 'Queue: imports ready to clear'],
                ['all', 'All imports', 'Queue: every import due'],
              ] as [ReadyRowQueue, string, string][]
            ).map(([v, label, aria]) => (
              <button key={v} type="button" aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="customs-queue-count">
              {shownRows.length} of {rows.length} shown
            </span>
          </div>
          {shownRows.length ? (
            <ul>
              {shownRows.map((r) => (
                <Row key={r.shipmentId} r={r} asked={asked.get(r.shipmentId) ?? []} proposed={proposed} open={shown === r.shipmentId} toggle={() => setOpen(shown === r.shipmentId ? null : r.shipmentId)} />
              ))}
            </ul>
          ) : (
            <p className="px-5 py-3 text-muted">No imports in this queue.</p>
          )}
        </>
      ) : (
        <Empty title="Nothing on its way">Ocean and air shipments from another country appear here from {READY_DAYS} days before they arrive.</Empty>
      )}
    </div>
  );
}

/** The Customs desk itself (#1181): how it is set, and a run now. Its limits and its stop are in the agents' control room. */
function DeskLine({ book, waiting }: { book: AgentBook; waiting: number }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const mode = modeOf(book, DUTY);
  const stopped = isStopped(book, DUTY);
  const seen = comparedCases(book, DUTY);
  const act = async (f: () => Promise<string>) => {
    setBusy(true);
    try {
      setMsg(await f());
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy(false);
  };
  const state = stopped
    ? 'Stopped. An admin can start it again.'
    : mode === 'off'
      ? 'Off.'
      : mode === 'shadow'
        ? `In shadow mode: it records which messages it would send and does not show them.${seen.length ? ` Agreed with people on ${seen.filter((p) => p.compared!.agreed).length} of ${seen.length} so far.` : ''}`
        : waiting
          ? `${n(waiting, 'message')} proposed, waiting for you.`
          : 'Nothing proposed is waiting.';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-5 py-2" data-testid="customs-desk">
      <span className="font-medium">Customs desk</span>
      <span className="text-muted">{state}</span>
      {msg && <span role="status">{msg}</span>}
      {!stopped && (
        <span className="ml-auto flex items-center gap-2 max-sm:ml-0">
          {mode === 'shadow' && k.can('AGENT_MODE_SET') && (
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => act(async () => { await k.setAgentMode(DUTY, 'propose'); await k.runAgents([DUTY]); return 'It now proposes. A person sends each message.'; })}>
              Let it propose
            </Btn>
          )}
          {mode !== 'off' && (
            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => act(async () => { const r = await k.runAgents([DUTY]); return mode === 'shadow' ? 'Looked.' : r.proposed ? `${r.proposed} new.` : 'Nothing new.'; })}>
              Look now
            </Btn>
          )}
        </span>
      )}
    </div>
  );
}

function HowItWorks() {
  return (
    <div className="space-y-1">
      <p>Each import is checked for a bill of lading or air waybill, an invoice and a packing list. The values on them are compared with each other and with the booking. A certificate of origin is listed only where it would lower the duty.</p>
      <p>These requirements come from official pages. Everything else is marked as a practice rule. Some goods need other papers, such as a licence or a test report: this check does not know them, so ask the broker.</p>
      <ul className="list-disc pl-5">
        {Object.values(SOURCES).map((s) => (
          <li key={s.url}>
            <a className="underline" href={s.url} target="_blank" rel="noreferrer">
              {s.label}
            </a>
            , read {s.read}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ r, asked, proposed, open, toggle }: { r: ReadyRow; asked: AskedState[]; proposed: Map<string, string>; open: boolean; toggle: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const need = r.gaps.filter((g) => !g.optional);
  return (
    <li className="border-b border-line2" data-testid="customs-row">
      <button type="button" aria-expanded={open} onClick={toggle} className="grid w-full grid-cols-[1fr_auto_16px] items-center gap-x-4 gap-y-0.5 px-5 py-2.5 text-left hover:bg-raise md:grid-cols-[180px_minmax(0,1fr)_170px_110px_16px]">
        <span>
          <span className="mono font-medium">{r.ref}</span>
          <span className="block text-small text-muted">{CLIENT[r.clientId]?.short ?? r.clientId}</span>
        </span>
        <span className="order-last col-span-full text-muted md:order-none md:col-span-1">
          {need.length ? (
            <>
              {summary(need)}
              {standing(r) && <span className="block text-small">{standing(r)}</span>}
            </>
          ) : <span className="text-ok">Ready{r.gaps.length ? ', and a lower duty may be possible' : ''}</span>}
        </span>
        <span className="hidden md:block">
          <span className="flex items-center gap-1.5">
            <ModeIcon m={r.mode} />
            {LOC[r.port]?.name ?? r.port}
          </span>
          <span className="block text-small text-muted">
            {r.arrivalFrom === 'estimate' ? 'Expected' : 'Planned'} {day(r.arrival)}
          </span>
        </span>
        <span className={cx('tnum text-right font-medium', need.length > 0 && (r.daysLeft < 2 ? 'text-red' : r.daysLeft < 5 && 'text-amber'))}>
          {!need.length && r.daysLeft <= 0 ? 'Due now' : left(r.daysLeft)}
          {r.daysLeft > 0 && <span className="block text-small font-normal text-muted">left</span>}
        </span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="space-y-4 bg-panel px-5 pb-4 pt-3">
          <p>
            Papers needed by <b className="font-semibold">{absAt(r.due.at, r.port)}</b>: {r.due.why}. <span className="text-muted">{basisText(r.due.basis)}.</span>{' '}
            <button type="button" className="font-medium text-ai hover:underline" onClick={() => ui.select(r.shipmentId)}>
              Open the shipment
            </button>
          </p>
          {r.arrival < k.now && <p className="text-amber">It was due on {day(r.arrival)} and no arrival is reported, so this date may have moved. Ask the carrier.</p>}
          {r.gaps.length > 0 && (
            <ul className="divide-y divide-line2 rounded-card border border-line bg-raise">
              {r.gaps.map((g) => {
                const a = askedFor(g.id, asked);
                return (
                  <li key={g.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium">{g.title}</span>
                      <span className={cx('text-small', g.optional ? 'text-muted' : 'text-amber')}>{g.optional ? 'Optional' : 'Needed'}</span>
                    </div>
                    <div>{g.detail}</div>
                    <div className="text-small text-muted">
                      {basisText(g.basis)}. Held by {whoIs(g.holder)}.{a ? ` Asked for on ${day(a.at)}.` : ''}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {r.suggestions.length > 0 && (
            <p>
              No HS code is on the papers. Words in the tariff match {r.suggestions.map((x) => `${x.code} (${x.description})`).join(', ')}. <span className="text-muted">Suggestions only: a person or the broker decides.</span>
            </p>
          )}
          {r.unchecked.map((x) => (
            <p key={x} className="text-muted">
              Not checked: {x}
            </p>
          ))}
          {r.late ? (
            <p>
              If the papers come {r.late.loDays} to {r.late.hiDays} days after it arrives, <b className="tnum font-semibold">{r.late.hiInr > 0 ? `${inr(r.late.loInr)} to ${inr(r.late.hiInr)}` : 'no'}</b> demurrage, after {n(r.late.freeDays, 'free day')}. Estimate{r.late.sample ? ' on sample terms' : ''}.
              <Def name={OTHER_DEFINITIONS.customsLate.name} text={OTHER_DEFINITIONS.customsLate.definition} />
            </p>
          ) : (
            need.length > 0 && <p className="text-muted">No cost of being late: {r.mode === 'air' ? 'air freight has no container clock here' : 'no container terms are on file for this leg'}.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {r.drafts.map((d) => (
              <Message key={d.id} d={d} proposal={proposed.get(d.id)} />
            ))}
            {r.waiting.map((w) => (
              <Sent key={w.ask.id} w={w} />
            ))}
          </div>
        </div>
      )}
    </li>
  );
}

/** A request that is out: who sent it, and what happens next. */
function Sent({ w }: { w: Waiting }) {
  const k = useKernel();
  const ui = useUi();
  return (
    <section className="w-full rounded-card border border-line bg-raise p-3" data-testid="customs-message" aria-label={`Message to ${whoIs(w.ask.holder)}`}>
      <h3 className="font-semibold">Asked {whoIs(w.ask.holder)}</h3>
      <p>
        <span className="text-ok">
          Sent by {k.nameOf(w.ask.by)} on {day(w.ask.at)}.
        </span>{' '}
        {w.itemId
          ? 'They have answered. The reply waits in Intake.'
          : w.promised
            ? `They say the papers will come on ${day(w.promised)}. If they do not, a reminder appears here.`
            : 'No answer yet. If none comes, a reminder appears here.'}
        {k.canSimulate && !w.itemId && <span className="text-muted"> In practice a day’s wait takes three minutes, and answers are simulated.</span>}
      </p>
      {w.itemId && (
        <div className="mt-2">
          <Btn kind="line" onClick={() => ui.go('intake')}>
            Open Intake
          </Btn>
        </div>
      )}
      <details className="mt-1">
        <summary className="cursor-pointer text-small text-muted">The message</summary>
        <pre className="mt-1 max-w-[90ch] whitespace-pre-wrap font-sans text-body">{w.ask.body}</pre>
      </details>
    </section>
  );
}

function Message({ d, proposal }: { d: ChaseDraft; proposal?: string }) {
  const k = useKernel();
  const [write, setWrite] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${d.subject}\n\n${d.body}`);
      setMsg('Copied. Send it from your mail, then press “I have sent it”.');
    } catch {
      setMsg('The browser did not allow copying: select the text instead.');
    }
  };
  const act = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
      setMsg('');
    } catch (e) {
      setMsg((e as Error).message);
    }
    setBusy(false);
  };
  const sent = () =>
    act(async () => {
      // the desk's proposal is approved first: once the request is on record it is no longer proposed
      if (proposal) await k.decideAgent(proposal, 'approved');
      await k.record(askedEvent(d) as unknown as { type: string } & Record<string, unknown>, 'customsready', d.id);
    });
  if (!write && !proposal)
    return (
      <Btn kind="line" onClick={() => setWrite(true)}>
        {d.reminds != null ? 'Remind' : 'Write to'} {whoIs(d.holder)}
      </Btn>
    );
  return (
    <section className="w-full rounded-card border border-line bg-raise p-3" data-testid="customs-message" aria-label={`Message to ${whoIs(d.holder)}`}>
      <h3 className="font-semibold">Message to {whoIs(d.holder)}</h3>
      {d.reminds != null && <p className="text-amber">Asked on {day(d.reminds)}, with no answer that settles it.</p>}
      {proposal && <p className="text-ai">Proposed by the Customs desk. It waits for you.</p>}
      {d.holder.client && <p className="text-amber">This is our client: check the wording before you send it.</p>}
      <pre className="mt-1 max-w-[90ch] whitespace-pre-wrap font-sans text-body">{d.body}</pre>
      <div className="mt-2 flex flex-wrap items-center gap-2">
            <Btn kind="line" onClick={copy}>
              Copy the message
            </Btn>
            <Btn kind="line" busy={busy} disabled={!k.can('CUSTOMS_ASKED')} onClick={sent}>
              I have sent it
            </Btn>
            {proposal && (
              <Btn disabled={busy} onClick={() => act(() => k.decideAgent(proposal, 'refused'))}>
                Not needed
              </Btn>
            )}
        {msg && (
          <span role="status" className="text-muted">
            {msg}
          </span>
        )}
      </div>
    </section>
  );
}
