import { waitingFor } from '@/kernel/agents/book';
import { openTab, usePathTabs } from './paths';
import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT } from '@/kernel/ref';
import { draftHandover, dueAt, filterMyWork, firstRows, myWork, type MyWorkQueue } from '@/kernel/work';
import type { ExceptionState } from '@/kernel/types';
import { feedsToCheck, STATE_WORD } from '@/kernel/feedhealth';
import { openStageWith } from './openStage';
import { useFeedHealth } from './useFeedHealth';
import { useUi } from './Shell';
import { Btn, Sev, SlaClock, Stat, Status, cx } from './bits';
import { rel, signedH } from './format';
import { TeamWorkload } from './Workload';
import { noteOn, openNoteTarget } from './noteopen';
import type { Note } from '@/kernel/notes';

const D = 864e5;
// #547: the playbook review queue and "what the app learned from my work" load only when opened
const PlaybookQueue = lazy(async () => ({ default: (await import('./KnowHow')).PlaybookQueue }));
// #1413: how this person usually decides, and the switch for each
const HowIDecide = lazy(async () => ({ default: (await import('./HowIDecide')).HowIDecide }));
const LearnedFromMe = lazy(async () => ({ default: (await import('./KnowHow')).LearnedFromMe }));

/** One person's desk: what is theirs, what nobody has picked up, what is waiting on them, and the shift handover. */
export function MyWork() {
  const k = useKernel();
  const ui = useUi();
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [allTeam, setAllTeam] = useState(false);
  const [allMine, setAllMine] = useState(false);
  const [queue, setQueue] = useState<MyWorkQueue>('all');
  const [older, setOlder] = useState(false);
  const [teamView, setTeamView] = useState(false);
  const [knowView, setKnowView] = useState<null | 'queue' | 'mine' | 'decide'>(null);
  usePathTabs('mywork', ['desk', 'decide'], knowView === 'decide' ? 'decide' : 'desk', (t) => setKnowView(t === 'decide' ? 'decide' : null)); // a decision’s “How you decide” link opens it here

  const w = useMemo(() => myWork(k.exceptions, k.shipments, k.watching, k.me, k.now), [k.exceptions, k.shipments, k.watching, k.me, k.now]);
  const plansWaiting = k.plans.filter((p) => !p.decided && k.now - p.createdAt < 3 * D);
  const intakeWaiting = k.staging.filter((x) => x.status === 'pending').length;
  const invoicesWaiting = k.invoices.filter((i) => i.status === 'Review').length;
  const tendersOut = k.tenders.filter((t) => t.status === 'sent').length;
  const agentsWaiting = waitingFor(k.agentBook).length;
  const feeds = feedsToCheck(useFeedHealth());
  const decisions = agentsWaiting + plansWaiting.length + intakeWaiting + invoicesWaiting + feeds.length;

  const fresh = k.handovers.filter((h) => h.by !== k.me && (!h.to || h.to === k.me) && !h.readBy.has(k.me) && k.now - h.at < 3 * D);
  const past = k.handovers.filter((h) => !fresh.includes(h)).slice(0, 6);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  const openExc = (x: ExceptionState) => {
    ui.setExcSel(x.id);
    ui.go('exceptions');
  };
  const openMention = (n: Note) => openNoteTarget(k, ui, n);
  const startHandover = () => {
    setText(draftHandover(w, k.shipments, k.now, plansWaiting.length));
    setWriting(true);
  };

  const Row = ({ x, take }: { x: ExceptionState; take?: boolean }) => {
    const s = k.shipments.get(x.shipmentId);
    return (
      <tr className="border-b border-line2 last:border-b-0 hover:bg-hover">
        <td className="w-[74px] py-2 pl-5 pr-2 align-top">
          <Sev s={x.severity} />
        </td>
        <td className="py-2 pr-3 align-top">
          <button className="text-left font-medium hover:underline" onClick={() => openExc(x)}>
            {x.title}
          </button>
          <div className="text-[12px] text-muted">
            {s ? (
              <>
                <button className="mono hover:underline" onClick={() => ui.select(s.id)}>
                  {s.plan.ref}
                </button>{' '}
                · {CLIENT[s.plan.clientId]?.short ?? s.plan.clientId}
              </>
            ) : (
              x.shipmentId
            )}
            {x.comments.length > 0 && <> · {x.comments.length} note{x.comments.length === 1 ? '' : 's'}</>}
          </div>
        </td>
        <td className="tnum py-2 pr-3 text-right align-top text-[12.5px] sm:whitespace-nowrap">
          <SlaClock x={x} now={k.now} />
        </td>
        <td className="w-[1%] whitespace-nowrap py-2 pr-5 text-right align-top">
          {take ? (
            <Btn kind="line" disabled={!k.canWrite || busy === x.id} onClick={() => run(x.id, () => k.assign(x.id, x.shipmentId, k.me))}>
              Take it
            </Btn>
          ) : x.state === 'open' ? (
            <Btn kind="line" disabled={!k.canWrite || busy === x.id} onClick={() => run(x.id, () => k.ack(x.id, x.shipmentId))}>
              Acknowledge
            </Btn>
          ) : (
            <Btn kind="line" onClick={() => openExc(x)}>
              Work it
            </Btn>
          )}
        </td>
      </tr>
    );
  };

  const teamShown = allTeam ? w.team : w.team.slice(0, 8);
  const mineQueued = filterMyWork(w.mine, queue, k.now);
  const mineShown = firstRows(mineQueued, 50, allMine);
  if (knowView)
    return (
      <div className="h-full overflow-y-auto">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line bg-panel px-5 pb-3 pt-4">
          <div>
            <div className="text-[12px] text-muted">My work · {knowView === 'decide' ? 'yours to see and switch off' : 'learning from experience'}</div>
            <h1 className="text-page font-semibold">{knowView === 'queue' ? 'Playbook drafts' : knowView === 'decide' ? 'How you decide' : 'What the app learned from my work'}</h1>
          </div>
          <Btn kind="line" onClick={() => setKnowView(null)}>
            Back to my desk
          </Btn>
        </div>
        <Suspense fallback={<p className="p-4 text-[12.5px] text-muted">Loading…</p>}>{knowView === 'queue' ? <PlaybookQueue /> : knowView === 'decide' ? <HowIDecide /> : <LearnedFromMe />}</Suspense>
      </div>
    );
  if (teamView && k.isAdmin)
    return (
      <div className="h-full overflow-y-auto">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line bg-panel px-5 pb-3 pt-4">
          <div>
            <div className="text-[12px] text-muted">My work · team leads</div>
            <h1 className="text-page font-semibold">Team workload</h1>
          </div>
          <Btn kind="line" onClick={() => setTeamView(false)}>
            Back to my desk
          </Btn>
        </div>
        <TeamWorkload />
      </div>
    );
  return (
    <div className="h-full overflow-y-auto">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line bg-panel px-5 pb-3 pt-4">
        <div>
          <div className="text-[12px] text-muted">My work · {k.nameOf(k.me)}</div>
          <h1 className="text-page font-semibold">
            {w.mine.length === 0
              ? w.team.length
                ? `Nothing is assigned to you. ${w.team.length} in the team queue ${w.team.length === 1 ? 'needs' : 'need'} an owner.`
                : 'Nothing is waiting for you.'
              : `${w.mine.length} open with you${w.pastSla ? `, ${w.pastSla} past ${w.pastSla === 1 ? 'its' : 'their'} clock` : w.dueSoon ? `, ${w.dueSoon} due within 2 hours` : ''}`}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {k.isAdmin && (
            <Btn kind="line" onClick={() => setTeamView(true)} title="Open and expected work per person and shift, for team leads">
              Team workload
            </Btn>
          )}
          {k.isAdmin && (
            <Btn kind="line" onClick={() => setKnowView('queue')} title="Playbook steps drafted from how experienced colleagues handled cases, for review before publishing">
              Playbook drafts
            </Btn>
          )}
          <Btn kind="line" onClick={() => setKnowView('decide')} title="The choices you nearly always make, and whether they are offered first">
            How you decide
          </Btn>
          <Btn kind="line" onClick={() => setKnowView('mine')} title="What the app learned from the cases you handled, and the opt-out">
            Learned from my work
          </Btn>
          <Btn kind="solid" disabled={!k.canWrite || writing} onClick={startHandover} title="Write a note for whoever picks up after you">
            Hand over my shift
          </Btn>
        </div>
      </div>

      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Open with me" value={w.mine.length} sub="exceptions I own" />
        <Stat label="Past the clock" value={w.pastSla} tone={w.pastSla ? 'red' : undefined} sub="of mine, acknowledge or resolve" />
        <Stat label="Due within 2 hours" value={w.dueSoon} tone={w.dueSoon ? 'amber' : undefined} sub="of mine" />
        <Stat label="Team queue" value={w.team.length} sub="open with no owner" />
        <Stat label="Waiting for a decision" value={decisions} sub="plans, intake, invoices, feeds" />
      </div>

      {writing && (
        <div className="border-b border-line bg-aibg px-5 py-3">
          <div className="mb-1 text-[13px] font-semibold">Handover note</div>
          <div className="mb-2 max-w-[90ch] text-[12.5px] text-muted">Written from your open work as it stands now. Edit it, then save: everyone on the team sees it at the top of their My work until they mark it read.</div>
          <textarea className="mono h-56 w-full max-w-[110ch] rounded-[4px] border border-line bg-raise p-2 text-[12.5px] leading-[1.5]" value={text} onChange={(e) => setText(e.target.value)} aria-label="Handover note" />
          <div className="mt-2 flex gap-2">
            <Btn busy={!!(busy === 'handover')}
              kind="solid"
              disabled={!text.trim() || busy === 'handover'}
              onClick={() =>
                run('handover', async () => {
                  await k.handOver(text.trim(), { mine: w.mine.length, pastSla: w.pastSla, team: w.team.length });
                  setWriting(false);
                })
              }
            >
              {busy === 'handover' ? 'Saving…' : 'Save handover'}
            </Btn>
            <Btn kind="line" onClick={() => setWriting(false)}>
              Cancel
            </Btn>
          </div>
        </div>
      )}

      {fresh.map((h) => (
        <div key={h.id} className="border-b border-line bg-amberbg px-5 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="text-[13px] font-semibold">
              Handover from {k.nameOf(h.by)} · {rel(h.at, k.now)}
            </div>
            <Btn kind="line" disabled={!k.canWrite || busy === h.id} onClick={() => run(h.id, () => k.markHandoverRead(h.id))}>
              Mark as read
            </Btn>
          </div>
          <div className="text-[12px] text-muted">
            They left with {h.open.mine} open, {h.open.pastSla} past the clock, {h.open.team} unassigned in the team queue.
          </div>
          <pre className="mt-1.5 max-w-[110ch] whitespace-pre-wrap font-sans text-[12.5px] leading-[1.5]">{h.text}</pre>
        </div>
      ))}

      {k.myMentions.length > 0 && (
        <section className="border-b border-line bg-panel px-5 py-3" aria-label="Notes that mention you">
          <h2 className="mb-1.5 text-[13px] font-semibold">
            Mentioned in {k.myMentions.length} note{k.myMentions.length === 1 ? '' : 's'} <span className="font-normal text-muted">· here until you open them</span>
          </h2>
          <ul className="space-y-2">
            {k.myMentions.slice(0, 20).map((n) => (
              <li key={n.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-2 last:border-b-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] text-muted">
                    {k.nameOf(n.by)} on {noteOn(k, n)} · {rel(n.at, k.now)}
                  </div>
                  <p className="line-clamp-3 whitespace-pre-wrap break-words text-[12.5px] leading-[1.5]">{n.text}</p>
                </div>
                <div className="flex gap-1.5">
                  <Btn kind="line" disabled={busy === n.id} onClick={() => run(n.id, () => openMention(n))}>
                    Open
                  </Btn>
                  <Btn disabled={!k.canWrite || busy === n.id} onClick={() => run(n.id, () => k.openNote(n.id))}>
                    Mark as seen
                  </Btn>
                </div>
              </li>
            ))}
          </ul>
          {k.myMentions.length > 20 && <p className="mt-1 text-[12px] text-muted">and {k.myMentions.length - 20} older</p>}
        </section>
      )}

      <div className="grid grid-cols-1 gap-px bg-line xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="bg-panel">
          <div className="flex items-baseline justify-between gap-3 px-5 pb-2 pt-4">
            <h2 className="text-section font-semibold">Open with me</h2>
            <span className="text-[12px] text-muted">most urgent first</span>
          </div>
          {w.mine.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-5 pb-2">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: my exceptions needing a look'],
                  ['past', 'Past the clock', 'Queue: my exceptions past their clock'],
                  ['duesoon', 'Due within 2 hours', 'Queue: my exceptions due within two hours'],
                  ['unacked', 'Not yet acknowledged', 'Queue: my exceptions waiting for a first reply'],
                  ['later', 'Due later', 'Queue: my exceptions due after two hours'],
                  ['all', 'All open with me', 'Queue: all exceptions assigned to me'],
                ] as [MyWorkQueue, string, string][]
              ).map(([q, label, aria]) => (
                <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="text-[12px] text-muted">
                {mineQueued.length} of {w.mine.length} shown
              </span>
            </div>
          )}
          {w.mine.length ? (
            mineQueued.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <tbody>
                    {mineShown.map((x) => (
                      <Row key={x.id} x={x} />
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-5 pb-4 text-[12.5px] text-muted">No exceptions in this queue.</p>
            )
          ) : (
            <p className="px-5 pb-4 text-[12.5px] text-muted">Nothing here. Take something from the team queue, or assign yourself from the Exceptions page (press m on a row).</p>
          )}

          {mineQueued.length > 50 && (
            <button className="px-5 py-2 text-[12.5px] text-ai hover:underline" onClick={() => setAllMine((v) => !v)}>
              {allMine ? 'Show fewer' : `Show all ${mineQueued.length}`}
            </button>
          )}
          <div className="flex items-baseline justify-between gap-3 border-t border-line px-5 pb-2 pt-4">
            <h2 className="text-section font-semibold">Watching</h2>
            <span className="text-[12px] text-muted">shipments you follow from their detail panel</span>
          </div>
          {w.watched.length ? (
            <table className="w-full text-[13px]">
              <tbody>
                {w.watched.map((s) => (
                  <tr key={s.id} className="border-b border-line2 last:border-b-0 hover:bg-hover">
                    <td className="py-2 pl-5 pr-3">
                      <button className="mono font-medium hover:underline" onClick={() => ui.select(s.id)}>
                        {s.plan.ref}
                      </button>
                      <span className="text-muted"> · {CLIENT[s.plan.clientId]?.short ?? s.plan.clientId}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <Status s={s.status} />
                    </td>
                    <td className={cx('tnum py-2 pr-3 text-right', !s.actualDelivery && s.driftH > 0 ? 'text-red' : 'text-muted')}>{s.actualDelivery ? 'delivered' : signedH(s.driftH)}</td>
                    <td className="w-[1%] py-2 pr-5 text-right">
                      <Btn disabled={!k.canWrite} onClick={() => k.setWatch(s.id, false)}>
                        Stop
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pb-4 text-[12.5px] text-muted">Open a shipment and choose Watch to keep it here.</p>
          )}
        </section>

        <section className="bg-panel">
          <div className="flex items-baseline justify-between gap-3 px-5 pb-2 pt-4">
            <h2 className="text-section font-semibold">Team queue: no owner yet</h2>
            <span className="text-[12px] text-muted">{w.team.length} open</span>
          </div>
          {w.team.length ? (
            <>
              <table className="w-full text-[13px]">
                <tbody>
                  {teamShown.map((x) => (
                    <Row key={x.id} x={x} take />
                  ))}
                </tbody>
              </table>
              {w.team.length > 8 && (
                <button className="px-5 py-2 text-[12.5px] text-ai hover:underline" onClick={() => setAllTeam((v) => !v)}>
                  {allTeam ? 'Show fewer' : `Show all ${w.team.length}`}
                </button>
              )}
            </>
          ) : (
            <p className="px-5 pb-4 text-[12.5px] text-muted">Every open exception has an owner.</p>
          )}

          <div className="border-t border-line px-5 pb-2 pt-4">
            <h2 className="text-section font-semibold">Waiting for a decision</h2>
          </div>
          <ul className="px-5 pb-3 text-[13px]">
            <Decision n={plansWaiting.length} one="ops room plan to approve" many="ops room plans to approve" onOpen={() => ui.go('ops')} />
            <Decision n={agentsWaiting} one="agent proposal to decide" many="agent proposals to decide" onOpen={() => (openTab('ops', 'agents'), ui.go('ops'))} />
            <Decision n={intakeWaiting} one="intake item to review and post" many="intake items to review and post" onOpen={() => ui.go('intake')} />
            <Decision n={invoicesWaiting} one="carrier invoice in review" many="carrier invoices in review" onOpen={() => ui.go('audit')} />
            <Decision n={tendersOut} one="tender out with a carrier" many="tenders out with carriers" onOpen={() => ui.go('orders')} quiet />
            {feeds.map((f) => (
              <li key={f.source.id} data-testid="feed-item" className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 last:border-b-0">
                <span>
                  Data feed {f.source.name}
                  {f.source.simulated && ' (simulated)'}: {STATE_WORD[f.state].toLowerCase()}
                </span>
                <button className="text-[12.5px] text-ai hover:underline" onClick={() => void openStageWith(ui.go, 'intake', [], 'feeds')}>
                  Open
                </button>
              </li>
            ))}
            {decisions + tendersOut === 0 && <li className="py-1 text-[12.5px] text-muted">Nothing is waiting.</li>}
          </ul>

          {past.length > 0 && (
            <>
              <div className="flex items-baseline justify-between gap-3 border-t border-line px-5 pb-2 pt-4">
                <h2 className="text-section font-semibold">Earlier handovers</h2>
                <button className="text-[12px] text-ai hover:underline" onClick={() => setOlder((v) => !v)}>
                  {older ? 'Hide' : `Show ${past.length}`}
                </button>
              </div>
              {older &&
                past.map((h) => (
                  <div key={h.id} className="border-t border-line px-4 py-2">
                    <div className="text-[12px] text-muted">
                      {k.nameOf(h.by)} · {rel(h.at, k.now)} · read by {h.readBy.size}
                    </div>
                    <pre className="mt-1 whitespace-pre-wrap font-sans text-[12.5px] leading-[1.5]">{h.text}</pre>
                  </div>
                ))}
              {!older && <div className="pb-3" />}
            </>
          )}
        </section>
      </div>
      {w.mine.some((x) => dueAt(x) < k.now) && <p className="px-5 py-3 text-[12px] text-muted">The clock is the acknowledge time for a new exception and the resolve time once acknowledged.</p>}
    </div>
  );
}

function Decision({ n, one, many, onOpen, quiet }: { n: number; one: string; many: string; onOpen: () => void; quiet?: boolean }) {
  if (!n) return null;
  return (
    <li className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 last:border-b-0">
      <span>
        <span className={cx('tnum font-semibold', quiet && 'text-muted')}>{n}</span> {n === 1 ? one : many}
      </span>
      <button className="text-[12.5px] text-ai hover:underline" onClick={onOpen}>
        Open
      </button>
    </li>
  );
}
