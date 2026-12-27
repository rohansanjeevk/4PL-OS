import { ondcSearchPracticeSample, readOndcSearchPractice } from './ondcsearchpractice';
import { airPracticeSamples, readAirPractice } from './tracking/airpractice';
import { tivePracticeSample, readTivePractice } from './tivepractice';
import { otmPracticeSample, readOtmPractice } from './otmpractice';
import { project44PracticeSample, readProject44Practice } from './project44practice';
import { readNetSuiteOrders, netSuitePracticeSample } from './netsuitepractice';
// Data-source seams. Everything the OS knows arrives through one of these. Today most are simulated or
// manual; moving to production means replacing the provider behind a seam, not touching the apps on top.
// Rule for new code: apps and engines read from `sources`, never from the simulator directly.
import type { Workspace } from './work';
import type { ShipmentState } from './types';
import { buildPanel, resetPanel } from './panel';
import { LIVE_WORLD, type World } from './world';
import { sampleDutyTable, type DutyTable } from './landed';
import { tariffBook, tariffTable } from './tariff';
import { sampleDeniedList, type DeniedList } from './compliance';
import { laneBook, type LaneBook } from './lanes';
import { logMarket, type MarketProvider } from './market';
import { rateRequestMarket } from './raterequest';
import { manualCostInputs, type CostInputFeed } from './shouldcost';
import type { WeatherWarning } from './weather';
import type { SharingBatch } from './datasharing';
import { noFeedServer, type FeedServer } from './datafeeds';
import { readTallyXml, writeTallyXml } from './tally';
import { readSapOrders, readSapDeliveries, sapPracticeSamples } from './sappractice';
import { practiceEway, practiceEinvoice } from './gstpractice/payload';
import { readRfidPractice, rfidPracticeSamples } from './tracking/rfidpractice';
import { roadDocumentPracticeSamples, readPracticeVehicles, readPracticeLicences, checkPracticeRoadDocuments } from './roaddocpractice';
import { readPracticeRoadTracking, roadTrackingSamples } from './tracking/practice';
import { fourKitesPracticeSample, readFourKitesPractice } from './fourkitespractice';
import { sapTmPracticeSample, readSapTmPractice } from './saptmpractice';
import { ondcStatusPracticeSample, readOndcStatusPractice } from './ondcstatuspractice';
import { overhaulPracticeSample, readOverhaulPractice } from './overhaulpractice';
import { railPracticeSamples, readRailPractice } from './railpractice';
import { practiceEdi990Sample, practiceEdiSample, readPracticeEdi } from './edi/practice';
import { readDynamicsOrders, dynamicsPracticeSample } from './dynamicspractice';
import { readZohoOrders, zohoPracticeSample } from './zohopractice';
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
  table(ctx: { events: { type: string; recordedAt?: number }[]; live: boolean }): DutyTable | null;
}
const logTariff: TariffProvider = {
  id: 'log',
  label: 'The customs tariff imported from the schedule the team downloads',
  table({ events, live }) {
    const b = tariffBook(events, live);
    return b.current ? tariffTable(b.current, b) : null;
  },
};

const simulatedNetwork: NetworkFeed = {
  id: 'sim-network',
  label: 'Simulated network panel',
  simulated: true,
  load: (asOf) => buildPanel(asOf),
  reset: resetPanel,
};

