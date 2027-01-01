// Data-source seams. Everything the OS knows arrives through one of these. Today most are simulated or
// manual; moving to production means replacing the provider behind a seam, not touching the apps on top.
// Rule for new code: apps and engines read from `sources`, never from the simulator directly.
import type { Workspace } from './work';
import type { ShipmentState } from './types';
import { LIVE_WORLD, type World } from './world';
import { sampleDutyTable, type DutyTable } from './dutytable';
import { sampleDeniedList, type DeniedList } from './deniedlist';
import type { MarketProvider } from './market';
import { laneBook, type LaneBook } from './lanes';
import type { CostInputFeed } from './shouldcost';
import type { WeatherWarning } from './weather';
import type { SharingBatch } from './datasharing';
import { noFeedServer, type FeedServer } from './feedserver';
import { latestPyJobRun, type PyJobRunView } from './pyjobs';

/** Journeys from the wider network (beyond the shipments tracked in this store), as known at a moment. */
export interface NetworkFeed {
  id: string;
  label: string;
  simulated: boolean;
  /** everything the network had reported by `asOf` */
  load(asOf: number): Promise<{ ships: ShipmentState[]; builtAt: number; ms: number }>;
  /** forget cached journeys (the upstream data changed) */
  reset(): void;
}

/**
 * Weather warnings from a feed (#418). The page never calls one: in the standalone version the scheduled worker fetches
 * Open-Meteo forecasts (#425, server/weather) and writes WEATHER_WARNING_SET events with `via` 'open-meteo', matched and
 * shown like warnings typed in or imported from a sheet. This seam stays off in the page.
 */
export interface WeatherFeed {
  id: string;
  label: string;
  /** false until a source is chosen and switched on; nothing calls `load` while it is off */
  enabled: boolean;
  /** what the source asks to be credited with, shown beside its warnings */
  attribution?: string;
  /** warnings issued since `since` */
  load(since: number): Promise<WeatherWarning[]>;
}
const noWeatherFeed: WeatherFeed = {
  id: 'none',
  label: 'No weather feed: warnings are typed in or imported from a sheet',
  enabled: false,
  load: async () => [],
};

/**
 * Where the rows a team agreed to share go (#545). The page works out the consented, anonymised rows
 * (`handOff` in datasharing.ts, live workspace only); a provider hands them to the pooled data store (#546).
 * Off in the artifact and until the store exists: nothing calls `send` while `enabled` is false.
 */
export interface SharingSink {
  id: string;
  label: string;
  enabled: boolean;
  /** hand over one use's rows; returns how many the store accepted */
  send(batch: SharingBatch): Promise<{ accepted: number }>;
}
const noSharing: SharingSink = {
  id: 'none',
  label: 'Nothing is sent: the pooled data store is not connected yet',
  enabled: false,
  send: async () => ({ accepted: 0 }),
};

/**
 * The customs tariff the team imported (#460): TARIFF_IMPORTED events from the official schedule's spreadsheet, with
 * the exemptions on file. Returns null while no complete schedule is in this workspace, and the sample table stands.
 */
export interface TariffProvider {
  id: string;
  label: string;
  /** Loaded on demand (#2123): the tariff book is only shown on customs screens, so it stays off the
   *  first screen; `dutyTable` in tariff.ts is the synchronous reader those screens use. */
  load: () => Promise<typeof import('./tariff')>;
}

// The network panel loads on demand (#2123): only the radar, Globe and Twin read it, and the kernel
// asks for it on a timer after the first paint, so panel.ts stays off the first screen. A reset that
// arrives before the panel has loaded is remembered and applied when it does.
let panelModule: typeof import('./panel') | null = null;
let panelResetPending = false;
const simulatedNetwork: NetworkFeed = {
  id: 'sim-network',
  label: 'Simulated network panel',
  simulated: true,
  load: async (asOf) => {
    panelModule ??= await import('./panel');
    if (panelResetPending) { panelModule.resetPanel(); panelResetPending = false; }
    return panelModule.buildPanel(asOf);
  },
  reset: () => { if (panelModule) panelModule.resetPanel(); else panelResetPending = true; },
};

