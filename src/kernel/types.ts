// Canonical model for the 4PL OS kernel.
// Everything that happens is an Event. State is a projection of events.
import type { FamilyId } from './eventfamily';

export type Mode = 'ocean' | 'air' | 'road' | 'warehouse';
export type Classifier = 'PLN' | 'EST' | 'ACT';
export type Source = 'manual' | 'csv' | 'email' | 'document' | 'sim' | 'system' | 'edi' | 'driver' | 'sensor' | 'portal' | 'link';

// Internal milestone vocabulary (mapped to DCSA / IATA in ref.ts)
export type MilestoneCode =
  | 'BOOKED'
  | 'PICKED_UP'
  | 'RECEIVED'
  | 'LOADED'
  | 'DEPARTED'
  | 'ARRIVED'
  | 'DISCHARGED'
  | 'CUSTOMS_CLEARED'
  | 'AVAILABLE'
  | 'DELIVERED'
  | 'WH_IN'
  | 'WH_OUT';

export interface PlannedMilestone {
  code: MilestoneCode;
  plannedAt: number; // epoch ms
  locationId: string;
}

export interface LegPlan {
  seq: number;
  mode: Mode;
  partyId: string;
  from: string;
  to: string;
  milestones: PlannedMilestone[];
  details: Record<string, string | number | boolean | undefined>;
}

export interface ShipmentPlan {
  ref: string;
  clientId: string;
  origin: string;
  destination: string;
  incoterm: string;
  refs: Record<string, string>;
  legs: LegPlan[];
  weightKg: number;
  pieces: number;
  sim?: { seed: number; profile: string };
  lines?: import('./stock').PlanLine[]; // the order lines it carries, where known
}

// ----- Events -----
interface Base {
  id: string;
  aggregateId: string; // shipment id or exception id
  shipmentId: string;
  occurredAt: number;
  recordedAt: number;
  source: Source;
  actor: string; // user id, 'sim', 'system'
  ws?: 'live'; // written in the live workspace; absent = sandbox (see work.ts)
}

/** The events defined here rather than in a kernel module; the rest of the log is the per-module unions below. */
export type CoreEvent =
  | (Base & { type: 'SHIPMENT_CREATED'; plan: ShipmentPlan })
  | (Base & {
      type: 'MILESTONE';
      classifier: 'ACT' | 'EST';
      code: MilestoneCode;
      legSeq: number;
      at: number;
      locationId: string;
      pod?: boolean;
      note?: string;
    })
  | (Base & { type: 'POD_UPLOADED'; legSeq: number })
  /** what came from a driver's link (#135; pickup links #827): photo and signature, the receiver's (or at pickup the sender's) name, the phone's capture
   *  time and the server's receipt time, and the phone's location only if the driver allowed it; actor is the link */
  | (Base & {
      type: 'POD_CAPTURED';
      /** random, salts the commitments left when personal data is purged (#392) */
      nonce?: string;
      legSeq: number;
      captureId: string;
      signedBy: string;
      capturedAt: number;
      receivedAt: number;
      /** private "pod" bucket paths, with the SHA-256 of each file at the time it was recorded */
      photo: { path: string; sha256: string };
      signature: { path: string; sha256: string };
      geo?: { lat: number; lon: number; accuracyM: number };
      /** how the stage's milestone (the pickup or the delivery) was handled: recorded, already known, or sent to the intake queue */
      milestone: 'recorded' | 'known' | 'queued';
      /** which end of the leg the link was for (#827): 'pickup' from a pickup link; absent means the delivery */
      stage?: 'pickup' | 'delivery';
    })
  | (Base & {
      type: 'DISRUPTION';
      kind: DisruptionKind;
      legSeq: number;
      hours: number;
      note: string;
    })
  | (Base & { type: 'EXC_ACK'; exceptionId: string })
  | (Base & { type: 'EXC_ASSIGN'; exceptionId: string; assignee: string })
  | (Base & { type: 'EXC_COMMENT'; exceptionId: string; text: string })
  | (Base & {
      type: 'AI_DRAFT';
      exceptionId: string;
      kind: 'escalation';
      subject: string;
      to: string[];
      gmailDraftId?: string;
      promptVersion: string;
    })
  | (Base & {
      type: 'EXC_RESOLVE';
      exceptionId: string;
      reason: ResolutionCode;
      text?: string;
    })
  | (Base & { type: 'AGENT_CALL'; tool: string; args: Record<string, unknown>; ok: boolean; result: string });

