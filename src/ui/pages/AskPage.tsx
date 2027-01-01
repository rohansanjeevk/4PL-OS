// Ask for a screen (#1411), inside Ask the OS: the question becomes a page of our own tested parts, filled from the log.
// Claude chooses the parts when it can be reached; with no AI, or when its answer holds no usable page, the rules do
// (kernel/pages/rules.ts). A page can be kept, opened again with that day's data, and removed.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AiError, getSample } from '@/kernel/ai';
import type { Filter } from '@/kernel/analytics';
import { requestPlan } from '@/kernel/inbox';
import { useKernel } from '@/kernel/kernel';
import { eventKey } from '@/kernel/work';
import { buildRows, type Row } from '@/kernel/metrics';
import { pageWithClaude } from '@/kernel/pages/claude';
import { fillPage } from '@/kernel/pages/fill';
import { pageByRules, readFilterWords, type Elsewhere } from '@/kernel/pages/rules';
import { cautionsOf, unusedOf } from '@/kernel/pages/used';
import { filterWords, pageIdOf, projectPages, readPage, type KeptPage, type PageSpec } from '@/kernel/pages/spec';
import { NEEDS, railApps, type AppId } from '@/kernel/paths';
import { CLIENTS } from '@/kernel/ref';
import { revenueOfFor, shown } from '@/kernel/teamkind';
import type { ShipmentState } from '@/kernel/types';
import { Btn, Waiting } from '../bits';
import { day } from '../format';
import { useNeedCounts } from '../PathHome';
import { openTab, usePaths } from '../paths';
import { useUi, type Route } from '../Shell';
import { PageBlocks, type PageHands } from './PageBlocks';

type Made = { page: PageSpec; by: 'claude' | 'rules'; dropped: string[]; note?: string; overview?: boolean } | { cannot: string; open?: Elsewhere } | { unknown: string; near: string[] } | 'which-client';

const TRY = ['What should I decide before lunch?', 'Which carrier is the least reliable?', 'What arrives this week?', 'What are our emissions?'];

