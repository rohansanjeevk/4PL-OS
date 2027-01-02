// The scheduled worker (issue #11): what the browser does while someone has the OS open, done on a schedule
// with no browser. For each team, on its live workspace only:
//   1. the disruption radar looks at the team's own tracked shipments (the simulated network is never used:
//      it has no place beside real shipments, as in the browser);
//   2. the first warning about each shipment is recorded (RADAR_RAISED), so its SLA clock starts even if
//      nobody is looking;
//   3. for an incident that puts shipments at risk of going late, and has had no plan in three days, the ops
//      room is convened and its plan saved (OPS_PLAN), waiting for a person. The worker never approves a plan
//      or orders a move (CLAUDE.md rule 4): the autonomy limits live in each person's browser, not here.
// Claude takes part only through `ask`, which is null without a key or once the team's unattended budget is
// spent; the room then works by its rules. Evolution does not run here (a run takes minutes; see #11).
// Platform-neutral: the Edge Function (supabase/functions/worker) and the tests both call it.
import { project } from '../../src/kernel/projector';
import { inWorkspace, projectReference } from '../../src/kernel/work';
import { computeRadar, ObsIndex, radarHits, radarRaisedAt, type Incident } from '../../src/kernel/radar';
import { deriveExceptions } from '../../src/kernel/rules';
import { convene, DEFAULT_LIMITS, projectPlans, type Plan } from '../../src/kernel/ops';
import { DEFAULT_COST, fitSteps } from '../../src/kernel/twin';
import { D, evtId } from '../../src/kernel/ids';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';
import type { RawDoc } from '../../src/kernel/store';
import { holdTeam, liveEvents, releaseTeam } from '../read/live';
import type { CarrierClient } from '../carriers/carriers';
import { trackShipments } from '../carriers/track';
import { processDrop, type EdiStore } from '../edi/drop';
import { writeBookings, type OutboxStore } from '../edi/booking';
import { flushWaiting, notifyPlan, notifyRadar, type NotifyStore, type RadarWarning, type Sender } from '../notify/notify';
import { postPlan, postRadar, type ChannelStore, type Poster } from '../notify/channels';
import { queueTeam, sendDue, type HookPoster, type HookStore, type Webhook } from '../hooks/hooks';
import { isBuiltin, LOC, LOCATIONS, PARTIES, PARTY } from '../../src/kernel/ref';
import { projectNews, watchFor, type NewsScan, type Watch } from '../../src/kernel/worldnews';
import { SANDBOX, scanGdelt, type GdeltOptions } from '../gdelt/scan';
import { weatherPass, type TeamWeather, type WeatherOptions } from '../weather/pass';
import { feedPoints, fromFeed, projectFeed } from '../../src/kernel/openmeteo';
import { projectWeather } from '../../src/kernel/weather';
import { triageNews, type TriageOptions, type TriageStore } from '../gdelt/triage';
import { purgePass, type PurgeStore } from '../privacy/purge';
import { checkedSummary, projectTriage, triageByRules, triagePrompt, untriaged } from '../../src/kernel/triage';
import { casesFrom } from '../../src/kernel/precedent';
import { projectNotices } from '../../src/kernel/client';
import { SIGNUP_PURGE_DAYS } from '../../src/kernel/plans';

export type Ask = (prompt: string, signal?: AbortSignal) => Promise<unknown>;

export interface WorkerStore {
  teams(): Promise<string[]>;
  docs(teamId: string, collection: 'events' | 'archive'): Promise<RawDoc[]>;
  /** insert, ignoring an id that is already there (event ids are deterministic) */
  insertEvents(teamId: string, events: KernelEvent[]): Promise<void>;
  recordRun(row: RunRow): Promise<void>;
  /** delete the sandbox's GDELT signal and attention documents recorded before `cutoff`, except the ids in `keep`;
   *  returns how many went. Optional: a store without it prunes nothing */
  pruneNews?(cutoff: number, keep: (storyIds: string[]) => string[]): Promise<number>;
  /** delete self-serve teams that still hold nothing beyond their own setup 30 days after sign-up (#495,
   *  purge_empty_signups); returns the teams deleted. Optional: a store without it purges nothing */
  purgeSignups?(): Promise<{ team_id: string; team_name: string; signed_up_at: string }[]>;
  /** for sorting the news with a free model (#736); optional, a store without them sorts nothing */
  newsIds?: TriageStore['newsIds'];
  signalDocs?: TriageStore['signalDocs'];
}