// One line per event module, in alphabetical order of module: put a new one in its place, not at the end, so two
// pull requests that each add a module rarely touch the same lines (#862; tests/logic/registryordertest.ts).
export type KernelEvent =
  | CoreEvent
  | (Base & import('./academy').LessonEvent) // Academy progress (#542)
  | (Base & import('./acctexport').AcctEvent)
  | (Base & import('./agents/contract').AgentWorkEvent) // what agents propose and do, and an admin's modes and limits (#1181)
  | (Base & import('./agents/taughtlist').RoutineEvent) // routines a person taught an agent, from a fixed list (#1190)
  | (Base & import('./aipolicy').ClientAiEvent) // AI switched off for a client or every client (#487), admin only
  | (Base & import('./allocation').AllocationEvent)
  | (Base & import('./apps/contract').AppEvent) // small apps a person adds, their versions and which is in use (#1388)
  | (Base & import('./audit').AuditEvent)
  | (Base & import('./autonomy').AutonomyEvent)
  | (Base & import('./billing').BillingEvent)
  | (Base & import('./boards').BoardEvent)
  | (Base & import('./bookingagent').BookingAgentEvent) // carrier bookings proposed, approved, made and cancelled by the Carrier desk, and its limits (#1173)
  | (Base & import('./brandreturns').BrandReturnEvent) // returns for e-commerce brands: routing, check-in, held webhook (#518)
  | (Base & import('./budget').BudgetEvent)
  | (Base & import('./capa').CapaEvent)
  | (Base & import('./carbonfactors').EmissionFactorEvent)
  | (Base & import('./carbonreport').EmissionsTargetEvent)
  | (Base & import('./carrierreview').CarrierActionEvent)
  | (Base & import('./cartons').CartonEvent)
  | (Base & import('./category').CategoryEvent) // spend categories: a person's supply-risk judgement, with a reason (#725)
  | (Base & import('./cbam').CbamEvent) // CBAM goods lines and producer emissions answers (#513)
  | (Base & import('./chain').ChainEvent)
  | (Base & import('./claims').ClaimEvent)
  | (Base & import('./clientlife').ClientLifeEvent) // client lifecycle and governance: stages, reviews, changes, commitments (#720)
  | (Base & import('./clientreport').ClientReportEvent) // SLA scorecard, value report and review pack shared with the client portal (#489)
  | (Base & import('./connectors').ConnectorEvent) // ERP/TMS/WMS connections and their sync log (#550)
  | (Base & import('./contractlife').ContractLifeEvent) // contract lifecycle: recorded contracts and obligations (#722)
  | (Base & import('./contractseam').ClientContractEvent)
  | (Base & import('./costserve').CostServeEvent) // TDABC activity times and rates, admin-set (#721)
  | (Base & import('./customsasked').CustomsReadyEvent) // a person asked for a paper customs will want (#1186)
  | (Base & import('./customsfiling').CustomsFilingEvent) // customs declarations through a broker: prepared, approved, sent, statuses (#560)
  | (Base & import('./cutoffwatch').CutOffEvent) // document, VGM and gate cut-offs a person recorded for a leg (#2354)
  | (Base & import('./damage').DamageEvent)
  | (Base & import('./datafeeds').DataFeedEvent) // sources of data as a person confirmed them, and each file that came in (#1204)
  | (Base & import('./datasharing').SharingEvent) // the data-sharing agreement (#545), admin only
  | (Base & import('./decarbon').DecarbonEvent) // decarbonisation programme: science-based target and chosen levers (#726)
  | (Base & import('./demand').DemandEvent) // demand planning: sales history, statistical runs, overrides, final plans (#712)
  | (Base & import('./deniedlist').ComplianceEvent) // trade-compliance clearance, on the light seam (#2123)
  | (Base & import('./dnd').DndEvent)
  | (Base & import('./docks').DockEvent)
  | (Base & import('./docmake').DocMakeEvent)
  | (Base & import('./docseam').DocEvent)
  | (Base & import('./dutyfin').DutyFinEvent) // duty financing, simulated lender, sandbox only (#1283)
  | (Base & import('./earlypay').EarlyPayEvent) // early payment for carriers, simulated lender, sandbox only (#515)
  | (Base & import('./edi/practice').PracticeEdiEvent) // practice-only EDI rejection log
  | (Base & import('./electric').ElectricEvent)
  | (Base & import('./etrade').ETradeEvent) // our record of bills of lading: issued, transferred, surrendered, back to paper (#1035)
  | (Base & import('./eucarbon').EuCarbonEvent) // EU allowance prices for the carbon surcharge estimate (#1034)
  | (Base & import('./evolve').EvolveEvent)
  | (Base & import('./eway').EwayEvent) // an e-way bill's number and validity as a person recorded them (#1220)
  | (Base & import('./feedhealth').FeedHealthEvent) // a feed's problem set aside, or the feed ended (#1205)
  | (Base & import('./financeaudit').FinanceAuditEvent) // what passed with a carrier about an invoice (#1183)
  | (Base & import('./findings').FindingEvent) // container releases and GST supplier statements for the recovery detectors (#567)
  | (Base & import('./forecastseam').ForecastEvent)
  | (Base & import('./gst').GstEvent)
  | (Base & import('./ibpcycle').IbpCycleEvent)
  | (Base & import('./inbound').InboundEvent) // purchase orders with suppliers and what suppliers say about each line (#497)
  | (Base & import('./instructions').InstructionEvent)
  | (Base & import('./insurance').InsuranceEvent)
  | (Base & import('./inventoryseam').InventoryEvent)
  | (Base & import('./knowhow').KnowHowEvent) // playbooks learned from how cases were handled, and the opt-out (#547)
  | (Base & import('./labour').LabourEvent)
  | (Base & import('./lanecost').LaneCostEvent)
  | (Base & import('./lateness').LatenessEvent)
  | (Base & import('./learndisruption').DisruptionDelayEvent) // a learned disruption delay adopted by an admin (#464)
  | (Base & import('./learnedseam').LearnedEtaEvent)
  | (Base & import('./longplan').LongPlanEvent)
  | (Base & import('./marketplace').MarketplaceEvent)
  | (Base & import('./marketpractice').PracticeMarketEvent)
  | (Base & import('./markettrust').PracticeTrustEvent)
  | (Base & import('./marketwall').MarketWallEvent)
  | (Base & import('./masterdata').MasterDataEvent) // master data governance: owners, proposed and decided changes (#727)
  | (Base & import('./mlwatch').MlWatchEvent) // ML bench questions a person keeps running (#937)
  | (Base & import('./mtargets').MTargetEvent)
  | (Base & import('./negotiation').NegotiationEvent) // the Carrier desk's counter-offers and their limits (#1185)
  | (Base & import('./notes').NoteEvent)
  | (Base & import('./noticeseam').NoticeEvent)
  | (Base & import('./onboarding').OnboardingEvent)
  | (Base & import('./openmeteo').FeedEvent)
  | (Base & import('./ops').OpsEvent)
  | (Base & import('./orders').OrderEvent)
  | (Base & import('./outreach').OutreachEvent) // carrier chases drafted, approved and sent, and which may go alone (#561)
  | (Base & import('./overrides').OverrideEvent)
  | (Base & import('./packaging').PackagingEvent) // returnable packaging sent out and returned, by holder (#2347)
  | (Base & import('./parcel').ParcelEvent) // parcel services, bookings, tracking numbers entered, deliveries and invoices (#698)
  | (Base & import('./paths').PathEvent) // paths: a person's chosen paths and an admin's defaults (#729)
  | (Base & import('./payables').PayEvent)
  | (Base & import('./payout').PayoutEvent) // an approved payment run posted to accounting and its payout instruction (#562)
  | (Base & import('./plans').PlanEvent) // the team's plan: Free, Starter or Growth (#495), admin only
  | (Base & import('./planwhyevents').PlanWhyEvent)
  | (Base & import('./playbooks').PlaybookEvent)
  | (Base & import('./portalask').PortalQuestionEvent)
  | (Base & import('./portalquote').PortalQuoteEvent)
  | (Base & import('./predkeep').PredKeepEvent) // predictions and invoice judgements kept as said (#1447)
  | (Base & import('./privacy').PrivacyEvent)
  | (Base & import('./processes').ProcessCertEvent) // a dated certificate for a process's Academy track (#728)
  | (Base & import('./product').ProductEvent) // the product master and the guesses by type of goods (#462)
  | (Base & import('./pyjobs').PyJobEvent) // Python jobs' forecasts and process report, sandbox only (#448)
  | (Base & import('./quote').QuoteEvent)
  | (Base & import('./railpractice').RailPracticeEvent) // synthetic rake movements (#1288)
  | (Base & import('./raterequest').RateRequestEvent) // weekly rate requests to transporters by link (#406)
  | (Base & import('./readersetting').DocReaderEvent) // the team’s document reader choice, Private or With Claude (#1368), admin only
  | (Base & import('./recovery').RecoveryEvent) // recovery ledger and gainshare terms (#566)
  | (Base & import('./replanseam').ReplanEvent) // re-planning proposals and their thresholds (#696)
  | (Base & import('./returns').ReturnEvent)
  | (Base & import('./review').ReviewEvent)
  | (Base & import('./rfqseam').RfqEvent)
  | (Base & import('./risk').RiskEvent) // risk register and continuity playbooks (#723)
  | (Base & import('./roadtime').RoadTimeEvent) // road speeds, rests and city no-entry hours (#459)
  | (Base & import('./scenario').ScenarioEvent)
  | (Base & import('./sensors').SensorEvent)
  | (Base & import('./sharedlimit').SharedLimitEvent) // the one daily limit every agent acting alone shares (#1459), admin only
  | (Base & import('./sharedloadseam').SharedLoadEvent)
  | (Base & import('./sheets').ScorecardEvent)
  | (Base & import('./shipsheet').ShipSheetEvent) // an imported shipment taken out again (#1204)
  | (Base & import('./sla').SlaEvent)
  | (Base & import('./slabudget').TargetEvent)
  | (Base & import('./slotting').SlotEvent)
  | (Base & import('./soe').SoeEvent) // S&OE weekly bridge: weekly plan, recorded actuals, actions, decisions, reviews (#719)
  | (Base & import('./spend').SpendEvent)
  | (Base & import('./spot').SpotEvent) // spot capacity pool: offers, bids, awards and limits (#189)
  | (Base & import('./sqltables').QueryEvent)
  | (Base & import('./stock').StockEvent)
  | (Base & import('./stockpolicy').StockPolicyEvent) // inventory optimisation: recorded inputs, service levels, policy proposals and decisions (#714)
  | (Base & import('./supplyplan').SupplyPlanEvent) // supply planning: sources, supplier commitments, gap options chosen (#713)
  | (Base & import('./supplyseam').SupplierEvent)
  | (Base & import('./surcharges').SurchargeEvent)
  | (Base & import('./tariff').TariffEvent) // the customs tariff, exemptions and the shipments that claim them (#460)
  | (Base & import('./taxmarkets').TaxMarketEvent) // billing entities and tax rates beyond India (#559), admin only
  | (Base & import('./tds').TdsEvent)
  | (Base & import('./team').TeamEvent) // the team's people, written by database triggers (#377)
  | (Base & import('./tourroles').TourRoleEvent) // the role chosen under "Start here", which orders tours and tracks (#544)
  | (Base & import('./transfercost').TransferCostEvent)
  | (Base & import('./triage').TriageEvent)
  | (Base & import('./views').ViewEvent)
  | (Base & import('./weatherseam').WeatherEvent)
  | (Base & import('./webhooks').WebhookEvent) // a client webhook paused by the worker after repeated failures (#383)
  | (Base & import('./whtwin').WhEvent)
  | (Base & import('./wms').WmsEvent) // light warehouse for 3PL operators: sites, customers, notices, receipts, putaway, pick lists, picks, dispatch (#516)
  | (Base & import('./work').WorkEvent)
  | (Base & import('./world').WorldEvent)
  | (Base & import('./worldnews').NewsEvent)
  | (Base & import('./yard').YardEvent);