/** The pages a person kept, for the start of Ask the OS. */
export function KeptPages({ onOpen }: { onOpen: (p: KeptPage) => void }) {
  const k = useKernel();
  const mine = useMemo(() => projectPages(k.events, k.me), [k.events, k.me]);
  const [err, setErr] = useState('');
  if (!mine.length) return null;
  return (
    <section aria-label="Pages you kept" className="pt-2">
      <h3 className="mb-1 text-section font-semibold">Pages you kept</h3>
      <ul className="divide-y divide-line2 rounded-card border border-line">
        {mine.map((p) => (
          <li key={p.id} className="flex items-center gap-2 px-3 py-1.5">
            <button type="button" className="min-w-0 flex-1 text-left font-medium hover:underline" onClick={() => onOpen(p)}>
              {p.question}
            </button>
            <span className="shrink-0 text-small text-muted">{day(p.at)}</span>
            {k.can('PAGE_REMOVED') && (
              <Btn onClick={() => void k.record({ type: 'PAGE_REMOVED', pageId: p.id }, 'pages', `${k.me}:${p.id}`).catch((e: Error) => setErr(e.message))}>
                Remove<span className="sr-only"> {p.question}</span>
              </Btn>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-1 text-small text-muted">Each opens with today’s data. Only you see this list.</p>
      {err && <p className="text-small text-red">{err}</p>}
    </section>
  );
}

export function AskPage({ question, kept, onAsk, onClose }: { question: string; kept?: KeptPage | null; onAsk: (q: string) => void; onClose: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const path = usePaths();
  const needs = useNeedCounts();
  const now = Math.floor(k.now / 60_000) * 60_000;
  const nowRef = useRef(now);
  nowRef.current = now;
  const [client, setClient] = useState<string | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const stop = useRef<(() => void) | null>(null);

  // "this client": the one the screen behind is about
  const behind = client ?? k.shipments.get(ui.selected ?? '')?.plan.clientId ?? ui.shipFilter.client ?? (ui.route === 'exceptions' ? k.shipments.get(k.exceptions.find((x) => x.id === ui.excSel)?.shipmentId ?? '')?.plan.clientId : undefined);
  const behindRef = useRef(behind);
  behindRef.current = behind;

  useEffect(() => {
    setErr('');
    if (kept) {
      const { page, dropped } = readPage(kept.page);
      const again = kept.by === 'rules' ? pageByRules(kept.question, nowRef.current) : null;
      setMade(page ? { page, by: kept.by, dropped, overview: again?.kind === 'page' && again.overview } : { cannot: 'This page names something that is no longer on record, so it cannot be drawn. Ask the question again.' });
      return;
    }
    const at = nowRef.current;
    const read = pageByRules(question, at, { client: behindRef.current });
    const rules = (note?: string): Made => {
      if (read.kind === 'cannot') return { cannot: read.why, open: read.open };
      if (read.kind === 'unknown-name') return { unknown: read.name, near: read.near };
      if (read.kind === 'which-client') return 'which-client';
      // the rules' own page goes through the same check as anybody's
      const { page, dropped } = readPage(read.page);
      return page ? { page, by: 'rules', dropped, note, overview: read.kind === 'page' && read.overview } : { cannot: 'Nothing in this question could be turned into a page.' };
    };
    // neither of these is a question for Claude: a name not on record stays one, and what no part holds stays out of reach
    if (read.kind === 'which-client' || read.kind === 'unknown-name' || (read.kind === 'cannot' && read.sure)) return setMade(rules());
    // Claude is told of one client at most, so two side by side are the rules' to lay out
    if (read.kind === 'page' && read.page.blocks.some((b) => b.kind === 'headline' && b.against)) return setMade(rules('Two side by side, laid out by rule.'));
    const ctl = new AbortController();
    let over = false;
    const end = (m: Made) => {
      if (over) return;
      over = true;
      ctl.abort();
      setMade(m);
    };
    setMade(null);
    stop.current = () => end(rules('Laid out by rule, as you asked.'));
    void (async () => {
      try {
        if (!(await getSample())) return end(rules('No AI in this environment, so the page was laid out by rule from the words of the question.'));
        const found = read.kind === 'page' ? { ...readFilterWords(question, at), ...(read.filter.client ? { client: read.filter.client } : {}) } : readFilterWords(question, at);
        const w = await pageWithClaude(question, found, ctl.signal);
        if (w && 'cannot' in w) return end({ cannot: read.kind === 'cannot' ? read.why : 'Claude found no part that answers this from your records. The Answer tab searches the shipments instead.' });
        if (!w) return end(rules('Claude’s answer held no usable page, so it was laid out by rule.'));
        const safe = read.kind === 'page' && read.page.clientSafe;
        end({ page: safe ? { ...w.page, clientSafe: true } : w.page, by: 'claude', dropped: w.dropped });
      } catch (e) {
        if (!ctl.signal.aborted) end(rules(e instanceof AiError && e.code === 'client_ai_off' ? e.message : 'Claude could not be reached just now, so the page was laid out by rule.'));
      }
    })();
    return () => {
      over = true;
      ctl.abort();
    };
  }, [question, kept, client]);

  const spec = made && made !== 'which-client' && 'page' in made ? made : null;
  const rows = useMemo(() => {
    const cache = new Map<string, Row[]>();
    const revenueOf = revenueOfFor<ShipmentState>(k.teamKind, k.billRow);
    return (f: Filter) => {
      const key = JSON.stringify(f);
      let r = cache.get(key);
      if (!r) cache.set(key, (r = buildRows(f, k.shipments.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, (s) => k.billRow(s).recoveredInr ?? 0)));
      return r;
    };
  }, [k.shipments, k.exceptions, k.contractFor, k.orders, k.loads, k.teamKind, k.billRow]);
  const filled = useMemo(() => {
    if (!spec) return null;
    const rail = railApps(path.view, path.kind);
    const log = spec.page.blocks.some((b) => b.kind === 'changes') ? k.logNow() : null;
    const history = log ? [...new Map([...log.archive, ...log.events].map((e) => [eventKey(e), e])).values()] : undefined;
    return fillPage(spec.page, {
      now,
      me: k.me,
      role: k.role,
      kind: k.teamKind,
      shipments: k.list,
      events: k.events,
      history,
      tenders: k.tenders,
      exceptions: k.exceptions,
      rows,
      needs,
      plans: k.plans.filter((p) => !p.decided && now - p.createdAt < 3 * 864e5).sort((a, b) => b.createdAt - a.createdAt),
      costOf: k.lateCost.of!,
      app: (app: AppId, tab?: string) => shown(k.teamKind, app, tab) && (!rail || rail.includes(app)),
    });
  }, [spec, now, k.me, k.role, k.teamKind, k.list, k.events, k.logNow, k.tenders, k.exceptions, k.plans, k.lateCost, rows, needs, path.view, path.kind]);
  const openExc = useMemo(() => new Set(k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged').map((x) => x.shipmentId)), [k.exceptions]);

  const mine = useMemo(() => projectPages(k.events, k.me), [k.events, k.me]);
  const id = spec ? (kept?.id ?? pageIdOf(k.me, question, spec.page, k.events)) : '';
  const isKept = mine.some((p) => p.id === id);

  if (!made)
    return (
      <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-body">
        <Waiting tone="ai">Claude is choosing the parts of the page…</Waiting>
        <Btn kind="line" onClick={() => stop.current?.()}>
          Lay it out by rule instead
        </Btn>
      </div>
    );
  if (made === 'which-client')
    return (
      <div className="px-5 py-4" data-testid="page-which-client">
        <h2 className="text-page font-semibold">Which client?</h2>
        <p className="mt-1 text-body text-muted">The question says “this client” and no client is open behind it.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {CLIENTS.map((c) => (
            <Btn key={c.id} kind="line" onClick={() => setClient(c.id)}>
              {c.short}
            </Btn>
          ))}
        </div>
      </div>
    );
  if ('unknown' in made) {
    const i = question.toLowerCase().indexOf(made.unknown.toLowerCase());
    const near = made.near.length ? made.near : CLIENTS.slice(0, 8).map((c) => c.short);
    return (
      <div className="px-5 py-4" data-testid="page-unknown-name">
        <h2 className="text-page font-semibold">“{made.unknown}” is not a client, carrier or place on record</h2>
        <p className="mt-1 max-w-[70ch] text-body text-muted">So nothing is shown, rather than an answer about everybody. {made.near.length ? 'Did you mean:' : 'Nothing on record is close to it. Your clients:'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {near.map((n) => (
            <Btn key={n} kind="line" onClick={() => onAsk(question.slice(0, i) + n + question.slice(i + made.unknown.length))}>
              {n}
            </Btn>
          ))}
        </div>
      </div>
    );
  }
  const rail = railApps(path.view, path.kind);
  if ('cannot' in made)
    return (
      <div className="px-5 py-4" data-testid="page-cannot">
        <h2 className="text-page font-semibold">No page can answer this</h2>
        <p className="mt-1 max-w-[70ch] text-body text-muted">{made.cannot}</p>
        {made.open && shown(k.teamKind, made.open.app, made.open.tab) && (!rail || rail.includes(made.open.app)) && (
          <Btn
            className="mt-3"
            kind="line"
            onClick={() => {
              if (made.open!.tab) openTab(made.open!.app, made.open!.tab);
              ui.go(made.open!.app as Route);
              onClose();
            }}
          >
            {made.open.label}
          </Btn>
        )}
        <p className="mt-4 text-small text-muted">A page can answer from shipments, exceptions, carriers, cost, emissions and what waits for you. For example:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {TRY.map((q) => (
            <Btn key={q} kind="line" onClick={() => onAsk(q)}>
              {q}
            </Btn>
          ))}
        </div>
      </div>
    );

  const go = (app: AppId, tab?: string) => {
    if (tab) openTab(app, tab);
    ui.go(app as Route);
    onClose();
  };
  const list = (ids: string[], label: string) => {
    ui.setShipFilter({ ids: ids.join(','), idsLabel: label });
    go('shipments');
  };
  const exception = (x: string) => {
    ui.setExcSel(x);
    go('exceptions');
  };
  const shipment = (s: string) => {
    ui.select(s);
    onClose();
  };
  const label = `Asked: ${question.slice(0, 40)}`;
  const plan = () => {
    const p = filled?.blocks.find((b) => b.kind === 'action' && b.open === 'plans');
    if (p?.kind === 'action' && p.plan) requestPlan(p.plan);
    go('ops');
  };
  const h: PageHands = {
    now: k.now,
    openExc,
    shipment,
    exception,
    all: (b) => list(b.ids, label),
    need: (n) => (n === 'plans' ? plan() : go(NEEDS[n].app, NEEDS[n].tab)),
    act: (a) => (a.exception ? exception(a.exception) : a.open === 'plans' ? plan() : a.ids ? (a.ids.length === 1 ? shipment(a.ids[0]) : list(a.ids, label)) : go(a.app, a.tab)),
  };
  const words = [...new Set(made.page.blocks.flatMap((b) => (b.kind === 'headline' ? [...filterWords(b.filter), ...filterWords(b.against ?? {})] : [])))];
  const keep = async (on: boolean) => {
    setSaving(true);
    setErr('');
    try {
      if (on) await k.record({ type: 'PAGE_KEPT', pageId: id, question: question.slice(0, 300), page: made.page, by: made.by }, 'pages', `${k.me}:${id}`);
      else await k.record({ type: 'PAGE_REMOVED', pageId: id }, 'pages', `${k.me}:${id}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  // an overview already says that only the name was understood
  const cautions = cautionsOf(question, made.page);
  const unread = unusedOf(question, made.page, made.by);
  const left = [...made.dropped, ...(filled?.left ?? [])];
  return (
    <div>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 pb-3 pt-3 text-small text-muted">
        <p className="min-w-0 flex-1 basis-[260px]">
          {words.length ? `Read as: ${words.join(' · ')}` : 'Read as: everything in this workspace'}
          {k.workspace === 'sandbox' && ' · practice data, simulated'}
          {kept && ` · kept ${day(kept.at)}, shown with today’s data`}
          <span className="block">
            {made.note ?? (made.by === 'claude' ? 'Claude chose the parts.' : 'Laid out by rule.')} Every figure is worked out from the log.
            {filled?.internal && <span className="font-medium text-ink"> Shows cost or margin: for your team, not for a client.</span>}
          </span>
        </p>
        {k.can('PAGE_KEPT') && (
          <Btn kind={isKept ? 'ghost' : 'line'} busy={saving} disabled={saving} onClick={() => void keep(!isKept)}>
            {isKept ? 'Remove from your pages' : 'Keep this page'}
          </Btn>
        )}
        {isKept && !kept && <span className="basis-full" role="status">Kept. It is listed when you open Ask the OS, and opens with that day’s data.</span>}
        {err && <span className="basis-full text-red">{err}</span>}
        {made.overview && (
          <div className="basis-full text-body font-medium text-amber" role="note" data-testid="page-overview">
            Only {words.length ? `“${words.join(', ')}”` : 'part of it'} was understood, so this is an overview and not an answer to your question.
          </div>
        )}
        {cautions.length > 0 && (
          <div className="basis-full text-body font-medium text-amber" role="note" data-testid="page-caution">
            {cautions.join(' ')}
          </div>
        )}
        {unread.length > 0 && (
          <div className="basis-full text-amber" role="note" data-testid="page-not-read">
            Not taken into account: {unread.map((x) => `“${x}”`).join(', ')}. So this may not be quite what you asked.
          </div>
        )}
        {left.length > 0 && (
          <div className="basis-full text-amber" role="note" data-testid="page-left-out">
            Left out: {left.join('; ')}.
          </div>
        )}
      </div>
      {filled && (filled.blocks.some((b) => b.kind !== 'action') ? <PageBlocks page={filled} h={h} /> : <p className="px-5 pb-5 text-body text-muted">Everything on this page is something your role or team does not show, so nothing is left of it.</p>)}
    </div>
  );
}
