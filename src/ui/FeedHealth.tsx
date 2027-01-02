// Feed health (#1205): every source of data, when it last came, what is usual for it, and what to do when it goes quiet or
// changes its format. The judging is in kernel/feedhealth.ts; this only shows it and records what a person decides.
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { projectConnections } from '@/kernel/connectors';
import { projectSources } from '@/kernel/datafeeds';
import { feedsToCheck, filterFeedHealth, rhythmText, SCREEN_WORD, STATE_WORD, suggestedMapping, type FeedHealth as Health, type FeedHealthQueue, type FeedState } from '@/kernel/feedhealth';
import { feedHealthSummary, OTHER_DEFINITIONS, rateText } from '@/kernel/metrics';
import { practiceFeedRows } from '@/kernel/practicefeedfilter';
import { useUi } from './Shell';
import { Btn, cx, Intro, SectionHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day, rel } from './format';
import { useFeedHealth } from './useFeedHealth';
import { PracticeFeedScenarios } from './PracticeFeedScenarios';

const KIND: Record<Health['source']['kind'], string> = { sheet: 'File', mail: 'Mail', edi: 'EDI', connection: 'Connection', tracking: 'Carrier tracking', sensor: 'Sensors' };
const TONE: Partial<Record<FeedState, string>> = { fine: 'text-ok', quiet: 'text-amber', format: 'text-amber', refused: 'text-amber', failing: 'text-red' };
const s1 = (n: number) => (n === 1 ? '' : 's');

