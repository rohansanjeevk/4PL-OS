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
import { readSapDeliveries, readSapOrders, readSapPurchaseOrders, sapPracticeSamples } from './sappractice';
import { practiceEway, practiceEwayCancel, practiceEwayExtend, practiceEwayUpdateVehicle, practiceEinvoice, practiceEinvoiceCancel } from './gstpractice/payload';
import { readRfidPractice, rfidPracticeSamples } from './tracking/rfidpractice';
import { roadDocumentPracticeSamples, readPracticeVehicles, readPracticeLicences, checkPracticeRoadDocuments } from './roaddocpractice';
import { readPracticeRoadTracking, roadTrackingSamples } from './tracking/practice';
import { fourKitesPracticeSample, readFourKitesPractice } from './fourkitespractice';
import { sapTmPracticeSample, readSapTmPractice } from './saptmpractice';
import { ondcStatusPracticeSample, readOndcStatusPractice } from './ondcstatuspractice';
import { readUlipPractice, ulipPracticeSample } from './ulippractice';
import { overhaulPracticeSample, readOverhaulPractice } from './overhaulpractice';
import { railPracticeSamples, readRailPractice } from './railpractice';
import { practiceEdi990Sample, practiceEdiSample, readPracticeEdi } from './edi/practice';
import { readDynamicsOrders, dynamicsPracticeSample } from './dynamicspractice';
import { readZohoOrders, readZohoPurchaseOrders, zohoPracticeSample } from './zohopractice';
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
  practiceGst: { enabled: false; eway: typeof practiceEway; ewayCancel: typeof practiceEwayCancel; ewayExtend: typeof practiceEwayExtend; ewayUpdateVehicle: typeof practiceEwayUpdateVehicle; einvoice: typeof practiceEinvoice; einvoiceCancel: typeof practiceEinvoiceCancel };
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
  /** Invented ULIP-style consignment status, offline and sandbox only; not a ULIP specification. */
  practiceUlip: { sample: typeof ulipPracticeSample; read: typeof readUlipPractice };
  practiceOverhaul: { sample: typeof overhaulPracticeSample; read: typeof readOverhaulPractice };
  practiceSapTm: { sample: typeof sapTmPracticeSample; read: typeof readSapTmPractice };
  practiceSap: { live: false; sample: typeof sapPracticeSamples; orders: typeof readSapOrders; deliveries: typeof readSapDeliveries; purchases: typeof readSapPurchaseOrders };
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
  practiceZoho: { live: false; sample: typeof zohoPracticeSample; orders: typeof readZohoOrders; purchases: typeof readZohoPurchaseOrders };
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
  practiceGst: { enabled: false, eway: practiceEway, ewayCancel: practiceEwayCancel, ewayExtend: practiceEwayExtend, ewayUpdateVehicle: practiceEwayUpdateVehicle, einvoice: practiceEinvoice, einvoiceCancel: practiceEinvoiceCancel },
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
  practiceUlip: { sample: ulipPracticeSample, read: readUlipPractice },
  practiceOverhaul: { sample: overhaulPracticeSample, read: readOverhaulPractice },
  practiceSapTm: { sample: sapTmPracticeSample, read: readSapTmPractice },
  practiceSap: { live: false, sample: sapPracticeSamples, orders: readSapOrders, deliveries: readSapDeliveries, purchases: readSapPurchaseOrders },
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
  practiceZoho: { live: false, sample: zohoPracticeSample, orders: readZohoOrders, purchases: readZohoPurchaseOrders },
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