export const sources: {
  network: NetworkFeed;
  /** The practice readers below load on demand (#2123), like practiceEdi: together they were the next
   *  largest part of the first screen it never shows, pulled in because the kernel reads other seams here.
   *  Invented air status messages for offline sandbox review only. */
  practiceAir: { enabled: false; load: () => Promise<typeof import('./tracking/airpractice')> };
  /** Synthetic NetSuite REST orders, offline and sandbox only. */
  practiceRail: { enabled: false; load: () => Promise<typeof import('./railpractice')> };
  practiceNetSuite: { live: false; load: () => Promise<typeof import('./netsuitepractice')> };
  /** Illustrative sandbox GST drafts only; no provider is connected. */
  practiceGst: { enabled: false; load: () => Promise<typeof import('./gstpractice/payload')> };
  /** Offline sample messages only; no provider is connected or polls without a key. */
  practiceRfid: { enabled: false; load: () => Promise<typeof import('./tracking/rfidpractice')> };
  practiceRoadDocuments: { enabled: false; load: () => Promise<typeof import('./roaddocpractice')> };
  practiceRoadTracking: { enabled: false; load: () => Promise<typeof import('./tracking/practice')> };
  /** Offline, sandbox-only synthetic EDI status messages (#552). */
  practiceOndcSearch: { load: () => Promise<typeof import('./ondcsearchpractice')> };
  practiceTive: { load: () => Promise<typeof import('./tivepractice')> };
  practiceOtm: { load: () => Promise<typeof import('./otmpractice')> };
  practiceProject44: { load: () => Promise<typeof import('./project44practice')> };
  /** Loaded on demand (#2123): the practice EDI readers and samples are the largest part of the first screen that it never shows. */
  practiceEdi: { load: () => Promise<typeof import('./edi/practice')> };
  /** Sandbox-only Tally XML practice interchange: no transport or credentials. */
  tally: { load: () => Promise<typeof import('./tally')> };
  /** Synthetic SAP OData examples, offline and sandbox only. */
  practiceOndcStatus: { load: () => Promise<typeof import('./ondcstatuspractice')> };
  /** Invented ULIP-style consignment status, offline and sandbox only; not a ULIP specification. */
  practiceUlip: { load: () => Promise<typeof import('./ulippractice')> };
  practiceOverhaul: { load: () => Promise<typeof import('./overhaulpractice')> };
  practiceSapTm: { load: () => Promise<typeof import('./saptmpractice')> };
  practiceSap: { live: false; load: () => Promise<typeof import('./sappractice')> };
  /** Recorded VDA 5050 robot messages replayed in the sandbox's 3D warehouse (#281): a file, or the sample. No broker is
   *  connected (live: false); loaded on demand so the first screen does not carry it. Throws outside the sandbox */
  practiceRobots: {
    live: false;
    read: (ws: Workspace, name: string, text: string) => Promise<import('./robotreplay').Recording>;
    sample: (ws: Workspace) => Promise<import('./robotreplay').Recording>;
    observe: (ws: Workspace, rec: import('./robotreplay').Recording) => Promise<import('./robotreplay').RobotObservations>;
  };
  /** Lenders for early payment to carriers (#515): a simulated lender in the sandbox only, loaded on demand. No real
   *  lender is connected (live: false); one would be an RBI-regulated provider behind this seam, after legal advice */
  lenders: { live: false; load: (ws: Workspace) => Promise<import('./earlypay').Lender[]> };
  /** Synthetic Dynamics OData orders, offline and sandbox only. */
  practiceFourKites: { load: () => Promise<typeof import('./fourkitespractice')> };
  practiceDynamics: { live: false; load: () => Promise<typeof import('./dynamicspractice')> };
  /** Synthetic Zoho Books sales orders, offline and sandbox only. */
  practiceZoho: { live: false; load: () => Promise<typeof import('./zohopractice')> };
  /** the simulator's hidden world: an answer key for scoring the radar and the twin. Null in production. */
  truth: World | null;
  /** customs duty and tax rates by HS code (#103). The built-in table holds sample rates; live shipments get no duty estimate from it */
  duty: DutyTable;
  /** the customs tariff imported into the log (#460); when it has a schedule its table is used instead of `duty` */
  tariff: TariffProvider;
  /** the denied-party list shipments are screened against (#125). The built-in list holds made-up names; live shipments are not screened against it */
  denied: DeniedList;
  /** the lanes orders, quotes and portal requests use (#370): the team's own, plus the simulator's sample lanes in the sandbox */
  lanes: LaneBook;
  /** market rate figures and trend indices (#398): every source is read and kept apart by name. Today the log
   *  (typed in, from a sheet) and rate-request answers, registered in kernel/marketproviders.ts and loaded on
   *  demand (#2123) so they stay off the first screen; a licensed feed (#400), the team's own prices (#405)
   *  and others are added there */
  market: { load: () => Promise<MarketProvider[]> };
  /** diesel prices and tolls behind the should-cost estimate (#407): typed in or from a sheet, no outside feed.
   *  Loaded on demand (#2123) so the first screen does not carry the should-cost inputs. */
  costInputs: { load: () => Promise<CostInputFeed> };
  /** weather warnings from a feed (#418): none today, switched off; warnings are typed in or imported from a sheet */
  weather: WeatherFeed;
  /** where consented, anonymised rows go (#545): nowhere today; the pooled data store (#546) plugs in here */
  sharing: SharingSink;
  /** what only a server can do for a feed (#1204, #1206): keys, a mail address, scheduled files. Off until #1206 */
  feeds: FeedServer;
  /** the nightly Python jobs' results (#448): PYJOB_FORECAST/PYJOB_RUN sandbox events marked simulated, read
   *  back for Forecasts. Sandbox only; null in the live workspace and until a run has arrived */
  pyjobs: { id: string; label: string; simulated: true; read: (events: readonly { type: string }[], ws: Workspace) => PyJobRunView | null };
} = {
  network: simulatedNetwork,
  practiceAir: { enabled: false, load: () => import('./tracking/airpractice') },
  practiceRail: { enabled: false, load: () => import('./railpractice') },
  practiceNetSuite: { live: false, load: () => import('./netsuitepractice') },
  practiceGst: { enabled: false, load: () => import('./gstpractice/payload') },
  practiceRfid: { enabled: false, load: () => import('./tracking/rfidpractice') },
  practiceRoadDocuments: { enabled: false, load: () => import('./roaddocpractice') },
  practiceRoadTracking: { enabled: false, load: () => import('./tracking/practice') },
  practiceOndcSearch: { load: () => import('./ondcsearchpractice') },
  practiceTive: { load: () => import('./tivepractice') },
  practiceOtm: { load: () => import('./otmpractice') },
  practiceProject44: { load: () => import('./project44practice') },
  practiceEdi: { load: () => import('./edi/practice') },
  tally: { load: () => import('./tally') },
  practiceOndcStatus: { load: () => import('./ondcstatuspractice') },
  practiceUlip: { load: () => import('./ulippractice') },
  practiceOverhaul: { load: () => import('./overhaulpractice') },
  practiceSapTm: { load: () => import('./saptmpractice') },
  practiceSap: { live: false, load: () => import('./sappractice') },
  practiceRobots: {
    live: false,
    read: async (ws, name, text) => (await import('./robotreplay')).readRecording(ws, name, text),
    sample: async (ws) => {
      const m = await import('./robotreplay');
      return m.readRecording(ws, m.SAMPLE_RECORDING_NAME, m.sampleRecordingText(), { sample: true });
    },
    observe: async (ws, rec) => (await import('./robotreplay')).observeRecording(ws, rec),
  },
  lenders: { live: false, load: async (ws) => (ws === 'sandbox' ? [(await import('./lenders/simulated')).simulatedLender] : []) },
  practiceFourKites: { load: () => import('./fourkitespractice') },
  practiceDynamics: { live: false, load: () => import('./dynamicspractice') },
  practiceZoho: { live: false, load: () => import('./zohopractice') },
  truth: LIVE_WORLD,
  duty: sampleDutyTable,
  tariff: { id: 'log', label: 'The customs tariff imported from the schedule the team downloads', load: () => import('./tariff') },
  denied: sampleDeniedList,
  lanes: laneBook,
  market: { load: async () => (await import('./marketproviders')).marketProviders },
  costInputs: { load: () => import('./shouldcost').then((m) => m.manualCostInputs) },
  weather: noWeatherFeed,
  sharing: noSharing,
  feeds: noFeedServer,
  pyjobs: {
    id: 'pyjobs',
    label: 'Nightly Python jobs on simulated sandbox data (forecasts and process mining)',
    simulated: true,
    read: (events, ws) => (ws === 'sandbox' ? latestPyJobRun(events) : null),
  },
};