export function FeedHealth() {
  const k = useKernel();
  const feeds = useFeedHealth();
  const [msg, setMsg] = useState('');
  const [practiceOnly, setPracticeOnly] = useState(false);
  const [queue, setQueue] = useState<FeedHealthQueue>('all');
  const canFilter = k.workspace === 'sandbox' && k.canSimulate;
  const visible = practiceFeedRows(feeds, practiceOnly, canFilter);
  const queueOptions: readonly QueueOption<FeedHealthQueue>[] = [
    ['attention', 'Needs attention', 'Queue: feeds waiting for a person', filterFeedHealth(visible, 'attention').length],
    ['aside', 'Put to one side', 'Queue: feeds put to one side', filterFeedHealth(visible, 'aside').length],
    ['usual', 'Arriving as usual', 'Queue: feeds arriving as usual', filterFeedHealth(visible, 'usual').length],
    ['other', 'Other states', 'Queue: feeds in another state', filterFeedHealth(visible, 'other').length],
    ['all', 'All feeds', 'Queue: every feed', visible.length],
  ];
  const shown = queueShown(visible, filterFeedHealth(visible, queue), queueOptions.map((o) => o[3]));
  const check = feedsToCheck(feeds).length;
  const unknown = feeds.filter((f) => f.state === 'unknown').length;
  const summary = feedHealthSummary(feeds, k.now);
  const problems = [[summary.quiet, 'gone quiet'], [summary.format, 'format changed'], [summary.refused, 'refusing more than usual'], [summary.failing, 'failing']].filter(([n]) => Number(n) > 0).map(([n, w]) => `${n} ${w}`).join(', ');
  const age = summary.oldestProblemH == null ? '' : summary.oldestProblemH >= 48 ? `, oldest open ${Math.round(summary.oldestProblemH / 24)} days` : `, oldest open ${Math.max(1, Math.round(summary.oldestProblemH))} h`;
  return (
    <section aria-label="Feed health" data-testid="feed-health" className="bg-bg pb-5">
      <SectionHead title={!feeds.length ? 'Feed health' : check ? `${check} feed${s1(check)} to check` : 'No feed needs checking'} note={feeds.length ? `${feeds.length} feed${s1(feeds.length)}${unknown ? `, ${unknown} not known` : ''}` : undefined} />
      <div className="px-5">
        <Intro className="text-body text-muted" more="A feed is quiet when nothing has come for well over its own usual gap, counted only on the days of the week it sends on. Fewer than 6 runs is too little to say what is usual, and raises nothing. Days are India time. Public holidays are not known, so a holiday can look like a quiet day. A source whose arrivals are not logged is shown as not known.">
          Each feed is judged against its own history.
        </Intro>
        {!!feeds.length && (
          <p className="mt-2 text-body text-muted" data-testid="feed-health-summary" title={OTHER_DEFINITIONS.feedHealthSummary.definition}>
            Summary{k.workspace === 'sandbox' ? ' (simulated)' : ''}: {summary.usual} arriving as usual · {summary.toCheck} to check{problems ? ` (${problems}${age})` : ''} · {summary.setAside} set aside · {summary.notKnown} not known · {summary.other} in another state.
          </p>
        )}
        {k.canSimulate && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Btn kind="line" disabled={!k.canWrite} onClick={() => k.practiceFeeds().then(() => setMsg('Three practice feeds added: one gone quiet, one with a renamed column, one as usual.'), (e: Error) => setMsg(e.message))}>
              Add practice feeds
            </Btn>
            <span className="text-small text-amber">Practice workspace: these feeds are simulated.</span>
          </div>
        )}
        {canFilter && feeds.length > 0 && <label className="mt-2 flex items-center gap-2 text-small">
          <input type="checkbox" checked={practiceOnly} onChange={(e) => setPracticeOnly(e.target.checked)} />
          Show feeds marked simulated only
        </label>}
        {canFilter && practiceOnly && <p className="mt-1 text-small text-muted">Showing {visible.length} of {feeds.length} feeds. The summary above includes all feeds. The source label does not establish that every recorded run is simulated.</p>}
        {canFilter && <PracticeFeedScenarios />}
        {msg && <p role="status" className="mt-2 text-body">{msg}</p>}
        {!!feeds.length && (
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={visible.length} shown={shown.length} groupLabel="Feed health queue" countTestId="feed-health-queue-count" />
        )}
      </div>
      {shown.length ? (
        <ul className="mt-3 border-t border-line">
          {shown.map((f) => (
            <Row key={f.source.id} f={f} />
          ))}
        </ul>
      ) : visible.length ? (
        <p className="px-5 pt-3 text-body text-muted">No feeds in this queue.</p>
      ) : canFilter && practiceOnly && feeds.length ? (
        <p className="px-5 pt-3 text-body text-muted">No feeds marked simulated to show. Other feeds are hidden by this filter.</p>
      ) : (
        <p className="px-5 pt-3 text-body text-muted">No data has come in from a file, mailbox or connection yet. Each source is listed here once it has.</p>
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-small text-muted">{label}</dt>
      <dd className="tnum text-body">{children}</dd>
    </div>
  );
}

function Row({ f }: { f: Health }) {
  const k = useKernel();
  const ui = useUi();
  const [busy, setBusy] = useState(false);
  const [said, say] = useState('');
  const { source: s, latest, issue } = f;
  const isCon = s.kind === 'connection';
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      say(done);
    } catch (e) {
      say((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const answer = (action: 'later' | 'ended') =>
    act(() => k.record({ type: 'FEED_ISSUE_SET', sourceId: s.id, issue: issue!.key, action }, 'feeds', `${s.id}:${issue!.key}:${action}:${Date.now()}`), action === 'later' ? `${s.name} is off My work until something else goes wrong with it.` : `${s.name} is marked as stopped for good.`);
  const next = suggestedMapping(s, f.changes);
  const shifted = f.state === 'format' && !f.changes.some((c) => c.kind === 'missing');
  const mapping = next ?? (shifted ? (s.mapping ?? {}) : null);
  const mayMatch = k.can(isCon ? 'CONNECTION_SET' : 'DATA_SOURCE_SET');
  const confirm = () =>
    act(async () => {
      const at = Date.now();
      if (!isCon) {
        const settled = projectSources(k.events).find((x) => x.id === s.id);
        if (!settled) throw new Error('That source is no longer on record.');
        const { by: _by, at: _at, ...dataSource } = settled;
        return k.record({ type: 'DATA_SOURCE_SET', dataSource: { ...dataSource, mapping }, confirmed: true }, 'sources', `${s.id}:${at}`);
      }
      const c = projectConnections(k.events).get(s.id);
      if (!c) throw new Error('That connection is no longer on record.');
      return k.record({ type: 'CONNECTION_SET', connection: { id: c.id, connectorId: c.connectorId, name: c.name, entity: c.entity, paused: c.paused, mapping }, confirmed: true }, 'connectors', `con:${c.id}:${at}`);
    }, `Confirmed. The next run of ${s.name} uses it.`);
  const ships = f.affects.shipments;
  return (
    <li className="border-b border-line2 px-5 py-3" data-testid={`feed-${s.id}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h3 className="text-body font-semibold">{s.name}</h3>
        <span className="text-small text-muted">
          {KIND[s.kind]}
          {s.simulated && ' · simulated'}
        </span>
        <span className={cx('inline-flex items-center gap-1.5 text-body font-medium', TONE[f.state] ?? 'text-muted')}>
          <i className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
          {STATE_WORD[f.state]}
        </span>
      </div>
      {f.text !== `${STATE_WORD[f.state]}.` && <p className="mt-1 max-w-[90ch] text-body">{f.text}</p>}
      <dl className="mt-2 grid max-w-4xl grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-3">
        <Fact label="Last data">{f.lastAt == null ? 'None yet' : `${rel(f.lastAt, k.now)} (${day(f.lastAt)})`}</Fact>
        <Fact label="Usual">{f.rhythm ? rhythmText(f.rhythm) : 'Not known yet'}</Fact>
        <Fact label="Latest run">{!s.logged ? 'Not logged' : !latest ? 'None' : latest.error ? `Failed: ${latest.error}` : `${latest.taken} taken, ${latest.already} already in, ${latest.refused} refused, of ${latest.got}`}</Fact>
      </dl>
      {f.refusedUsual && !!latest?.refused && <p className="mt-1 text-small text-muted">Refused on the runs before: {rateText(f.refusedUsual.k, f.refusedUsual.n)}</p>}

      {issue && (
        <div className="mt-3 max-w-4xl rounded-card border border-line bg-raise p-3">
          <p className="text-body">
            <span className="font-medium">What to do:</span> {issue.todo}
          </p>
          {f.state === 'format' && (
            <table className="mt-2 w-full text-body" aria-label={`What changed in ${s.name}`}>
              <thead className="text-left text-small text-muted">
                <tr>
                  <th className="py-1 pr-3 font-normal">Our field</th>
                  <th className="pr-3 font-normal">Before</th>
                  <th className="font-normal">Now</th>
                </tr>
              </thead>
              <tbody>
                {f.changes.map((c, i) => (
                  <tr key={i} className="border-t border-line2 align-top">
                    <td className="py-1 pr-3">{c.label ?? (c.kind === 'unit' ? 'Unit' : 'Not matched')}</td>
                    <td className="break-words py-1 pr-3">{c.before ?? 'Not sent'}</td>
                    <td className="break-words py-1">
                      {c.after ?? 'Not sent'}
                      {c.suggest && <span className="text-muted"> (suggested match)</span>}
                      {c.blocked && <div className="text-small text-amber">{c.blocked}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {(f.affects.screens.length > 0 || ships.length > 0) && (
            <p className="mt-2 text-body text-muted">
              May be out of date: {f.affects.screens.map((x) => SCREEN_WORD[x]).join(', ')}
              {ships.length > 0 && (
                <>
                  {'. '}
                  {ships.length} shipment{s1(ships.length)} in flight:{' '}
                  {ships.slice(0, 8).map((x) => (
                    <button key={x.id} className="mono mr-2 text-ai hover:underline" onClick={() => ui.select(x.id)}>
                      {x.ref}
                    </button>
                  ))}
                  {ships.length > 8 && `and ${ships.length - 8} more`}
                </>
              )}
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {mapping && (
              <Btn kind="solid" disabled={busy || !k.canWrite || !mayMatch} onClick={confirm}>
                {next ? 'Confirm the new match' : 'This is right now'}
              </Btn>
            )}
            {f.aside ? (
              <span className="text-small text-muted">
                Set aside by {k.nameOf(f.aside.by)}, {rel(f.aside.at, k.now)}
              </span>
            ) : (
              <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => answer('later')}>
                Set aside
              </Btn>
            )}
            {(f.state === 'quiet' || f.state === 'failing') && (
              <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => answer('ended')}>
                It has stopped for good
              </Btn>
            )}
            {mapping && !mayMatch && <span className="text-small text-muted">An admin confirms the match of a connection.</span>}
          </div>
        </div>
      )}
      {said && <p role="status" className="mt-2 text-body">{said}</p>}
    </li>
  );
}