/** Security-pack family of each CoreEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const CORE_EVENT_FAMILY: Record<CoreEvent['type'], FamilyId> = {
  AGENT_CALL: 'exceptions',
  SHIPMENT_CREATED: 'shipments',
  MILESTONE: 'shipments',
  POD_UPLOADED: 'pod',
  POD_CAPTURED: 'pod',
  DISRUPTION: 'shipments',
  EXC_ACK: 'exceptions',
  EXC_ASSIGN: 'exceptions',
  EXC_COMMENT: 'exceptions',
  AI_DRAFT: 'exceptions',
  EXC_RESOLVE: 'exceptions',
};

export type DisruptionKind =
  | 'PORT_CONGESTION'
  | 'MISSED_CONNECTION'
  | 'CUSTOMS_HOLD'
  | 'BREAKDOWN'
  | 'WEATHER'
  | 'DATA_GAP';

export type ResolutionCode =
  | 'CARRIER_CONFIRMED_NEW_ETA'
  | 'DATA_CORRECTED'
  | 'CLIENT_INFORMED'
  | 'REROUTED'
  | 'DOCS_SUBMITTED'
  | 'NO_ACTION_NEEDED';

// A stored document is either one event or a batch of events (imports, sim seed)
export type StoredDoc =
  | { kind: 'event'; event: KernelEvent }
  | { kind: 'batch'; source: Source; label: string; events: KernelEvent[] };

// ----- Projections -----
export interface MilestoneState extends PlannedMilestone {
  est?: number; // latest estimate
  act?: number; // actual
  actRecordedAt?: number;
  pod?: boolean;
}

export interface LegState extends Omit<LegPlan, 'milestones'> {
  milestones: MilestoneState[];
  status: 'planned' | 'active' | 'done';
  /** when the e-way bill in `details` was recorded, if it was after the shipment was created (#1220) */
  ewaySetAt?: number;
}

