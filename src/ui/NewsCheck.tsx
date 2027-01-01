// Radar → News to check (#538): World pulse stories near the team's places that nobody has reviewed yet, kept apart
// from measured delay. A person confirms one (its kind of impact and the delay assumed, which they can change) or
// dismisses it; a confirmed story runs as a scenario in Twin → Stress test. Claude can group the reports first and
// set aside the ones that could not affect freight; with no AI, stories are grouped by shared headline words. When
// the scheduled worker has sorted the matches with a free model (#736), a story it set aside is listed apart (kept, not
// deleted) and a kept story shows the model's one line.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { LOC } from '@/kernel/ref';
import { AiError } from '@/kernel/ai';
import { groupNewsAi } from '@/kernel/aitasks';
import { filterLeads, IMPACT_DEFAULT, IMPACT_LABEL, newsLeads, projectReviews, reviewErrors, setAsideStories, storiesFromAi, type LeadQueue, type NewsImpact, type NewsLead, type NewsReview, type PlaceNews, type Story } from '@/kernel/worldnews';
import { Btn, cx } from './bits';
import { rel } from './format';
import { NEWS_NAME, useWorldNews } from './GlobeNews';

const D = 864e5;
const placeName = (id: string) => LOC[id]?.name ?? id;

export function NewsCheck() {
  const k = useKernel();
  const ui = useUi();
  const { st, places } = useWorldNews();
  const reviews = useMemo(() => projectReviews(k.events), [k.events]);
  const [ai, setAi] = useState<{ places: PlaceNews[]; offTopic: Story[] } | null>(null);
  const [aiMsg, setAiMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [showOff, setShowOff] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const leads = useMemo(() => newsLeads(ai?.places ?? places, reviews, st.triage), [ai, places, reviews, st.triage]);
  const sortedOut = useMemo(() => setAsideStories(ai?.places ?? places, reviews, st.triage), [ai, places, reviews, st.triage]);
  const [showSorted, setShowSorted] = useState(false);
  const [queue, setQueue] = useState<LeadQueue>('all');
  const shown = filterLeads(leads, queue);
  const confirmed = [...reviews.values()].filter((r) => r.decision === 'confirmed').sort((a, b) => b.at - a.at);
  const can = k.can('NEWS_STORY_REVIEWED');
  if (!st.scans.length && !confirmed.length) return null;

  const groupWithClaude = async () => {
    setBusy(true);
    setAiMsg('');
    try {
      const recent = st.signals.filter((s) => s.at >= k.now - 7 * D);
      const out = storiesFromAi(await groupNewsAi(recent, placeName), recent);
      if (!out) throw new AiError('upstream_error', 'Claude’s answer could not be read.');
      const by = new Map<string, Story[]>();
      for (const s of out.stories) for (const p of s.places) by.set(p, [...(by.get(p) ?? []), s]);
      setAi({ places: [...by.entries()].map(([placeId, stories]) => ({ placeId, n: stories.reduce((a, s) => a + s.signals.length, 0), stories })), offTopic: out.offTopic });
      setAiMsg(`Grouped by Claude: ${out.stories.length} stor${out.stories.length === 1 ? 'y' : 'ies'}, ${out.offTopic.length} set aside as unlikely to affect freight.`);
    } catch (e) {
      setAi(null);
      setAiMsg(`${e instanceof Error ? e.message : String(e)} Grouped by shared headline words instead.`);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (lead: NewsLead, decision: NewsReview['decision'], f: { impact: NewsImpact; hours: number; days: number; start: number }) => {
    const review: NewsReview = { storyId: lead.story.id, decision, title: lead.story.title || lead.story.signals[0].what || lead.story.domains[0] || 'News report', placeId: lead.placeId, impact: f.impact, hours: f.hours, days: f.days, start: f.start, urls: lead.story.signals.slice(0, 5).map((s) => s.url) };
    const err = reviewErrors(review);
    if (err) return setMsg({ ok: false, t: err });
    try {
      await k.record({ type: 'NEWS_STORY_REVIEWED', review }, 'news', `${lead.story.id}:${Date.now()}`);
      setMsg({ ok: true, t: decision === 'confirmed' ? 'Confirmed. It is in Twin → Stress test under “From the news”.' : 'Dismissed.' });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <section className="mt-4 rounded-[6px] border border-line" aria-label="News to check" data-testid="news-check">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="text-[13.5px] font-semibold">News to check</span>
        <span className="text-[12px] text-muted">
          {NEWS_NAME}: real news from GDELT near {k.workspace === 'sandbox' ? 'the simulator’s sample places' : 'your places'}, last 7 days. Leads, not measured delay; a person confirms before anything is planned on them. Internal.
        </span>
        <Btn kind="line" className="ml-auto" disabled={busy || !st.signals.length} onClick={groupWithClaude}>
          {busy ? 'Grouping…' : 'Group with Claude'}
        </Btn>
      </div>
      {aiMsg && <div className="border-b border-line2 px-3 py-1.5 text-[12px] text-muted">{aiMsg}</div>}
      {msg && <div className={cx('border-b border-line2 px-3 py-1.5 text-[12px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {!leads.length && <div className="px-3 py-3 text-[12.5px] text-muted">Nothing waiting: every story from the last 7 days has been reviewed, or there is none.</div>}
      {leads.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-line2 px-3 py-1.5">
          {(
            [
              ['several', 'Several sources', 'Queue: leads reported by several sources'],
              ['one', 'One source', 'Queue: leads reported by a single source'],
              ['noted', 'Free-model note', 'Queue: leads carrying a free-model note'],
              ['all', 'All leads', 'Queue: every waiting lead'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} type="button" aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted">
            {shown.length} of {leads.length} shown
          </span>
        </div>
      )}
      {shown.slice(0, 15).map((l) => (
        <Lead key={l.story.id} lead={l} can={can} now={k.now} onDecide={decide} />
      ))}
      {leads.length > 0 && !shown.length && <div className="px-3 py-3 text-[12.5px] text-muted">No leads in this queue.</div>}
      {ai && ai.offTopic.length > 0 && (
        <div className="border-t border-line2 px-3 py-1.5 text-[12px]">
          <button className="text-ai underline" onClick={() => setShowOff(!showOff)}>
            {showOff ? 'Hide' : 'Show'} the {ai.offTopic.length} set aside by Claude
          </button>
          {showOff &&
            ai.offTopic.map((s) => (
              <div key={s.id} className="text-muted">
                {s.title} · {s.places.map(placeName).join(', ')}
              </div>
            ))}
        </div>
      )}
      {sortedOut.length > 0 && (
        <div className="border-t border-line2 px-3 py-1.5 text-[12px]" data-testid="news-sorted-out">
          <button className="text-ai underline" onClick={() => setShowSorted(!showSorted)}>
            {showSorted ? 'Hide' : 'Show'} the {sortedOut.length} set aside by the free model as unlikely to affect freight
          </button>
          {showSorted &&
            sortedOut.map((s) => (
              <div key={s.id} className="text-muted">
                {s.title || s.signals[0].what || s.domains[0]} · {s.places.map(placeName).join(', ')}
              </div>
            ))}
        </div>
      )}
      {confirmed.length > 0 && (
        <div className="border-t border-line px-3 py-2">
          <div className="mb-1 flex items-center text-[12px] text-muted">
            Confirmed, as scenarios
            <button className="ml-auto text-ai underline" onClick={() => ui.go('twin')}>
              Open the twin
            </button>
          </div>
          {confirmed.slice(0, 8).map((r) => (
            <div key={r.storyId} className="text-[12.5px]">
              {IMPACT_LABEL[r.impact]} near {placeName(r.placeId)}: <span className="text-muted">{r.title}</span>{' '}
              <span className="tnum text-muted">
                · {r.hours} h for {r.days} days, assumed · from {new Date(r.start).toISOString().slice(0, 10)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Lead({ lead, can, now, onDecide }: { lead: NewsLead; can: boolean; now: number; onDecide: (l: NewsLead, d: NewsReview['decision'], f: { impact: NewsImpact; hours: number; days: number; start: number }) => void }) {
  const [impact, setImpact] = useState<NewsImpact>(lead.impact);
  const [hours, setHours] = useState(String(IMPACT_DEFAULT[lead.impact].hours));
  const [days, setDays] = useState(String(IMPACT_DEFAULT[lead.impact].days));
  const [start, setStart] = useState(new Date(now).toISOString().slice(0, 10));
  const s = lead.story;
  const pick = (v: NewsImpact) => {
    setImpact(v);
    setHours(String(IMPACT_DEFAULT[v].hours));
    setDays(String(IMPACT_DEFAULT[v].days));
  };
  const f = () => ({ impact, hours: Number(hours), days: Number(days), start: Date.parse(`${start}T00:00:00Z`) });
  return (
    <div className="border-b border-line2 px-3 py-2 text-[12.5px]" data-testid="news-lead">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <a href={s.signals[0].url} target="_blank" rel="noopener noreferrer" className="font-medium leading-snug hover:underline">
            {s.title || s.signals[0].what || s.domains[0]}
          </a>
          <div className="text-[11.5px] text-muted">
            near {placeName(lead.placeId)} · {s.signals.length} source{s.signals.length === 1 ? '' : 's'} ({s.domains.slice(0, 2).join(', ')}) · {rel(s.last, now)} · grouped by {s.by === 'claude' ? 'Claude' : 'rules'}
          </div>
          {lead.note && <div className="text-[11.5px] text-ai">Free model: {lead.note}</div>}
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <select className="h-6 rounded-[4px] border border-line bg-transparent px-1 text-[12px]" value={impact} onChange={(e) => pick(e.target.value as NewsImpact)} aria-label="Kind of impact" disabled={!can}>
          {(Object.keys(IMPACT_LABEL) as NewsImpact[]).map((x) => (
            <option key={x} value={x}>
              {IMPACT_LABEL[x]}
            </option>
          ))}
        </select>
        <input className="tnum h-6 w-[52px] rounded-[4px] border border-line bg-transparent px-1 text-[12px]" value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Hours of delay assumed" disabled={!can} />
        <span className="text-muted">h for</span>
        <input className="tnum h-6 w-[40px] rounded-[4px] border border-line bg-transparent px-1 text-[12px]" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days" disabled={!can} />
        <span className="text-muted">days from</span>
        <input type="date" className="h-6 rounded-[4px] border border-line bg-transparent px-1 text-[12px]" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Start" disabled={!can} />
        <span className="text-[11px] text-muted">(an assumption)</span>
        <Btn kind="line" className="ml-auto" disabled={!can} onClick={() => onDecide(lead, 'confirmed', f())}>
          Confirm
        </Btn>
        <Btn kind="line" disabled={!can} onClick={() => onDecide(lead, 'dismissed', f())}>
          Dismiss
        </Btn>
      </div>
    </div>
  );
}