export const sources: {
  network: NetworkFeed;
  /** Invented air status messages for offline sandbox review only. */
  practiceAir: { enabled: false; samples: typeof airPracticeSamples; read: typeof readAirPractice };
  /** Synthetic NetSuite REST orders, offline and sandbox only. */
  practiceRail: { enabled: false; samples: typeof railPracticeSamples; read: typeof readRailPractice };
  practiceNetSuite: { live: false; sample: typeof netSuitePracticeSample; orders: typeof readNetSuiteOrders };
  /** Illustrative sandbox GST drafts only; no provider is connected. */
  practiceGst: { enabled: false; eway: typeof practiceEway; einvoice: typeof practiceEinvoice };
  /** Offline sample messages only; no provider is connected or polls without a key. */
  practiceRfid: { enabled: false; samples: typeof rfidPracticeSamples; read: typeof readRfidPractice };
  practiceRoadDocuments: { enabled: false; samples: typeof roadDocumentPracticeSamples; vehicles: typeof readPracticeVehicles; licences: typeof readPracticeLicences; check: typeof checkPracticeRoadDocuments };
  practiceRoadTracking: { enabled: false; samples: typeof roadTrackingSamples; read: typeof readPracticeRoadTracking };
  /** Offline, sandbox-only synthetic EDI status messages (#552). */
  practiceOndcSearch: { sample: typeof ondcSearchPracticeSample; read: typeof readOndcSearchPractice };
  practiceTive: { sample: typeof tivePracticeSample; read: typeof readTivePractice };
  practiceOtm: { sample: typeof otmPracticeSample; read: typeof readOtmPractice };
  practiceProject44: { sample: typeof project44PracticeSample; read: typeof readProject44Practice };
  practiceEdi: { sample: typeof practiceEdiSample; sample990: typeof practiceEdi990Sample; read: typeof readPracticeEdi };
  /** Sandbox-only Tally XML practice interchange: no transport or credentials. */
  tally: { read: typeof readTallyXml; write: typeof writeTallyXml };
  /** Synthetic SAP OData examples, offline and sandbox only. */
  practiceOndcStatus: { sample: typeof ondcStatusPracticeSample; read: typeof readOndcStatusPractice };
  practiceOverhaul: { sample: typeof overhaulPracticeSample; read: typeof readOverhaulPractice };
  practiceSapTm: { sample: typeof sapTmPracticeSample; read: typeof readSapTmPractice };
  practiceSap: { live: false; sample: typeof sapPracticeSamples; orders: typeof readSapOrders; deliveries: typeof readSapDeliveries };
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
  practiceFourKites: { sample: typeof fourKitesPracticeSample; read: typeof readFourKitesPractice };
  practiceDynamics: { live: false; sample: typeof dynamicsPracticeSample; orders: typeof readDynamicsOrders };
  /** Synthetic Zoho Books sales orders, offline and sandbox only. */
  practiceZoho: { live: false; sample: typeof zohoPracticeSample; orders: typeof readZohoOrders };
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
  /** market rate figures and trend indices (#398): every source is read and kept apart by name. Today the log only
   *  (typed in, from a sheet); a licensed feed (#400), the team's own prices (#405) and others are added here */
  market: MarketProvider[];
  /** diesel prices and tolls behind the should-cost estimate (#407): typed in or from a sheet, no outside feed */
  costInputs: CostInputFeed;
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
  practiceAir: { enabled: false, samples: airPracticeSamples, read: readAirPractice },
  practiceRail: { enabled: false, samples: railPracticeSamples, read: readRailPractice },
  practiceNetSuite: { live: false, sample: netSuitePracticeSample, orders: readNetSuiteOrders },
  practiceGst: { enabled: false, eway: practiceEway, einvoice: practiceEinvoice },
  practiceRfid: { enabled: false, samples: rfidPracticeSamples, read: readRfidPractice },
  practiceRoadDocuments: { enabled: false, samples: roadDocumentPracticeSamples, vehicles: readPracticeVehicles, licences: readPracticeLicences, check: checkPracticeRoadDocuments },
  practiceRoadTracking: { enabled: false, samples: roadTrackingSamples, read: readPracticeRoadTracking },
  practiceOndcSearch: { sample: ondcSearchPracticeSample, read: readOndcSearchPractice },
  practiceTive: { sample: tivePracticeSample, read: readTivePractice },
  practiceOtm: { sample: otmPracticeSample, read: readOtmPractice },
  practiceProject44: { sample: project44PracticeSample, read: readProject44Practice },
  practiceEdi: { sample: practiceEdiSample, sample990: practiceEdi990Sample, read: readPracticeEdi },
  tally: { read: readTallyXml, write: writeTallyXml },
  practiceOndcStatus: { sample: ondcStatusPracticeSample, read: readOndcStatusPractice },
  practiceOverhaul: { sample: overhaulPracticeSample, read: readOverhaulPractice },
  practiceSapTm: { sample: sapTmPracticeSample, read: readSapTmPractice },
  practiceSap: { live: false, sample: sapPracticeSamples, orders: readSapOrders, deliveries: readSapDeliveries },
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
  practiceFourKites: { sample: fourKitesPracticeSample, read: readFourKitesPractice },
  practiceDynamics: { live: false, sample: dynamicsPracticeSample, orders: readDynamicsOrders },
  practiceZoho: { live: false, sample: zohoPracticeSample, orders: readZohoOrders },
  truth: LIVE_WORLD,
  duty: sampleDutyTable,
  tariff: logTariff,
  denied: sampleDeniedList,
  lanes: laneBook,
  market: [logMarket, rateRequestMarket],
  costInputs: manualCostInputs,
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

/** The duty table to use (#460): the imported tariff when this workspace has one, else `sources.duty` (sample rates,
 *  which landed cost does not use for live shipments). */
export function dutyTable(ctx: { events: { type: string; recordedAt?: number }[]; live: boolean }): DutyTable {
  return sources.tariff.table(ctx) ?? sources.duty;
}

export type SourceKind = 'simulated' | 'manual' | 'ai' | 'connected';
export interface SourceRow {
  area: string;
  feeds: string;
  today: string;
  kind: SourceKind;
  production: string;
  seam: string;
}
/** the map of inputs: what feeds each one today, and what replaces it in production */
export const SOURCE_MAP: SourceRow[] = [
  { area: 'Shipment milestones', feeds: 'Tower, Shipments, Exceptions, Analytics', today: 'Sandbox: simulator script. Live: shipments registered by hand, updated by file imports, manual entry, EDI files (IFTSTA, X12 214) dropped in the team\'s inbox and, once a carrier\'s key is set, its DCSA Track & Trace API (scheduled worker)', kind: 'simulated', production: 'Carrier APIs (DCSA Track & Trace, IATA ONE Record / FSU), visibility platforms, EDI 214/315, telematics', seam: 'kernel/intake.ts → toEvents(); every feed becomes MILESTONE events' },
  { area: 'Cargo condition', feeds: 'Exceptions (temperature, humidity, shock, opened in transit), claims evidence', today: 'Live: trackers posting to the sensors function, once a device is linked to a shipment. Sandbox: no sample readings yet (#197)', kind: 'connected', production: 'IoT trackers posting to the sensors Edge Function (generic JSON); vendor formats to be added per provider', seam: 'SENSOR_READINGS events, server/sensors' },
  { area: 'Truck positions', feeds: 'Network map, Globe, silent-leg rule', today: 'Simulated GPS pings', kind: 'simulated', production: 'Telematics providers, driver app, FASTag / ULIP in India', seam: 'telemetry/{shipmentId} documents' },
  { area: 'Documents and emails', feeds: 'Intake', today: 'Uploads read in the browser (PDF text or OCR) by rules, checked by Claude where available; Claude reads other documents; Gmail search (per viewer)', kind: 'connected', production: 'Shared mailbox ingestion, document capture pipeline, carrier portals', seam: 'kernel/docscan.ts → scanFile(), kernel/docread.ts → readDocument(); kernel/ai.ts → extractText() / extractImages(); staging inbox' },
  { area: 'Orders', feeds: 'Orders, load planning', today: 'Manual entry, CSV, simulated orders', kind: 'manual', production: 'Client ERP / OMS (SAP, Oracle), EDI 850/940, client portal', seam: 'ORDER_CREATED events' },
  { area: 'Carrier tender responses', feeds: 'Tendering, scorecards', today: 'Simulated carrier replies; emails classified by Claude', kind: 'simulated', production: 'Carrier portals / APIs, EDI 990, email', seam: 'TENDER_RESPONSE events' },
  { area: 'Rates and FX', feeds: 'Tendering, freight audit', today: 'Sample rate cards and diesel prices seeded with the sandbox practice data, read from contracts or imported from a spreadsheet; FX entered by finance', kind: 'manual', production: 'Contract management, rate APIs, treasury FX feed', seam: 'RATECARD_PUBLISHED and FX_RATE_SET events' },
  { area: 'Market rates', feeds: 'Freight spend, rate cards, container choice, freight audit, lane tenders', today: 'Figures and trend indices typed in or imported from a spreadsheet, each with its source and date; practice figures in the sandbox', kind: 'manual', production: 'A licensed rate feed (#400), the team\'s own prices (#405), rate requests to transporters (#406), the pooled index from teams that share prices (#507, MARKET_FIGURES_IMPORTED with provider pool, standalone only)', seam: 'kernel/sources.ts → sources.market (MarketProvider); MARKET_INDEX_ENTERED and MARKET_FIGURES_IMPORTED events' },
  { area: 'Carrier invoices', feeds: 'Freight audit, accruals', today: 'Simulated invoices, uploads read in the browser by rules (Intake → Read a document); live: EDI INVOIC, X12 210 and CSV invoices dropped in the team\'s inbox (scheduled worker)', kind: 'simulated', production: 'AP inbox, e-invoicing (IRN / Peppol), EDI 210', seam: 'INVOICE_RECEIVED events' },
  { area: 'Wider network traffic', feeds: 'Disruption radar, Globe, Twin', today: 'Simulated network panel (about 3,600 journeys)', kind: 'simulated', production: 'The full book of business across clients; AIS vessel positions; port and terminal feeds; community data', seam: 'kernel/sources.ts → sources.network (NetworkFeed)' },
  { area: 'World news', feeds: 'Not on screen yet (later: Disruption radar, daily briefing, carrier tone)', today: 'Live only: GDELT events and articles near the team\'s places and naming its carriers, read from GDELT\'s public BigQuery dataset by the scheduled worker once the owner sets GDELT_GCP_KEY (#440). Internal, never shown to clients', kind: 'connected', production: 'GDELT (free, in BigQuery within the free monthly allowance), later other news or risk feeds', seam: 'server/gdelt → NEWS_SIGNAL, NEWS_ATTENTION and NEWS_SCAN events; kernel/worldnews.ts' },
  { area: 'Ground truth for scoring', feeds: 'Radar and Twin answer keys', today: 'The simulator’s hidden world', kind: 'simulated', production: 'None exists. Scoring switches to outcomes only (what was later delivered late)', seam: 'kernel/sources.ts → sources.truth (null in production)' },
  { area: 'Customs duty rates', feeds: 'Landed cost on the shipment, trade compliance, stock moves across a border', today: 'The Indian customs tariff at eight digits, imported by an admin from the schedule the team downloads (Network → Master data → Customs tariff), with its date and source, and exemption notifications the team adds; a shipment claims an exemption before it applies. Without one: sample rates by HS chapter, sandbox only', kind: 'manual', production: 'The same import each budget, or a trade-compliance data provider or the broker\'s classification behind the same seam', seam: 'kernel/sources.ts → sources.tariff (TARIFF_IMPORTED, TARIFF_EXEMPTION_SET, DUTY_EXEMPTION_CLAIMED), sources.duty (DutyTable)' },
  { area: 'Denied-party list', feeds: 'Screening on the shipment, Audit → Compliance', today: 'Made-up names, sandbox only', kind: 'simulated', production: 'A consolidated sanctions and denied-party list from a screening provider or the official lists', seam: 'kernel/sources.ts → sources.denied (DeniedList)' },
  { area: 'Reference data', feeds: 'Everything', today: 'Built-in places and carriers, plus clients, carriers and places the team adds (Network, Master data); SLAs fixed in code', kind: 'manual', production: 'Master data service: UN/LOCODE, SCAC and IATA codes, client contracts', seam: 'kernel/ref.ts and kernel/sla.ts' },
  { area: 'Lanes', feeds: 'Orders, load planning, Quotes, client portal requests, Globe', today: 'Sandbox: the simulator\'s sample lanes plus any the team adds. Live: only the lanes the team defines (Network → Master data → Lanes)', kind: 'manual', production: 'The team\'s lane list, or a TMS or contract system export', seam: 'kernel/lanes.ts (sources.lanes): REF_LANE_SET events, applyLanes' },
  { area: 'Item package sizes', feeds: 'Load plans, 3D loading, carton labels, container choice, network design', today: 'The product master (Network → Master data → Items), typed in or imported from a sheet; a guess by type of goods where an item has no size, marked as an assumption. Sandbox: the simulator\'s sample sizes too', kind: 'manual', production: 'The client\'s item master or WMS export', seam: 'kernel/product.ts: PRODUCT_SET, PRODUCTS_IMPORTED, PRODUCT_CATEGORY_SET; packOf in loading.ts' },
  { area: 'Diesel prices and tolls', feeds: 'Fuel clauses in freight audit, the should-cost estimate on rate cards and tenders', today: 'Typed in or imported from a sheet by an admin: one diesel price a week (and, for the estimate, a place\'s own price), tolls per lane and truck with the day they were checked. No feed: the official pages (PPAC, NHAI) state no terms for automated reuse', kind: 'manual', production: 'An official diesel or toll feed, only if its terms allow automated use', seam: 'kernel/sources.ts → sources.costInputs (DIESEL_PRICE_SET and TOLLS_SET events)' },
  { area: 'Truck speeds and city no-entry hours', feeds: 'Trip planning arrival times', today: 'Truck speeds by class of road, rest stops and the night rest set by an admin (defaults stated as assumptions); city no-entry hours typed in by the team with their source and the day checked (Orders → Trips); sample windows in the sandbox only', kind: 'manual', production: 'Measured speeds from GPS and delivered legs; the cities\' notices kept current by the team', seam: 'kernel/roadtime.ts: ROAD_TIMING_SET and NO_ENTRY_SET events' },
  { area: 'Weather warnings', feeds: 'Disruption radar (warned ahead), lanes, Twin stress test', today: 'Typed in or imported from a sheet by the team (Radar → Weather warned ahead); practice warnings in the sandbox only. Standalone: also forecast-derived warnings from Open-Meteo, fetched by the scheduled worker every 3 hours (#425) on its free plan, which is for non-commercial use only', kind: 'manual', production: 'Open-Meteo on a paid plan, or another forecast or warning feed (IMD district warnings), before any commercial use; an admin can switch the free source off or record commercial use, which stops it', seam: 'kernel/sources.ts → sources.weather (WeatherFeed, off); WEATHER_WARNING_SET events' },
  { area: 'Shared data (outgoing)', feeds: 'Pooled benchmarks, marketplace, models, lessons (#546)', today: 'In the artifact nothing leaves the team: an admin records consent per use and sees the anonymised rows that would be shared (Sim & data → Data sharing). Signed in to the team database, a person sends the agreed rows from the live workspace to the pooled store, which reads consent from the team\u2019s log and shows pooled benchmarks only above 5 teams and 20 prices', kind: 'manual', production: 'The pooled data store (migration 20261222070000_pooled_store.sql), which receives only consented, anonymised rows from the live workspace', seam: 'kernel/sources.ts → sources.sharing (SharingSink, off); poolSink in kernel/pool.ts over Backend.pool; DATA_SHARING_SET events; handOff in kernel/datasharing.ts' },
  { area: 'AI', feeds: 'Extraction, drafting, Evolution, briefs', today: 'Claude through the artifact’s built-in connection (each viewer’s own usage)', kind: 'ai', production: 'Claude API from a backend, with keys, budgets and audit held server-side', seam: 'kernel/ai.ts → sampleJson() and friends' },
  { area: 'Python forecasts and process mining', feeds: 'Analytics → Forecasts', today: 'Sandbox only: the nightly Python jobs run on simulated data and their results arrive as PYJOB_FORECAST and PYJOB_RUN events marked simulated; until a run arrives the screen says so. Nothing in the live workspace', kind: 'simulated', production: 'The same jobs on the live log, through the ingest function, once the owner enables that run (code session)', seam: 'kernel/sources.ts → sources.pyjobs (PYJOB_FORECAST, PYJOB_RUN events; kernel/pyjobs.ts latestPyJobRun)' },
  { area: 'Storage', feeds: 'The event log', today: 'Artifact database (25,000-document cap) or this browser', kind: 'connected', production: 'An event store (Postgres or Kafka-backed) behind the same Backend interface', seam: 'kernel/store.ts → Backend' },
];