export type ShipmentStatus =
  | 'Planned'
  | 'In transit'
  | 'At origin'
  | 'At port'
  | 'In customs'
  | 'In warehouse'
  | 'Out for delivery'
  | 'Delivered';

export interface ShipmentState {
  id: string;
  plan: ShipmentPlan;
  createdAt: number;
  legs: LegState[];
  status: ShipmentStatus;
  currentLeg: number; // seq
  plannedEta: number;
  predictedEta: number;
  actualDelivery?: number;
  driftH: number; // predicted - planned, hours
  lastEventAt: number;
  modes: Mode[];
  events: KernelEvent[];
  builtinEta?: number; // the shipped predictor's ETA when an evolved module overrides it
  etaBy?: string; // module id that produced predictedEta
  disruptions: Extract<KernelEvent, { type: 'DISRUPTION' }>[];
  mitigations?: import('./mitigate').Mitigation[]; // levers pulled on this shipment
  podUploaded: boolean;
  position?: { lat: number; lon: number; at: number };
}

export interface Telemetry {
  shipmentId: string;
  legSeq: number;
  at: number;
  lat: number;
  lon: number;
}

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export interface ExceptionState {
  id: string;
  shipmentId: string;
  rule: string;
  title: string;
  detail: string;
  severity: Severity;
  legSeq: number;
  /** the radar incident that raised this exception (inc:carrier:…, inc:port:…, inc:road:…), when one did;
   *  derived with the exception, never stored — it only groups the list (#510) */
  incidentId?: string;
  openedAt: number;
  clockSource?: { ack: 'contract' | 'tier'; resolve: 'contract' | 'tier' };
  ackDueAt: number;
  resolveDueAt: number;
  state: 'open' | 'acknowledged' | 'resolved' | 'cleared';
  ackedAt?: number;
  ackedBy?: string;
  assignee?: string;
  resolvedAt?: number;
  resolvedBy?: string;
  reason?: ResolutionCode;
  comments: { at: number; by: string; text: string }[];
}