/** How long the sandbox keeps GDELT matches (real news written into the sample network, #532). They are a feed, not
 *  a record anyone decided on, and at up to 40 signals a team a scan they were the fastest-growing documents. */
export const NEWS_KEEP_DAYS = 14;

/** The signal documents a reviewed story still needs: a story's id is `story:<kind>:<key>` of its first signal, and
 *  that signal's event id is fixed by its kind and key, so a confirmed or dismissed story keeps its evidence. */
export function newsKept(storyIds: string[]): string[] {
  const out = new Set<string>();
  for (const id of storyIds) {
    const m = /^story:([^:]+):(.+)$/.exec(id);
    if (m) out.add(evtId('gdelt', m[1], m[2]));
  }
  return [...out].sort();
}

export interface RunRow {
  run_id: string;
  team_id: string | null;
  started_at: string;
  finished_at: string;
  status: 'ok' | 'error';
  live_shipments: number;
  incidents: number;
  raised: number;
  plans: number;
  /** exceptions given a first triage note in this run (#414); a later run adds none once the backlog is noted */
  triaged?: number;
  ai: 'none' | 'claude' | 'rules';
  ms: number;
  /** milestones recorded with no person in the loop (carrier APIs and EDI files), the carrier API calls made,
   *  and the carriers that failed */
  tracked?: number;
  carrier_calls?: number;
  carrier_errors?: number;
  /** files read from the team's EDI inbox in this run */
  edi_files?: number;
  /** booking messages (IFTMIN) written to the team's EDI outbox in this run; never sent */
  booking_messages?: number;
  /** people told about the plans drafted and warnings raised in this run (recorded as held while there is no email provider) */
  notified?: number;
  /** messages posted to the team's Slack or Teams channels */
  channel_posts?: number;
  /** webhook deliveries to clients' systems sent and failed in this run (#383) */
  webhook_sent?: number;
  webhook_failed?: number;
  detail?: string;
}

export interface WorkerOptions {
  now?: number;
  /** plans drafted per team per run; each can take a minute with Claude */
  maxPlans?: number;
  /** stop drafting plans once this much of the run has gone (Edge Functions stop at 150 s on the free plan) */
  budgetMs?: number;
  /** each Claude call gives up after this long, and the room carries on by its rules */
  askTimeoutMs?: number;
  runId?: string;
  /** carrier tracking clients by SCAC (server/carriers); none switched on means no tracking pass */
  carriers?: Map<string, CarrierClient>;
  trackSlots?: number;
  /** the EDI file drop (server/edi); none means no files are read */
  edi?: EdiStore;
  /** booking messages out (server/edi/booking): where to write them and our interchange id; none means none */
  outbox?: { store: OutboxStore; sender: string };
  /** alerts (server/notify): who to tell about drafted plans, and how; none means no alerts */
  notify?: { store: NotifyStore; appUrl: string; sender: Sender | null; channels?: { store: ChannelStore; post: Poster } };
  /** webhooks to clients' systems (server/hooks): none means nothing is queued or sent */
  hooks?: { store: HookStore; post: HookPoster };
  /** the scheduled purge of personal data (server/privacy, #392): the store that rewrites documents and deletes
   *  files; none means nothing is purged */
  purge?: Omit<PurgeStore, 'insertEvents'>;
  /** world news from GDELT (server/gdelt, #440): one BigQuery scan per run for every team; a null client (no key)
   *  means no scan, and the reason is kept for the run's reply */
  gdelt?: GdeltOptions;
  /** weather forecasts from Open-Meteo (server/weather, #425): one fetch every 3 hours for every team; none means none */
  weather?: WeatherOptions;
  /** set by runAll: receives each team's forecast points, switches and feed warnings */
  onWeather?: (teamId: string, w: TeamWeather) => void;
  /** sorting the GDELT matches with a free model (server/gdelt/triage.ts, #736); off without it */
  newsTriage?: TriageOptions;
  /** set by runAll: receives each team's watch list and the scans already in its log */
  onWatch?: (teamId: string, watch: Watch, scans: NewsScan[], sandbox: Watch) => void;
}

