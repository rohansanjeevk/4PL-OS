// Learning from experienced users (#547): the review queue for admins, and each person's "what the app learned
// from my work" with the opt-out. Loaded on demand from My work.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { deriveExceptions } from '@/kernel/rules';
import { checkReword, creditLine, DRAFT_MIN_CASES, EXPERT_MIN_GOOD_LO, EXPERT_MIN_RESOLVED, filterWaitingDrafts, hoursOf, knowHow, MIN_COMPARE, personName, personStats, projectReviews, publishEvent, rewordPrompt, stepLine, topicLabel, type Draft, type Group, type Hours, type Share, type TopicStats, type WaitingDraftQueue } from '@/kernel/knowhow';
import { sharingAllowed } from '@/kernel/datasharing';
import { rewordPlaybook } from '@/kernel/aitasks';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { isPractice, PRACTICE_TEAM } from '@/kernel/workload';
import { Btn, cx, Intro } from './bits';
import { day } from './format';

const pct = (v: number) => `${Math.round(v * 100)}%`;
const shareText = (s: Share) => (s.n ? `${pct(s.rate!)} (${s.k} of ${s.n}; likely ${pct(s.lo)} to ${pct(s.hi)})` : 'none counted');
const fmtH = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} days` : h >= 10 ? `${Math.round(h)} h` : `${h.toFixed(1)} h`);
const hoursText = (h: Hours) => (h.median == null ? 'none' : `${fmtH(h.median)}${h.range ? ` (likely ${fmtH(h.range[0])} to ${fmtH(h.range[1])})` : ' (too few for a range)'}`);

/** Cases, people and drafts from the workspace's log, with archived shipments' exceptions worked out as Precedents does. */
function useKnowHow() {
  const k = useKernel();
  return useMemo(() => {
    const archivedExc = k.archived.size ? deriveExceptions(k.archived, k.events, k.now).filter((e) => e.state === 'resolved') : [];
    const kh = knowHow({ events: k.events, exceptions: [...k.exceptions, ...archivedExc], practice: k.canSimulate });
    return { kh, reviews: projectReviews(k.events) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.events, k.exceptions, k.archived, k.canSimulate]);
}

function Defs({ keys }: { keys: string[] }) {
  return (
    <details className="mt-2 text-[12px] text-muted">
      <summary className="cursor-pointer">How these figures are defined</summary>
      {keys.map((key) => (
        <p key={key} className="mt-1">
          <b className="font-medium text-ink">{OTHER_DEFINITIONS[key].name}.</b> {OTHER_DEFINITIONS[key].definition}
        </p>
      ))}
    </details>
  );
}

function GroupCells({ g }: { g: Group }) {
  if (g.n < MIN_COMPARE)
    return (
      <td colSpan={3} className="px-1.5 py-1 text-muted">
        {g.n} case{g.n === 1 ? '' : 's'}: too few to compare (at least {MIN_COMPARE})
      </td>
    );
  return (
    <>
      <td className="tnum px-1.5 py-1">{shareText(g.good)}</td>
      <td className="tnum px-1.5 py-1">{hoursText(g.hours)}</td>
      <td className="tnum px-1.5 py-1">
        {g.reopened} reopened, {g.escalated} handed on or escalated
      </td>
    </>
  );
}

function Comparison({ t }: { t: TopicStats }) {
  return (
    <table className="mt-2 w-full border-collapse text-[12px]" aria-label={`Experienced colleagues against everyone else: ${t.label}`}>
      <thead>
        <tr className="text-[11.5px] text-muted">
          <th className="border-b border-line px-1.5 py-1 text-left font-medium">Who</th>
          <th className="border-b border-line px-1.5 py-1 text-left font-medium">Good outcomes</th>
          <th className="border-b border-line px-1.5 py-1 text-left font-medium">Median time to resolve</th>
          <th className="border-b border-line px-1.5 py-1 text-left font-medium">Outcomes</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td className="px-1.5 py-1">Experienced ({t.experts.n})</td>
          <GroupCells g={t.experts} />
        </tr>
        <tr>
          <td className="px-1.5 py-1">Everyone else ({t.rest.n})</td>
          <GroupCells g={t.rest} />
        </tr>
      </tbody>
    </table>
  );
}

function DraftCard({ d, t, isNew, optedOut }: { d: Draft; t: TopicStats; isNew: boolean; optedOut: Set<string> }) {
  const k = useKernel();
  const [steps, setSteps] = useState(() => d.steps.map(stepLine));
  const [wording, setWording] = useState<'rules' | 'claude' | 'edited'>('rules');
  const [credit, setCredit] = useState<'named' | 'anonymous'>('anonymous');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [showCases, setShowCases] = useState(false);
  const who = d.people.map((p) => personName(p, k.nameOf));
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ text: String((e as Error).message ?? e), bad: true });
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="rounded-[4px] border border-line bg-raise p-3" aria-label={`Draft: ${t.label}`}>
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-[13.5px] font-semibold">{d.title}</h3>
        {!isNew && <span className="text-[11.5px] text-amber">Changed since the version published</span>}
        {d.simulated && <span className="text-[11.5px] text-amber">Simulated practice history</span>}
      </div>
      <p className="mt-1 text-[12px] text-muted">
        Rests on {d.cases.length} good cases from {d.people.length} experienced colleague{d.people.length === 1 ? '' : 's'} that share these steps. Every case with these steps, anyone&rsquo;s: {shareText(d.sequence.all)} good. Time to resolve on the cases it rests on:{' '}
        {hoursText(hoursOf(d.cases))}
        .
      </p>
      <Comparison t={t} />
      {t.sequences.length > 1 && (
        <div className="mt-2 text-[12px]">
          <div className="text-muted">Other common ways experienced colleagues closed these well</div>
          <ul className="ml-4 list-disc">
            {t.sequences
              .filter((s) => s.key !== d.key)
              .slice(0, 3)
              .map((s) => (
                <li key={s.key}>
                  {s.key ? s.key.split('>').map((tok) => stepTextShort(tok)).join(', then ') : 'No recorded steps before closing'}: {s.expertGood} good case{s.expertGood === 1 ? '' : 's'}; anyone&rsquo;s with these steps {shareText(s.all)}
                </li>
              ))}
          </ul>
        </div>
      )}
      <div className="mt-3">
        <div className="text-[12px] font-medium">Steps to publish</div>
        <ol className="mt-1 space-y-1">
          {steps.map((s, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="tnum mt-1 w-4 text-right text-[12px] text-muted">{i + 1}.</span>
              <textarea
                aria-label={`Step ${i + 1}`}
                className="min-h-[34px] flex-1 rounded-[3px] border border-line bg-bg px-2 py-1 text-[12.5px]"
                value={s}
                rows={1}
                disabled={!k.isAdmin}
                onChange={(e) => {
                  const v = [...steps];
                  v[i] = e.target.value;
                  setSteps(v);
                  setWording('edited');
                }}
              />
              <Btn kind="line" disabled={!k.isAdmin || steps.length <= 1} onClick={() => (setSteps(steps.filter((_, j) => j !== i)), setWording('edited'))} title="Remove this step">
                Remove
              </Btn>
            </li>
          ))}
        </ol>
      </div>
      <fieldset className="mt-2 flex flex-wrap items-center gap-3 text-[12.5px]">
        <legend className="sr-only">Credit</legend>
        <label className="flex items-center gap-1">
          <input type="radio" name={`credit-${d.id}`} checked={credit === 'anonymous'} onChange={() => setCredit('anonymous')} /> Keep it anonymous
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name={`credit-${d.id}`} checked={credit === 'named'} onChange={() => setCredit('named')} /> Credit by name ({who.join(', ')})
        </label>
      </fieldset>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn
          kind="solid"
          disabled={!k.isAdmin || !!busy}
          onClick={() =>
            run('pub', async () => {
              const e = publishEvent(d, steps, { credit, wording, isAdmin: k.isAdmin, out: optedOut, reviewer: k.me });
              await k.record(e as unknown as { type: string } & Record<string, unknown>, 'knowhow', `${d.id}:pub:${Date.now()}`);
              setMsg({ text: 'Published to the team’s playbook and as a lesson.' });
            })
          }
        >
          {busy === 'pub' ? 'Publishing…' : 'Publish to the team'}
        </Btn>
        <Btn
          kind="line"
          disabled={!k.isAdmin || !!busy}
          onClick={() =>
            run('ai', async () => {
              const r = checkReword(d, await rewordPlaybook(rewordPrompt(d)));
              if (!r) {
                setMsg({ text: 'Claude’s wording changed the number of steps or added a figure, so the rule wording stays.', bad: true });
                return;
              }
              setSteps(r);
              setWording('claude');
              setMsg({ text: 'Reworded by Claude. Check it before publishing.' });
            })
          }
          title="Claude rewords the steps; the rule wording stays if Claude is not available"
        >
          {busy === 'ai' ? 'Rewording…' : 'Reword with Claude'}
        </Btn>
        <Btn
          kind="line"
          disabled={!k.isAdmin || !!busy}
          onClick={() => run('reset', async () => (setSteps(d.steps.map(stepLine)), setWording('rules')))}
        >
          Back to the rule wording
        </Btn>
        <Btn
          kind="line"
          disabled={!k.isAdmin || !!busy}
          onClick={() =>
            run('aside', async () => {
              await k.record({ type: 'PLAYBOOK_DRAFT_SET_ASIDE', draftId: d.id, topic: d.topic }, 'knowhow', `${d.id}:aside:${Date.now()}`);
            })
          }
        >
          Set aside
        </Btn>
        <Btn kind="line" onClick={() => setShowCases(!showCases)}>
          {showCases ? 'Hide the cases' : `Show the ${d.cases.length} cases`}
        </Btn>
        <span className="text-[11.5px] text-muted">Wording: {wording === 'rules' ? 'rules' : wording === 'claude' ? 'Claude, checked' : 'edited by you'}</span>
      </div>
      {msg && <p className={cx('mt-1.5 text-[12px]', msg.bad ? 'text-red' : 'text-ok')}>{msg.text}</p>}
      {showCases && (
        <table className="mt-2 w-full border-collapse text-[12px]" aria-label="The cases this draft rests on">
          <thead>
            <tr className="text-[11.5px] text-muted">
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Case</th>
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Handled by</th>
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Opened</th>
              <th className="border-b border-line px-1.5 py-1 text-right font-medium">Time to resolve</th>
              <th className="border-b border-line px-1.5 py-1 text-right font-medium">Recovery moves</th>
            </tr>
          </thead>
          <tbody>
            {d.cases.slice(0, 40).map((c) => (
              <tr key={c.id} className="border-b border-line last:border-b-0">
                <td className="mono px-1.5 py-1">{k.shipments.get(c.shipmentId ?? '')?.plan.ref ?? k.archived.get(c.shipmentId ?? '')?.plan.ref ?? c.id}</td>
                <td className="px-1.5 py-1">{personName(c.handler, k.nameOf)}</td>
                <td className="px-1.5 py-1">{day(c.openedAt)}</td>
                <td className="tnum px-1.5 py-1 text-right">{c.hours == null ? '—' : fmtH(c.hours)}</td>
                <td className="tnum px-1.5 py-1 text-right">{c.costInr ? `₹${Math.round(c.costInr).toLocaleString('en-IN')}` : 'none'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
function stepTextShort(token: string) {
  return token.startsWith('step:') ? `step ${Number(token.slice(5)) + 1} of the built-in playbook` : token === 'note' ? 'a note' : token === 'handoff' ? 'handed on' : token === 'escalate' ? 'escalated' : token === 'notice' ? 'told the client' : token.startsWith('lever:') ? 'a recovery move' : token;
}

/** For admins: drafts learned from how cases were handled, with their evidence; nothing reaches a playbook until published here. */
export function PlaybookQueue() {
  const k = useKernel();
  const { kh, reviews } = useKnowHow();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [queue, setQueue] = useState<WaitingDraftQueue>('all');
  const waiting = kh.topics.filter((t) => t.draft && reviews.published.get(t.topic)?.draftId !== t.draft.id && !reviews.setAside.has(t.draft.id));
  const shown = filterWaitingDrafts(waiting, queue, new Set(reviews.published.keys()));
  const without = kh.topics.filter((t) => !t.draft);
  const experts = kh.people.filter((p) => p.experienced);
  const share = sharingAllowed(k.events);
  return (
    <div className="space-y-3 p-4" aria-label="Playbook drafts">
      <Intro className="text-[12.5px] text-muted" more={<>Experienced colleagues have at least {EXPERT_MIN_RESOLVED} resolved cases and a likely range of good outcomes starting at {pct(EXPERT_MIN_GOOD_LO)} or more. Where at least {DRAFT_MIN_CASES} of their good cases share the same steps, those steps become a draft.</>}>
        The app reads from the event log how each kind of case was handled, by whom, how long it took and whether it stayed resolved. A draft is never published by itself: you review it, edit it, choose the credit and publish it to the team&rsquo;s playbook, where it appears beside the built-in steps, and as a lesson.
      </Intro>
      <p className="text-[12px] text-muted">
        {share ? 'The team’s data-sharing agreement allows lessons and playbooks to be shared beyond the team.' : 'Published playbooks stay within this team: sharing beyond it needs a data-sharing agreement that includes lessons and playbooks.'}
        {kh.optedOut.size > 0 && ` ${kh.optedOut.size} ${kh.optedOut.size === 1 ? 'person has' : 'people have'} opted out of being used as an example; their cases are left out.`}
      </p>
      {k.canSimulate && (
        <div className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
          <span className="text-amber">Sandbox: the cases here are simulated practice history, credited to practice names, not real people&rsquo;s work.</span>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Btn
              kind="line"
              disabled={busy || !k.canWrite}
              onClick={async () => {
                setBusy(true);
                try {
                  const n = await k.addPracticeHandling();
                  setMsg(n ? `Recorded ${n} practice events.` : 'Nothing left to fill in: every delivered simulated shipment already has its practice handling.');
                } catch (e) {
                  setMsg(String((e as Error).message ?? e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? 'Recording…' : 'Fill in practice handling'}
            </Btn>
            <span className="text-[12px] text-muted">Records how practice colleagues plausibly worked past exceptions on delivered simulated shipments: steps, notes, hand-offs and cases that came back.</span>
            {msg && <span className="text-[12px] text-ok">{msg}</span>}
          </div>
        </div>
      )}
      <h2 className="text-[14px] font-semibold">
        {waiting.length ? `${waiting.length} draft${waiting.length === 1 ? '' : 's'} waiting for review` : 'No drafts waiting for review'}
      </h2>
      {!k.isAdmin && <p className="text-[12.5px] text-amber">Only an admin can publish or set aside a draft.</p>}
      {waiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Waiting drafts queue">
          {(
            [
              ['new', 'New kinds', 'Queue: waiting drafts for kinds of case with nothing published yet'],
              ['changed', 'Changed', 'Queue: waiting drafts changed since the version published'],
              ['all', 'All waiting', 'Queue: every draft waiting for review'],
            ] as [WaitingDraftQueue, string, string][]
          ).map(([val, label, aria]) => (
            <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="waiting-drafts-queue-count">
            {shown.length} of {waiting.length} shown
          </span>
        </div>
      )}
      {waiting.length > 0 && shown.length === 0 && <p className="text-[12.5px] text-muted">No drafts in this queue.</p>}
      {shown.map((t) => (
        <DraftCard key={t.draft!.id} d={t.draft!} t={t} isNew={!reviews.published.has(t.topic)} optedOut={kh.optedOut} />
      ))}
      {without.length > 0 && (
        <section className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="Kinds of case without a draft">
          <h3 className="text-[13px] font-semibold">Kinds of case without a draft</h3>
          <ul className="mt-1 space-y-0.5">
            {without.map((t) => (
              <li key={t.topic}>
                {t.label}: {t.n} case{t.n === 1 ? '' : 's'}. {t.none}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="Published playbooks">
        <h3 className="text-[13px] font-semibold">Published</h3>
        {reviews.published.size === 0 ? (
          <p className="mt-1 text-muted">Nothing published yet.</p>
        ) : (
          <ul className="mt-1 space-y-2">
            {[...reviews.published.values()].map((p) => (
              <li key={p.draftId}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <b className="font-medium">{p.title}</b>
                  <span className="text-[11.5px] text-muted">
                    {creditLine(p, kh.optedOut, k.nameOf)} · published by {k.nameOf(p.reviewer)} on {day(p.at)} · {p.steps.length} steps · team only{p.evidence.simulated ? ' · simulated practice history' : ''}
                  </span>
                  <Btn kind="line" disabled={!k.isAdmin} onClick={() => k.record({ type: 'PLAYBOOK_WITHDRAWN', draftId: p.draftId, topic: p.topic }, 'knowhow', `${p.draftId}:withdraw:${Date.now()}`)}>
                    Withdraw
                  </Btn>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="Experienced colleagues">
        <h3 className="text-[13px] font-semibold">Who counts as experienced</h3>
        <table className="mt-1 w-full border-collapse text-[12px]">
          <thead>
            <tr className="text-[11.5px] text-muted">
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Person</th>
              <th className="border-b border-line px-1.5 py-1 text-right font-medium">Resolved</th>
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Good outcomes</th>
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Median time to resolve</th>
              <th className="border-b border-line px-1.5 py-1 text-left font-medium">Experienced?</th>
            </tr>
          </thead>
          <tbody>
            {kh.people.map((p) => (
              <tr key={p.id} className="border-b border-line last:border-b-0">
                <td className="px-1.5 py-1">{personName(p.id, k.nameOf)}</td>
                <td className="tnum px-1.5 py-1 text-right">{p.resolved}</td>
                <td className="tnum px-1.5 py-1">{shareText(p.good)}</td>
                <td className="tnum px-1.5 py-1">{hoursText(p.hours)}</td>
                <td className="px-1.5 py-1">{p.experienced ? 'Yes' : 'No'}: {p.why}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {experts.length === 0 && <p className="mt-1 text-muted">Nobody counts as experienced yet.</p>}
      </section>
      <Defs keys={['knowHowGood', 'knowHowExperienced', 'knowHowDraft']} />
    </div>
  );
}

/** For each person: what the app learned from their cases, which drafts and playbooks use them, and the opt-out. */
export function LearnedFromMe() {
  const k = useKernel();
  const { kh, reviews } = useKnowHow();
  const [as, setAs] = useState(k.me);
  const [busy, setBusy] = useState(false);
  const who = k.canSimulate ? as : k.me;
  const p = personStats(who, kh.cases, kh.optedOut);
  const mine = kh.cases.filter((c) => c.handler === who);
  const inDrafts = kh.drafts.filter((d) => d.people.includes(who));
  const credited = [...reviews.published.values()].filter((x) => x.credit.people.includes(who));
  const out = kh.optedOut.has(who);
  const self = who === k.me;
  return (
    <div className="space-y-3 p-4" aria-label="What the app learned from my work">
      {k.canSimulate && (
        <label className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="text-muted">Sandbox: see this page as</span>
          <select className="rounded-[3px] border border-line bg-bg px-1.5 py-0.5" value={as} onChange={(e) => setAs(e.target.value)} aria-label="See this page as">
            <option value={k.me}>{k.nameOf(k.me)}</option>
            {PRACTICE_TEAM.map((q) => (
              <option key={q.id} value={q.id}>
                {q.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <section className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
        <h3 className="text-[13px] font-semibold">{self ? 'Your cases' : `${personName(who, k.nameOf)}’s cases`}</h3>
        {isPractice(who) && <p className="text-amber">Simulated practice history, not a real person&rsquo;s work.</p>}
        {p.resolved === 0 ? (
          <p className="mt-1 text-muted">No resolved cases yet, so nothing has been learned from {self ? 'your' : 'this'} work.</p>
        ) : (
          <>
            <p className="mt-1">
              {p.resolved} resolved case{p.resolved === 1 ? '' : 's'}; good outcomes {shareText(p.good)}; median time to resolve {hoursText(p.hours)}; {p.reopened} reopened; {p.escalated} handed on or escalated.
            </p>
            <p className="mt-1">{p.experienced ? 'Counts as an experienced colleague' : 'Does not count as experienced'}: {p.why}</p>
            <ul className="mt-1 ml-4 list-disc">
              {Object.entries(p.byTopic)
                .sort((a, b) => b[1] - a[1])
                .map(([t, n]) => (
                  <li key={t}>
                    {topicLabel(t)}: {n} case{n === 1 ? '' : 's'}
                  </li>
                ))}
            </ul>
          </>
        )}
      </section>
      <section className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
        <h3 className="text-[13px] font-semibold">Where {self ? 'your' : 'these'} cases are used</h3>
        {out ? (
          <p className="mt-1">Opted out: {self ? 'your' : 'these'} cases are left out of drafts, comparisons and the list of experienced colleagues, and no published playbook names {self ? 'you' : 'this person'}.</p>
        ) : (
          <ul className="mt-1 ml-4 list-disc">
            {inDrafts.map((d) => (
              <li key={d.id}>
                Draft &ldquo;{d.title}&rdquo; rests on {d.cases.filter((c) => c.handler === who).length} of {self ? 'your' : 'these'} cases.
              </li>
            ))}
            {credited.map((x) => (
              <li key={x.draftId}>
                Published &ldquo;{x.title}&rdquo; on {day(x.at)}, {x.credit.mode === 'named' ? 'crediting you by name' : 'without naming anyone'}.
              </li>
            ))}
            {!inDrafts.length && !credited.length && <li>Not used in any draft or published playbook{mine.length ? ' yet' : ''}.</li>}
          </ul>
        )}
      </section>
      <section className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="Opt out">
        <h3 className="text-[13px] font-semibold">Being used as an example</h3>
        {self ? (
          <label className="mt-1 flex items-center gap-2">
            <input
              type="checkbox"
              checked={out}
              disabled={busy || !k.canWrite}
              onChange={async (e) => {
                setBusy(true);
                try {
                  await k.record({ type: 'KNOWHOW_OPT_OUT', optOut: e.target.checked }, 'knowhow', `optout:${k.me}:${Date.now()}`);
                } finally {
                  setBusy(false);
                }
              }}
            />
            Leave my cases out of playbook drafts and comparisons
          </label>
        ) : (
          <p className="mt-1 text-muted">Only the person themselves can opt out.</p>
        )}
        <p className="mt-1 text-[11.5px] text-muted">Your cases stay in the log and on the shipments as before; opting out only stops them being used to teach others. You can change this at any time.</p>
      </section>
      <Defs keys={['knowHowGood', 'knowHowExperienced']} />
    </div>
  );
}