/** most exceptions triaged in one run, and most of those worded by Claude */
export const MAX_TRIAGE = 12;
export const MAX_TRIAGE_AI = 4;
const PLAN_EVERY = 3 * D; // as the ops room in the browser: one plan per incident in three days
const MAX_RAISED = 40;

// One team at a time: the kernel holds one team's settings in module state while the room runs.
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const r = chain.then(fn, fn);
  chain = r.catch(() => undefined);
  return r;
}

const scrub = (e: unknown) => String((e as Error)?.message ?? e).replace(/(sb_[a-z]+_|eyJ|sk-ant-)[A-Za-z0-9._-]+/g, '[key]').slice(0, 300);

/** An incident worth a plan: it puts at least one shipment at risk of going late that the carrier has not
 *  advised, and it has had no plan in three days. */
export function needsPlan(inc: Incident, plans: { incidentId: string; createdAt: number }[], now: number) {
  if (!inc.affected.some((a) => a.willGoLate && !a.advised)) return false;
  return !plans.some((p) => p.incidentId === inc.id && now - p.createdAt < PLAN_EVERY);
}

const stamp = (e: Omit<KernelEvent, 'ws'>) => ({ ...e, ws: 'live' }) as KernelEvent;

export async function runTeam(store: WorkerStore, teamId: string, ask: Ask | null, opts: WorkerOptions = {}): Promise<RunRow> {
  const t0 = Date.now();
  const now = opts.now ?? t0;
  const row: RunRow = { run_id: opts.runId ?? '', team_id: teamId, started_at: new Date(t0).toISOString(), finished_at: '', status: 'ok', live_shipments: 0, incidents: 0, raised: 0, plans: 0, ai: 'none', ms: 0 };
  try {
    let [docs, archive] = await Promise.all([store.docs(teamId, 'events'), store.docs(teamId, 'archive')]);
    const drafted: Plan[] = [];
    const warnings: RadarWarning[] = [];
    let hooks: Webhook[] = [];
    if (opts.hooks) {
      try {
        hooks = await opts.hooks.store.webhooks(teamId);
      } catch (e) {
        row.detail = `${row.detail ? `${row.detail} ` : ''}Webhooks: ${scrub(e)}`.slice(0, 500);
      }
    }
    // personal data past the team's retention periods, before anything reads the history (#392)
    if (opts.purge) {
      try {
        const p = await purgePass({ ...opts.purge, insertEvents: (t, e) => store.insertEvents(t, e) }, teamId, { events: docs, archive }, now);
        if (p.events) {
          row.detail = `${row.detail ? `${row.detail} ` : ''}Purged personal data from ${p.events} events${p.files ? ` and ${p.files} files` : ''}${p.broken ? `; ${p.broken} histories were already broken` : ''}.`.slice(0, 500);
          [docs, archive] = await Promise.all([store.docs(teamId, 'events'), store.docs(teamId, 'archive')]);
        }
      } catch (e) {
        row.detail = `${row.detail ? `${row.detail} ` : ''}Purge: ${scrub(e)}`.slice(0, 500);
      }
    }
    await exclusive(async () => {
      let events = liveEvents(docs);
      holdTeam(`worker:${teamId}`, events);
      try {
        let shipments = project(events, now);
        const archivedEvents = archive
          .flatMap((d) => ((d.data as { events?: KernelEvent[] }).events ?? []))
          .filter((e) => inWorkspace(e, 'live'))
          .sort((a, b) => a.recordedAt - b.recordedAt);
        const archived = project(archivedEvents, now);
        row.live_shipments = shipments.size;

        // 0. what this team's world news scan should watch (its own places, lane ends, and its shipments' places
        //    and carriers), read while its settings are held; the scan itself runs once for all teams in runAll
        if (opts.onWatch) {
          const ref = projectReference(events);
          const legs = [...shipments.values()].filter((s) => s.status !== 'Delivered').flatMap((s) => s.legs.map((l) => ({ from: l.from, to: l.to, partyId: l.partyId })));
          const watch = watchFor({ locations: ref.locations, parties: ref.parties, lanes: ref.lanes.filter((l) => !l.removed), legs, loc: (id) => LOC[id], party: (id) => PARTY[id] });
          // the sandbox's network: the built-in sample places and carriers the simulator runs on (#532)
          const sandbox = watchFor({ locations: LOCATIONS.filter((l) => isBuiltin.location(l.id)), parties: PARTIES.filter((p) => isBuiltin.party(p.id)), lanes: [], legs: [], loc: (id) => LOC[id], party: (id) => PARTY[id] });
          opts.onWatch(teamId, watch, projectNews(events).scans, sandbox);
        }

        // 0b. where this team needs weather forecasts, and its switches; the fetch runs once for all teams in runAll
        if (opts.onWeather) {
          const ref = projectReference(events);
          const legs = [...shipments.values()].filter((s) => s.status !== 'Delivered').flatMap((s) => s.legs.map((l) => ({ from: l.from, to: l.to, mode: l.mode })));
          opts.onWeather(teamId, { settings: projectFeed(events), points: feedPoints({ places: ref.locations, legs }), existing: [...projectWeather(events).values()].filter(fromFeed) });
        }

        // 1. carrier tracking: real milestones first, so the radar sees them
        if (opts.carriers?.size) {
          const t = await trackShipments(shipments.values(), opts.carriers, now, { slots: opts.trackSlots });
          row.carrier_calls = t.calls;
          row.carrier_errors = t.errors.length;
          if (t.errors.length) row.detail = `Carrier tracking: ${t.errors.join('; ')}`.slice(0, 300);
          if (t.events.length) {
            await store.insertEvents(teamId, t.events);
            row.tracked = t.events.length;
            events = [...events, ...t.events].sort((a, b) => a.recordedAt - b.recordedAt);
            shipments = project(events, now);
          }
        }

        // 1b. files in the team's EDI inbox, read against what the carriers' APIs just reported
        if (opts.edi) {
          const f = await processDrop(opts.edi, teamId, events, now);
          row.edi_files = f.files;
          if (f.errors.length) row.detail = `${row.detail ? `${row.detail} ` : ''}EDI: ${f.errors.join('; ')}`.slice(0, 500);
          if (f.events.length) {
            row.tracked = (row.tracked ?? 0) + f.events.filter((e) => e.type === 'MILESTONE').length;
            events = [...events, ...f.events].sort((a, b) => a.recordedAt - b.recordedAt);
            shipments = project(events, now);
          }
        }

        // 1c. booking messages for loads a person has just booked, into the outbox; nothing is sent
        if (opts.outbox && shipments.size) {
          const b = await writeBookings(opts.outbox.store, teamId, opts.outbox.sender, events, shipments, now);
          row.booking_messages = b.written.length;
          if (b.skipped.length) row.detail = `${row.detail ? `${row.detail} ` : ''}Booking messages not written: ${b.skipped.slice(0, 5).join('; ')}`.slice(0, 600);
          if (b.written.length) events = [...events, ...b.written].sort((a, b) => a.recordedAt - b.recordedAt);
        }
        if (!shipments.size) return;

        const ix = new ObsIndex([...shipments.values(), ...archived.values()]);
        const radar = computeRadar(ix, [...shipments.values()], now);
        row.incidents = radar.incidents.length;

        // 2. the first warning about each shipment
        const raisedAt = radarRaisedAt(events);
        const hits = radarHits(radar, raisedAt, now);
        const fresh = hits.filter((h) => !raisedAt.has(`exc:${h.shipmentId}:RADAR:${h.hit.legSeq}`)).slice(0, MAX_RAISED);
        if (fresh.length) {
          await store.insertEvents(
            teamId,
            fresh.map((h) => {
              const exceptionId = `exc:${h.shipmentId}:RADAR:${h.hit.legSeq}`;
              return stamp({ id: evtId('radar', exceptionId), aggregateId: exceptionId, shipmentId: h.shipmentId, type: 'RADAR_RAISED', exceptionId, occurredAt: now, recordedAt: now, source: 'system', actor: 'system' } as KernelEvent);
            }),
          );
          row.raised = fresh.length;
          for (const h of fresh)
            warnings.push({ exceptionId: `exc:${h.shipmentId}:RADAR:${h.hit.legSeq}`, shipmentRef: shipments.get(h.shipmentId)?.plan.ref ?? h.shipmentId, title: h.hit.title, detail: h.hit.detail });
        }

        // 2b. arrival changes and lateness for clients' webhooks, queued; sent below once the team is released
        if (opts.hooks && hooks.some((w) => w.kinds.includes('eta') || w.kinds.includes('exception'))) {
          try {
            await queueTeam(opts.hooks.store, teamId, hooks, shipments, deriveExceptions(shipments, events, now, Infinity, hits), now);
          } catch (e) {
            row.detail = `${row.detail ? `${row.detail} ` : ''}Webhooks: ${scrub(e)}`.slice(0, 500);
          }
        }

        // 2c. a first look at each new exception (#414): the cause, the next step and a drafted client notice, by
        //     rules, worded by Claude within the team's budget; nothing is approved and nothing goes to a client
        row.triaged = await triage(store, teamId, ask, { events, shipments, archived, hits, incidents: radar.incidents, now, t0, budgetMs: opts.budgetMs ?? 90_000, askTimeoutMs: opts.askTimeoutMs });

        // 3. a plan for each incident that needs one, most severe first
        const plans = projectPlans(events);
        const due = radar.incidents.filter((i) => needsPlan(i, plans, now)).slice(0, opts.maxPlans ?? 1);
        if (!due.length) return;
        const exceptions = deriveExceptions(shipments, events, now, Infinity, hits);
        const model = fitSteps([...shipments.values(), ...archived.values()], now);
        const budget = opts.budgetMs ?? 90_000;
        for (const inc of due) {
          const left = budget - (Date.now() - t0);
          if (left <= 0) {
            row.detail = 'Out of time: the remaining incidents wait for the next run.';
            break;
          }
          // The whole room, not only each call, must finish in time: past the deadline every Claude call is
          // cancelled, the room completes by its rules, and the plan is still saved. Room is kept for the writes.
          const deadline = new AbortController();
          const timer = setTimeout(() => deadline.abort(), Math.max(0, left - Math.min(15_000, left * 0.2)));
          let plan: Plan;
          try {
            plan = await convene(
              { incident: inc, incidents: radar.incidents, own: shipments as Map<string, ShipmentState>, exceptions, model, cost: DEFAULT_COST, budgetInr: DEFAULT_LIMITS.perIncidentInr, me: 'system', ask: ask && timed(ask, opts.askTimeoutMs ?? 40_000) },
              () => {},
              deadline.signal,
            );
          } finally {
            clearTimeout(timer);
          }
          await store.insertEvents(teamId, [planEvent(plan, inc, now)]);
          drafted.push(plan);
          row.plans++;
          row.ai = plan.mode === 'agents' ? 'claude' : row.ai === 'claude' ? 'claude' : 'rules';
        }
      } finally {
        releaseTeam();
      }
    });
    // webhooks: what is due goes out within the time left; a failure to send does not fail the run
    if (opts.hooks && hooks.length) {
      try {
        const s = await sendDue(opts.hooks.store, opts.hooks.post, teamId, hooks, now, { deadline: t0 + Math.max(0, (opts.budgetMs ?? 90_000) - 10_000) });
        row.webhook_sent = s.sent;
        row.webhook_failed = s.failed;
        if (s.paused.length) await store.insertEvents(teamId, s.paused);
      } catch (e) {
        row.detail = `${row.detail ? `${row.detail} ` : ''}Webhooks: ${scrub(e)}`.slice(0, 500);
      }
    }
    // alerts go out once the team's settings are released; a failure to notify does not fail the run.
    // Radar warnings are told even when no plan was drafted for them (#104).
    if (opts.notify && (drafted.length || warnings.length)) {
      try {
        row.notified = 0;
        for (const plan of drafted) row.notified += await notifyPlan(opts.notify.store, teamId, plan, { now, appUrl: opts.notify.appUrl, sender: opts.notify.sender });
        row.notified += await notifyRadar(opts.notify.store, teamId, warnings, { now, appUrl: opts.notify.appUrl, sender: opts.notify.sender });
      } catch (e) {
        row.detail = `${row.detail ? `${row.detail} ` : ''}Alerts: ${scrub(e)}`.slice(0, 500);
      }
      const ch = opts.notify.channels;
      if (ch) {
        try {
          row.channel_posts = 0;
          for (const plan of drafted) row.channel_posts += await postPlan(ch.store, ch.post, teamId, plan, opts.notify.appUrl);
          row.channel_posts += await postRadar(ch.store, ch.post, teamId, warnings, opts.notify.appUrl);
        } catch (e) {
          row.detail = `${row.detail ? `${row.detail} ` : ''}Channels: ${scrub(e)}`.slice(0, 500);
        }
      }
    }
  } catch (e) {
    row.status = 'error';
    row.detail = scrub(e);
  }
  row.finished_at = new Date().toISOString();
  row.ms = Date.now() - t0;
  return row;
}

/** The plan as an event. Its id is fixed per incident and day, so two runs at once cannot both save one. */
function planEvent(plan: Plan, inc: Incident, now: number): KernelEvent {
  return stamp({ id: evtId('ops', 'worker', inc.id, Math.floor(now / D)), aggregateId: plan.id, shipmentId: '_ops', type: 'OPS_PLAN', plan: JSON.parse(JSON.stringify(plan)), occurredAt: now, recordedAt: now, source: 'system', actor: 'system' } as KernelEvent);
}

function timed(ask: Ask, ms: number): Ask {
  return async (prompt, signal) => {
    if (signal?.aborted) throw new Error('out of time'); // past the deadline: no new call
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    signal?.addEventListener('abort', stop);
    const timer = setTimeout(stop, ms);
    try {
      return await ask(prompt, ctl.signal);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  };
}

/** Every team, one after another. A team that fails is recorded and the others still run. */
export async function runAll(store: WorkerStore, askFor: (teamId: string) => Ask | null, opts: WorkerOptions = {}): Promise<RunRow[]> {
  const runId = opts.runId ?? crypto.randomUUID();
  const t0 = Date.now();
  const rows: RunRow[] = [];
  try {
    if (opts.notify) await flushWaiting(opts.notify.store, opts.notify.sender, { now: opts.now ?? Date.now(), appUrl: opts.notify.appUrl }).catch(() => 0);
    const watches = new Map<string, Watch>();
    const scans = new Map<number, NewsScan>();
    const onWatch = opts.gdelt
      ? (team: string, w: Watch, s: NewsScan[], sandbox: Watch) => {
          watches.set(team, w);
          if (opts.gdelt?.sandbox !== false) watches.set(`${team}${SANDBOX}`, sandbox);
          for (const x of s) scans.set(x.to, x); // the same scan is in every team's log; any one copy will do
        }
      : undefined;
    const weather = new Map<string, TeamWeather>();
    const onWeather = opts.weather ? (team: string, w: TeamWeather) => weather.set(team, w) : undefined;
    for (const team of await store.teams()) {
      const left = (opts.budgetMs ?? 90_000) - (Date.now() - t0);
      const row = await runTeam(store, team, askFor(team), { ...opts, runId, budgetMs: Math.max(0, left), onWatch, onWeather });
      rows.push(row);
      await store.recordRun(row).catch(() => {});
    }
    if (opts.weather) await forecasts(store, opts.weather, weather, { runId, now: opts.now ?? Date.now(), left: (opts.budgetMs ?? 90_000) - (Date.now() - t0) }, rows);
    if (opts.gdelt) await worldNews(store, opts.gdelt, watches, [...scans.values()], { runId, now: opts.now ?? Date.now(), left: (opts.budgetMs ?? 90_000) - (Date.now() - t0) }, rows);
    if (store.pruneNews) {
      const tagged = rows as RunRow[] & { pruned?: string };
      try {
        const n = await store.pruneNews((opts.now ?? Date.now()) - NEWS_KEEP_DAYS * D, newsKept);
        tagged.pruned = `Pruned ${n} GDELT documents older than ${NEWS_KEEP_DAYS} days from the sandbox`;
      } catch (e) {
        tagged.pruned = `GDELT prune failed: ${scrub(e)}`.slice(0, 300);
      }
    }
    if (store.purgeSignups) await purgeSignups(store as WorkerStore & Required<Pick<WorkerStore, 'purgeSignups'>>, runId, rows);
    // last, with what is left of the run: a free model can be slow, and everything above matters more
    if (opts.newsTriage && store.newsIds && store.signalDocs) {
      const r = await triageNews(store as WorkerStore & TriageStore, opts.newsTriage, opts.now ?? Date.now(), (opts.budgetMs ?? 90_000) - (Date.now() - t0));
      (rows as RunRow[] & { newsSorting?: string }).newsSorting = r.note;
    }
  } catch (e) {
    const row: RunRow = { run_id: runId, team_id: null, started_at: new Date(t0).toISOString(), finished_at: new Date().toISOString(), status: 'error', live_shipments: 0, incidents: 0, raised: 0, plans: 0, ai: 'none', ms: Date.now() - t0, detail: scrub(e) };
    rows.push(row);
    await store.recordRun(row).catch(() => {});
  }
  return rows;
}

/** The run's sign-up purge line, for the reply. */
export const purgeNote = (rows: RunRow[]) => (rows as RunRow[] & { signupPurge?: string }).signupPurge;

/** Empty self-serve sign-ups past SIGNUP_PURGE_DAYS (#495): the database decides which teams go and records each in
 *  signup_purges; a run that purged any also writes a run row with no team, naming them, for the owner. A database
 *  without the function yet (the worker redeployed before the migration) is a note, not a failed run. */
async function purgeSignups(store: WorkerStore & Required<Pick<WorkerStore, 'purgeSignups'>>, runId: string, rows: RunRow[]) {
  const t0 = Date.now();
  const say = (note: string) => ((rows as RunRow[] & { signupPurge?: string }).signupPurge = note);
  let gone;
  try {
    gone = await store.purgeSignups();
  } catch (e) {
    const msg = scrub(e);
    if (/\b404\b|PGRST202/.test(msg)) return say('Sign-up purge off: purge_empty_signups is not in the database yet');
    say(`Sign-up purge failed: ${msg}`);
    const row: RunRow = { run_id: runId, team_id: null, started_at: new Date(t0).toISOString(), finished_at: new Date().toISOString(), status: 'error', live_shipments: 0, incidents: 0, raised: 0, plans: 0, ai: 'none', ms: Date.now() - t0, detail: `Sign-up purge failed: ${msg}`.slice(0, 500) };
    rows.push(row);
    await store.recordRun(row).catch(() => {});
    return;
  }
  if (!gone.length) return say(`Sign-up purge: no empty self-serve team older than ${SIGNUP_PURGE_DAYS} days`);
  const note = `Sign-up purge: deleted ${gone.length} self-serve ${gone.length === 1 ? 'team' : 'teams'} with nothing beyond its setup ${SIGNUP_PURGE_DAYS} days after sign-up: ${gone.map((g) => `${g.team_name} (${g.team_id}, signed up ${g.signed_up_at.slice(0, 10)})`).join('; ')}`.slice(0, 500);
  say(note);
  const row: RunRow = { run_id: runId, team_id: null, started_at: new Date(t0).toISOString(), finished_at: new Date().toISOString(), status: 'ok', live_shipments: 0, incidents: 0, raised: 0, plans: 0, ai: 'none', ms: Date.now() - t0, detail: note };
  rows.push(row);
  await store.recordRun(row).catch(() => {});
}

/** The run's world news line: what the GDELT pass did, for the reply and (when a scan was tried) the run log. */
export const gdeltNote = (rows: RunRow[]) => rows.find((r) => r.team_id === null && r.detail?.startsWith('GDELT'))?.detail ?? (rows as RunRow[] & { gdelt?: string }).gdelt;

/** One GDELT scan for every team, after the teams' own passes. A scan that ran (or failed, or was refused) is
 *  recorded as a run row with no team, its bytes in the note; a pass that was off or not due records nothing. */
async function worldNews(store: WorkerStore, g: GdeltOptions, watches: Map<string, Watch>, scans: NewsScan[], ctx: { runId: string; now: number; left: number }, rows: RunRow[]) {
  const t0 = Date.now();
  const say = (note: string) => ((rows as RunRow[] & { gdelt?: string }).gdelt = note);
  if (!g.bq) return say(g.off ?? 'GDELT scan off: no key set (GDELT_GCP_KEY)');
  if (ctx.left < 30_000) return say('GDELT: not enough time left in this run; the next run scans');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), Math.max(5_000, ctx.left - 10_000));
  let out;
  try {
    out = await scanGdelt(watches, scans, ctx.now, g, ctl.signal);
  } finally {
    clearTimeout(timer);
  }
  let note = out.note;
  if (out.status === 'ok' || out.status === 'error') {
    // a failed attempt is written too (a NEWS_SCAN marked failed), so the caps and the retry delay hold
    for (const [team, evs] of out.events) {
      try {
        if (evs.length) await store.insertEvents(team, evs);
      } catch (e) {
        note = `${note}; not written for one team: ${scrub(e)}`.slice(0, 500);
      }
    }
  }
  say(note);
  if (out.status === 'off' || out.status === 'skipped') return;
  const row: RunRow = { run_id: ctx.runId, team_id: null, started_at: new Date(t0).toISOString(), finished_at: new Date().toISOString(), status: out.status === 'error' ? 'error' : 'ok', live_shipments: 0, incidents: 0, raised: 0, plans: 0, ai: 'none', ms: Date.now() - t0, detail: note.slice(0, 500) };
  rows.push(row);
  await store.recordRun(row).catch(() => {});
}

/** The run's weather line: what the forecast pass did, for the reply. */
export const weatherNote = (rows: RunRow[]) => (rows as RunRow[] & { weather?: string }).weather;

async function forecasts(store: WorkerStore, o: WeatherOptions, teams: Map<string, TeamWeather>, ctx: { runId: string; now: number; left: number }, rows: RunRow[]) {
  const t0 = Date.now();
  let out;
  try {
    out = await weatherPass(store, o, teams, ctx);
  } catch (e) {
    (rows as RunRow[] & { weather?: string }).weather = `Weather forecasts: ${scrub(e)}`;
    return;
  }
  (rows as RunRow[] & { weather?: string }).weather = out.note;
  if (!out.fetched) return;
  // a fetch is logged as its own row, never as an error: a limit answer is the free plan working as meant
  const row: RunRow = { run_id: ctx.runId, team_id: null, started_at: new Date(t0).toISOString(), finished_at: new Date().toISOString(), status: 'ok', live_shipments: 0, incidents: 0, raised: 0, plans: 0, ai: 'none', ms: Date.now() - t0, detail: out.note.slice(0, 500) };
  rows.push(row);
  await store.recordRun(row).catch(() => {});
}

/** Triage notes for the exceptions that have none yet (#414), written as TRIAGE_NOTE events on the live workspace. */
async function triage(
  store: WorkerStore,
  teamId: string,
  ask: Ask | null,
  c: { events: KernelEvent[]; shipments: Map<string, ShipmentState>; archived: Map<string, ShipmentState>; hits: ReturnType<typeof radarHits>; incidents: Incident[]; now: number; t0: number; budgetMs: number; askTimeoutMs?: number },
): Promise<number> {
  const all = deriveExceptions(c.shipments, c.events, c.now, Infinity, c.hits);
  const todo = untriaged(all, projectTriage(c.events)).slice(0, MAX_TRIAGE);
  if (!todo.length) return 0;
  const ships = new Map([...c.archived, ...c.shipments]);
  const cases = casesFrom(all, ships);
  const notices = projectNotices(c.events);
  const out: KernelEvent[] = [];
  let worded = 0;
  for (const x of todo) {
    const s = c.shipments.get(x.shipmentId);
    if (!s) continue;
    let note = triageByRules(x, s, { incidents: c.incidents, cases, notices, ships: ships.values(), now: c.now });
    // Claude rewords the summary from the same facts, within the first third of the run's time: each call is
    // capped to what is left of that slice, so slow rewording cannot starve plan drafting
    const sliceLeft = c.budgetMs / 3 - (Date.now() - c.t0);
    if (ask && worded < MAX_TRIAGE_AI && sliceLeft > 0) {
      worded++;
      try {
        const text = checkedSummary(await timed(ask, Math.min(c.askTimeoutMs ?? 40_000, 20_000, sliceLeft))(triagePrompt(x, s, note)), x, note);
        if (text) note = { ...note, summary: text, by: 'claude' };
      } catch {
        // out of budget or time: the rule wording stands
      }
    }
    out.push(stamp({ id: evtId('triage', x.id), aggregateId: x.id, shipmentId: x.shipmentId, type: 'TRIAGE_NOTE', exceptionId: x.id, note, occurredAt: c.now, recordedAt: c.now, source: 'system', actor: 'system' } as KernelEvent));
  }
  if (out.length) await store.insertEvents(teamId, out);
  return out.length;
}
