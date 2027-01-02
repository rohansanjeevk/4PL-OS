import * as clock from './clock';
import * as tm from './timemachine';
import { currentBranch, wrapBackend, type BranchInfo } from './branches';
import { COPY_FULL } from './keptwhere';
import { scheduleErrors } from './freetime';
import { PRACTICE_KIND_KEY, effectiveKind, type TeamKind } from './teamkind';
import type { PlanAction } from './plans';
import { practiceScope, practiceShipperPlanning } from './practiceshipper';
import { validClaimAmount } from './claimamount';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { DisruptionKind, ExceptionState, KernelEvent, ResolutionCode, ShipmentState, StoredDoc, Telemetry } from './types';
import { connect, loadErrorNote, WriteQueue, type Backend, type RawDoc } from './store';
import { flatten, project } from './projector';
import { makeProjector } from './snapshot';
import { eventVersions, identityKey, stableMap, typesKey } from './projectionmemo';
import { deriveExceptions } from './rules';
import { projectAsked } from './customsasked';
import { creationEvent, dueEvents, makePlan, newBatchSeed, silentWindow } from './sim';
import { evtId, hash, H, D } from './ids';
import { CLIENT_SENSOR_LIMITS, SAMPLE_LIMITS, cleanLimits, readingsId, sampleReadings, type SensorLimits } from './sensors';
import { CLIENT, CLIENTS, LOC, PARTIES, PARTY } from './ref';
import { aiBlock, projectAiSettings } from './aipolicy';
import { AiError, checkerLook, setAiBlock, suggestDamage as claudeDamage } from './ai';
import { fitDoc } from './docfit';
import type { EwayInput } from './eway';
import type { Candidate, StagingItem } from './intake';
import type { MilestoneCode } from './types';
import { buildEquipment, oneClient, nextToTender, projectOrders, scorecards, simResponse, tenderEvent, type Equipment, type LoadState, type Order, type OrderState, type Ranked, type Scorecard, type TenderState } from './orders';
import { bookLegs } from './sim';
import { legOffers } from './agreed';
import { setFx, type Ccy } from './orders';
import { BOX_TYPES, oceanLeg } from './boxchoice';
import type { PracticeResult } from './findings';
import { recoveryTermsErrors } from './recoveryterms';
import { docHits, projectDocs, type Doc, type Mismatch, type ReplacedDoc } from './docseam';
import { hsReviewProblem, type HsReviewReason } from './docEvidence';
import { cartonHits, projectCounts } from './cartons';
import { DAMAGE_PROMPT_VERSION, damageError, damageHits, projectDamage, ruleSuggestion, suggestionText, type DamageSuggestion } from './damage';
import { projectNotices, type NoticeRecord } from './noticeseam';
import { applySla, type SlaChange, shipSla } from './sla';
import { gatesFrom, passThroughLines, termsErrors, type DieselEntry, type DieselPrice, type Gate } from './surcharges';
import type { DisputeRecord } from './dispute';
import { projectDocks } from './docks';
import { projectWeather, warningErrors, type WarningEntry, type WeatherWarning } from './weatherseam';
import { projectContracts, withContractPenalties, withContractTargets, type ContractState } from './contractseam';
import { blockedCarriers, blockText, projectOnboarding, type Block, type Onboarding } from './onboarding';
import { activeDisruptions, projectSupply, supplierHits, supplyRisk, type SupplyMap, type SupplyRisk } from './supplyseam';
import { projectInventory } from './inventoryseam';
import { ordersByShipment } from './stock';
import { allows, lower, refused, roleForEvent, RoleError, type Role } from './roles';
import { projectReviews, reviewEventId, reviewPlan, toRecord, type RecordedReview } from './review';
import { cleanFilter, projectViews, type SavedView, type ViewPage } from './views';
import { projectPlaybooks } from './playbooks';
import { projectForecasts, type KeptForecast } from './forecastseam';
import type { MonthEnd } from './monthend';
import { projectTargets } from './slabudget';
import { projectBoards, type Board, type PinSource } from './boards';
import { cleanValues, costModelFrom, projectLateness, type LatenessSettings, type LatenessValues } from './lateness';
import { awardErrors, cardsFor, projectRfqs, type Award, type RfqEvent, type RfqState } from './rfqseam';
import type { CostModel } from './twin';
import { projectClaims, recoveredByShipment, type Claim, type ClaimState } from './claims';
import { projectEvolve, SEED, type EvolveState } from './evolve';
import { features, HistCache, NetIndex } from './features';
import { runModule } from './sandbox';
import { predict as predictLearned, projectLearned } from './learnedseam';
import type { RuleHit } from './rules';
import { sources } from './sources';
import { applyFactors } from './carbonfactors';
import { applyReference, type Client, type CustomRef, type Location, type Party } from './ref';
import { applyLanes, laneById, laneErrors, lanesFor, laneServes, type Lane } from './lanes';
import { planGroups, projectReplan, REPLAN_EVENT_TYPES, replanKey, toCheck } from './replanseam';
import { projectRoadTime } from './roadtime';
import { creditErrors, draftInvoice, projectBilling, revenueFor, sharedRevenue, type BillRow, type ClientInvoiceState, type ClientRate, type DraftInvoiceOptions, type InvoiceLineOut } from './billing';
import { cleanGstSettings, collected, creditSplit, projectGst, type GstSettings } from './gst';
import { clientShare, projectSharedLoads, sharedBooking, stepErrors } from './sharedloadseam';
import { collectedTax, creditTax, entityForClient, projectTaxMarkets, type MarketContext } from './taxmarkets';
import { conv } from './audit';
import { MERGE_EVENT_TYPES, MergedMap, cardKey, mergedIds } from './mergedids';
import { inWorkspace, manualLegs, projectReference, projectWork, stampWorkspace, workspacePath, type Handover, type NewShipment, type Workspace } from './work';
import { aloneNow, bookOf, claudeLook, decideEvents, doneEvents, dutiesIn, guardAgents, guardStopped, isAgentDoc, limitsEvent, loadDuties, modeEvent, personsEvents, recordRun, resumeEvent, stopEvent, trialsNow, type GateCtx } from './agents/gate';
import { settledStaging } from './agents/intakesettled';
import { isStopped, projectAgents, type AgentBook } from './agents/book';
import type { TeachCtx } from './agents/taught';
import { isTaughtDoc } from './agents/taughtseam';
import type { Routine } from './agents/taughtlist';
import { AGENT_EVENT_TYPES, makeFacts, type TaughtId, type AgentFacts, type AgentLimits, type AgentMode, type Decision, type DutyId, type StopScope } from './agents/contract';
import { DUTY_IDS } from './agents/registry';
import { bookingArrival, bookingEvents, bookingTrial, trialKey, cancelBookingEvents, dueLoads, guardAutopilot, autopilotWaits, guardBooking, isBookingEvent, nextBooking, projectBookings, proposalWaits, proposeBooking, refuseBooking, type BookingCtx } from './bookingagent';
import { isNegotiationEvent } from './negotiationseam';
import type { Subject } from './negotiation';
import { fitSteps } from './twin';
import type { Rehearsal, Trial } from './agents/rehearse';
import { guardShared, sharedLeft, stampShared } from './sharedlimit';
import { decisionEvents, guardRoom, projectLimits, projectPlans, spentAlone, type Plan, type PlanState } from './ops';
import { earnedKinds, projectBars, standings } from './autonomy';
import { acceptance, decidedMoves } from './overrides';
type Panel = Awaited<ReturnType<(typeof sources)['network']['load']>>;
import { computeRadar, ObsIndex, radarHits as radarHitsOf, radarRaisedAt, type RadarState } from './radar';
import { fxRate } from './orders';
import { LIVE_WORLD, type Overlay, type Shock } from './world';
import { boxes, dndHits, projectReturns, type Box } from './dnd';
import { unitsFor } from './audit';
import { mentionable, mentionsFor, noteAggregate, noteErrors, NOTE_SHIPMENT, peopleFromLog, projectNotes, type Note, type NoteTarget, type Person } from './notes';
import { accruals, archivedBilled, makeContractFor, matchInvoices, projectAudit, type AccrualRow, type CardState, type Invoice, type InvoiceState, type LegContract, type RateCard } from './audit';
import { projectionWorkersAvailable, runProjectionTask } from './projectionworkers';
import type { Lesson } from './academy';
import { nextAttempt, projectLessons, type LessonProgress } from './lessonprogress';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface KernelApi {
  status: 'connecting' | 'ready' | 'error';
  loadNote: string | null;
  mode: 'shared' | 'local' | null;
  /** Present when the backend signs people in (the Supabase provider). */
  signOut?: () => Promise<void>;
  /** Present with the Supabase provider: delivery links for drivers and their files (#152, store.ts). */
  pod?: Backend['pod'];
  /** alert settings (#160): the team's Slack or Teams channel and my own alerts; Supabase only */
  alerts?: Backend['alerts'];
  /** feed keys for a scheduled refresh of the analytics feed (#191); Supabase only, admins only */
  feedKeys?: Backend['feedKeys'];
  /** the team's people (#377): Supabase only, admins only */
  team?: Backend['team'];
  webhooks?: Backend['webhooks'];
  /** carrier tender links (#381): Supabase only */
  tenderLinks?: Backend['tenderLinks'];
  /** cargo sensor keys and device links (#239): Supabase only */
  sensors?: Backend['sensors'];
  /** rate request links to transporters (#406): Supabase only */
  rateLinks?: Backend['rateLinks'];
  /** the pooled data store (#546); Supabase only */
  pool?: Backend['pool'];
  /** supplier update links for inbound purchase orders (#497): Supabase only */
  supplierLinks?: Backend['supplierLinks'];
  /** supplier commitment links (#760), Supabase only */
  supplyCommitLinks?: Backend['supplyCommitLinks'];
  /** the marketplace gate (#504), Supabase only */
  marketGate?: Backend['marketGate'];
  /** the marketplace (#503), Supabase only */
  marketplace?: Backend['marketplace'];
  trackingLinks?: Backend['trackingLinks'];
  canWrite: boolean;
  now: number;
  events: KernelEvent[];
  shipments: Map<string, ShipmentState>;
  list: ShipmentState[];
  exceptions: ExceptionState[];
  docIndex: Map<string, Set<string>>;
  pendingWrites: number;
  fatal: string | null;
  me: string;
  nameOf: (id?: string) => string;
  autoSim: boolean;
  setAutoSim: (v: boolean) => void;
  // commands
  ack: (excId: string, shipmentId: string) => Promise<void>;
  assign: (excId: string, shipmentId: string, who: string) => Promise<void>;
  comment: (excId: string, shipmentId: string, text: string) => Promise<void>;
  resolve: (excId: string, shipmentId: string, reason: ResolutionCode, text?: string) => Promise<void>;
  simGenerate: (n: number, onProgress?: (done: number) => void, historyDays?: number) => Promise<void>;
  /** sandbox only: many shipments with history, twenty to a stored document, for the scale test (#100) */
  simScale: (n: number, historyDays: number, onProgress?: (done: number) => void) => Promise<void>;
  /** how long the main projection took, and how much the snapshot saved (#100) */
  perf: { projectMs: number; shipments: number; events: number; reused: number };
  archived: Map<string, ShipmentState>;
  /** The branch this tab is working in (#1380), or null for the workspace itself. */
  branch: BranchInfo | null;
  /** The whole log of this workspace as known now, whatever the past view shows (#1379): its event log and the
   *  archive's events, both in `recordedAt` order. For stepping between moments and for "then and now". */
  logNow: () => { events: KernelEvent[]; archive: KernelEvent[] };
  simTick: () => Promise<number>;
  simInject: (shipmentId: string, kind: DisruptionKind, hours: number) => Promise<void>;
  compact: () => Promise<number>;
  lastTick: number | null;
  staging: StagingItem[];
  stage: (item: Omit<StagingItem, 'id' | 'createdAt' | 'createdBy' | 'status'>) => Promise<string>;
  saveStaging: (item: StagingItem) => Promise<void>;
  postStaging: (item: StagingItem, cands: Candidate[]) => Promise<number>;
  rejectStaging: (item: StagingItem) => Promise<void>;
  recordMilestone: (shipmentId: string, legSeq: number, code: MilestoneCode, at: number, locationId: string, pod?: boolean) => Promise<void>;
  logAiDraft: (excId: string, shipmentId: string, subject: string, to: string[], gmailDraftId?: string) => Promise<void>;
  orders: Map<string, OrderState>;
  loads: Map<string, LoadState>;
  tenders: TenderState[];
  cards: Map<string, Scorecard>;
  createOrders: (orders: Order[], source: 'manual' | 'csv' | 'sim') => Promise<void>;
  cancelOrder: (id: string) => Promise<void>;
  /** `startAt`: a later start than the orders' ready time, chosen by a plan (#1386) */
  planLoad: (orderIds: string[], laneId: string, opts: { simulated: boolean; autopilot: boolean; startAt?: number }) => Promise<string>;
  cancelLoad: (load: LoadState) => Promise<void>;
  /** Set the container option of a load still being planned, before any tender (#180). */
  setLoadEquipment: (loadId: string, equipment: Equipment) => Promise<void>;
  sendTender: (load: LoadState, legSeq: number, r: Ranked) => Promise<void>;
  respondTender: (t: TenderState, response: 'accepted' | 'rejected', reason: string | undefined, via: 'manual' | 'email') => Promise<void>;
  withdrawTender: (t: TenderState) => Promise<void>;
  bookLoad: (load: LoadState) => Promise<string>;
  /** sandbox only (#1469): book a covered shared load; one shipment per client on the same carrier booking */
  bookSharedLoad: (poolId: string) => Promise<string>;
  /** the Carrier desk's bookings (#1173), sandbox only: propose a carrier for each planned load without one, and book alone what the
   *  admin's limits allow. Each write is checked again in `put` (`guardBooking`). */
  runBookingAgent: () => Promise<{ proposed: number; alone: number; waiting: number }>;
  /** a person approves a proposal (with another carrier from the shortlist, by leg, if they like) or refuses it */
  decideBooking: (proposalId: string, decision: 'approved' | 'refused', o?: { picks?: Record<number, string>; reason?: string }) => Promise<void>;
  /** a person cancels a booking the agent made, while its load is not yet a shipment */
  cancelBooking: (proposalId: string, reason: string) => Promise<void>;
  /** the Carrier desk's counter-offers (#1185, sandbox): start one on a bid, take in the carrier's reply (simulated, or typed
   *  by a person playing the carrier), or end it. Each write is checked again in `put` (`guardNegotiation`) */
  startNegotiation: (subject: Subject) => Promise<void>;
  answerNegotiation: (id: string, reply: { via: 'sim' } | { via: 'typed'; text: string }) => Promise<void>;
  endNegotiation: (id: string, reason: string) => Promise<void>;
  isAdmin: boolean;
  /** the role in force: the signed-in role, or a lower one an admin is previewing (kernel/roles.ts) */
  role: Role;
  /** the signed-in role, before any preview */
  actualRole: Role;
  /** an admin can see the app as a contributor or viewer; null returns to their own role */
  setPreviewRole: (r: Role | null) => void;
  /** whether the role in force may write this event type */
  can: (eventType: string) => boolean;
  rateCards: Map<string, CardState>;
  fxEntries: { ccy: Ccy; rate: number; date: number; by: string; at: number }[];
  /** weekly diesel prices behind the fuel clauses on rate cards (#387), by week start */
  diesel: Map<number, DieselEntry>;
  /** admin: record weekly diesel prices, typed in or from a sheet (#387) */
  setDieselPrices: (prices: DieselPrice[], source: string) => Promise<void>;
  /** weather warnings on record (#418), typed in, from a sheet or (later) from a feed; withdrawn ones are gone */
  weatherWarnings: WarningEntry[];
  /** record weather warnings; `via` says how they came in ('typed in', a sheet's name). A warning with errors is refused */
  setWeatherWarnings: (warnings: WeatherWarning[], via: string) => Promise<void>;
  withdrawWeatherWarning: (id: string) => Promise<void>;
  invoices: InvoiceState[];
  accrualRows: AccrualRow[];
  contractFor: (sid: string, seq: number) => LegContract;
  /** dock gate arrival and release per shipment, the times behind road detention (#387, for dispute packs #415) */
  dockGates: Map<string, Gate>;
  publishCards: (cards: RateCard[], asSystem?: boolean) => Promise<void>;
  setFxRate: (ccy: Ccy, rate: number) => Promise<void>;
  /** Process only the built-in synthetic EDI invoice examples in the sandbox. */
  practiceEdiInvoice: (kind: 'x12-210' | 'invoic', shipmentId: string, broken?: boolean) => Promise<{ status: 'ok' | 'rejected'; reason?: string }>;
  addInvoices: (invs: Invoice[], source: 'manual' | 'document' | 'sim' | 'csv') => Promise<void>;
  overrideLine: (inv: InvoiceState, line: number, reason: string) => Promise<void>;
  approveInvoice: (inv: InvoiceState, amount: number, note?: string) => Promise<void>;
  /** `pack`: the letter and what was attached, from the dispute pack (#415) */
  disputeInvoice: (inv: InvoiceState, lines: number[], amount: number, note: string, pack?: DisputeRecord) => Promise<void>;
  settleDispute: (inv: InvoiceState, credit: number, note?: string, ref?: string) => Promise<void>;
  exportInvoices: (ids: string[]) => Promise<string>;
  // network sensing
  panel: Panel | null;
  radar: RadarState | null;
  radarIndex: ObsIndex | null;
  radarSource: 'network' | 'tracked';
  setRadarSource: (s: 'network' | 'tracked') => void;
  overlays: Overlay[];
  triggerWorldEvent: (kind: Shock['kind'], loc: string, days: number, magnitudeH: number, fast?: boolean) => Promise<void>;
  endWorldEvent: (id: string) => Promise<void>;
  // ops room
  plans: PlanState[];
  /** reviews of decided ops plans once their shipments have delivered (kernel/review.ts) */
  reviews: Map<string, RecordedReview>;
  savePlan: (plan: Plan) => Promise<void>;
  /** what agents proposed, what people decided, and each job's mode, limits and stops (#1181) */
  agentBook: AgentBook;
  /** agents' everyday work (#1181, docs/AGENTS.md). Each write is checked again in `put` (`guardAgents`).
   *  Runs the named duties, or every one that is on: records what is new, and does alone what the admin's limits allow */
  runAgents: (duties?: DutyId[]) => Promise<{ proposed: number; alone: number; waiting: number }>;
  /** a person approves a proposal, which carries it out in their name, refuses it, or says they did something else */
  decideAgent: (proposalId: string, decision: Decision, reason?: string) => Promise<void>;
  /** Claude's look for a fault in a waiting proposal (#1189): how many it raised, or null when it did not answer. It can only add */
  lookAgain: (proposalId: string) => Promise<number | null>;
  setAgentMode: (duty: DutyId, mode: AgentMode) => Promise<void>;
  setAgentLimits: (duty: DutyId, limits: AgentLimits) => Promise<void>;
  /** one job, one agent or all of them; anyone who works here may stop, only an admin starts again */
  stopAgents: (scope: StopScope, reason?: string) => Promise<void>;
  resumeAgents: (scope: StopScope) => Promise<void>;
  /** start a routine a person taught, in shadow mode, with its test on past cases (#1190); `put` checks it again. `replaces` takes the old one out of use */
  teachRoutine: (routine: Routine, replaces?: TaughtId) => Promise<TaughtId>;
  retireRoutine: (id: TaughtId) => Promise<void>;
  /** the facts agents judge from now, with writes not yet back in the log; read inside an event handler or effect */
  agentFacts: () => AgentFacts;
  decidePlan: (plan: Plan, approved: string[], auto: boolean) => Promise<{ moves: number; exceptions: number }>;
  // self-evolution
  evo: EvolveState;
  evoRuntime: { etaN: number; ruleN: number; etaError?: string; ruleError?: string; at?: number };
  writeRaw: (e: KernelEvent) => Promise<void>;
  // workspaces, team master data, personal work
  workspace: Workspace;
  /** The store checks the limit all agents share itself, so the live workspace may have one (#1464; `sharedOn`). */
  sharedGuarded: boolean;
  /** the simulator and sample-data generators only run in the sandbox */
  canSimulate: boolean;
  setWorkspace: (w: Workspace) => void;
  /** the kind of team the screens follow (#494): the team's own in live ('4pl' until known), the practice switch in the sandbox */
  teamKind: TeamKind;
  /** sandbox only: practise as a shipper team or as a 4PL; kept in this browser */
  setPracticeKind: (k: TeamKind) => void;
  customRef: CustomRef;
  saveClient: (c: Client, removed?: boolean) => Promise<void>;
  saveParty: (p: Party, removed?: boolean) => Promise<void>;
  saveLocation: (l: Location, removed?: boolean) => Promise<void>;
  /** define, change or remove a lane (#370, admins). Refused with the reasons when `laneErrors` finds any. */
  saveLane: (l: Lane, removed?: boolean) => Promise<void>;
  /** many clients, carriers and sites at once, from the spreadsheet import (#371): the same REF_*_SET events as the three above, batched into documents; admins only, as those are */
  importReference: (r: { clients?: Client[]; parties?: Party[]; locations?: Location[]; lanes?: Lane[] }, label: string) => Promise<number>;
  handovers: Handover[];
  handOver: (text: string, open: { mine: number; pastSla: number; team: number }, to?: string) => Promise<void>;
  markHandoverRead: (id: string) => Promise<void>;
  watching: Set<string>;
  setWatch: (shipmentId: string, on: boolean) => Promise<void>;
  /** notes on shipments, exceptions and claims (#379), by note id; internal, never shown to a client */
  notes: Map<string, Note>;
  /** people a note can mention: the team's members (Supabase) or, without a roster, those seen in the log; never me */
  mentionCandidates: Person[];
  /** where the mention list comes from: the team's memberships, or the people seen acting in the log */
  peopleFrom: 'team' | 'log';
  /** notes that mention me and I have not opened, newest first (`mentionsFor` in notes.ts) */
  myMentions: Note[];
  /** add a note; refused with the reasons when `noteErrors` finds any. Returns the note id. */
  addNote: (target: NoteTarget, text: string, mentions: string[]) => Promise<string>;
  /** a new version of my own note; the earlier text stays in its history */
  editNote: (noteId: string, text: string, mentions: string[]) => Promise<void>;
  /** I have seen a note that mentions me: it leaves My work */
  openNote: (noteId: string) => Promise<void>;
  /** register a shipment by hand: no simulator, no invented references */
  /** demurrage and detention clocks for every ocean container leg, most avoidable cost first */
  dnd: Box[];
  recordEmptyRelease: (shipmentId: string, legSeq: number, at: number) => Promise<void>;
  recordReturn: (shipmentId: string, legSeq: number, at: number) => Promise<void>;
  /** a person's decision on whether a driver photo shows damage (#187); the latest one counts */
  decideDamage: (shipmentId: string, captureId: string, damaged: boolean, note?: string) => Promise<void>;
  /** Claude's suggestion on a driver photo (#187): written as DAMAGE_SUGGESTED, never a decision; with no Claude, the
   *  rule fallback suggests nothing and writes nothing. */
  suggestDamage: (shipmentId: string, captureId: string) => Promise<{ suggestion: DamageSuggestion | null; text: string }>;
  /** sandbox only (#954): a simulated pickup and delivery photo on a practice shipment; the number of events written */
  attachSamplePhotos: (shipmentId: string) => Promise<number>;
  /** sandbox only (#941): half a year of weekly practice bids on two lanes, for the ML bench; the number of events written */
  addPracticePrices: () => Promise<number>;
  /** when the line released a container for collection (#567), from the delivery order or the terminal; the latest wins */
  recordRelease: (shipmentId: string, legSeq: number, at: number, ref?: string) => Promise<void>;
  /** cargo sensor limits (#197): a client's (stored under `_sensor`, admins) or one shipment's (on the shipment); null clears */
  setSensorLimits: (scope: 'shipment' | 'client', key: string, limits: SensorLimits | null) => Promise<void>;
  /** sandbox only (#197): practice tracker readings on started shipments of the sample cold-chain client, and its practice limits; returns how many readings */
  simSensors: () => Promise<number>;
  // the sell side: client rates, revenue and margin, client invoices
  clientRates: ClientRate[];
  clientInvoices: ClientInvoiceState[];
  /** revenue, contract cost and margin for a shipment, from the rates in force */
  billRow: (s: ShipmentState) => BillRow;
  claims: ClaimState[];
  openClaim: (c: Omit<Claim, 'id'>) => Promise<string>;
  claimStep: (claimId: string, shipmentId: string, step: { type: 'CLAIM_NOTICE_SENT' | 'CLAIM_FILED'; ref?: string; amount?: number } | { type: 'CLAIM_SETTLED'; recovered: number; ccy: Ccy; note?: string } | { type: 'CLAIM_CLOSED'; outcome: 'rejected' | 'withdrawn'; note?: string }) => Promise<void>;
  saveClientRate: (r: ClientRate, removed?: boolean) => Promise<void>;
  /** gstPct is used only when the invoice cannot be split by state (#384): the team's or the client's state is not known */
  draftClientInvoice: (clientId: string, from: number, to: number, gstPct: number, options?: DraftInvoiceOptions) => Promise<string | null>;
  /** the team's GSTIN, state, rates per SAC code and reverse-charge rate (#384), or the defaults */
  gst: GstSettings & { setBy?: string; setAt?: number };
  saveGstSettings: (s: GstSettings) => Promise<void>;
  /** a credit note against an approved client invoice; returns the reasons it was refused, if any */
  raiseCreditNote: (invoiceId: string, amountInr: number, reason: string) => Promise<string[]>;
  decideCreditNote: (creditId: string, decision: 'approved' | 'void') => Promise<void>;
  decideClientInvoice: (invoiceId: string, decision: 'approved' | 'void') => Promise<void>;
  createShipment: (n: NewShipment) => Promise<string>;
  /** a spreadsheet's shipments and updates (#1204): `build` gets the time, the writer and how many shipments there are, and returns the events */
  importShipments: (build: (ctx: { now: number; me: string; count: number }) => KernelEvent[], label: string) => Promise<number>;
  setShipmentRef: (shipmentId: string, key: string, value: string) => Promise<void>;
  /** An e-way bill's number and validity as a person saw them, typed or confirmed from an intake item (#1220). Throws in plain words. */
  recordEway: (shipmentId: string, legSeq: number, x: EwayInput, from?: StagingItem) => Promise<void>;
  /** quantities counted at the receiving site against a shipment's order lines */
  recordReceipt: (shipmentId: string, lines: { sku: string; po?: string; qty: number }[], note?: string) => Promise<void>;
  /** sandbox only: record how past exceptions on delivered simulated shipments were plausibly closed; returns how many */
  addPracticeHistory: () => Promise<number>;
  /** sandbox only (#547): practice history plus how each practice colleague worked those cases (steps, notes, hand-offs, reopenings); returns how many events */
  addPracticeHandling: () => Promise<number>;
  /** sandbox only: practice recovery cases across every type and sample gainshare terms (#566, kernel/recovery.ts); returns the events written */
  addPracticeRecoveries: () => Promise<number>;
  /** sandbox only (#567): practice data that gives each recovery detector something to find; says what it made and skipped */
  addPracticeCarbon: () => Promise<number>;
  addPracticeFindings: () => Promise<Omit<PracticeResult, 'events'> & { n: number }>;
  /** draft the gainshare share invoice for a client and month in client billing (#566): the lines from `shareInvoiceLines`, GST as billing applies it; null when there is nothing to bill */
  draftGainshareInvoice: (clientId: string, month: string, lines: InvoiceLineOut[]) => Promise<string | null>;
  /** seal the history of these shipments (all, when none are given): a CHAIN_SEALED event for each one with something new; returns how many */
  sealHistories: (ids?: string[]) => Promise<number>;
  slaLog: SlaChange[];
  /** the signed-in person's saved filters */
  views: SavedView[];
  saveView: (page: ViewPage, name: string, filter: Record<string, string>, removed?: boolean) => Promise<void>;
  playbooks: Map<string, Map<number, { by: string; at: number }>>;
  keptForecasts: KeptForecast[];
  /** partner documents, checklists and lifts (kernel/onboarding.ts), and the carriers a lapsed document blocks from new bookings right now */
  onboarding: Onboarding;
  blockedCarriers: Map<string, Block>;
  /** each client's supplier map beyond tier 1 and the disruptions recorded against it (#419, kernel/suppliers.ts) */
  supply: SupplyMap;
  /** the order lines and shipments those disruptions put at risk now, with cover from stock; empty with none running */
  supplyRisk: SupplyRisk;
  /** each client's contract: its own late allowances, target, penalty clause, payment terms and end date (kernel/clientcontract.ts) */
  clientContracts: Map<string, ContractState>;
  /** on-time targets set per client (a client without one uses its tier's default) */
  targets: Map<string, { onTime: number; by: string; at: number }>;
  /** personal boards by owner; a board is shown to others only when its owner shares it */
  /** cost of lateness settings per client and site, and the cost model built from them (kernel/lateness.ts) */
  lateness: LatenessSettings;
  lateCost: CostModel;
  setLateness: (scope: 'client' | 'site', key: string, values: LatenessValues | null) => Promise<void>;
  /** lane tenders (kernel/rfq.ts) */
  rfqs: Map<string, RfqState>;
  /** write a module's event (quotes, allocations, payables and the rest): a person's action, id fixed by `key` so a repeat is harmless. Each module projects its own state from `events`. */
  record: (e: { type: string } & Record<string, unknown>, area: string, key: string) => Promise<void>;
  /** sandbox only (#1205): the runs of three practice feeds, one quiet, one with a renamed column, one as usual */
  practiceFeeds: () => Promise<void>;
  /** open a tender, add or withdraw a bid, or cancel; awards go through awardRfq */
  rfqWrite: (e: Exclude<RfqEvent, { type: 'RFQ_AWARDED' }>) => Promise<void>;
  /** approve an award: checked in code, then each winning bid is published as the lane's rate card. Returns the reasons it was refused, if any. */
  awardRfq: (rfqId: string, awards: Award[], note?: string) => Promise<string[]>;
  boards: Map<string, Board>;
  boardPin: (title: string, source: PinSource) => Promise<void>;
  boardUnpin: (pinId: string) => Promise<void>;
  boardOrder: (order: string[]) => Promise<void>;
  boardShare: (shared: boolean) => Promise<void>;
  setTarget: (clientId: string, onTime: number | null) => Promise<void>;
  /** keep a month-end forecast as an event, so its accuracy can be scored once the month is over */
  keepForecast: (m: MonthEnd, scope: { client?: string; mode?: string }) => Promise<void>;
  tickStep: (x: ExceptionState, step: number, done: boolean) => Promise<void>;
  /** change an SLA row (mode thresholds or a client tier's clocks); null puts it back to the default */
  setSla: (scope: 'mode' | 'tier' | 'lane', key: string, values: Record<string, unknown> | null) => Promise<void>;
  notices: NoticeRecord[];
  /** record a client notice a person approved (nothing is sent from here); shipmentId '_client' for a weekly summary */
  approveNotice: (shipmentId: string, n: { clientId: string; kind: 'delay' | 'weekly'; subject: string; body: string; driftH?: number; periodFrom?: number; periodTo?: number; by: 'claude' | 'rules' }) => Promise<void>;
  skipNotice: (shipmentId: string, clientId: string, driftH: number, note?: string) => Promise<void>;
  docs: Map<string, Doc[]>;
  /** papers a corrected one took the place of; still on record, read by no check (#1238) */
  replacedDocs: Map<string, ReplacedDoc[]>;
  docDecisions: Map<string, Mismatch['decided']>;
  attachDoc: (shipmentId: string, doc: Doc) => Promise<void>;
  /** Record a person's choice of an attached replacement for a document whose HS codes could not be read. */
  reviewDocHs: (shipmentId: string, docId: string, replacementId: string, reason: HsReviewReason) => Promise<void>;
  /** settle a difference between a document and the booking; when the document is right about a reference, the reference is corrected too */
  decideMismatch: (shipmentId: string, m: Mismatch, right: 'document' | 'booking', note?: string) => Promise<void>;
  /** Academy progress (#542): learner → lesson → latest attempt and first completion (kernel/academy.ts) */
  lessons: LessonProgress;
  /** begin a new attempt at a lesson: LESSON_STARTED and its practice case, in one document; sandbox only */
  startLesson: (lesson: Lesson, trackId: string) => Promise<void>;
}

// The kernel is three contexts, not one (#675): the projected data, the commands, and the 20-second
// clock. A screen that only runs commands, or only reads data, no longer re-renders because the clock
// ticked or a projection changed; `useKernel` merges the three and is unchanged for existing screens.
// Derived lookups (`nameOf`, `can`, `contractFor`, `billRow`) and the backend's own capability objects
// stay with the data: their identity follows the data or the backend, not the command set.
const ACTION_KEYS = [
  'setAutoSim', 'ack', 'assign', 'comment', 'resolve', 'simGenerate', 'simScale', 'simTick', 'simInject',
  'compact', 'stage', 'saveStaging', 'postStaging', 'rejectStaging', 'recordMilestone', 'logAiDraft',
  'createOrders', 'cancelOrder', 'planLoad', 'cancelLoad', 'setLoadEquipment', 'sendTender', 'respondTender',
  'withdrawTender', 'bookLoad', 'bookSharedLoad', 'runBookingAgent', 'decideBooking', 'cancelBooking', 'startNegotiation', 'answerNegotiation', 'endNegotiation', 'setPreviewRole', 'setDieselPrices', 'setWeatherWarnings',
  'withdrawWeatherWarning', 'publishCards', 'setFxRate', 'addInvoices', 'practiceEdiInvoice', 'overrideLine', 'approveInvoice',
  'disputeInvoice', 'settleDispute', 'exportInvoices', 'setRadarSource', 'triggerWorldEvent', 'endWorldEvent',
  'runAgents', 'decideAgent', 'lookAgain', 'setAgentMode', 'setAgentLimits', 'stopAgents', 'resumeAgents', 'teachRoutine', 'retireRoutine', 'agentFacts',
  'savePlan', 'decidePlan', 'writeRaw', 'setWorkspace', 'saveClient', 'saveParty', 'saveLocation', 'saveLane',
  'importReference', 'handOver', 'markHandoverRead', 'setWatch', 'addNote', 'editNote', 'openNote',
  'recordEmptyRelease', 'recordReturn', 'recordRelease', 'setSensorLimits', 'simSensors', 'openClaim',
  'claimStep', 'saveClientRate', 'draftClientInvoice', 'saveGstSettings', 'raiseCreditNote',
  'decideCreditNote', 'decideClientInvoice', 'createShipment', 'importShipments', 'setShipmentRef', 'recordEway', 'recordReceipt',
  'addPracticeHistory', 'addPracticeHandling', 'addPracticeRecoveries', 'addPracticeFindings', 'addPracticeCarbon',
  'draftGainshareInvoice', 'sealHistories', 'saveView', 'setLateness', 'record', 'rfqWrite', 'awardRfq',
  'boardPin', 'boardUnpin', 'boardOrder', 'boardShare', 'setTarget', 'keepForecast', 'tickStep', 'setSla',
  'approveNotice', 'skipNotice', 'attachDoc', 'decideMismatch', 'reviewDocHs', 'startLesson', 'decideDamage',
  'suggestDamage', 'attachSamplePhotos', 'addPracticePrices', 'practiceFeeds',
  'setPracticeKind',
] as const;
export type KernelActions = Pick<KernelApi, (typeof ACTION_KEYS)[number]>;
export type KernelData = Omit<KernelApi, (typeof ACTION_KEYS)[number] | 'now'>;

const DataCtx = createContext<KernelData | null>(null);
const ActionsCtx = createContext<KernelActions | null>(null);
const ClockCtx = createContext<number | null>(null);
export const useKernelData = () => {
  const k = useContext(DataCtx);
  if (!k) throw new Error('kernel missing');
  return k;
};
export const useKernelActions = () => {
  const k = useContext(ActionsCtx);
  if (!k) throw new Error('kernel missing');
  return k;
};
/** The 20-second clock behind SLA countdowns and relative times; projections run on a coarser one. */
export const useKernelClock = () => {
  const now = useContext(ClockCtx);
  if (now == null) throw new Error('kernel missing');
  return now;
};
export const useKernel = (): KernelApi => {
  const data = useKernelData();
  const actions = useKernelActions();
  const now = useKernelClock();
  return useMemo(() => ({ ...data, ...actions, now }), [data, actions, now]);
};

// A projection memo keyed by the versions of the event types it reads (#675 slice 3), plus the identity
// of its non-event inputs. The closure runs only when that key moves, so an append of an unrelated type
// costs a fingerprint scan of the log, not a re-run of every projection. The declared types sit at the
// call site: a projection that starts reading a new type must declare it there or it will go stale.
function useProjection<T>(key: string, fn: () => T): T {
  const slot = useRef<{ key: string; value: T } | null>(null);
  if (!slot.current || slot.current.key !== key) slot.current = { key, value: fn() };
  return slot.current.value;
}

// A heavy projection, stale-while-revalidate (#675 slice 4): the first value and every value on a small
// fleet (or with no Worker: tests, artifact fallback) is computed synchronously, exactly as before.
// Once the fleet is large, a key change keeps serving the previous value and recomputes in the
// projection worker pool; the fresh value lands a beat later and re-renders. A click therefore never
// waits for deriveExceptions / matchInvoices / scorecards, at the price of those figures lagging one
// append behind for a moment. A worker failure falls back to computing here.
const WORKER_MIN_SHIPMENTS = 400;
function useWorkerProjection<T>(key: string, sync: () => T, dispatch: (() => Promise<T>) | null): T {
  const slot = useRef<{ key: string; value: T } | null>(null);
  const pending = useRef<string | null>(null);
  const latest = useRef({ sync, dispatch });
  latest.current = { sync, dispatch };
  const [, setLanded] = useState(0);
  useEffect(() => {
    const d = latest.current.dispatch;
    if (!d || slot.current?.key === key || pending.current === key) return;
    pending.current = key;
    d()
      .then((value) => {
        if (pending.current !== key) return;
        pending.current = null;
        slot.current = { key, value };
        setLanded((n) => n + 1);
      })
      .catch(() => {
        if (pending.current !== key) return;
        pending.current = null;
        slot.current = { key, value: latest.current.sync() };
        setLanded((n) => n + 1);
      });
  }, [key]);
  if (!dispatch || !slot.current || slot.current.key === key) {
    if (!slot.current || slot.current.key !== key) slot.current = { key, value: sync() };
    return slot.current.value;
  }
  return slot.current.value; // stale, while the worker recomputes
}

const ls = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
};

// `backend`: a backend prepared before the kernel starts (the Supabase provider, after sign-in).
// Without it the kernel connects as before: the artifact's shared store, else this browser only.
export function KernelProvider({ children, backend: prepared }: { children: React.ReactNode; backend?: Backend }) {
  const [backend, setBackend] = useState<Backend | null>(null);
  const guardedRef = useRef(false);
  const [status, setStatus] = useState<KernelApi['status']>('connecting');
  const [loadNote, setLoadNote] = useState<string | null>(null);
  const [docs, setDocs] = useState<RawDoc[]>([]);
  const [tele, setTele] = useState<RawDoc[]>([]);
  const [stagingDocs, setStagingDocs] = useState<RawDoc[]>([]);
  const [archiveDocs, setArchiveDocs] = useState<RawDoc[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [now, setNow] = useState(clock.now());
  const [pending, setPending] = useState(0);
  const [fatal, setFatal] = useState<string | null>(null);
  const [me, setMe] = useState('local-user');
  const [canWrite, setCanWrite] = useState(true);
  const [isAdmin, setIsAdmin] = useState(true);
  const [previewRole, setPreviewRoleState] = useState<Role | null>(() => {
    try {
      const v = localStorage.getItem('fourpl-role-preview');
      return v === 'viewer' || v === 'contributor' ? v : null;
    } catch {
      return null;
    }
  });
  const setPreviewRole = useCallback((r: Role | null) => {
    setPreviewRoleState(r);
    try {
      if (r && r !== 'admin') localStorage.setItem('fourpl-role-preview', r);
      else localStorage.removeItem('fourpl-role-preview');
    } catch {
      /* storage unavailable */
    }
  }, []);
  const [names, setNames] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<Person[] | null>(null);
  const [autoSim, setAutoSimState] = useState(ls.get('fourpl.autoSim') !== '0');
  const [lastTick, setLastTick] = useState<number | null>(null);
  // inside a branch (#1380) the kernel runs as the workspace it was made from, so a branch of live gets no practice data
  // and no simulator; every write still goes to the branch's own layer, never to the workspace
  const [workspace, setWorkspaceState] = useState<Workspace>(currentBranch()?.from ?? (ls.get('fourpl.ws') === 'live' ? 'live' : 'sandbox'));
  const wsRef = useRef(workspace);
  wsRef.current = workspace;
  // the live workspace runs on the real clock only (#1378): entering it puts the real clock back
  // a branch is not the live workspace: its clock can be moved on, and nothing in it reaches live (#1380)
  useEffect(() => clock.clockWorkspace(currentBranch() ? 'sandbox' : workspace), [workspace]);
  const setWorkspace = (w: Workspace) => {
    if (currentBranch()) return; // a branch is one book: leave it to change workspace
    clock.clockWorkspace(w);
    setWorkspaceState(w);
    ls.set('fourpl.ws', w);
  };
  const [practiceKind, setPracticeKindState] = useState<TeamKind>(ls.get(PRACTICE_KIND_KEY) === 'shipper' ? 'shipper' : '4pl');
  const practiceKindRef = useRef(practiceKind);
  practiceKindRef.current = practiceKind;
  const setPracticeKind = (v: TeamKind) => {
    setPracticeKindState(v);
    ls.set(PRACTICE_KIND_KEY, v);
  };
  const userRef = useRef<any>(null);
  const queue = useRef<WriteQueue | null>(null);
  const queued = useRef(new Set<string>());

  const setAutoSim = (v: boolean) => {
    setAutoSimState(v);
    ls.set('fourpl.autoSim', v ? '1' : '0');
  };

  // connect
  useEffect(() => {
    let alive = true;
    (prepared ? Promise.resolve(prepared) : connect()).then(wrapBackend).then(async (b) => {
      if (!alive) return;
      const q = new WriteQueue(b, 3);
      // the queue reports on every write; show the latest count once per burst
      let shown = 0;
      let latest = 0;
      q.onProgress = (n) => {
        latest = n;
        if (shown) return;
        shown = window.setTimeout(() => {
          shown = 0;
          if (alive) setPending(latest);
        }, 0);
      };
      q.onFatal = (e) =>
        setFatal(
          e.code === 'quota_exceeded'
            ? 'The shared store is full. Compact delivered shipments in Simulator & data to free space.'
            : e.code === 'invalid_argument'
              ? 'Your access level is view-only, so changes are not saved.'
              : `A change could not be saved (${e.code}).`,
        );
      queue.current = q;
      b.onFull?.((full) => alive && setFatal(full ? COPY_FULL : null));
      void b.late?.then(() => alive && setLoadNote('Your team’s store has answered. This is a practice copy in this browser: reload the page to open your team’s work.'));
      guardedRef.current = !!b.guardsSharedLimit;
      setBackend(b);
      if (b.identity) {
        try {
          const u = await b.identity();
          if (u) {
            setMe(u.id);
            if (u.name) setNames((n) => ({ ...n, [u.id]: u.name! }));
            setCanWrite(u.canWrite);
            setIsAdmin(u.isAdmin);
          }
        } catch {
          /* identity optional */
        }
        if (b.members)
          b.members()
            .then((ms) => {
              if (!alive) return;
              setMembers(ms);
              setNames((n) => ({ ...Object.fromEntries(ms.map((m) => [m.id, m.name])), ...n }));
            })
            .catch(() => {
              /* the roster is optional: mentions fall back to the people seen in the log */
            });
      } else if (b.mode === 'shared' && window.claude) {
        try {
          const u = await window.claude.use('user');
          userRef.current = u;
          if (u) {
            const id = await u.id?.();
            if (id) setMe(id);
            const w = await u.can?.('data.write');
            if (w === false) setCanWrite(false);
            const ad = await u.canEdit?.();
            if (ad === false) setIsAdmin(false);
          }
        } catch {
          /* user capability optional */
        }
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  // subscribe once per collection
  useEffect(() => {
    if (!backend) return;
    // a first load on this device says how far it has got (#368); a store that has not answered at all says so
    let progress = '';
    const timer = window.setTimeout(() => setLoadNote(progress || 'The shared store has not answered yet. Showing what is cached, which may be out of date.'), 10000);
    const u1 = backend.subscribe(
      'events',
      (d, meta) => {
        setDocs(d);
        setStatus('ready');
        if (!meta.fromCache) {
          setConfirmed(true);
          clearTimeout(timer);
          setLoadNote(null);
        }
      },
      (e) => {
        clearTimeout(timer);
        setStatus('error');
        setLoadNote(loadErrorNote(e));
      },
      (fetched, total) => {
        if (total < 200 || fetched >= total) return;
        progress = `Loading the team's history for the first time in this browser: ${fetched.toLocaleString()} of ${total.toLocaleString()} documents. Later visits start from a copy kept here.`;
        setLoadNote((n) => (n === null || n.startsWith('Loading the team') ? progress : n));
      },
    );
    const u2 = backend.subscribe('telemetry', (d) => setTele(d), () => {});
    const u3 = backend.subscribe('staging', (d) => setStagingDocs(d), () => {});
    const u4 = backend.subscribe('archive', (d) => setArchiveDocs(d), () => {});
    return () => {
      clearTimeout(timer);
      u1();
      u2();
      u3();
      u4();
    };
  }, [backend]);

  // clock: SLA countdowns and relative times are evaluated against this, so it ticks every 20 seconds.
  // The heavy projections below do not: they re-fold on the five-minute slot (the pattern the evolved
  // modules already used), so a tick no longer re-folds every live shipment or re-derives every
  // exception. A threshold crossed between slots is picked up at the next slot, at most five minutes
  // later; the countdown to it keeps ticking on `now` itself (#675).
  useEffect(() => {
    // in the past view the screens stand at that moment (#1379)
    const t = setInterval(() => setNow(tm.viewNow()), 20_000);
    const off = clock.onClock(() => setNow(tm.viewNow())); // a set clock shows at once (#1378)
    const offPast = tm.onViewAt(() => setNow(tm.viewNow()));
    return () => {
      clearInterval(t);
      off();
      offPast();
    };
  }, []);
  const coarseSlot = Math.floor(now / 300_000);
  const coarseNow = coarseSlot * 300_000;

  // one store, two books: a screen only sees the events of the workspace it is in
  // the past view (#1379) keeps what had been recorded by its moment: what the team knew then
  const viewAt = tm.useViewAt();
  const allEvents = useMemo(() => tm.asOf(flatten(docs), viewAt), [docs, viewAt]);
  // practising as a shipper, the sandbox shows only the practice company's records: a view, nothing is deleted (#494)
  const events = useMemo(() => practiceScope(allEvents.filter((e) => inWorkspace(e, workspace)), { canSimulate: workspace === 'sandbox', kind: practiceKind }), [allEvents, workspace, practiceKind]);
  // one fingerprint per event type (#675 slice 3): projections below key on the types they read
  const versions = useMemo(() => eventVersions(events), [events]);
  const vk = (types: readonly string[], ...deps: unknown[]) => typesKey(versions, types) + '|' + identityKey(...deps);
  // team master data is folded into the reference lists before anything is projected from them
  const [customRef, slaLog] = useMemo(() => {
    const c = projectReference(events);
    applyFactors(events, backend?.mode ?? null);
    applyReference(c, workspace === 'sandbox' && practiceKind); // the practice shipper's plants when practising as one (#494)
    applyLanes(c.lanes, workspace === 'sandbox'); // the lane book: sample lanes in the sandbox, only the team's in live (#370)
    return [c, applySla(events)] as const; // team SLA changes too, before anything reads the thresholds
  }, [events, workspace, backend?.mode, practiceKind]);
  const docIndex = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const d of docs) {
      const sd = d.data as unknown as StoredDoc;
      const evs = sd?.kind === 'batch' ? sd.events : sd?.kind === 'event' ? [sd.event] : [];
      for (const e of evs ?? []) {
        // only this workspace's documents: compaction must never remove the other workspace's copy
        if (!e?.shipmentId || !inWorkspace(e, workspace)) continue;
        let s = m.get(e.shipmentId);
        if (!s) m.set(e.shipmentId, (s = new Set()));
        s.add(d.id);
      }
    }
    return m;
  }, [docs, workspace]);
  const telemetry = useMemo(() => {
    const m = new Map<string, Telemetry>();
    for (const d of tele) {
      const t = d.data as unknown as Telemetry;
      if (t && typeof t.at === 'number') m.set(t.shipmentId, t);
    }
    return m;
  }, [tele]);

  // compacted shipments: out of the live views, still in analytics
  const archivedProjector = useRef(makeProjector());
  const archivedPrev = useRef<Map<string, ShipmentState> | null>(null);
  const archived = useMemo(() => {
    const evs: KernelEvent[] = [];
    for (const d of archiveDocs) {
      const a = d.data as { events?: KernelEvent[] };
      if (Array.isArray(a?.events)) evs.push(...a.events.filter((e) => inWorkspace(e, workspace) && (viewAt === null || e.recordedAt <= viewAt)));
    }
    evs.sort((x, y) => x.recordedAt - y.recordedAt);
    const scoped = practiceScope(evs, { canSimulate: workspace === 'sandbox', kind: practiceKind }); // as for the log above (#494)
    // the projector reuses unchanged (delivered) states, and stableMap keeps the map's identity when
    // nothing in it changed, so archive readers do not re-run on an unrelated archive write (#675)
    const m = stableMap(archivedPrev.current, archivedProjector.current(scoped, coarseSlot * 300_000).ships);
    archivedPrev.current = m;
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archiveDocs, workspace, practiceKind, customRef, coarseSlot, viewAt]);
  const logNow = useCallback(() => {
    const scope = (evs: KernelEvent[]) => practiceScope(evs.filter((e) => inWorkspace(e, workspace)), { canSimulate: workspace === 'sandbox', kind: practiceKind });
    const archive: KernelEvent[] = [];
    for (const d of archiveDocs) {
      const a = d.data as { events?: KernelEvent[] };
      if (Array.isArray(a?.events)) archive.push(...a.events);
    }
    archive.sort((x, y) => x.recordedAt - y.recordedAt);
    return { events: scope(flatten(docs)), archive: scope(archive) };
  }, [docs, archiveDocs, workspace, practiceKind]);
  const projector = useRef(makeProjector());
  const perfRef = useRef<KernelApi['perf']>({ projectMs: 0, shipments: 0, events: 0, reused: 0 });
  const basePrev = useRef<Map<string, ShipmentState> | null>(null);
  const baseShipments = useMemo(() => {
    const t0 = performance.now();
    // the coarse slot is the fold's clock (#675 slices 2+3): at a fixed slot the projector reuses every
    // shipment whose events did not change, so an append refolds one shipment, not the fleet
    const r = projector.current(events, coarseSlot * 300_000);
    let m = r.ships;
    perfRef.current = { projectMs: Math.round(performance.now() - t0), shipments: m.size, events: events.length, reused: r.reused };
    for (const s of m.values()) {
      const t = telemetry.get(s.id);
      if (t && !s.actualDelivery && t.legSeq === s.currentLeg && (s.position?.at !== t.at || s.position?.lat !== t.lat || s.position?.lon !== t.lon)) {
        // clone, never mutate: the state may be the projector's cached object for the next append
        if (m === r.ships) m = new Map(m);
        m.set(s.id, { ...s, position: { lat: t.lat, lon: t.lon, at: t.at }, lastEventAt: Math.max(s.lastEventAt, t.at) });
      }
    }
    m = stableMap(basePrev.current, m);
    basePrev.current = m;
    return m;
    // re-fold when the events change, or on the five-minute slot: the fold reads `now` for the delay
    // carried past an overdue milestone and for Planned/At origin, and both can wait for the slot
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, coarseSlot, telemetry, customRef]);

  // ---- evolved modules run live: sandboxed, off the main thread ----
  const evo = useProjection(vk(['FINAL_CHECKED','FINAL_SET_CHOSEN','LIVE_CHECKED','SHADOW_PREDICTED','MODULE_EVALUATED','MODULE_PROMOTED','MODULE_PROPOSED','MODULE_REJECTED','MODULE_ROLLED_BACK','STRATEGY_ADOPTED','STRATEGY_PROPOSED','WATCH_CLOSED'], workspace), () => projectEvolve(events, workspace));
  const [evoOut, setEvoOut] = useState<{ etaId?: string; eta: Map<string, number>; ruleId?: string; rules: { shipmentId: string; rule: string; hit: RuleHit }[]; rt: KernelApi['evoRuntime'] }>({ eta: new Map(), rules: [], rt: { etaN: 0, ruleN: 0 } });
  const etaMod = evo.active.eta && evo.active.eta.id !== SEED.eta.id ? evo.active.eta : undefined;
  const ruleMod = evo.active.rule && evo.active.rule.id !== SEED.rule.id ? evo.active.rule : undefined;
  useEffect(() => {
    if (!etaMod && !ruleMod) {
      setEvoOut({ eta: new Map(), rules: [], rt: { etaN: 0, ruleN: 0 } });
      return;
    }
    let dead = false;
    const t = clock.now();
    const live = [...baseShipments.values()].filter((s) => !s.actualDelivery);
    const delivered = [...baseShipments.values(), ...archived.values()].filter((s) => s.actualDelivery);
    const ctx = { hc: new HistCache(delivered), net: new NetIndex([...baseShipments.values(), ...archived.values()]) };
    const fs = live.map((s) => features(s, t, ctx));
    (async () => {
      const rt: KernelApi['evoRuntime'] = { etaN: 0, ruleN: 0, at: t };
      const eta = new Map<string, number>();
      const rules: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
      if (etaMod && fs.length) {
        const r = await runModule<number>(etaMod.code, 'predictDelayH', fs, 5000);
        if (!r.ok || !r.out) rt.etaError = r.error;
        else
          r.out.forEach((o, i) => {
            if (o.ok && typeof o.v === 'number' && Number.isFinite(o.v)) eta.set(live[i].id, Math.max(-240, Math.min(720, o.v)));
          });
        rt.etaN = eta.size;
      }
      if (ruleMod && fs.length) {
        const r = await runModule<{ severity?: string; title?: string; detail?: string } | null>(ruleMod.code, 'warn', fs, 5000);
        if (!r.ok || !r.out) rt.ruleError = r.error;
        else
          r.out.forEach((o, i) => {
            const v = o.ok ? o.v : null;
            if (!v || typeof v !== 'object') return;
            const sev = (['low', 'medium', 'high', 'critical'] as const).includes(v.severity as 'low') ? (v.severity as RuleHit['severity']) : 'medium';
            const s = live[i];
            rules.push({ shipmentId: s.id, rule: 'EVOLVED', hit: { legSeq: 0, openedAt: Math.max(s.lastEventAt, ruleMod.promotedAt ?? 0), severity: sev, title: String(v.title ?? 'Early warning').slice(0, 90), detail: `${String(v.detail ?? '').slice(0, 300)} (raised by self-written rule “${ruleMod.title}”)` } });
          });
        rt.ruleN = rules.length;
      }
      if (!dead) setEvoOut({ etaId: etaMod?.id, eta, ruleId: ruleMod?.id, rules, rt });
    })();
    return () => {
      dead = true;
    };
    // re-run when the module changes, shipments change, or every ~5 minutes of clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etaMod?.id, ruleMod?.id, events.length, archived, Math.floor(now / 300_000)]);
  // ---- the learned arrival-time model (#315): used only after a check allowed it and an admin adopted it; an
  // active self-written module takes precedence. It predicts only for modes it learned; elsewhere the built-in stands.
  const learnedActive = useProjection(vk(['LEARNED_ETA_ADOPTED','LEARNED_ETA_CHECKED','LEARNED_ETA_RETIRED']), () => projectLearned(events).active);
  const learnedEta = useMemo(() => {
    const eta = new Map<string, number>();
    if (!learnedActive || etaMod) return eta;
    const live = [...baseShipments.values()].filter((s) => !s.actualDelivery && s.legs.length);
    if (!live.length) return eta;
    const all = [...baseShipments.values(), ...archived.values()];
    const ctx = { hc: new HistCache(all.filter((s) => s.actualDelivery)), net: new NetIndex(all) };
    for (const s of live) {
      const d = predictLearned(learnedActive.model, features(s, now, ctx));
      if (d != null) eta.set(s.id, d);
    }
    return eta;
    // re-run when the model changes, shipments change, or every ~5 minutes of clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [learnedActive?.key, etaMod?.id, events.length, archived, Math.floor(now / 300_000)]);
  const shipments = useMemo(() => {
    if (!etaMod && learnedActive && learnedEta.size) {
      const m = new Map<string, ShipmentState>();
      for (const [id, s] of baseShipments) {
        const d = learnedEta.get(id);
        if (d == null || s.actualDelivery) m.set(id, s);
        else m.set(id, { ...s, builtinEta: s.predictedEta, predictedEta: s.plannedEta + d * H, driftH: d, etaBy: `learned:${learnedActive.key}` });
      }
      return m;
    }
    if (!etaMod || evoOut.etaId !== etaMod.id || !evoOut.eta.size) return baseShipments;
    const m = new Map<string, ShipmentState>();
    for (const [id, s] of baseShipments) {
      const d = evoOut.eta.get(id);
      if (d == null || s.actualDelivery) m.set(id, s);
      else m.set(id, { ...s, builtinEta: s.predictedEta, predictedEta: s.plannedEta + d * H, driftH: d, etaBy: etaMod.id });
    }
    return m;
  }, [baseShipments, evoOut, etaMod, learnedActive, learnedEta]);
  // plan limits (#495): the commands that create live shipments or import carrier invoices ask this first. Only the live
  // workspace, and only once a plan is set: no plan means no limits, as before (kernel/plans.ts)
  const planGate = useRef<(a: PlanAction, adding?: number) => Promise<void>>(async () => {});
  planGate.current = async (a, adding) => {
    if (wsRef.current !== 'live') return;
    // plans.ts loads on demand (#2123): the module is in hand before the limit is checked, and the
    // check itself is exactly as before, before anything is written
    const { planRefusal, planUsage, projectPlan } = await import('./plans');
    const why = planRefusal(projectPlan(events), planUsage(events, [...shipments.values(), ...archived.values()], clock.now()), a, { adding });
    if (why) throw new Error(why);
  };
  // AI off for a client (#487): every call to Claude passes the guard in ai.ts, which holds back a prompt carrying
  // the data of a client whose AI an admin switched off (kernel/aipolicy.ts)
  const aiSettings = useProjection(vk(['CLIENT_AI_SET']), () => projectAiSettings(events));
  useEffect(() => {
    setAiBlock(aiBlock(aiSettings, [...baseShipments.values(), ...archived.values()], (id) => CLIENT[id]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiSettings, events.length, archived, customRef]);
  const list = useMemo(() => [...shipments.values()].sort((a, b) => a.plannedEta - b.plannedEta), [shipments]);
  // ---- network sensing: triggered world events, the network panel, and the disruption radar ----
  const overlays = useMemo(() => {
    const m = new Map<string, Overlay>();
    for (const e of events) {
      if (e.type === 'WORLD_EVENT') m.set(e.overlay.id, { ...e.overlay });
      else if (e.type === 'WORLD_EVENT_ENDED') {
        const o = m.get(e.overlayId);
        if (o) o.end = Math.min(o.end, e.endedAt);
      }
    }
    return [...m.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vk(['WORLD_EVENT','WORLD_EVENT_ENDED'])]);
  const worldRev = overlays.map((o) => `${o.id}:${o.end}`).join(',');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [radarSource, setRadarSourceState] = useState<'network' | 'tracked'>(ls.get('fourpl.radarSource') === 'tracked' ? 'tracked' : 'network');
  const effSource: 'network' | 'tracked' = workspace === 'live' && sources.network.simulated ? 'tracked' : radarSource;
  const setRadarSource = (v: 'network' | 'tracked') => {
    setRadarSourceState(v);
    ls.set('fourpl.radarSource', v);
  };
  // while a triggered event is fresh, news is arriving by the minute: keep the picture current
  const freshEvent = overlays.some((o) => now - o.createdAt < 3 * H && o.end > now);
  const hotEvent = overlays.some((o) => o.fast && now - o.createdAt < 12 * 60_000 && o.end > now); // guided demo: look every 20 seconds
  const panelSlot = Math.floor(now / (hotEvent ? 20_000 : freshEvent ? 60_000 : 20 * 60_000));
  const lastWorldRev = useRef('');
  useEffect(() => {
    if (status !== 'ready') return;
    if (workspace === 'live' && sources.network.simulated) {
      setPanel(null); // a simulated network has no place beside real shipments
      return;
    }
    let dead = false;
    LIVE_WORLD.overlays = overlays;
    if (lastWorldRev.current !== worldRev) {
      sources.network.reset();
      lastWorldRev.current = worldRev;
    }
    const t = setTimeout(() => sources.network.load(tm.viewNow()).then((p) => !dead && setPanel(p)).catch(() => {}), 400);
    return () => {
      dead = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, worldRev, panelSlot, workspace]);
  const radarSlot = Math.floor(now / (hotEvent ? 20_000 : freshEvent ? 60_000 : 2 * 60_000));
  const sensed = useMemo(() => {
    const radarSource = effSource;
    if (!panel && radarSource === 'network') return null;
    const own = [...shipments.values(), ...archived.values()];
    const ix = new ObsIndex(radarSource === 'network' && panel ? [...panel.ships, ...own] : own);
    return { ix, radar: computeRadar(ix, [...shipments.values()], tm.viewNow()) };
    // re-sense every couple of minutes, or when something new is reported
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel, effSource, events.length, archived, radarSlot, evoOut, workspace]);
  const radar = sensed?.radar ?? null;
  const radarRaised = useProjection(vk(['RADAR_RAISED']), () => radarRaisedAt(events));
  const radarHits = useMemo(() => radarHitsOf(radar, radarRaised, tm.viewNow()), [radar, radarRaised]);
  const eventIds = useMemo(() => new Set(events.map((e) => e.id)), [events]);
  // finance's FX entries override the sample rates everywhere money is converted
  const fxLatest = useMemo(() => {
    const m: Partial<Record<Ccy, number>> = {};
    for (const e of events) if (e.type === 'FX_RATE_SET' && e.rate > 0) m[e.ccy] = e.rate;
    setFx(m);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vk(['FX_RATE_SET'])]);
  const ord = useProjection(
    vk(['BOOKING_MESSAGE_WRITTEN','LOAD_BOOKED','LOAD_CANCELLED','LOAD_EQUIPMENT_SET','LOAD_PLANNED','ORDER_CANCELLED','ORDER_CREATED','ORDER_PICKUP_MOVED','SECURING_TICKED','SHARED_LOAD_APPROVED','SHARED_LOAD_BOOKED','SHARED_LOAD_CANCELLED','SHARED_LOAD_OFFERED','SHARED_LOAD_RESPONSE','SPOT_AWARDED','SPOT_OFFERED','TENDER_PRICE_SET','TENDER_RESPONSE','TENDER_SENT','TENDER_WITHDRAWN','TRIP_APPROVED'], shipments, coarseSlot, fxLatest),
    () => projectOrders(events, shipments, coarseSlot * 300_000),
  );
  // dock gate times prove road detention (#387)
  const dockGates = useProjection(vk(['DOCK_BOOKED','DOCK_CANCELLED','DOCK_GATE','DOCK_MOVED','DOCK_SETUP_SET'], shipments, archived), () => gatesFrom(projectDocks(events, shipments, 0, archived)));
  const AUDIT_TYPES = ['AUDIT_TOLERANCE_SET','CONTAINER_EMPTY_RELEASED','CONTAINER_RETURNED','DISPUTE_SETTLED','DIESEL_PRICE_SET','FX_RATE_SET','INVOICE_APPROVED','INVOICE_DISPUTED','INVOICE_EXPORTED','INVOICE_LINE_OVERRIDE','INVOICE_RECEIVED','RATECARD_PUBLISHED', ...MERGE_EVENT_TYPES] as const; // a merged duplicate's card and invoices read under the record that stayed (#744)
  const offload = shipments.size >= WORKER_MIN_SHIPMENTS && projectionWorkersAvailable();
  const { auditP, audit, accrualRows } = useWorkerProjection(
    vk(AUDIT_TYPES, shipments, archived, ord.loads, dockGates, workspace),
    () => {
      const auditP = projectAudit(events, shipments, ord.loads, dockGates, workspace === 'sandbox', undefined, archived); // a late invoice may bill an archived shipment (#1219)
      const audit = matchInvoices(auditP);
      return { auditP, audit, accrualRows: accruals(shipments, audit.contractFor, audit.invoices) };
    },
    offload
      ? () =>
          runProjectionTask('audit', events.filter((e) => (AUDIT_TYPES as readonly string[]).includes(e.type)), shipments, ord.loads, dockGates, workspace === 'sandbox', archivedBilled(events, shipments, archived)).then((r) => {
            const ids = mergedIds(events);
            const cards = ids.none ? r.cards : new MergedMap(r.cards, cardKey(ids)); // the copy a worker sends back answers to canonical ids only
            const auditP = { cards, fx: r.fx, invoices: r.invoices, flow: r.flow, shipments, archived: archivedBilled(events, shipments, archived), loads: ord.loads, ids, evidence: r.evidence };
            const audit = { ...r.matched, contractFor: makeContractFor(shipments, cards, r.matched.loadByShipment, r.evidence, r.matched.contracts) };
            return { auditP, audit, accrualRows: r.accrualRows };
          })
      : null,
  );
  // demurrage and detention clocks, on the carrier terms of each ocean leg, on the coarse clock
  // like the other heavy projections (#1472): on the minute clock every idle minute rebuilt every
  // box, and the new array’s identity alone re-ran the exceptions projection (and its worker copy
  // of the whole fleet) although its own key already sat on the coarse slot. The recorded returns
  // are folded once per return event, not rescanned from the whole log on every rebuild.
  const returns = useProjection(vk(['CONTAINER_RETURNED']), () => projectReturns(events));
  const dndBoxes = useMemo(() => {
    const loadBy = new Map<string, (typeof ord.loads extends Map<string, infer L> ? L : never)>();
    for (const l of ord.loads.values()) if (l.shipmentId) loadBy.set(l.shipmentId, l);
    const termsFor = (s: ShipmentState, seq: number) => audit.contractFor(s.id, seq).container;
    return boxes(shipments.values(), termsFor, (s) => unitsFor(s, loadBy.get(s.id)), returns, coarseNow, workspace === 'sandbox');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipments, returns, coarseSlot, audit, auditP, ord.loads, workspace]);
  const docsP = useProjection(vk(['DOC_ATTACHED','DOC_HS_REVIEWED','DOC_MISMATCH_DECIDED']), () => projectDocs(events));
  const pieceCounts = useProjection(vk(['PIECES_COUNTED']), () => projectCounts(events));
  const notices = useProjection(vk(['CLIENT_NOTICE_APPROVED','CLIENT_NOTICE_SKIPPED']), () => projectNotices(events));
  const views = useProjection(vk(['VIEW_SAVED'], me), () => projectViews(events, me));
  const playbooks = useProjection(vk(['PLAYBOOK_STEP']), () => projectPlaybooks(events));
  const lessons = useProjection(vk(['LESSON_COMPLETED','LESSON_STARTED','LESSON_STEP_DONE']), () => projectLessons(events));
  const keptForecasts = useProjection(vk(['MONTH_FORECAST_KEPT']), () => projectForecasts(events));
  // partner documents and the carriers a lapsed one blocks from new bookings (#130), rechecked on
  // the coarse clock (#1472): on the minute clock the whole log was rescanned every idle minute,
  // and the fresh supply hits re-ran the exceptions projection with it. A document lapsing inside
  // a slot blocks at the next slot, at most five minutes later, as with the other projections.
  const onboarding = useProjection(vk(['CARRIER_BLOCK_LIFTED','PARTNER_DOC_REMOVED','PARTNER_DOC_SET','PARTNER_STEP_SET','SUPPLIER_NAMED'], coarseSlot), () => projectOnboarding(events, coarseNow));
  const blocked = useMemo(() => blockedCarriers(onboarding, coarseNow), [onboarding, coarseNow]);
  // supplier risk beyond tier 1 (#419): stock positions are worked out only while a disruption is running
  const supply = useProjection(vk(['SUPPLIER_LINK_SET','SUPPLIER_NODE_SET','SUPPLY_DISRUPTION_SET']), () => projectSupply(events));
  const supplyRiskNow = useMemo(() => {
    const t = coarseNow;
    if (!activeDisruptions(supply, t).length) return { risks: [], lines: [] } as SupplyRisk;
    const byShip = ordersByShipment(ord.orders);
    return supplyRisk(supply, shipments.values(), ord.orders.values(), t, { byShip, positions: projectInventory(events, shipments.values(), t, undefined, byShip).positions });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supply, shipments, ord.orders, vk(['SITE_CAPACITY_SET','STOCK_ACTION_APPROVED','STOCK_ACTION_CLOSED','STOCK_COUNTED','STOCK_MOVED']), coarseSlot]);
  const supplyHits = useMemo(() => supplierHits(supply, supplyRiskNow, coarseNow, onboarding.names), [supply, supplyRiskNow, coarseNow, onboarding.names]);
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  // what each client's contract says (#126); its target and penalty clause feed the figures below
  const clientContracts = useProjection(vk(['CLIENT_CONTRACT_SET', ...MERGE_EVENT_TYPES]), () => projectContracts(events));
  const targets = useProjection(vk(['CLIENT_TARGET_SET'], clientContracts), () => withContractTargets(projectTargets(events), clientContracts));
  const boards = useProjection(vk(['BOARD_*']), () => projectBoards(events));
  const lateness = useProjection(vk(['LATENESS_SET'], clientContracts), () => withContractPenalties(projectLateness(events), clientContracts));
  const rfqs = useProjection(vk(['RFQ_AWARDED','RFQ_BID','RFQ_BID_WITHDRAWN','RFQ_CANCELLED','RFQ_COUNTER_LIMITS_SET','RFQ_OPENED']), () => projectRfqs(events));
  const damage = useProjection(vk(['DAMAGE_DECIDED']), () => projectDamage(events));
  const excExtra = () => [...(ruleMod && evoOut.ruleId === ruleMod.id ? evoOut.rules : []), ...radarHits, ...dndHits(dndBoxes, now), ...docHits(shipments, docsP), ...cartonHits(shipments, pieceCounts), ...damageHits(shipments, damage), ...supplyHits];
  const exceptions = useWorkerProjection(
    vk(['AI_DRAFT','EXC_ACK','EXC_ASSIGN','EXC_COMMENT','EXC_RESOLVE'], shipments, coarseSlot, evoOut, ruleMod, radarHits, dndBoxes, docsP, pieceCounts, supplyHits, damage),
    () => deriveExceptions(shipments, events, now, Infinity, excExtra()),
    offload
      ? () => runProjectionTask('exceptions', shipments, events.filter((e) => e.type === 'EXC_ACK' || e.type === 'EXC_ASSIGN' || e.type === 'EXC_COMMENT' || e.type === 'EXC_RESOLVE' || e.type === 'AI_DRAFT'), now, excExtra())
      : null,
  );
  const billing = useProjection(vk(['CLIENT_CREDIT_DECIDED','CLIENT_CREDIT_DRAFTED','CLIENT_INVOICE_DECIDED','CLIENT_INVOICE_DRAFTED','CLIENT_RATE_SET', ...MERGE_EVENT_TYPES]), () => projectBilling(events));
  const gstSettings = useProjection(vk(['GST_SETTINGS_SET']), () => projectGst(events));
  const taxMarkets = useProjection(vk(['TAX_MARKETS_SET']), () => projectTaxMarkets(events));
  const claimsP = useProjection(vk(['CLAIM_CLOSED','CLAIM_FILED','CLAIM_NOTICE_SENT','CLAIM_OPENED','CLAIM_SETTLED'], shipments, archived), () => projectClaims(events, archived.size ? new Map([...archived, ...shipments]) : shipments));
  const recovered = useMemo(() => recoveredByShipment(claimsP), [claimsP]);
  const claims = useMemo(() => [...claimsP.values()].sort((a, b) => b.openedAt - a.openedAt), [claimsP]);
  const sharedPools = useProjection(vk(['SHARED_LOAD_APPROVED','SHARED_LOAD_BOOKED','SHARED_LOAD_CANCELLED','SHARED_LOAD_OFFERED','SHARED_LOAD_RESPONSE']), () => projectSharedLoads(events));
  const billRow = useCallback(
    (s: ShipmentState): BillRow => {
      // a shared load's shipment is charged its exact share of the one carrier bill (#1469)
      for (const pool of sharedPools.pools.values()) {
        const mine = pool.booking?.shipments.find((x) => x.shipmentId === s.id);
        if (mine) {
          const revenue = sharedRevenue(mine.shareInr, clientShare(pool, mine.clientId)?.text ?? 'Shared load');
          return { s, revenue, revenueInr: mine.shareInr, costInr: mine.shareInr, recoveredInr: recovered.get(s.id) ?? 0, marginInr: recovered.get(s.id) ?? 0, invoiceId: billing.billed.get(s.id) };
        }
      }
      // a charge the client's contract passes through is billed on its own line (#387), so it is left out here
      const pass = new Set<string>(clientContracts.get(s.plan.clientId)?.terms.passThrough ?? []);
      // The audit index retains only archives referenced by a carrier invoice; price other archives from the same cards and evidence.
      const archivedContract = archived.has(s.id) && !shipments.has(s.id) ? makeContractFor(new Map([[s.id, s]]), auditP.cards, audit.loadByShipment, auditP.evidence) : undefined;
      const legCost = (seq: number) => {
        const original = audit.contractFor(s.id, seq);
        const c = original.source === 'none' && archivedContract ? archivedContract(s.id, seq) : original;
        return c.source === 'none' ? null : c.expected.reduce((a, x) => (pass.has(x.code) ? a : a + conv(x.amount, x.ccy, 'INR')), 0);
      };
      const costs = s.legs.map((l) => legCost(l.seq));
      const costInr = costs.some((c) => c != null) ? costs.reduce<number>((a, c) => a + (c ?? 0), 0) : null;
      const revenue = revenueFor(s, billing.rates, legCost);
      const revenueInr = revenue && revenue.complete ? revenue.inr : null;
      const rec = recovered.get(s.id) ?? 0;
      return { s, revenue, revenueInr, costInr, recoveredInr: rec, marginInr: revenueInr != null && costInr != null ? revenueInr - costInr + rec : null, invoiceId: billing.billed.get(s.id) };
    },
    [audit, auditP.cards, auditP.evidence, shipments, archived, billing, recovered, clientContracts, sharedPools],
  );
  const cards = useWorkerProjection(
    identityKey(shipments, ord.tenders),
    () => scorecards(shipments.values(), ord.tenders),
    offload ? () => runProjectionTask('scorecards', [...shipments.values()], ord.tenders) : null,
  );

  // notes with @mentions (#379)
  const notes = useProjection(vk(['NOTE_ADDED','NOTE_EDITED','NOTE_OPENED']), () => projectNotes(events));
  const weatherWarnings = useProjection(vk(['WEATHER_WARNING_SET']), () => [...projectWeather(events).values()]);

  // continuous re-planning (#696): when the facts behind an approved trip change (a fingerprint not seen before), the
  // trip planner runs again in a background worker and a proposal is recorded if it clears the admin's thresholds.
  // Never an approval: a person approves in Orders → Re-planning. A deterministic id makes a second viewer harmless
  const replan = useProjection(vk(REPLAN_EVENT_TYPES), () => projectReplan(events));
  const roadSet = useProjection(vk(['ROAD_TIMING_SET', 'NO_ENTRY_SET'], workspace), () => projectRoadTime(events, { live: workspace === 'live' }));
  const replanChecked = useRef(new Set<string>());
  useEffect(() => {
    if (!canWrite || status !== 'ready' || viewAt !== null) return; // nothing is written in the past view (#1379)
    const roadOk = (o: OrderState) => lanesFor(o.origin, o.destination, o.clientId).some((l) => l.legs.every((g) => g.mode === 'road'));
    // checked once per page for each set of facts and thresholds: a check that found nothing is not run again until either changes
    const th = JSON.stringify(replan.thresholds);
    const todo = toCheck(planGroups({ loads: ord.loads, orders: ord.orders, road: roadSet, warnings: weatherWarnings, now: clock.now(), roadOk }), replan)
      .filter((g) => !replanChecked.current.has(`${replanKey(g.key, g.fingerprint)}|${th}`))
      .slice(0, 4);
    if (!todo.length) return;
    // wait until the facts have held for a few seconds: an approval writes several events, and the plan between them is
    // not one to check
    const timer = setTimeout(() => void (async () => {
      for (const g of todo) replanChecked.current.add(`${replanKey(g.key, g.fingerprint)}|${th}`);
      for (const g of todo) {
        const { checkGroup } = await import('./replan');
        const p = await checkGroup(g, replan.thresholds, ord.orders).catch(() => null);
        if (!p) continue;
        const t = clock.now();
        await writeEvent({ id: evtId('system', 'replan', p.id), aggregateId: `_replan:${p.groupKey}`, shipmentId: '_replan', type: 'REPLAN_RAISED', proposal: p, occurredAt: t, recordedAt: t, source: 'system', actor: 'system' } as KernelEvent).catch(() => {});
      }
    })(), 6000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ord, replan, roadSet, weatherWarnings, canWrite, status, viewAt]);

  // names for actors / assignees
  useEffect(() => {
    const u = userRef.current;
    if (!u?.profiles) return;
    const ids = new Set<string>();
    for (const n of notes.values()) {
      ids.add(n.by);
      n.mentions.forEach((m) => ids.add(m));
    }
    for (const e of events) if (e.source === 'manual' && e.actor && !e.actor.includes(':')) ids.add(e.actor);
    for (const x of exceptions) {
      if (x.assignee) ids.add(x.assignee);
      if (x.ackedBy) ids.add(x.ackedBy);
      if (x.resolvedBy) ids.add(x.resolvedBy);
      x.comments.forEach((c) => ids.add(c.by));
    }
    ids.add(me);
    const missing = [...ids].filter((i) => !(i in names) && i !== 'sim' && i !== 'system');
    if (!missing.length) return;
    u.profiles(missing)
      .then((ps: any) => {
        const add: Record<string, string> = {};
        for (const id of missing) add[id] = ps?.[id]?.name || '';
        setNames((n) => ({ ...n, ...add }));
      })
      .catch(() => {});
  }, [exceptions, me, names, notes, events]);

  const nameOf = useCallback(
    (id?: string) => {
      if (!id) return '';
      if (id === 'sim') return 'Simulator';
      if (id === 'system') return 'System';
      if (id === me) return names[id] ? `${names[id]} (you)` : 'You';
      return names[id] || 'Teammate';
    },
    [names, me],
  );
  const lateCost = useMemo(() => costModelFrom(lateness, undefined, (id) => nameOf(id)), [lateness, nameOf]);

  const actualRole: Role = !canWrite ? 'viewer' : isAdmin ? 'admin' : 'contributor';
  const role: Role = lower(actualRole, previewRole);
  const roleRef = useRef(role);
  roleRef.current = role;
  const can = useCallback((t: string) => allows(role, t), [role]);
  const gateCtx = useRef<() => GateCtx>(() => {
    throw new Error('not connected');
  });
  const teachCtx = useRef<() => TeachCtx>(() => {
    throw new Error('not connected');
  });
  // what agents, bookings and the ops room wrote here and is not yet back in the log. Every gate reads the one list, so that no two
  // of them can each use the last of the limit they share (#1459)
  const held = useRef<{ ws: Workspace; event: KernelEvent }[]>([]);
  const bookingCtx = useRef<() => BookingCtx>(() => {
    throw new Error('not connected');
  });
  const roomLog = useRef<() => KernelEvent[]>(() => {
    throw new Error('not connected');
  });
  const put = useCallback(async (path: string, data: Record<string, unknown>) => {
    if (!queue.current) throw new Error('not connected');
    // nothing is written on live while the clock is set, so a live `recordedAt` is always the real time (#1378)
    const clockNo = clock.liveClockRefusal(currentBranch() ? 'sandbox' : wsRef.current); // a branch writes only to itself
    if (clockNo) throw new clock.ClockRefused(clockNo);
    const pastNo = tm.pastRefusal(); // nothing is written while looking at an earlier day (#1379)
    if (pastNo) throw new clock.ClockRefused(pastNo);
    // Shared stores cannot enforce this event yet; neither direct nor batch writes may submit it.
    const document = data as { kind?: string; event?: { type?: string }; events?: { type?: string }[] };
    const pending = document.kind === 'event' ? [document.event] : document.kind === 'batch' ? document.events ?? [] : [];
    if (backend?.mode !== 'local' && pending.some(e => e?.type === 'EMISSION_FACTOR_SET'))
      throw new Error('Emission factors are available only in local storage until shared permissions are enforced.');
    // role permissions, action by action: the kernel refuses what the role may not write, whatever the screen did
    // agents (#1181): what a desk or a stopped agent may write is decided from the log, before anything else is looked at.
    // Nothing is awaited between the checks and `held`, so two writes at once cannot both use the last of a limit
    const written = pending as KernelEvent[];
    const sharedNo = tm.sharedClockRefusal(written); // Evolution's events reach live too: never on a set clock
    if (sharedNo) throw new clock.ClockRefused(sharedNo);
    // The checks that load on demand (#2123) load here, before the checks below, so nothing is awaited
    // between those checks and `held`. If one cannot load (the connection has gone, or this tab was left
    // open over a new version), the write stops here with a plain message: no check is skipped, and
    // nothing is written or held.
    let negotiation: typeof import('./negotiation') | null;
    let liveprice: typeof import('./liveprice');
    let credit: typeof import('./credit');
    let taught: typeof import('./agents/taught') | null = null;
    let dutyMods: Awaited<ReturnType<typeof loadDuties>> | null = null;
    const byAgent = isAgentDoc(written);
    try {
      // a taught routine (#1190) is written only as its own code writes it now, test on past cases included
      if (isTaughtDoc(written)) taught = await import('./agents/taught');
      // the Carrier desk's counter-offers (#1185), beside the other loads
      negotiation = pending.some(isNegotiationEvent) ? await import('./negotiation') : null;
      // the Live made-up-price guard (#1513), on every write, so the guard below runs exactly as now
      liveprice = await import('./liveprice');
      // the dispute-credit guard (#1590), on every write
      credit = await import('./credit');
      if (byAgent) dutyMods = await loadDuties(dutiesIn(written));
    } catch {
      throw new Error('That could not be saved: part of the app did not load, so nothing was written. Check your connection, reload the page, and try again.');
    }
    taught?.guardTaught(written, teachCtx.current());
    if (byAgent) guardAgents(written, dutyMods!, gateCtx.current());
    if (written.length) guardStopped(written, () => bookOf(gateCtx.current().facts));
    const no = refused(roleRef.current, byAgent ? { kind: 'batch', events: personsEvents(written) } : (data as Parameters<typeof refused>[1]));
    if (no) throw new RoleError(no.type, roleRef.current, roleForEvent(no));
    // the booking agent's limits (#1173): a booking event is written only when the log and the limits allow exactly it
    const booking = pending.some((e) => isBookingEvent(e) || isNegotiationEvent(e));
    if (booking) {
      // every negotiation event is still checked exactly as now, in the same order, before it is written
      guardBooking(pending as KernelEvent[], bookingCtx.current());
      // the approval beside a counter-offer has passed the agents' gate above
      negotiation?.guardNegotiation(pending as KernelEvent[], bookingCtx.current(), (e) => e.type === 'AGENT_DECIDED' || e.type === 'AGENT_DONE');
    }
    liveprice.guardLivePrices(written, () => bookingCtx.current(), wsRef.current); // Live: no price from a formula (#1513)
    guardAutopilot(written, () => bookingCtx.current()); // the autopilot is held to the same limits and record (#1209)
    credit.guardCredits(written, () => roomLog.current()); // a credit is never more than its bill (#1590)
    guardRoom(written, () => roomLog.current(), clock.now(), wsRef.current, () => bookingCtx.current().me); // the ops room's ceiling and Live approval (#1395, #1573)
    const aloneInr = guardShared(written, () => roomLog.current(), clock.now(), wsRef.current, guardedRef.current); // and the one limit every agent shares (#1459)
    // a live event document has its own path, so the sandbox and live copies of one event never share one (#303)
    // a batch too big for one shared-store document goes as parts that each fit (#918)
    const q = queue.current;
    // held from here, before the write lands, so the next step counts this one against the limits
    const whole = byAgent || booking || written.some((e) => e.type === 'TENDER_SENT' && e.actor === 'system'); // the autopilot's too
    const mine = written.filter((e) => whole || e.type === 'AGENT_SHARED_LIMIT_SET' || e.type === 'OPS_PLAN' || e.type === 'OPS_PLAN_DECIDED' || e.type === 'OPS_ACTED_ALONE' || e.type === 'OPS_LIMITS_SET' || e.type === 'MITIGATION').map((event) => ({ ws: wsRef.current, event }));
    if (mine.length) held.current = [...held.current, ...mine];
    try {
      const parts = fitDoc(workspacePath(path, wsRef.current), stampWorkspace(path, data, wsRef.current));
      // a live document with a step taken alone says what it adds, for the database's own check of the shared limit (#1464)
      await Promise.all((wsRef.current === 'live' ? stampShared(parts, aloneInr) : parts).map((d) => q.put(d.path, d.data)));
    } catch (e) {
      if (mine.length) held.current = held.current.filter((x) => !mine.includes(x));
      throw e;
    }
  }, [backend]);

  const writeEvent = useCallback(
    async (e: KernelEvent) => {
      await put(`events/${e.id}`, { kind: 'event', event: e } as unknown as Record<string, unknown>);
    },
    [put],
  );

  const base = (shipmentId: string, aggregateId: string) => {
    const t = clock.now();
    return { aggregateId, shipmentId, occurredAt: t, recordedAt: t, source: 'manual' as const, actor: me };
  };

  const ack = useCallback(
    (excId: string, shipmentId: string) => writeEvent({ ...base(shipmentId, excId), id: evtId('manual', excId, 'ACK', me), type: 'EXC_ACK', exceptionId: excId }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const assign = useCallback(
    (excId: string, shipmentId: string, who: string) =>
      writeEvent({ ...base(shipmentId, excId), id: evtId('manual', excId, 'ASSIGN', who, clock.now()), type: 'EXC_ASSIGN', exceptionId: excId, assignee: who }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const comment = useCallback(
    (excId: string, shipmentId: string, text: string) =>
      writeEvent({ ...base(shipmentId, excId), id: evtId('manual', excId, 'C', me, clock.now()), type: 'EXC_COMMENT', exceptionId: excId, text: text.slice(0, 2000) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const resolve = useCallback(
    (excId: string, shipmentId: string, reason: ResolutionCode, text?: string) =>
      writeEvent({ ...base(shipmentId, excId), id: evtId('manual', excId, 'RES', me, clock.now()), type: 'EXC_RESOLVE', exceptionId: excId, reason, text: text?.slice(0, 2000) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );

  // ---- simulator ----
  const simGenerate = useCallback(
    async (n: number, onProgress?: (done: number) => void, historyDays = 0) => {
      if (wsRef.current === 'live') throw new Error('The simulator only runs in the sandbox workspace.');
      const { papersFor } = await import('./practicepapers'); // on demand (#2123): only the simulator writes practice papers
      const shipper = practiceShipperPlanning({ canSimulate: wsRef.current === 'sandbox', kind: practiceKindRef.current }); // the practice shipper (#494)
      const t = clock.now();
      const batchSeed = newBatchSeed(shipments.size, n, historyDays);
      const startNo = shipments.size + 1;
      let done = 0;
      const jobs: Promise<void>[] = [];
      for (let i = 0; i < n; i++) {
        const { id, plan, createdAt } = makePlan(i, batchSeed, t, historyDays, undefined, shipper);
        const d = new Date(createdAt);
        plan.ref = `${shipper?.refPrefix ?? '4PL'}-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(startNo + i).padStart(4, '0')}`;
        const created = creationEvent(id, plan, createdAt);
        const fake = project([created], t).get(id)!;
        const due = dueEvents(fake, new Set(), t);
        const batch: StoredDoc = { kind: 'batch', source: 'sim', label: `Simulated shipment ${plan.ref}`, events: [created, ...due, ...papersFor(id, plan, due, createdAt, t)] };
        jobs.push(
          put(`events/bat_${hash(id + ':seed')}`, batch as unknown as Record<string, unknown>).then(() => {
            done++;
            onProgress?.(done);
          }),
        );
      }
      await Promise.all(jobs);
    },
    [put, shipments.size],
  );

  const simScale = useCallback(
    async (n: number, historyDays: number, onProgress?: (done: number) => void) => {
      if (wsRef.current === 'live') throw new Error('The simulator only runs in the sandbox workspace.');
      const { papersFor } = await import('./practicepapers'); // on demand (#2123), as above
      const shipper = practiceShipperPlanning({ canSimulate: wsRef.current === 'sandbox', kind: practiceKindRef.current }); // the practice shipper (#494)
      const t = clock.now();
      const batchSeed = newBatchSeed(shipments.size, n, historyDays);
      const startNo = shipments.size + 1;
      let chunk: KernelEvent[] = [];
      let pending: Promise<void>[] = [];
      let first = 0;
      for (let i = 0; i < n; i++) {
        const { id, plan, createdAt } = makePlan(i, batchSeed, t, historyDays, undefined, shipper);
        const d = new Date(createdAt);
        plan.ref = `${shipper?.refPrefix ?? '4PL'}-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(startNo + i).padStart(5, '0')}`;
        const created = creationEvent(id, plan, createdAt);
        const fake = project([created], t).get(id)!;
        const due = dueEvents(fake, new Set(), t);
        chunk.push(created, ...due, ...papersFor(id, plan, due, createdAt, t));
        if ((i + 1) % 20 === 0 || i === n - 1) {
          pending.push(put(`events/bat_${hash(`${batchSeed}:${first}`)}`, { kind: 'batch', source: 'sim', label: `Scale test, shipments ${first + 1} to ${i + 1}`, events: chunk } as unknown as Record<string, unknown>));
          chunk = [];
          first = i + 1;
        }
        // write in groups of 2,000 shipments: every write burst makes every screen recompute, so fewer bursts load faster
        if ((i + 1) % 2000 === 0 || i === n - 1) {
          await Promise.all(pending);
          pending = [];
          onProgress?.(i + 1);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    },
    [put, shipments.size],
  );
  const bookLoadWith = useCallback(
    async (load: LoadState, orders: Map<string, OrderState>, shipCount: number, actor: string, source: KernelEvent['source']) => {
      await planGate.current('shipment');
      const t = clock.now();
      const sid = `S${hash(`load:${load.id}`).slice(0, 9).toUpperCase()}`;
      const seed = Number.parseInt(hash(`seed:${load.id}`).slice(0, 8), 36) >>> 0;
      const start = Math.max(load.startAt, t + 2 * H);
      const { legs, refs } = bookLegs(load.laneId, start, load.legs.map((l) => l.accepted?.partyId ?? ''), seed, load.equipment.type);
      const os = load.orderIds.map((id) => orders.get(id)).filter(Boolean) as OrderState[];
      const d = new Date(t);
      // the lane template fills in vessel, container and bill numbers for practice data; a live booking
      // must not carry made-up references, so they are left for the team to add
      const real = wsRef.current === 'live';
      if (real) for (const l of legs) l.details = l.details.equipment ? { equipment: l.details.equipment } : {};
      const plan = {
        ref: `4PL-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(shipCount + 1).padStart(4, '0')}`,
        clientId: load.clientId,
        origin: legs[0].from,
        destination: legs[legs.length - 1].to,
        incoterm: os[0]?.incoterm ?? 'DAP',
        refs: { ...(real ? {} : refs), PO: os.map((o) => o.ref).join(', '), Load: load.ref },
        legs,
        weightKg: Math.round(load.weightKg),
        pieces: os.reduce((a, o) => a + o.lines.reduce((b, l) => b + l.qty, 0), 0),
        sim: load.simulated ? { seed, profile: load.laneId } : undefined,
        // the order lines travel with the shipment, each needed by its order's required date
        lines: os.flatMap((o) => o.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: o.requiredAt, site: o.destination, po: o.ref }))),
      };
      const created = { id: evtId(source, sid, 'CREATED'), aggregateId: sid, shipmentId: sid, type: 'SHIPMENT_CREATED', plan, occurredAt: t, recordedAt: t, source, actor } as KernelEvent;
      await put(`events/${created.id}`, { kind: 'event', event: created } as unknown as Record<string, unknown>);
      const booked = { id: evtId('manual', load.id, 'BOOKED'), aggregateId: load.id, shipmentId: load.id, type: 'LOAD_BOOKED', loadId: load.id, bookedShipmentId: sid, occurredAt: t, recordedAt: t, source, actor } as KernelEvent;
      await put(`events/${booked.id}`, { kind: 'event', event: booked } as unknown as Record<string, unknown>);
      return sid;
    },
    [put],
  );
  const simTick = useCallback(async () => {
    const { paperEvents } = await import('./practicepapers'); // on demand (#2123), as above
    const t = clock.now();
    let written = 0;
    const jobs: Promise<void>[] = [];
    for (const s of shipments.values()) {
      if (!s.plan.sim) continue;
      if (s.actualDelivery && s.podUploaded && t - s.actualDelivery > 3 * D) continue;
      const act = (seq: number, code: MilestoneCode) => s.legs.find((l) => l.seq === seq)?.milestones.find((m) => m.code === code)?.act;
      const due = [...dueEvents(s, eventIds, t), ...paperEvents(s.id, s.plan, act, s.createdAt, t, (id) => eventIds.has(id))].filter((e) => !queued.current.has(e.id));
      if (due.length) {
        due.forEach((e) => queued.current.add(e.id));
        written += due.length;
        const doc: StoredDoc = due.length === 1 ? { kind: 'event', event: due[0] } : { kind: 'batch', source: 'sim', label: `Simulator update ${s.plan.ref}`, events: due };
        const path = due.length === 1 ? `events/${due[0].id}` : `events/bat_${hash(due.map((e) => e.id).sort().join(','))}`;
        jobs.push(put(path, doc as unknown as Record<string, unknown>).catch(() => due.forEach((e) => queued.current.delete(e.id))));
      }
      // telemetry for trucks on the road: one document per shipment, overwritten
      const leg = s.legs.find((l) => l.seq === s.currentLeg);
      if (leg && leg.mode === 'road' && !s.actualDelivery) {
        const dep = leg.milestones[0];
        const end = leg.milestones[leg.milestones.length - 1];
        if (dep.act != null && end.act == null) {
          const slot = Math.floor(t / (2 * H)) * 2 * H;
          const silent = silentWindow(s.plan, leg.seq);
          const prevAt = s.position?.at ?? 0;
          if (slot > prevAt && slot > dep.act && !(silent && slot >= silent[0] && slot <= silent[1])) {
            const total = Math.max(H, (end.est ?? end.plannedAt + (s.predictedEta - s.plannedEta)) - dep.act);
            const p = Math.min(0.97, Math.max(0, (slot - dep.act) / total));
            const A = LOC[leg.from],
              B = LOC[leg.to];
            const tel: Telemetry = { shipmentId: s.id, legSeq: leg.seq, at: slot, lat: A.lat + (B.lat - A.lat) * p, lon: A.lon + (B.lon - A.lon) * p };
            jobs.push(put(`telemetry/${s.id}`, tel as unknown as Record<string, unknown>).catch(() => {}));
          }
        }
      }
    }
    // simulated carriers answer tenders
    for (const tt of ord.tenders) {
      const load = ord.loads.get(tt.loadId);
      if (!load?.simulated || tt.status !== 'sent') continue;
      const leg = load.legs.find((l) => l.seq === tt.legSeq);
      const resp = leg ? simResponse(tt, leg.mode) : null;
      const id = evtId('sim', tt.id, 'RESP');
      if (!resp || resp.at > t || eventIds.has(id) || queued.current.has(id)) continue;
      queued.current.add(id);
      written++;
      const ev = { id, aggregateId: load.id, shipmentId: load.id, type: 'TENDER_RESPONSE', tenderId: tt.id, loadId: load.id, response: resp.response, reason: resp.reason, via: 'sim', occurredAt: resp.at, recordedAt: resp.at, source: 'sim', actor: 'sim' } as KernelEvent;
      jobs.push(put(`events/${id}`, { kind: 'event', event: ev } as unknown as Record<string, unknown>).catch(() => void queued.current.delete(id)));
    }
    // autopilot: cascade to the next carrier, and book once every leg is covered
    for (const load of ord.loads.values()) {
      if (!load.autopilot || load.status === 'Booked' || load.status === 'Cancelled') continue;
      if (load.status === 'Covered') {
        const id = evtId('manual', load.id, 'BOOKED');
        if (autopilotWaits(load, null, bookingCtx.current()).length) continue; // a person books it
        if (!queued.current.has(id)) {
          queued.current.add(id);
          jobs.push(bookLoadWith(load, ord.orders, shipments.size, 'system', 'system').then(() => undefined).catch(() => void queued.current.delete(id)));
        }
        continue;
      }
      for (const leg of load.legs) {
        if (leg.accepted || leg.live) continue;
        const r = nextToTender(load, leg.seq, cards, blockedRef.current, legOffers(load, leg.seq, cards, bookingCtx.current()).ranked); // agreed rates first (#1499)
        if (!r) continue;
        const ev = tenderEvent(load, leg.seq, r, 'system', 'system');
        if (eventIds.has(ev.id) || queued.current.has(ev.id)) continue;
        if (autopilotWaits(load, { legSeq: leg.seq, rateInr: r.rateInr, partyId: r.partyId }, bookingCtx.current()).length) continue; // a person sends it
        queued.current.add(ev.id);
        written++;
        jobs.push(put(`events/${ev.id}`, { kind: 'event', event: ev } as unknown as Record<string, unknown>).catch(() => void queued.current.delete(ev.id)));
      }
    }
    await Promise.all(jobs);
    setLastTick(t);
    return written;
  }, [shipments, eventIds, put, ord, cards, bookLoadWith]);

  const simInject = useCallback(
    async (shipmentId: string, kind: DisruptionKind, hours: number) => {
      const s = shipments.get(shipmentId);
      if (!s) return;
      const leg = s.legs.find((l) => l.seq === s.currentLeg) ?? s.legs[0];
      const notes: Record<string, string> = {
        PORT_CONGESTION: 'Port congestion injected',
        CUSTOMS_HOLD: 'Customs hold injected',
        MISSED_CONNECTION: 'Missed connection injected',
        BREAKDOWN: 'Truck breakdown injected',
        WEATHER: 'Weather delay injected',
        DATA_GAP: 'Data gap injected',
      };
      const t = clock.now();
      await writeEvent({
        id: evtId('sim', shipmentId, 'DIS', kind, t),
        aggregateId: shipmentId,
        shipmentId,
        type: 'DISRUPTION',
        kind,
        legSeq: leg.seq,
        hours,
        note: notes[kind],
        occurredAt: t,
        recordedAt: t,
        source: 'sim',
        actor: me,
      });
      // let the snapshot carry the disruption in, then advance the script
      setTimeout(() => tickRef.current().catch(() => {}), 1500);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shipments, writeEvent, me],
  );

  // the first time the radar warns about a shipment is recorded once, so its SLA clock is the same for everyone
  const raisedSent = useRef(new Set<string>());
  useEffect(() => {
    if (!canWrite || status !== 'ready' || viewAt !== null) return; // nothing is written in the past view (#1379)
    const fresh = radarHits.filter((h) => !radarRaised.has(`exc:${h.shipmentId}:RADAR:${h.hit.legSeq}`) && !raisedSent.current.has(`exc:${h.shipmentId}:RADAR:${h.hit.legSeq}`)).slice(0, 40);
    if (!fresh.length) return;
    const t = clock.now();
    for (const h of fresh) {
      const exceptionId = `exc:${h.shipmentId}:RADAR:${h.hit.legSeq}`;
      raisedSent.current.add(exceptionId);
      writeEvent({ id: evtId('radar', exceptionId), aggregateId: exceptionId, shipmentId: h.shipmentId, type: 'RADAR_RAISED', exceptionId, occurredAt: t, recordedAt: t, source: 'system', actor: 'system' } as KernelEvent).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [radarHits, canWrite, status, viewAt]);

  // ---- keeping what was predicted (#1447): the page writes each prediction and first invoice
  // judgement once, in the sandbox and in Live; deterministic ids make a repeat harmless. The
  // scheduled worker writing the same events is the code session's half.
  const keptSent = useRef(new Set<string>());
  useEffect(() => {
    if (!canWrite || status !== 'ready' || viewAt !== null) return;
    const now = clock.now();
    let live = true;
    void (async () => {
    const { duePredictions, invoiceJudgedEvent, predictionsKeptEvent, projectJudged, projectKept } = await import('./predkeep'); // on demand (#2123): only this keeping effect needs it in the kernel
    if (!live) return;
    const due = duePredictions(shipments.values(), projectKept(events), now).filter((k) => !keptSent.current.has(k.id));
    if (due.length) void (async () => {
      // conformal.ts pulls in metrics.ts, which loads with the screens that need it, not the first screen
      const { adaptive, calibrationErrors, COVERAGE, rangeFor } = await import('./conformal');
      const delivered = [...shipments.values(), ...archived.values()].filter((s) => s.actualDelivery != null);
      const cal = delivered.length && delivered.length <= 1500 ? adaptive(calibrationErrors(delivered, (evs, asOf) => [...project(evs, now, asOf).values()][0])).cal : null;
      const withRange = duePredictions(shipments.values(), projectKept(events), now, (s) => {
        const r = cal ? rangeFor(s, cal, now) : null;
        return r ? { lo: r.lo, hi: r.hi, coverage: COVERAGE } : null;
      }).filter((k) => !keptSent.current.has(k.id));
      const ev = predictionsKeptEvent(withRange.slice(0, 200), now);
      if (ev) {
        withRange.slice(0, 200).forEach((k) => keptSent.current.add(k.id));
        writeEvent(ev).catch(() => withRange.slice(0, 200).forEach((k) => keptSent.current.delete(k.id)));
      }
    })();
    const judged = projectJudged(events);
    for (const inv of audit.invoices.filter((i) => !judged.has(i.id) && !keptSent.current.has(`judged|${i.id}`)).slice(0, 40)) {
      keptSent.current.add(`judged|${inv.id}`);
      writeEvent(invoiceJudgedEvent(inv, audit.contractFor, fxRate(inv.ccy), now)).catch(() => keptSent.current.delete(`judged|${inv.id}`));
    }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shipments, archived, audit, events, canWrite, status, viewAt]);

  // ---- ops room: plans are events; approving one orders its levers and takes ownership of its exceptions ----
  const agentBook = useProjection(vk(AGENT_EVENT_TYPES), () => projectAgents(events));
  const plans = useProjection(vk(['OPS_PLAN','OPS_PLAN_DECIDED']), () => projectPlans(events));
  const reviews = useProjection(vk(['OPS_REVIEWED']), () => projectReviews(events));
  // record a plan's review once it is final: a deterministic id makes a repeat by another viewer harmless
  useEffect(() => {
    if (status !== 'ready' || !canWrite || viewAt !== null) return; // nothing is written in the past view (#1379)
    const now = clock.now();
    const all = archived.size ? new Map([...archived, ...shipments]) : shipments;
    for (const p of plans) {
      if (!p.decided || reviews.has(p.id)) continue;
      const r = reviewPlan(p, all, (s) => shipSla(s).etaDriftH, now);
      if (!r?.final) continue;
      writeEvent({ id: reviewEventId(p.id), aggregateId: p.id, shipmentId: '_ops', type: 'OPS_REVIEWED', planId: p.id, review: toRecord(r), occurredAt: now, recordedAt: now, source: 'system', actor: 'system' } as KernelEvent).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, canWrite, plans, reviews, shipments, archived, viewAt]);

  // ---- team master data, handover, watching ----
  const work = useProjection(vk(['HANDOVER_READ','SHIFT_HANDOVER','SHIPMENT_WATCH'], me), () => projectWork(events, me));
  const refEvent = (key: string) => {
    const t = clock.now();
    return { id: evtId('manual', 'ref', key, t), aggregateId: '_ref', shipmentId: '_ref', occurredAt: t, recordedAt: t, source: 'manual' as const, actor: me };
  };
  const saveClient = (client: Client, removed = false) => writeEvent({ ...refEvent(`c:${client.id}`), type: 'REF_CLIENT_SET', client, ...(removed ? { removed } : {}) });
  const saveParty = (party: Party, removed = false) => writeEvent({ ...refEvent(`p:${party.id}`), type: 'REF_PARTY_SET', party, ...(removed ? { removed } : {}) });
  const saveLocation = (location: Location, removed = false) => writeEvent({ ...refEvent(`l:${location.id}`), type: 'REF_LOCATION_SET', location, ...(removed ? { removed } : {}) });
  const saveLane = async (lane: Lane, removed = false) => {
    const errs = removed ? [] : laneErrors(lane);
    if (errs.length) throw new Error(errs.join(' '));
    return writeEvent({ ...refEvent(`lane:${lane.id}`), type: 'REF_LANE_SET', lane, ...(removed ? { removed } : {}) });
  };
  const workEvent = (key: string) => {
    const t = clock.now();
    return { id: evtId('manual', 'work', key, me, t), aggregateId: '_work', shipmentId: '_work', occurredAt: t, recordedAt: t, source: 'manual' as const, actor: me };
  };
  const handOver = (text: string, open: { mine: number; pastSla: number; team: number }, to?: string) => {
    const b = workEvent('handover');
    return writeEvent({ ...b, type: 'SHIFT_HANDOVER', handoverId: hash(b.id).slice(0, 10), text, open, ...(to ? { to } : {}) });
  };
  const people: Person[] = useMemo(() => (members ? members : peopleFromLog(events, me, (id) => names[id] || 'Teammate')), [members, events, me, names]);
  const mentionCandidates = useMemo(() => mentionable(people).filter((p) => p.id !== me), [people, me]);
  const myMentions = useMemo(() => mentionsFor(notes, me, { unopened: true }), [notes, me]);
  const noteEvent = (noteId: string, key: string) => {
    const t = clock.now();
    return { id: evtId('manual', 'note', noteId, key, me, t), aggregateId: noteAggregate(noteId), shipmentId: NOTE_SHIPMENT, occurredAt: t, recordedAt: t, source: 'manual' as const, actor: me };
  };
  const addNote = async (target: NoteTarget, text: string, mentions: string[]) => {
    const errs = noteErrors(text, mentions, members ?? undefined);
    if (errs.length) throw new Error(errs.join(' '));
    const noteId = hash(`${me}:${target.kind}:${target.id}:${clock.now()}:${text}`).slice(0, 12);
    await writeEvent({ ...noteEvent(noteId, 'add'), type: 'NOTE_ADDED', noteId, target: { kind: target.kind, id: target.id }, text: text.trim(), mentions: [...new Set(mentions)].filter((m) => m !== me) });
    return noteId;
  };
  const editNote = async (noteId: string, text: string, mentions: string[]) => {
    const n = notes.get(noteId);
    if (!n) throw new Error('That note is not there any more.');
    if (n.by !== me) throw new Error('Only the person who wrote a note can edit it.');
    const errs = noteErrors(text, mentions, members ?? undefined);
    if (errs.length) throw new Error(errs.join(' '));
    await writeEvent({ ...noteEvent(noteId, 'edit'), type: 'NOTE_EDITED', noteId, text: text.trim(), mentions: [...new Set(mentions)].filter((m) => m !== me) });
  };
  // one per person and note: opening it again writes the same id, which is harmless
  const openNote = (noteId: string) => writeEvent({ ...noteEvent(noteId, 'open'), id: evtId('manual', 'note', noteId, 'open', me), type: 'NOTE_OPENED', noteId });
  const markHandoverRead = (id: string) => writeEvent({ ...workEvent(`read:${id}`), id: evtId('manual', 'work', 'read', id, me), type: 'HANDOVER_READ', handoverId: id });
  const recordEmptyRelease = (shipmentId: string, legSeq: number, at: number) => {
    const t = clock.now();
    if (!Number.isFinite(at) || at > t) throw new Error('Enter the actual empty release time.');
    return writeEvent({ id: evtId('manual', shipmentId, 'EMPTY_RELEASED', legSeq), aggregateId: shipmentId, shipmentId, type: 'CONTAINER_EMPTY_RELEASED', legSeq, at, occurredAt: at, recordedAt: t, source: 'manual', actor: me });
  };
  const decideDamage = async (shipmentId: string, captureId: string, damaged: boolean, note?: string) => {
    const s = shipments.get(shipmentId);
    if (!s) throw new Error('No such shipment.');
    const text = note?.trim() || undefined;
    const err = damageError(s, captureId, text);
    if (err) throw new Error(err);
    const cap = s.events.find((e) => e.type === 'POD_CAPTURED' && e.captureId === captureId) as Extract<KernelEvent, { type: 'POD_CAPTURED' }>;
    const t = clock.now();
    await writeEvent({ id: evtId('manual', shipmentId, 'DAMAGE', captureId, t), aggregateId: shipmentId, shipmentId, type: 'DAMAGE_DECIDED', captureId, legSeq: cap.legSeq, damaged, ...(text ? { note: text } : {}), occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
  };
  const suggestDamage = async (shipmentId: string, captureId: string) => {
    const s = shipments.get(shipmentId);
    if (!s) throw new Error('No such shipment.');
    const err = damageError(s, captureId, undefined);
    if (err) throw new Error(err);
    const cap = s.events.find((e) => e.type === 'POD_CAPTURED' && e.captureId === captureId) as Extract<KernelEvent, { type: 'POD_CAPTURED' }>;
    const { isSamplePhoto, samplePhotoBlob } = await import('./samplephotos'); // on demand (#2123): only a damage suggestion or the sandbox needs sample photos
    const sample = isSamplePhoto(cap.photo.path);
    if (!sample && !backend?.pod) return ruleSuggestion("the photo is in the team's private storage, which this view cannot open");
    let g: DamageSuggestion;
    try {
      let photo: Blob | null;
      if (sample) photo = await samplePhotoBlob(cap.photo.path);
      else {
        const r = await fetch(await backend!.pod!.fileUrl(cap.photo.path));
        if (!r.ok) throw new Error(`the photo could not be opened (${r.status})`);
        photo = await r.blob();
      }
      if (!photo) throw new Error('the photo could not be opened');
      g = await claudeDamage(photo);
    } catch (e) {
      return ruleSuggestion(e instanceof AiError || e instanceof Error ? e.message : String(e));
    }
    const t = clock.now();
    // one suggestion per photo and prompt: asking again for the same photo writes nothing new
    await writeEvent({ id: evtId('manual', shipmentId, 'DAMAGE_SUGGESTED', captureId, cap.photo.sha256, DAMAGE_PROMPT_VERSION), aggregateId: shipmentId, shipmentId, type: 'DAMAGE_SUGGESTED', captureId, legSeq: cap.legSeq, damaged: g.damaged, confidence: g.confidence, reason: g.reason, by: 'claude', promptVersion: DAMAGE_PROMPT_VERSION, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    return { suggestion: g, text: suggestionText(g) };
  };
  // sample driver photos on a practice shipment (#954): the sandbox only, never the live workspace (rule 6)
  const attachSamplePhotos = async (shipmentId: string) => {
    if (wsRef.current !== 'sandbox') throw new Error('Sample photos are for practice shipments in the sandbox only.');
    const s = shipments.get(shipmentId);
    if (!s) throw new Error('No such shipment.');
    const { samplePhotoEvents } = await import('./samplephotos'); // on demand (#2123), as above
    const evs = samplePhotoEvents({ canSimulate: wsRef.current === 'sandbox', ship: s, now: clock.now() });
    if (!evs.length) throw new Error('Sample photos are for practice shipments only.');
    await putBatch(evs, 'sim', 'sample driver photos');
    return evs.length;
  };
  const addPracticePrices = async () => {
    if (wsRef.current !== 'sandbox') throw new Error('Practice prices can be added in the sandbox only.');
    const { practicePrices } = await import('./mlratepractice'); // on demand (#2123): only this sandbox seeding needs it
    if (wsRef.current !== 'sandbox') throw new Error('Practice prices can be added in the sandbox only.');
    const evs = practicePrices(clock.now());
    await putBatch(evs, 'sim', 'practice lane prices');
    return evs.length;
  };
  const recordReturn = (shipmentId: string, legSeq: number, at: number) => {
    const t = clock.now();
    return writeEvent({ id: evtId('manual', shipmentId, 'RETURNED', legSeq), aggregateId: shipmentId, shipmentId, type: 'CONTAINER_RETURNED', legSeq, at, occurredAt: at, recordedAt: t, source: 'manual', actor: me });
  };
  const recordRelease = (shipmentId: string, legSeq: number, at: number, ref?: string) => {
    const t = clock.now();
    return writeEvent({ id: evtId('manual', shipmentId, 'RELEASED', legSeq, at), aggregateId: shipmentId, shipmentId, type: 'CONTAINER_RELEASED', legSeq, at, ...(ref?.trim() ? { ref: ref.trim().slice(0, 60) } : {}), occurredAt: at, recordedAt: t, source: 'manual', actor: me });
  };
  const setSensorLimits = (scope: 'shipment' | 'client', key: string, limits: SensorLimits | null) => {
    const t = clock.now();
    const sid = scope === 'client' ? '_sensor' : key;
    return writeEvent({ id: evtId('manual', 'sensor', scope, key, t), aggregateId: scope === 'client' ? `_sensor:${key}` : key, shipmentId: sid, type: 'SENSOR_LIMITS_SET', scope, key, limits: limits ? cleanLimits(limits) : null, occurredAt: t, recordedAt: t, source: 'manual', actor: me });
  };
  const simSensors = async () => {
    if (wsRef.current === 'live') throw new Error('Sample sensor readings are for the sandbox only.');
    const t = clock.now();
    let n = 0;
    if (!CLIENT_SENSOR_LIMITS[SAMPLE_LIMITS.clientId]) await setSensorLimits('client', SAMPLE_LIMITS.clientId, SAMPLE_LIMITS.limits);
    // the dozen most recently started practice shipments of the sample client: enough to see, small enough to keep
    const started = (x: ShipmentState) => x.legs[0]?.milestones[0]?.act ?? null;
    const pick = [...shipments.values()].filter((x) => x.plan.sim && x.plan.clientId === SAMPLE_LIMITS.clientId && started(x) != null).sort((a, b) => started(b)! - started(a)!).slice(0, 12);
    for (const s of pick) {
      const evs = sampleReadings(s, t).map(
        (b) => ({ id: readingsId(s.id, b.deviceId, b.readings), aggregateId: s.id, shipmentId: s.id, type: 'SENSOR_READINGS', deviceId: b.deviceId, provider: 'sample', readings: b.readings, occurredAt: b.readings.t[0], recordedAt: b.recordedAt, source: 'sensor', actor: `sensor:${b.deviceId}` }) as KernelEvent,
      );
      if (!evs.length) continue;
      n += evs.reduce((a, e) => a + (e.type === 'SENSOR_READINGS' ? e.readings.t.length : 0), 0);
      // one document per shipment, a day of readings to an event, as a tracker would upload them
      for (let i = 0; i < evs.length; i += 10) {
        const chunk = evs.slice(i, i + 10);
        const doc: StoredDoc = { kind: 'batch', source: 'sensor', label: `Sample sensor readings ${s.plan.ref}`, events: chunk };
        await put(`events/bat_${hash(chunk.map((e) => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
      }
    }
    return n;
  };
  const practiceFeeds = async () => {
    if (wsRef.current === 'live') throw new Error('Practice feeds are for the sandbox only.');
    const events = (await import('./practicefeeds')).practiceFeedEvents(clock.now(), me);
    const doc: StoredDoc = { kind: 'batch', source: 'sim', label: 'Practice feeds', events };
    await put(`events/bat_${hash(events.map((e) => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
  };
  const billEvent = (key: string) => {
    const t = clock.now();
    return { id: evtId('manual', 'billing', key, t), aggregateId: '_billing', shipmentId: '_billing', occurredAt: t, recordedAt: t, source: 'manual' as const, actor: me };
  };
  const saveClientRate = (rate: ClientRate, removed = false) => writeEvent({ ...billEvent(`rate:${rate.id}`), type: 'CLIENT_RATE_SET', rate, ...(removed ? { removed } : {}) });
  const raiseCreditNote = async (invoiceId: string, amountInr: number, reason: string) => {
    const inv = billing.invoices.find((i) => i.id === invoiceId);
    const amt = Math.round(amountInr * 100) / 100;
    const err = creditErrors(inv, amt, reason);
    if (err.length || !inv) return err;
    const n = inv.credits.length + 1;
    // a credit note follows its invoice's split (#384); an invoice drafted before keeps its flat rate
    const gst = creditSplit(inv, amt);
    // VAT or sales tax follows its invoice the same way (#559)
    const tax = inv.tax ? creditTax(inv.tax, amt) : undefined;
    const gstInr = tax ? collectedTax(tax) : gst ? collected(gst) : Math.round(amt * inv.gstPct) / 100;
    const id = `CN${hash(`${invoiceId}:${n}:${clock.now()}`).slice(0, 9).toUpperCase()}`;
    await writeEvent({ ...billEvent(`credit:${id}`), type: 'CLIENT_CREDIT_DRAFTED', note: { id, number: `CN-${inv.number.replace(/^INV-/, '')}-${n}`, invoiceId, clientId: inv.clientId, amountInr: amt, gstInr, totalInr: Math.round((amt + gstInr) * 100) / 100, reason: reason.trim().slice(0, 300), ...(gst ? { gst } : {}), ...(tax ? { tax } : {}) } });
    return [];
  };
  // the entity outside India that bills a client, if any (#559); none means GST from the home entity, as before
  const marketFor = (clientId: string): MarketContext | undefined => {
    const c = CLIENT[clientId];
    const entity = entityForClient(taxMarkets, clientId, c);
    return entity ? { entity, recipient: { country: c?.country, taxId: c?.taxId, region: c?.region }, settings: taxMarkets, sampleOk: wsRef.current === 'sandbox' } : undefined;
  };
  const draftGainshareInvoice = async (clientId: string, month: string, lines: InvoiceLineOut[]) => {
    if (!lines.length || lines.some((l) => !l.shipmentId.startsWith(`gainshare:${clientId}:${month}:`) || billing.billed.has(l.shipmentId) || !(l.amountInr > 0))) return null;
    const b = billEvent(`gainshare:${clientId}:${month}`);
    const [y, m] = month.split('-').map(Number);
    const inv = draftInvoice([], clientId, Date.UTC(y, m - 1, 1), Date.UTC(y, m, 1), gstSettings.sacRates['9967'] ?? 18, billing.invoices.filter((i) => i.clientId === clientId).length + 1, `CI${hash(b.id).slice(0, 9).toUpperCase()}`, lines, { supplier: gstSettings, recipient: CLIENT[clientId] ?? {}, settings: gstSettings }, marketFor(clientId));
    if (!inv) return null;
    await writeEvent({ ...b, type: 'CLIENT_INVOICE_DRAFTED', invoice: inv });
    return inv.id;
  };
  const decideCreditNote = (creditId: string, decision: 'approved' | 'void') => writeEvent({ ...billEvent(`cdec:${creditId}:${decision}`), type: 'CLIENT_CREDIT_DECIDED', creditId, decision });
  const draftClientInvoice = async (clientId: string, from: number, to: number, gstPct: number, options?: DraftInvoiceOptions) => {
    const { invoiceLines: returnInvoiceLines, projectGoodsReturns } = await import('./returns'); // on demand (#2123): only drafting a client invoice needs returns in the kernel
    const b = billEvent(`inv:${clientId}`);
    const rows = [...new Map([...archived, ...shipments]).values()].map(billRow);
    const rets = returnInvoiceLines(projectGoodsReturns(events, clock.now()), clientId, from, to, billing.billed, (sid) => (shipments.get(sid) ?? archived.get(sid))?.plan.ref ?? sid);
    const pass = passThroughLines(audit.invoices, clientId, new Set(clientContracts.get(clientId)?.terms.passThrough ?? []), to, (sid) => shipments.get(sid) ?? archived.get(sid), billing.billed);
    const inv = draftInvoice(rows, clientId, from, to, gstPct, billing.invoices.filter((i) => i.clientId === clientId).length + 1, `CI${hash(b.id).slice(0, 9).toUpperCase()}`, [...rets, ...pass], { supplier: gstSettings, recipient: CLIENT[clientId] ?? {}, settings: gstSettings }, marketFor(clientId), options);
    if (!inv) return null;
    await writeEvent({ ...b, type: 'CLIENT_INVOICE_DRAFTED', invoice: inv });
    return inv.id;
  };
  const saveGstSettings = (settings: GstSettings) => writeEvent({ ...billEvent('gst'), type: 'GST_SETTINGS_SET', settings: cleanGstSettings(settings) });
  // approving an invoice is a person's decision: it is what goes to the client
  const decideClientInvoice = async (invoiceId: string, decision: 'approved' | 'void') => {
    // an invoice whose tax rate is not on record cannot be approved (#559)
    if (decision === 'approved' && billing.invoices.find((i) => i.id === invoiceId)?.tax?.missingRate) throw new Error('A tax rate is missing on this invoice: set it under Tax by country, then draft it again.');
    return writeDecision(invoiceId, decision);
  };
  const writeDecision = (invoiceId: string, decision: 'approved' | 'void') => writeEvent({ ...billEvent(`dec:${invoiceId}:${decision}`), type: 'CLIENT_INVOICE_DECIDED', invoiceId, decision });
  const createShipment = async (n: NewShipment) => {
    await planGate.current('shipment');
    const t = clock.now();
    const sid = `S${hash(`manual:${me}:${t}:${n.clientId}`).slice(0, 9).toUpperCase()}`;
    const legs = manualLegs(n.legs);
    const d = new Date(t);
    const plan = {
      ref: `4PL-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(shipments.size + archived.size + 1).padStart(4, '0')}`,
      clientId: n.clientId,
      origin: legs[0].from,
      destination: legs[legs.length - 1].to,
      incoterm: n.incoterm,
      refs: Object.fromEntries(Object.entries(n.refs).filter(([, v]) => v.trim()).map(([a, b]) => [a, b.trim()])),
      legs,
      weightKg: Math.round(n.weightKg),
      pieces: Math.max(1, Math.round(n.pieces || 1)),
      lines: n.lines?.length ? n.lines.map((l) => ({ ...l, sku: l.sku.trim(), description: l.description.trim(), po: l.po?.trim() || undefined })) : undefined,
    };
    await writeEvent({ id: evtId('manual', sid, 'CREATED'), aggregateId: sid, shipmentId: sid, type: 'SHIPMENT_CREATED', plan, occurredAt: t, recordedAt: t, source: 'manual', actor: me });
    return sid;
  };
  const importShipments = async (build: (ctx: { now: number; me: string; count: number }) => KernelEvent[], label: string) => {
    const evs = build({ now: clock.now(), me, count: shipments.size + archived.size });
    const adding = evs.filter((e) => e.type === 'SHIPMENT_CREATED').length;
    if (adding) await planGate.current('shipment', adding);
    await putBatch(evs, 'csv', label);
    return evs.length;
  };
  const setShipmentRef = (shipmentId: string, key: string, value: string) => {
    const t = clock.now();
    return writeEvent({ id: evtId('manual', shipmentId, 'REF', key, t), aggregateId: shipmentId, shipmentId, type: 'SHIPMENT_REF_SET', key, value, occurredAt: t, recordedAt: t, source: 'manual', actor: me });
  };
  const recordEway: KernelApi['recordEway'] = async (shipmentId, legSeq, x, from) => {
    const t = clock.now();
    const { checkEway, ewayDigits } = await import('./eway');
    const { errors } = checkEway(shipments.get(shipmentId)?.legs.find((l) => l.seq === legSeq), x, t);
    if (errors.length || x.validUntil == null) throw new Error(errors.join(' '));
    const number = ewayDigits(x.number);
    const id = evtId('manual', shipmentId, 'EWAY', String(legSeq), number, x.validUntil, t);
    await writeEvent({ id, aggregateId: shipmentId, shipmentId, type: 'EWAY_BILL_SET', legSeq, number, validUntil: x.validUntil, basis: x.basis.trim().slice(0, 300), ...(from ? { itemId: from.id } : {}), occurredAt: t, recordedAt: t, source: from?.source ?? 'manual', actor: me });
    // an item that held nothing else is done with; one with events still waits for them to be posted
    if (from && from.status === 'pending' && !from.candidates.length) await saveStaging({ ...from, status: 'posted', postedAt: t, postedBy: me, postedEventIds: [id] });
  };
  const recordReceipt = (shipmentId: string, lines: { sku: string; po?: string; qty: number }[], note?: string) => {
    const t = clock.now();
    return writeEvent({ id: evtId('manual', shipmentId, 'RECEIVED', t), aggregateId: shipmentId, shipmentId, type: 'LINES_RECEIVED', lines, note: note?.trim() || undefined, occurredAt: t, recordedAt: t, source: 'manual', actor: me });
  };
  const openClaim = async (c: Omit<Claim, 'id'>) => {
    if (!validClaimAmount(c.amount)) throw new Error('Enter a valid positive claim amount.');
    const t = clock.now();
    const id = `CL${hash(`claim:${c.shipmentId}:${c.legSeq}:${c.kind}:${t}`).slice(0, 8).toUpperCase()}`;
    await writeEvent({ id: evtId('manual', id, 'OPENED'), aggregateId: id, shipmentId: c.shipmentId, type: 'CLAIM_OPENED', claim: { ...c, id }, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    return id;
  };
  const claimStep: KernelApi['claimStep'] = async (claimId, shipmentId, step) => {
    if ('amount' in step && step.amount !== undefined && !validClaimAmount(step.amount))
      throw new Error('Enter a valid positive claim amount.');
    if (step.type === 'CLAIM_SETTLED' && !validClaimAmount(step.recovered, true))
      throw new Error('Enter a valid recovery amount of zero or more.');
    const t = clock.now();
    return writeEvent({ id: evtId('manual', claimId, step.type, t), aggregateId: claimId, shipmentId, claimId, ...step, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
  };
  const setWatch = (shipmentId: string, on: boolean) => writeEvent({ ...workEvent(`watch:${shipmentId}`), type: 'SHIPMENT_WATCH', watchId: shipmentId, on });
  // A newly saved plan can be auto-approved before its store subscription fires.
  const justSaved = useRef<{ plan: PlanState; workspace: typeof workspace } | null>(null);
  const latestPlans = useRef(plans);
  useEffect(() => {
    latestPlans.current = plans;
    const saved = justSaved.current;
    if (saved && (saved.workspace !== workspace || plans.some((p) => p.id === saved.plan.id))) justSaved.current = null;
  }, [plans, workspace]);
  const savePlan = useCallback(
    async (plan: Plan) => {
      const t = clock.now();
      const created = { id: evtId('ops', plan.id), aggregateId: plan.id, shipmentId: '_ops', type: 'OPS_PLAN', plan: JSON.parse(JSON.stringify(plan)), occurredAt: t, recordedAt: t, source: 'system', actor: me } as KernelEvent;
      await writeEvent(created);
      justSaved.current = { plan: projectPlans([created])[0], workspace };
    },
    [writeEvent, me, workspace],
  );
  const decidePlan = useCallback(
    async (plan: Plan, approved: string[], auto: boolean) => {
      if (workspace !== wsRef.current) throw new Error('Workspace changed. Reopen the plan.');
      const current = latestPlans.current.find((p) => p.id === plan.id)
        ?? (auto && justSaved.current?.workspace === workspace && justSaved.current.plan.id === plan.id ? justSaved.current.plan : null);
      if (!current) throw new Error('Plan unavailable. Refresh before approving.');
      // acting alone is checked against the limits and earned kinds in the event log, not what the screen holds (#247)
      const log = roomLog.current();
      const alone = auto ? { limits: projectLimits(log), spentInr: spentAlone(log, clock.now()), sharedLeftInr: sharedLeft(log, clock.now()), earned: earnedKinds(standings(acceptance(decidedMoves(plans, events)), reviews.values(), projectBars(events))) } : undefined;
      const d = decisionEvents(current, approved, shipments, exceptions, me, auto, clock.now(), alone);
      for (const e of d.events) await writeEvent(e);
      const moves = d.moves,
        n = d.exceptions;
      setTimeout(() => tickRef.current().catch(() => {}), 1500);
      return { moves, exceptions: n };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me, shipments, exceptions, events, plans, reviews, workspace],
  );

  const triggerWorldEvent = useCallback(
    async (kind: Shock['kind'], loc: string, days: number, magnitudeH: number, fast = false) => {
      if (wsRef.current === 'live') throw new Error('The simulator only runs in the sandbox workspace.');
      const t = clock.now();
      const overlay: Overlay = { id: hash(`${kind}|${loc}|${t}`).slice(0, 8), kind, loc, start: t, end: t + days * D, magnitudeH, createdAt: t, ...(fast ? { fast: true } : {}) };
      await writeEvent({ id: evtId('sim', 'world', overlay.id), aggregateId: '_world', shipmentId: '_world', type: 'WORLD_EVENT', overlay, occurredAt: t, recordedAt: t, source: 'sim', actor: me } as KernelEvent);
      setTimeout(() => tickRef.current().catch(() => {}), 1500);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const endWorldEvent = useCallback(
    async (id: string) => {
      const t = clock.now();
      await writeEvent({ id: evtId('sim', 'world', id, 'end'), aggregateId: '_world', shipmentId: '_world', type: 'WORLD_EVENT_ENDED', overlayId: id, endedAt: t, occurredAt: t, recordedAt: t, source: 'sim', actor: me } as KernelEvent);
      setTimeout(() => tickRef.current().catch(() => {}), 1500);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );

  // Compaction: fold a finished shipment's event docs into one archive doc, adding to what the archive already
  // holds and never removing another shipment's events or one written after this snapshot (#918, compaction.ts).
  const compact = useCallback(async () => {
    // the event history is append-only for everyone but admins; the shared store refuses it too
    if (!queue.current || !isAdmin) return 0;
    const q = queue.current;
    const open = new Set(exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged').map((x) => x.shipmentId));
    const now = clock.now();
    // the compaction plan (#2123) loads on demand: only an admin compacting reads it, so it does not
    // download with the first screen; the plan is still made from this snapshot at the time above
    const { compactionPlan, removable } = await import('./compaction');
    const plan = compactionPlan({ shipments, docs, archiveDocs, open, billed: new Set(billing.billed.keys()), ws: wsRef.current, now, afterMs: 3 * D });
    const written = new Set<string>();
    let n = 0;
    for (const step of plan.steps) {
      try {
        await put(step.archive.path, step.archive.data);
      } catch {
        continue; // its events stay where they are; one shipment the store refuses must not stop the rest
      }
      written.add(step.shipmentId);
      n++;
      // a document goes once every shipment in it is archived; one the store will not remove stays, nothing is lost
      for (const p of removable(plan, step, written)) await q.remove(p).catch(() => {});
      if (step.live) await q.remove(`telemetry/${step.shipmentId}`).catch(() => {});
    }
    return n;
  }, [shipments, docs, archiveDocs, exceptions, billing, put, isAdmin]);

  // ---- intake ----
  const stagedItems = useMemo(
    () =>
      stagingDocs
        .map((d) => d.data as unknown as StagingItem)
        .filter((x) => x && typeof x.id === 'string' && Array.isArray(x.candidates) && ((x as { ws?: string }).ws === 'live') === (workspace === 'live'))
        .sort((a, b) => b.createdAt - a.createdAt),
    [stagingDocs, workspace],
  );
  const staging = useMemo(() => settledStaging(stagedItems, events), [stagedItems, events]);
  const stage = useCallback(
    async (item: Omit<StagingItem, 'id' | 'createdAt' | 'createdBy' | 'status'>) => {
      const t = clock.now();
      const id = `stg_${hash(`${me}:${t}:${item.label}:${Math.random()}`)}`;
      const full: StagingItem = { ...item, id, createdAt: t, createdBy: me, status: 'pending' };
      await put(`staging/${id}`, JSON.parse(JSON.stringify(full)));
      return id;
    },
    [put, me],
  );
  const saveStaging = useCallback(async (item: StagingItem) => put(`staging/${item.id}`, JSON.parse(JSON.stringify(item))), [put]);
  const postStaging = useCallback(
    async (item: StagingItem, cands: Candidate[]) => {
      const { postingDocs, toEvents } = await import('./intake'); // on demand (#2123): only posting a staged item needs intake in the kernel
      const evs = toEvents(item, cands, me);
      // one document per shipment touched, keyed by its own event ids so two people posting at once both keep theirs (#906)
      for (const { path, doc } of postingDocs(item, evs)) await put(path, doc as unknown as Record<string, unknown>);
      const rest = cands.map((c) => ({ ...c }));
      await saveStaging({ ...item, candidates: rest, status: 'posted', postedAt: clock.now(), postedBy: me, postedEventIds: evs.map((e) => e.id) });
      return evs.length;
    },
    [put, saveStaging, me],
  );
  const rejectStaging = useCallback(async (item: StagingItem) => saveStaging({ ...item, status: 'rejected', postedAt: clock.now(), postedBy: me }), [saveStaging, me]);
  const recordMilestone = useCallback(
    async (shipmentId: string, legSeq: number, code: MilestoneCode, at: number, locationId: string, pod?: boolean) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', shipmentId, legSeq, code, at, me), aggregateId: shipmentId, shipmentId, type: 'MILESTONE', classifier: 'ACT', code, legSeq, at, locationId, pod, occurredAt: at, recordedAt: t, source: 'manual', actor: me });
    },
    [writeEvent, me],
  );
  const logAiDraft = useCallback(
    async (excId: string, shipmentId: string, subject: string, to: string[], gmailDraftId?: string) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', excId, 'AIDRAFT', t), aggregateId: excId, shipmentId, type: 'AI_DRAFT', exceptionId: excId, kind: 'escalation', subject: subject.slice(0, 300), to: to.slice(0, 10), gmailDraftId, promptVersion: 'escalation-v1', occurredAt: t, recordedAt: t, source: 'manual', actor: me });
    },
    [writeEvent, me],
  );

  // ---- orders & tendering ----
  const createOrders = useCallback(
    async (list: Order[], source: 'manual' | 'csv' | 'sim') => {
      const t = clock.now();
      const evs: KernelEvent[] = list.map((o) => ({ id: evtId(source, 'order', o.id), aggregateId: o.id, shipmentId: o.id, type: 'ORDER_CREATED', order: o, occurredAt: t, recordedAt: t, source, actor: me }) as KernelEvent);
      for (let i = 0; i < evs.length; i += 40) {
        const chunk = evs.slice(i, i + 40);
        const doc: StoredDoc = { kind: 'batch', source, label: `${chunk.length} orders`, events: chunk };
        await put(`events/bat_${hash(chunk.map((e) => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
      }
    },
    [put, me],
  );
  const cancelOrder = useCallback(
    async (id: string) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', id, 'CANCEL'), aggregateId: id, shipmentId: id, type: 'ORDER_CANCELLED', orderId: id, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const sendTender = useCallback(
    async (load: LoadState, legSeq: number, r: Ranked) => {
      // a carrier with a lapsed document is not booked (#130): refused here, whoever asks
      const b = blockedRef.current.get(r.partyId);
      if (b) throw new Error(blockText(PARTY[r.partyId]?.name ?? r.partyId, b));
      return writeEvent(tenderEvent(load, legSeq, r, me));
    },
    [writeEvent, me],
  );
  const planLoad = useCallback(
    async (orderIds: string[], laneId: string, opts: { simulated: boolean; autopilot: boolean; startAt?: number }) => {
      if (wsRef.current === 'live') opts = { ...opts, simulated: false, autopilot: false }; // real carriers answer real tenders
      const t = clock.now();
      const os = orderIds.map((id) => ord.orders.get(id)!).filter(Boolean);
      const clientId = oneClient(os); // one client per load (#106)
      const lane = laneById(laneId);
      if (!lane || !laneServes(lane, clientId)) throw new Error('That lane is not in the lane book for this client.'); // #370
      const wt = os.reduce((a, o) => a + o.weightKg, 0);
      const vol = os.reduce((a, o) => a + o.volumeCbm, 0);
      const d = new Date(t);
      const id = `L${hash(`${orderIds.join(',')}:${t}`).slice(0, 9).toUpperCase()}`;
      const ref = `LD-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(ord.loads.size + 1).padStart(4, '0')}`;
      const startAt = Math.max(t + 2 * H, opts.startAt ?? 0, ...os.map((o) => o.readyAt));
      const ev = { id: evtId('manual', id, 'PLANNED'), aggregateId: id, shipmentId: id, type: 'LOAD_PLANNED', load: { id, ref, clientId, orderIds, laneId, equipment: buildEquipment(laneId, wt, vol), startAt, simulated: opts.simulated, autopilot: opts.autopilot }, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent;
      await writeEvent(ev);
      // the next tick tenders each leg, where the limits and the record allow it (#1209)
      if (opts.autopilot) setTimeout(() => tickRef.current().catch(() => {}), 1500);
      return id;
    },
    [ord, writeEvent, me],
  );
  const setLoadEquipment = useCallback(
    async (loadId: string, equipment: Equipment) => {
      const load = ord.loads.get(loadId);
      if (!load) throw new Error('No such load.');
      if (load.status !== 'Planning' || load.legs.some((g) => g.tenders.length)) throw new Error(`${load.ref} has tenders out, so its equipment can no longer change.`);
      if (!oceanLeg(load.laneId) || equipment.mode !== 'ocean' || !(BOX_TYPES as string[]).includes(equipment.type) || !(equipment.count >= 1 && equipment.count <= 40)) throw new Error('Only a container option for a sea lane can be set here.');
      if (equipment.type === load.equipment.type && equipment.count === load.equipment.count) return;
      const t = clock.now();
      await writeEvent({ id: evtId('manual', loadId, 'EQ', equipment.type, equipment.count, t), aggregateId: loadId, shipmentId: loadId, type: 'LOAD_EQUIPMENT_SET', loadId, equipment, was: load.equipment.label, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [ord, writeEvent, me],
  );
  const cancelLoad = useCallback(
    async (load: LoadState) => {
      const t = clock.now();
      for (const leg of load.legs) for (const tt of leg.tenders) if (tt.status === 'sent' || tt.status === 'accepted') await writeEvent({ id: evtId('manual', tt.id, 'WD'), aggregateId: load.id, shipmentId: load.id, type: 'TENDER_WITHDRAWN', tenderId: tt.id, loadId: load.id, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
      await writeEvent({ id: evtId('manual', load.id, 'CANCEL'), aggregateId: load.id, shipmentId: load.id, type: 'LOAD_CANCELLED', loadId: load.id, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const respondTender = useCallback(
    async (tt: TenderState, response: 'accepted' | 'rejected', reason: string | undefined, via: 'manual' | 'email') => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', tt.id, 'RESP', t), aggregateId: tt.loadId, shipmentId: tt.loadId, type: 'TENDER_RESPONSE', tenderId: tt.id, loadId: tt.loadId, response, reason: reason?.slice(0, 300), via, occurredAt: t, recordedAt: t, source: via === 'email' ? 'email' : 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const withdrawTender = useCallback(
    async (tt: TenderState) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', tt.id, 'WD'), aggregateId: tt.loadId, shipmentId: tt.loadId, type: 'TENDER_WITHDRAWN', tenderId: tt.id, loadId: tt.loadId, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const bookLoad = useCallback(async (load: LoadState) => bookLoadWith(load, ord.orders, shipments.size, me, 'manual'), [bookLoadWith, ord.orders, shipments.size, me]);
  const bookSharedLoad = useCallback(
    async (poolId: string) => {
      if (wsRef.current === 'live') throw new Error('Booking a shared load is sandbox only for now; the live workspace stays as it is.');
      const pool = projectSharedLoads(events).pools.get(poolId);
      if (!pool) throw new Error('No such shared load.');
      const errors = stepErrors(pool, { contracts: clientContracts });
      if (errors.length) throw new Error(errors.join(' '));
      if (pool.status !== 'covered') throw new Error('Every leg must be agreed by a carrier before a person books this shared load.');
      await planGate.current('shipment', pool.shares.length);
      const t = clock.now();
      const sidOf = (clientId: string) => `S${hash(`shared:${pool.id}:${clientId}`).slice(0, 9).toUpperCase()}`;
      const booking = sharedBooking(pool, sidOf);
      const seed = Number.parseInt(hash(`seed:${pool.id}`).slice(0, 8), 36) >>> 0;
      const start = Math.max(pool.startAt, t + 2 * H);
      const { legs } = bookLegs(pool.laneId, start, booking.legs.map((l) => l.partyId), seed, pool.equipment.type);
      const d = new Date(t);
      for (const [i, mine] of booking.shipments.entries()) {
        const os = mine.orderIds.map((id) => ord.orders.get(id)).filter(Boolean) as OrderState[];
        const plan = {
          ref: `4PL-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(shipments.size + i + 1).padStart(4, '0')}`,
          clientId: mine.clientId,
          origin: legs[0].from,
          destination: legs[legs.length - 1].to,
          incoterm: os[0]?.incoterm ?? 'DAP',
          refs: { PO: os.map((o) => o.ref).join(', '), Load: booking.bookingRef },
          legs: structuredClone(legs),
          weightKg: Math.round(os.reduce((a, o) => a + o.weightKg, 0)),
          pieces: os.reduce((a, o) => a + o.lines.reduce((b, l) => b + l.qty, 0), 0),
          sim: { seed, profile: pool.laneId },
          lines: os.flatMap((o) => o.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: o.requiredAt, site: o.destination, po: o.ref }))),
        };
        await writeEvent({ id: evtId('manual', mine.shipmentId, 'CREATED'), aggregateId: mine.shipmentId, shipmentId: mine.shipmentId, type: 'SHIPMENT_CREATED', plan, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
      }
      await writeEvent({ id: evtId('manual', 'pool', pool.id, 'SHARED_LOAD_BOOKED'), aggregateId: `_pool:${pool.id}`, shipmentId: '_pool', type: 'SHARED_LOAD_BOOKED', poolId: pool.id, booking, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
      return booking.bookingRef;
    },
    [events, ord.orders, shipments.size, clientContracts, writeEvent, me],
  );

  // ---- rehearsals: agents' plans tried in the twin, in a background worker, before they are proposed (#1188) ----
  const rehearsed = useRef(new Map<string, Rehearsal>());
  const twinModel = useCallback(() => {
    const own = [...shipments.values()];
    const net = effSource === 'network' && panel ? panel.ships : [];
    return net.length + own.length < 20 ? null : fitSteps([...net, ...own, ...archived.values()], clock.now());
  }, [shipments, archived, panel, effSource]);
  /** Runs the trials and keeps each result by id; the gates read only from here. A failed run leaves them for a person. */
  const rehearseAll = useCallback(
    async (items: { id: string; trial: Trial | Rehearsal }[], model = items.some((x) => 'ships' in x.trial) ? twinModel() : null) => {
      if (isStopped(bookOf(gateCtx.current().facts), 'twin.rehearse')) return items.forEach((x) => rehearsed.current.delete(x.id)); // a stopped Twin analyst vouches for nothing
      const trials = items.flatMap((x) => ('ships' in x.trial ? [{ id: x.id, trial: x.trial }] : (rehearsed.current.set(x.id, x.trial), [])));
      if (!trials.length) return;
      try {
        const { runTask } = await import('./workers');
        const out = await runTask('rehearse', model, trials.map((x) => x.trial), clock.now(), radar?.incidents ?? []);
        out.forEach((r, i) => rehearsed.current.set(trials[i].id, r));
      } catch (e) {
        console.warn('The twin could not try the agents’ plans:', e);
      }
    },
    [twinModel, radar],
  );

  // ---- the booking agent (#1173) ----
  const lastHeld = useRef<{ of: unknown; ws: Workspace; events: KernelEvent[] } | null>(null);
  const heldHere = () => {
    if (held.current.some((x) => x.ws === workspace && eventIds.has(x.event.id))) held.current = held.current.filter((x) => x.ws !== workspace || !eventIds.has(x.event.id));
    if (lastHeld.current?.of !== held.current || lastHeld.current.ws !== workspace) lastHeld.current = { of: held.current, ws: workspace, events: held.current.filter((x) => x.ws === workspace).map((x) => x.event) };
    return lastHeld.current.events;
  };
  roomLog.current = () => {
    const extra = heldHere();
    return extra.length ? [...events, ...extra] : events;
  };
  bookingCtx.current = () => {
    const t = clock.now();
    const extra = heldHere();
    const evs = extra.length ? [...events, ...extra] : events;
    return { events: evs, loads: extra.length ? projectOrders(evs, shipments, t).loads : ord.loads, shipments, cards, rateCards: auditP.cards, evidence: auditP.evidence, blocked: blockedRef.current, workspace: wsRef.current, live: wsRef.current === 'live', role: roleRef.current, me, now: t, rehearsed: (d) => rehearsed.current.get(trialKey(d)) };
  };
  const writeBooking = useCallback(
    async (evs: KernelEvent[], label: string) => {
      const doc: StoredDoc = evs.length === 1 ? { kind: 'event', event: evs[0] } : { kind: 'batch', source: 'manual', label, events: evs };
      await put(evs.length === 1 ? `events/${evs[0].id}` : `events/bat_${hash(evs.map((e) => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
    },
    [put],
  );
  const bookingBusy = useRef(false);
  const runBookingAgent = useCallback(async () => {
    if (bookingBusy.current) throw new Error('The Carrier desk is already looking.');
    bookingBusy.current = true;
    const out = { proposed: 0, alone: 0, waiting: 0 };
    try {
      const model = twinModel();
      const due = dueLoads(bookingCtx.current().loads.values());
      const c0 = bookingCtx.current();
      const trials = due.flatMap((l) => {
        const d = nextBooking(l, c0)?.draft;
        const trial = d && bookingTrial(l, d, c0.now);
        return trial ? [{ id: trial.key, trial }] : [];
      });
      await rehearseAll(trials, model);
      for (const { id } of due) {
        let c = bookingCtx.current();
        const load = c.loads.get(id);
        const next = nextBooking(load, c);
        if (!load || !next) continue;
        const { draft: d, known } = next;
        const alone = !proposalWaits(d, projectBookings(c.events), c).length;
        if (known && !alone) {
          out.waiting++;
          continue;
        }
        const evs: KernelEvent[] = [];
        let pid = known?.id;
        if (!pid) {
          const e = proposeBooking(d, c, model ? bookingArrival(load, d, model, radar?.incidents ?? [], c.now) : undefined);
          evs.push(e);
          pid = e.proposal.id;
          c = { ...c, events: [...c.events, e] };
          out.proposed++;
        }
        if (alone) evs.push(...bookingEvents(pid, { alone: true }, c));
        await writeBooking(evs, `Carrier desk booking: ${load.ref}`);
        if (alone) out.alone++;
        else out.waiting++;
      }
      return out;
    } finally {
      bookingBusy.current = false;
    }
  }, [twinModel, rehearseAll, radar, writeBooking]);
  const decideBooking = useCallback(
    async (proposalId: string, decision: 'approved' | 'refused', o: { picks?: Record<number, string>; reason?: string } = {}) => {
      const c = bookingCtx.current();
      await writeBooking(decision === 'approved' ? bookingEvents(proposalId, { alone: false, picks: o.picks }, c) : refuseBooking(proposalId, o.reason ?? '', c), 'Booking decision');
    },
    [writeBooking],
  );
  const cancelBooking = useCallback(async (proposalId: string, reason: string) => writeBooking(cancelBookingEvents(proposalId, reason, bookingCtx.current()), 'Booking cancelled'), [writeBooking]);
  const startNegotiation = useCallback(async (subject: Subject) => writeBooking((await import('./negotiation')).openNegotiation(subject, bookingCtx.current()), 'Negotiation started'), [writeBooking]);
  const answerNegotiation = useCallback(async (id: string, reply: { via: 'sim' } | { via: 'typed'; text: string }) => writeBooking((await import('./negotiation')).replyEvents(id, reply, bookingCtx.current()), 'Negotiation reply'), [writeBooking]);
  const endNegotiation = useCallback(async (id: string, reason: string) => writeBooking((await import('./negotiation')).stopNegotiation(id, reason, bookingCtx.current()), 'Negotiation stopped'), [writeBooking]);

  const practiceEdiInvoice = useCallback(async (kind: 'x12-210' | 'invoic', shipmentId: string, broken = false) => {
    if (wsRef.current !== 'sandbox') throw new Error('Practice EDI is available only in the sandbox.');
    const ship = shipments.get(shipmentId);
    if (!ship?.plan.sim || ship.events.some(e => e.ws === 'live')) throw new Error('Choose a sandbox practice shipment.');
    const ref = ship.plan.ref.trim();
    if (!/^[A-Za-z0-9-]{1,80}$/.test(ref)) throw new Error('This sample needs an alphanumeric shipment reference.');
    const edi = await sources.practiceEdi.load();
    const sample = edi.practiceEdiSample('sandbox', kind);
    const invoiceNo = `SIM${hash(`${kind}:${shipmentId}`)}`;
    let text = sample.text.replaceAll('SAMPLE-REF', ref).replace('SIMINV210', invoiceNo).replace('SIMINV001', invoiceNo);
    if (broken) text = text.slice(0, -12);
    const now = clock.now();
    const result = edi.readPracticeEdi('sandbox', sample.name, text, shipments, now);
    if (result.status === 'rejected') {
      const reason = result.reason ?? 'The practice message could not be read.';
      const id = evtId('sim', 'practice-edi-rejected', kind, shipmentId, now);
      const e: KernelEvent = { id, aggregateId: shipmentId, shipmentId, type: 'PRACTICE_EDI_REJECTED', name: sample.name, format: result.format, reason, occurredAt: now, recordedAt: now, source: 'sim', actor: me };
      if (wsRef.current !== 'sandbox') throw new Error('Switch back to the sandbox to record this sample.');
      await put(`events/${id}`, { kind: 'event', event: e } as unknown as Record<string, unknown>);
      return { status: 'rejected' as const, reason };
    }
    if (!result.events.length || result.events.some(e => e.type !== 'INVOICE_RECEIVED' || e.shipmentId !== shipmentId || e.ws === 'live')) throw new Error('No invoice matched the selected sandbox shipment.');
    const doc: StoredDoc = { kind: 'batch', source: 'sim', label: `Practice EDI ${sample.name}`, events: result.events.map(e => ({ ...e, actor: me })) };
    if (wsRef.current !== 'sandbox') throw new Error('Switch back to the sandbox to record this sample.');
    await put(`events/bat_${hash(result.events.map(e => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
    return { status: 'ok' as const };
  }, [shipments, put, me]);

  // ---- agents' everyday work (#1181) ----
  const lastFacts = useRef<{ key: unknown[]; facts: AgentFacts } | null>(null);
  const agentFacts = () => {
    const extra = heldHere();
    const incidents = radar?.incidents ?? [];
    const key = [events, extra, shipments, archived, exceptions, staging, radar, wsRef.current];
    if (!lastFacts.current || key.some((x, i) => x !== lastFacts.current!.key[i]))
      lastFacts.current = { key, facts: makeFacts({ events: extra.length ? [...events, ...extra] : events, shipments, archived, exceptions, staging, incidents, workspace: wsRef.current }) };
    return lastFacts.current.facts;
  };
  gateCtx.current = () => ({ facts: agentFacts(), role: roleRef.current, me, now: clock.now(), runner: 'page', rehearsed: rehearsed.current });
  teachCtx.current = () => ({ facts: agentFacts(), me, now: clock.now(), people: [me, ...people.map((p) => p.id)] });
  const writeAgents = useCallback(
    async (evs: KernelEvent[], label: string) => {
      const doc: StoredDoc = evs.length === 1 ? { kind: 'event', event: evs[0] } : { kind: 'batch', source: 'system', label, events: evs };
      await put(evs.length === 1 ? `events/${evs[0].id}` : `events/bat_${hash(evs.map((e) => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
    },
    [put],
  );
  const agentsBusy = useRef(false);
  const runAgents = useCallback(
    async (duties: DutyId[] = DUTY_IDS) => {
      if (agentsBusy.current) throw new Error('The agents are already at work.');
      agentsBusy.current = true;
      const out = { proposed: 0, alone: 0, waiting: 0 };
      try {
        const mods = await loadDuties(duties);
        await rehearseAll(trialsNow(mods, gateCtx.current()));
        const evs = recordRun(mods, gateCtx.current());
        if (evs.length) await writeAgents(evs, 'Agents: what they found');
        for (const e of evs) if (e.type === 'AGENT_PROPOSED') out.proposed += e.proposals.length;
        // one at a time, each checked against what the one before it used; a refused one is left for a person
        const tried = new Set<string>();
        for (;;) {
          const c = gateCtx.current();
          const next = aloneNow(mods, c).find((p) => !tried.has(p.id));
          if (!next) break;
          tried.add(next.id);
          try {
            // the Checker's rules have passed it. Claude looks too where it can: a fault is recorded, and then the gate waits (#1189)
            const look = await claudeLook(next, mods[next.duty]!, () => gateCtx.current(), checkerLook);
            if (look) await writeAgents([look], 'Checker');
            await writeAgents(doneEvents(next.id, true, mods, gateCtx.current()), `Agent: ${next.title}`);
            out.alone++;
          } catch (e) {
            console.warn('An agent left this for a person:', next.id, e);
          }
        }
        out.waiting = [...bookOf(gateCtx.current().facts).proposals.values()].filter((p) => p.status === 'waiting' && duties.includes(p.duty)).length;
        return out;
      } finally {
        agentsBusy.current = false;
      }
    },
    [writeAgents, rehearseAll],
  );
  const decideAgent = useCallback(
    async (proposalId: string, decision: Decision, reason?: string) => {
      const duty = bookOf(gateCtx.current().facts).proposals.get(proposalId)?.duty;
      const mods = await loadDuties(duty ? [duty] : []);
      await writeAgents(decideEvents(proposalId, decision, reason, mods, gateCtx.current()), 'Agent proposal decided');
    },
    [writeAgents],
  );
  const lookAgain = useCallback(
    async (proposalId: string) => {
      const p = bookOf(gateCtx.current().facts).proposals.get(proposalId);
      if (p?.status !== 'waiting') throw new Error('This proposal is not waiting for a decision.');
      const mods = await loadDuties([p.duty]);
      const look = await claudeLook(p, mods[p.duty]!, () => gateCtx.current(), checkerLook);
      if (!look) return null;
      await writeAgents([look], 'Checker');
      return look.type === 'AGENT_CHECKED' ? look.items[0].faults.length : 0;
    },
    [writeAgents],
  );
  const setAgentMode = useCallback(async (duty: DutyId, mode: AgentMode) => writeAgents([modeEvent(duty, mode, gateCtx.current())], 'Agent mode'), [writeAgents]);
  const setAgentLimits = useCallback(async (duty: DutyId, limits: AgentLimits) => writeAgents([limitsEvent(duty, limits, gateCtx.current())], 'Agent limits'), [writeAgents]);
  const stopAgents = useCallback(async (scope: StopScope, reason?: string) => writeAgents([stopEvent(scope, reason, gateCtx.current())], 'Agents stopped'), [writeAgents]);
  const resumeAgents = useCallback(async (scope: StopScope) => writeAgents([resumeEvent(scope, gateCtx.current())], 'Agents started'), [writeAgents]);
  const teachRoutine = useCallback(async (routine: Routine, replaces?: TaughtId) => {
    const { taughtEvent } = await import('./agents/taught');
    const e = taughtEvent(routine, teachCtx.current(), replaces);
    await writeAgents([e], 'Routine taught');
    return e.duty;
  }, [writeAgents]);
  const retireRoutine = useCallback(async (id: TaughtId) => writeAgents([(await import('./agents/taught')).retiredEvent(id, teachCtx.current())], 'Routine taken out of use'), [writeAgents]);

  // ---- freight audit ----
  const putBatch = useCallback(
    async (evs: KernelEvent[], source: KernelEvent['source'], label: string) => {
      for (let i = 0; i < evs.length; i += 40) {
        const chunk = evs.slice(i, i + 40);
        const doc: StoredDoc = chunk.length === 1 ? { kind: 'event', event: chunk[0] } : { kind: 'batch', source, label, events: chunk };
        await put(chunk.length === 1 ? `events/${chunk[0].id}` : `events/bat_${hash(chunk.map((e) => e.id).join(','))}`, doc as unknown as Record<string, unknown>);
      }
    },
    [put],
  );
  const importReference = useCallback(
    async (r: { clients?: Client[]; parties?: Party[]; locations?: Location[]; lanes?: Lane[] }, label: string) => {
      // lanes are checked as saveLane checks them, against the places and clients on record plus those in this import
      const newPlaces = new Set((r.locations ?? []).map((l) => l.id));
      const newClients = new Set((r.clients ?? []).map((c) => c.id));
      const has = { place: (id: string) => !!LOC[id] || newPlaces.has(id), client: (id: string) => !!CLIENT[id] || newClients.has(id) };
      const bad = (r.lanes ?? []).map((l) => ({ id: l.id, errs: laneErrors(l, has) })).filter((x) => x.errs.length);
      if (bad.length) throw new Error(`Nothing was written. Lane ${bad[0].id}: ${bad[0].errs.join(' ')}`);
      // sites before lanes, so a lane never names a place that is not yet on record
      const evs = [
        ...(r.clients ?? []).map((client) => ({ ...refEvent(`c:${client.id}`), type: 'REF_CLIENT_SET', client })),
        ...(r.parties ?? []).map((party) => ({ ...refEvent(`p:${party.id}`), type: 'REF_PARTY_SET', party })),
        ...(r.locations ?? []).map((location) => ({ ...refEvent(`l:${location.id}`), type: 'REF_LOCATION_SET', location })),
        ...(r.lanes ?? []).map((lane) => ({ ...refEvent(`lane:${lane.id}`), type: 'REF_LANE_SET', lane })),
      ] as KernelEvent[];
      // `put` refuses the whole document when the writer is not an admin (roles.ts), whatever the screen does
      await putBatch(evs, 'manual', label);
      return evs.length;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [putBatch, me],
  );  const sealHistories = useCallback(
    async (ids?: string[]) => {
      const t = clock.now();
      const { makeSeal } = await import('./chain'); // on demand (#2123): only sealing histories needs the chain at the start
      const all = new Map([...archived, ...shipments]);
      const evs: KernelEvent[] = [];
      for (const s of ids ? ids.map((i) => all.get(i)).filter((x): x is ShipmentState => !!x) : all.values()) {
        const prev = s.events.filter((e) => e.type === 'CHAIN_SEALED').map((e) => (e as Extract<KernelEvent, { type: 'CHAIN_SEALED' }>).seal).sort((a, b) => a.at - b.at).pop() ?? null;
        const seal = await makeSeal(s.id, s.events, prev, t);
        if (seal) evs.push({ id: evtId('manual', 'seal', s.id, seal.head), aggregateId: `chain:${s.id}`, shipmentId: s.id, type: 'CHAIN_SEALED', seal, occurredAt: t, recordedAt: t, source: 'system', actor: me } as KernelEvent);
      }
      if (evs.length) await putBatch(evs, 'system', `${evs.length} history seals`);
      return evs.length;
    },
    [archived, shipments, putBatch, me],
  );
  const saveView = useCallback(
    async (page: ViewPage, name: string, filter: Record<string, string>, removed?: boolean) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'view', me, page, name.trim().toLowerCase(), t), aggregateId: `_view:${me}`, shipmentId: '_view', type: 'VIEW_SAVED', owner: me, page, name: name.trim().slice(0, 60), filter: cleanFilter(filter), removed: removed || undefined, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const setLateness = useCallback(
    async (scope: 'client' | 'site', key: string, values: LatenessValues | null) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'late', scope, key, t), aggregateId: '_lateness', shipmentId: '_lateness', type: 'LATENESS_SET', scope, key, values: values ? cleanValues(values) : null, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const rfqWrite = useCallback(
    async (e: Exclude<RfqEvent, { type: 'RFQ_AWARDED' }>) => {
      const t = clock.now();
      const rid = e.type === 'RFQ_OPENED' ? e.rfq.id : e.type === 'RFQ_BID' ? e.bid.rfqId : e.rfqId;
      const sub = e.type === 'RFQ_BID' ? e.bid.id : e.type === 'RFQ_BID_WITHDRAWN' ? e.bidId : '';
      await writeEvent({ id: evtId('manual', 'rfq', rid, e.type, sub, t), aggregateId: `_rfq:${rid}`, shipmentId: '_rfq', ...e, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const record = useCallback(
    async (e: { type: string } & Record<string, unknown>, area: string, key: string) => {
      // these names belong to every event: a payload field with one of them would be silently overwritten
      const clash = ['id', 'aggregateId', 'shipmentId', 'occurredAt', 'recordedAt', 'source', 'actor', 'ws'].find((f) => f in e);
      if (clash) throw new Error(`A module event may not carry a field named ${clash}.`);
      const t = clock.now();
      await writeEvent({ ...e, id: evtId('manual', area, key, e.type), aggregateId: `_${area}:${key}`, shipmentId: `_${area}`, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as unknown as KernelEvent);
    },
    [writeEvent, me],
  );
  const startLesson = useCallback(
    async (lesson: Lesson, trackId: string) => {
      const attempt = nextAttempt(lessons, me, lesson.id);
      const now = clock.now();
      const { planLessonStart } = await import('./academy');
      const r = planLessonStart(lesson, trackId, { learner: me, lessonId: lesson.id, attempt, now, canSimulate: wsRef.current === 'sandbox' });
      if (!r.ok) throw new Error(r.reason);
      const batch: StoredDoc = { kind: 'batch', source: 'manual', label: `Academy lesson: ${lesson.title}`, events: r.events };
      await put(`events/bat_${hash(r.events[0].id)}`, batch as unknown as Record<string, unknown>);
    },
    [put, me, lessons],
  );
  const boardWrite = useCallback(
    async (kind: string, body: Record<string, unknown>) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'board', me, kind, t), aggregateId: `_board:${me}`, shipmentId: '_board', type: kind, owner: me, ...body, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as unknown as KernelEvent);
    },
    [writeEvent, me],
  );
  const boardPin = useCallback((title: string, source: PinSource) => boardWrite('BOARD_PINNED', { pinId: `p${clock.now().toString(36)}`, title: title.slice(0, 90), view: source }), [boardWrite]);
  const boardUnpin = useCallback((pinId: string) => boardWrite('BOARD_UNPINNED', { pinId }), [boardWrite]);
  const boardOrder = useCallback((order: string[]) => boardWrite('BOARD_ORDERED', { order }), [boardWrite]);
  const boardShare = useCallback((shared: boolean) => boardWrite('BOARD_SHARED', { shared }), [boardWrite]);
  const setTarget = useCallback(
    async (clientId: string, onTime: number | null) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'target', clientId, t), aggregateId: `_target:${clientId}`, shipmentId: '_target', type: 'CLIENT_TARGET_SET', clientId, onTime, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const keepForecast = useCallback(
    async (m: MonthEnd, scope: { client?: string; mode?: string }) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'mfc', m.month, scope.client ?? '', scope.mode ?? '', t), aggregateId: `_forecast:${m.month}`, shipmentId: '_forecast', type: 'MONTH_FORECAST_KEPT', month: m.month, scope, madeAt: m.madeAt, onTime: m.onTimeBand, delivered: m.deliveredBand, exceptions: m.excBand, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const tickStep = useCallback(
    async (x: ExceptionState, step: number, done: boolean) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'pb', x.id, step, t), aggregateId: x.id, shipmentId: x.shipmentId, type: 'PLAYBOOK_STEP', exceptionId: x.id, step, done, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const setSla = useCallback(
    async (scope: 'mode' | 'tier' | 'lane', key: string, values: Record<string, unknown> | null) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'sla', scope, key, t), aggregateId: '_sla', shipmentId: '_sla', type: 'SLA_SET', scope, key, values, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const approveNotice = useCallback(
    async (shipmentId: string, n: { clientId: string; kind: 'delay' | 'weekly'; subject: string; body: string; driftH?: number; periodFrom?: number; periodTo?: number; by: 'claude' | 'rules' }) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'notice', shipmentId, n.clientId, n.kind, t), aggregateId: shipmentId === '_client' ? `_client:${n.clientId}` : shipmentId, shipmentId, type: 'CLIENT_NOTICE_APPROVED', ...n, subject: n.subject.slice(0, 300), body: n.body.slice(0, 8000), occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const skipNotice = useCallback(
    async (shipmentId: string, clientId: string, driftH: number, note?: string) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'noticeskip', shipmentId, t), aggregateId: shipmentId, shipmentId, type: 'CLIENT_NOTICE_SKIPPED', clientId, driftH, note: note?.trim() || undefined, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const attachDoc = useCallback(
    async (shipmentId: string, doc: Doc) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'doc', shipmentId, doc.sha256), aggregateId: shipmentId, shipmentId, type: 'DOC_ATTACHED', doc, occurredAt: t, recordedAt: t, source: 'document', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const reviewDocHs = useCallback(
    async (shipmentId: string, docId: string, replacementId: string, reason: HsReviewReason) => {
      const problem = hsReviewProblem(docsP.docs.get(shipmentId) ?? [], docId, replacementId, reason);
      if (problem) throw new Error(problem);
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'doc-hs-review', shipmentId, docId, replacementId, t), aggregateId: shipmentId, shipmentId, type: 'DOC_HS_REVIEWED', docId, replacementId, reason, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
    },
    [docsP.docs, writeEvent, me],
  );
  const decideMismatch = useCallback(
    async (shipmentId: string, m: Mismatch, right: 'document' | 'booking', note?: string) => {
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'docdec', m.docId, m.field, t), aggregateId: shipmentId, shipmentId, type: 'DOC_MISMATCH_DECIDED', docId: m.docId, field: m.field, right, note: note?.trim() || undefined, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
      if (right === 'document' && ['MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'PO'].includes(m.field))
        await writeEvent({ id: evtId('manual', shipmentId, 'REF', m.field, t), aggregateId: shipmentId, shipmentId, type: 'SHIPMENT_REF_SET', key: m.field, value: m.document, occurredAt: t, recordedAt: t, source: 'document', actor: me } as KernelEvent);
    },
    [writeEvent, me],
  );
  const addPracticeHistory = useCallback(async () => {
    if (wsRef.current === 'live') throw new Error('Practice history is for the sandbox only.');
    const { practiceHistory } = await import('./precedent'); // on demand (#2123): only this sandbox seeding needs it at the start
    const evs = practiceHistory([...archived.values(), ...shipments.values()], new Set(exceptions.map((x) => x.id)), clock.now());
    if (evs.length) await putBatch(evs, 'sim', `${evs.length / 2} practice resolutions`);
    return evs.length / 2;
  }, [archived, shipments, exceptions, putBatch]);
  const addPracticeRecoveries = useCallback(async () => {
    if (wsRef.current === 'live') throw new Error('Practice recoveries are written only in the sandbox.');
    const { practiceRecoveries, projectRecoveries } = await import('./recovery'); // on demand (#2123): only this sandbox seeding needs it at the start
    const evs = practiceRecoveries({ canSimulate: wsRef.current === 'sandbox', now: clock.now(), clients: CLIENTS.map((c) => c.id), carriers: PARTIES.filter((p) => p.kind !== 'warehouse').map((p) => p.id), ships: [...archived.values(), ...shipments.values()], ledger: projectRecoveries(events, clock.now()) });
    if (evs.length) await putBatch(evs, 'sim', `${evs.length} practice recovery events`);
    return evs.length;
  }, [archived, shipments, events, putBatch]);
  const addPracticeFindings = useCallback(async () => {
    const t = clock.now();
    const ships = new Map([...archived, ...shipments]);
    const { practiceFindings } = await import('./findings');
    const { projectPay } = await import('./payables'); // on demand (#2123): only this sandbox seeding reads the payment runs at the start
    const r = practiceFindings({ canSimulate: wsRef.current === 'sandbox', now: t, ships, invoices: audit.invoices, cards: auditP.cards, contractFor: audit.contractFor, runs: projectPay(events, audit.invoices, billing.invoices, t).runs });
    if (r.events.length) await putBatch(r.events, 'sim', `${r.events.length} practice finding events`);
    return { made: r.made, skipped: r.skipped, n: r.events.length };
  }, [archived, shipments, audit, auditP, events, billing, putBatch]);
  const addPracticeCarbon = useCallback(async () => {
    const { practiceCarbon } = await import('./eucarbonpractice');
    const evs = practiceCarbon({ canSimulate: wsRef.current === 'sandbox', now: clock.now(), cards: auditP.cards, events });
    if (evs.length) await putBatch(evs, 'sim', `${evs.length} practice EU carbon events`);
    return evs.length;
  }, [auditP, events, putBatch]);
  const addPracticeHandling = useCallback(async () => {
    if (wsRef.current === 'live') throw new Error('Practice handling is for the sandbox only.');
    const t = clock.now();
    const { practiceHistory } = await import('./precedent'); // on demand (#2123), as above
    const hist = practiceHistory([...archived.values(), ...shipments.values()], new Set(exceptions.map((x) => x.id)), t);
    const { practiceHandling } = await import('./knowhowpractice'); // on demand (#2123), as above
    const evs = [...hist, ...practiceHandling([...events, ...hist], t)];
    if (evs.length) await putBatch(evs, 'sim', `${evs.length} practice handling events`);
    return evs.length;
  }, [archived, shipments, exceptions, events, putBatch]);

  const ev0 = (agg: string, source: KernelEvent['source'] = 'manual') => {
    const t = clock.now();
    return { aggregateId: agg, shipmentId: agg, occurredAt: t, recordedAt: t, source, actor: me };
  };
  const publishCards = useCallback(
    async (cards: RateCard[], asSystem = false) => {
      // a fuel clause or extra that does not make sense is refused, not published (#387)
      for (const c of cards) {
        const err = [...termsErrors(c), ...scheduleErrors(c), ...recoveryTermsErrors(c)];
        if (err.length) throw new Error(err.join(' '));
      }
      const evs = cards.map((c) => ({ ...ev0(c.id, asSystem ? 'system' : 'manual'), ...(asSystem ? { actor: 'system' } : {}), id: evtId('manual', c.id, 'v', c.version, clock.now()), type: 'RATECARD_PUBLISHED', card: c }) as KernelEvent);
      await putBatch(evs, 'manual', `${evs.length} rate cards`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [putBatch, me],
  );
  const awardRfq = useCallback(
    async (rfqId: string, awards: Award[], note?: string) => {
      const r = rfqs.get(rfqId);
      if (!r) return ['No such tender.'];
      const err = awardErrors(r, awards);
      for (const a of awards) {
        const b = blockedRef.current.get(a.partyId);
        if (b) err.push(blockText(PARTY[a.partyId]?.name ?? a.partyId, b));
      }
      if (err.length) return err;
      const t = clock.now();
      await writeEvent({ id: evtId('manual', 'rfq', rfqId, 'RFQ_AWARDED', t), aggregateId: `_rfq:${rfqId}`, shipmentId: '_rfq', type: 'RFQ_AWARDED', rfqId, awards, note, occurredAt: t, recordedAt: t, source: 'manual', actor: me } as KernelEvent);
      await publishCards(cardsFor(r, awards, auditP.cards, t));
      return [];
    },
    [rfqs, writeEvent, me, publishCards, auditP.cards],
  );
  const setFxRate = useCallback(
    async (ccy: Ccy, rate: number) => {
      await writeEvent({ ...ev0('FX'), id: evtId('manual', 'FX', ccy, clock.now()), type: 'FX_RATE_SET', ccy, rate, date: clock.now() } as KernelEvent);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const setWeatherWarnings = useCallback(
    async (ws: WeatherWarning[], via: string) => {
      // a warning that cannot be matched or dated is refused, not written (#418)
      for (const w of ws) {
        const err = warningErrors(w);
        if (err.length) throw new Error(err.join(' '));
      }
      const t = clock.now();
      const evs = ws.map((w) => ({ ...ev0('_wx'), id: evtId('manual', 'WX', w.id, hash(JSON.stringify(w)), t), type: 'WEATHER_WARNING_SET', warning: w, via: via.slice(0, 120), occurredAt: t }) as KernelEvent);
      await putBatch(evs, 'manual', `${evs.length} weather warnings`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [putBatch, me],
  );
  const withdrawWeatherWarning = useCallback(
    async (id: string) => {
      const w = weatherWarnings.find((x) => x.id === id);
      if (!w) return;
      const { by: _b, at: _a, via: _v, ...warning } = w;
      await writeEvent({ ...ev0('_wx'), id: evtId('manual', 'WX', id, 'off', clock.now()), type: 'WEATHER_WARNING_SET', warning, removed: true } as KernelEvent);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, weatherWarnings, me],
  );
  const setDieselPrices = useCallback(
    async (prices: DieselPrice[], source: string) => {
      if (!prices.length) return;
      const t = clock.now();
      await writeEvent({ ...ev0('DIESEL'), id: evtId('manual', 'DIESEL', prices.map((p) => `${p.weekStart}:${p.inrPerL}`).join(','), t), type: 'DIESEL_PRICE_SET', prices, source: source.slice(0, 120) } as KernelEvent);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const addInvoices = useCallback(
    async (invs: Invoice[], source: 'manual' | 'document' | 'sim' | 'csv') => {
      if (source !== 'sim' && invs.length) await planGate.current('auditImport');
      const evs = invs.map((inv) => ({ ...ev0(inv.id, source), id: evtId(source, 'inv', inv.id), type: 'INVOICE_RECEIVED', invoice: inv }) as KernelEvent);
      await putBatch(evs, source, `${evs.length} invoices`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [putBatch, me],
  );
  const overrideLine = useCallback(
    async (inv: InvoiceState, line: number, reason: string) => writeEvent({ ...ev0(inv.id), id: evtId('manual', inv.id, 'OV', line, clock.now()), type: 'INVOICE_LINE_OVERRIDE', invoiceId: inv.id, line, reason: reason.slice(0, 300) } as KernelEvent),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const approveInvoice = useCallback(
    async (inv: InvoiceState, amount: number, note?: string) => writeEvent({ ...ev0(inv.id), id: evtId('manual', inv.id, 'APPROVE'), type: 'INVOICE_APPROVED', invoiceId: inv.id, amount, note } as KernelEvent),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const disputeInvoice = useCallback(
    async (inv: InvoiceState, lines: number[], amount: number, note: string, pack?: DisputeRecord) => writeEvent({ ...ev0(inv.id), id: evtId('manual', inv.id, 'DISPUTE', clock.now()), type: 'INVOICE_DISPUTED', invoiceId: inv.id, lines, amount, note: note.slice(0, 2000), ...(pack ? { letter: pack.letter, attached: pack.attached, missing: pack.missing } : {}) } as KernelEvent),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const settleDispute = useCallback(
    async (inv: InvoiceState, credit: number, note?: string, ref?: string) => writeEvent({ ...ev0(inv.id), id: evtId('manual', inv.id, 'SETTLE'), type: 'DISPUTE_SETTLED', invoiceId: inv.id, credit, note, ...(ref?.trim() ? { ref: ref.trim().slice(0, 60) } : {}) } as KernelEvent),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );
  const exportInvoices = useCallback(
    async (ids: string[]) => {
      const batch = `EXP-${new Date(clock.now()).toISOString().slice(0, 10).replace(/-/g, '')}-${hash(ids.join(',')).slice(0, 4).toUpperCase()}`;
      await writeEvent({ ...ev0('EXPORT'), id: evtId('manual', batch), type: 'INVOICE_EXPORTED', invoiceIds: ids, batch } as KernelEvent);
      return batch;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [writeEvent, me],
  );

  // auto-advance the simulator while someone has the OS open
  const tickRef = useRef(simTick);
  tickRef.current = simTick;
  const hasSim = list.some((s) => s.plan.sim) || [...ord.loads.values()].some((l) => (l.simulated || l.autopilot) && l.status !== 'Booked' && l.status !== 'Cancelled');
  useEffect(() => {
    if (!autoSim || !confirmed || !canWrite || !hasSim || viewAt !== null) return; // the past is only looked at (#1379)
    const run = () => tickRef.current().catch(() => {});
    const first = setTimeout(run, 3000);
    const iv = setInterval(run, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, [autoSim, confirmed, canWrite, hasSim, viewAt]);

  // answers to requests for customs papers (#1238): staged in Intake when each is due. Never in Live (rule 6)
  const askedP = useProjection(vk(['CUSTOMS_ASKED']), () => projectAsked(events));
  const [answerRound, setAnswerRound] = useState(0);
  const answering = useRef(new Set<string>());
  useEffect(() => {
    if (workspace !== 'sandbox' || !confirmed || !canWrite || !askedP.size || viewAt !== null) return; // nothing is written in the past view (#1379)
    let live = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const { answersDue } = await import('./practicereplies'); // on demand (#2123): only the sandbox answers paper requests
      if (!live) return;
      const have = new Set(stagingDocs.map((d) => d.id));
      const due = answersDue({ asked: askedP, ships: shipments, docs: docsP.docs, now: clock.now(), has: (id) => have.has(id) || answering.current.has(id) });
      for (const it of due.items) {
        answering.current.add(it.id);
        put(`staging/${it.id}`, JSON.parse(JSON.stringify(it))).catch(() => answering.current.delete(it.id));
      }
      if (due.next == null) return;
      t = setTimeout(() => setAnswerRound((n) => n + 1), Math.max(500, due.next - clock.now() + 200));
    })();
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [workspace, confirmed, canWrite, askedP, stagingDocs, shipments, docsP, put, answerRound, viewAt]);

  // made-up rate cards and diesel prices come with the sandbox's practice data (#430): seeded once it holds
  // simulated shipments, with fixed ids, so a reload or a second open copy adds nothing. Never in Live (rule 6)
  const seedRef = useRef<() => Promise<void>>(async () => {});
  seedRef.current = async () => {
    if (wsRef.current !== 'sandbox') return;
    const { sampleSeed } = await import('./samplecards'); // on demand (#2123): only the sandbox seeding needs it
    if (wsRef.current !== 'sandbox') return;
    const evs = sampleSeed({ workspace: wsRef.current, now: clock.now(), cards: auditP.cards, dieselWeeks: new Set(auditP.evidence.diesel.keys()), has: (id) => eventIds.has(id) || queued.current.has(id) });
    if (!evs.length) return;
    evs.forEach((e) => queued.current.add(e.id));
    await putBatch(evs, 'sim', 'Sample rate cards and diesel prices (practice data)').catch(() => evs.forEach((e) => queued.current.delete(e.id)));
  };
  useEffect(() => {
    if (workspace !== 'sandbox' || !confirmed || !canWrite || !hasSim || viewAt !== null) return; // nothing is written in the past view (#1379)
    const t = setTimeout(() => void seedRef.current(), 4000);
    return () => clearTimeout(t);
  }, [workspace, confirmed, canWrite, hasSim, viewAt]);

  // Memoised, so a provider render that changed no projection (above all a clock tick) hands
  // screens the very object they already have (#675).
  const data = useMemo<KernelData>(
    () => ({
      status,
      loadNote,
      mode: backend?.mode ?? null,
      signOut: backend?.signOut,
      pod: backend?.pod,
      alerts: backend?.alerts,
      feedKeys: backend?.feedKeys,
      team: backend?.team,
      webhooks: backend?.webhooks,
      tenderLinks: backend?.tenderLinks,
      sensors: backend?.sensors,
      rateLinks: backend?.rateLinks,
      marketGate: backend?.marketGate,
      marketplace: backend?.marketplace,
      pool: backend?.pool,
      supplierLinks: backend?.supplierLinks,
      supplyCommitLinks: backend?.supplyCommitLinks,
      trackingLinks: backend?.trackingLinks,
      canWrite: role !== 'viewer' && viewAt === null, // nothing is written while looking at an earlier day (#1379)
      events,
      shipments,
      list,
      exceptions,
      docIndex,
      pendingWrites: pending,
      fatal,
      me,
      nameOf,
      autoSim,
      perf: perfRef.current,
      lastTick,
      staging,
      orders: ord.orders,
      loads: ord.loads,
      tenders: ord.tenders,
      cards,
      isAdmin: role === 'admin',
      role,
      actualRole,
      can,
      archived,
      branch: backend?.branch ?? null,
      logNow,
      rateCards: auditP.cards,
      fxEntries: auditP.fx,
      diesel: auditP.evidence.diesel as Map<number, DieselEntry>,
      weatherWarnings,
      invoices: audit.invoices,
      accrualRows,
      contractFor: audit.contractFor,
      dockGates,
      panel,
      radar,
      radarIndex: sensed?.ix ?? null,
      radarSource: effSource,
      overlays,
      plans,
      agentBook,
      reviews,
      evo,
      evoRuntime: evoOut.rt,
      workspace,
      sharedGuarded: !!backend?.guardsSharedLimit,
      canSimulate: workspace === 'sandbox',
      teamKind: effectiveKind(workspace, backend?.teamKind, practiceKind),
      customRef,
      handovers: work.handovers,
      watching: work.watching,
      notes,
      mentionCandidates,
      peopleFrom: members ? 'team' : 'log',
      myMentions,
      slaLog,
      views,
      playbooks,
      keptForecasts,
      targets,
      clientContracts,
      onboarding,
      blockedCarriers: blocked,
      supply,
      supplyRisk: supplyRiskNow,
      lateness,
      rfqs,
      lateCost,
      boards,
      notices,
      docs: docsP.docs,
      replacedDocs: docsP.replaced,
      docDecisions: docsP.decisions,
      lessons,
      dnd: dndBoxes,
      clientRates: billing.rates,
      claims,
      clientInvoices: billing.invoices,
      billRow,
      gst: gstSettings,
    }),
    [
      status, loadNote, backend, role, events, shipments, list, exceptions, docIndex, pending, fatal, me,
      nameOf, autoSim, archived, lastTick, staging, ord, cards, actualRole, can, auditP,
      weatherWarnings, audit, accrualRows, dockGates, panel, radar, sensed, effSource, overlays, plans,
      agentBook, reviews, evo, evoOut.rt, workspace, practiceKind, customRef, work, notes, mentionCandidates, members, myMentions,
      dndBoxes, billing, billRow, claims, gstSettings, slaLog, views, playbooks, keptForecasts, onboarding,
      blocked, supply, supplyRiskNow, targets, clientContracts, lateness, lateCost, rfqs, boards, notices,
      docsP, lessons, logNow, viewAt,
    ],
  );
  // The commands keep one identity for the provider's life and call through to the latest render's
  // closures, as `tickRef` already does for the simulator: a screen holding only commands never
  // re-renders for new data, and a command always sees the current shipments, role and workspace.
  const actionsRef = useRef<KernelActions>(null as unknown as KernelActions);
  actionsRef.current = {
    setAutoSim,
    ack,
    assign,
    comment,
    resolve,
    simGenerate,
    simScale,
    simTick,
    simInject,
    compact,
    stage,
    saveStaging,
    postStaging,
    rejectStaging,
    recordMilestone,
    logAiDraft,
    createOrders,
    cancelOrder,
    planLoad,
    cancelLoad,
    setLoadEquipment,
    sendTender,
    respondTender,
    withdrawTender,
    bookLoad,
    bookSharedLoad,
    runBookingAgent,
    decideBooking,
    cancelBooking,
    startNegotiation,
    answerNegotiation,
    endNegotiation,
    setPreviewRole,
    setDieselPrices,
    setWeatherWarnings,
    withdrawWeatherWarning,
    publishCards,
    setFxRate,
    addInvoices,
    practiceEdiInvoice,
    overrideLine,
    approveInvoice,
    disputeInvoice,
    settleDispute,
    exportInvoices,
    setRadarSource,
    triggerWorldEvent,
    endWorldEvent,
    runAgents,
    decideAgent,
    lookAgain,
    setAgentMode,
    setAgentLimits,
    stopAgents,
    resumeAgents,
    teachRoutine,
    retireRoutine,
    agentFacts,
    savePlan,
    decidePlan,
    writeRaw: writeEvent,
    practiceFeeds,
    setWorkspace,
    setPracticeKind,
    saveClient,
    saveParty,
    saveLocation,
    saveLane,
    importReference,
    handOver,
    markHandoverRead,
    setWatch,
    addNote,
    editNote,
    openNote,
    createShipment,
    importShipments,
    setShipmentRef,
    recordEway,
    recordReceipt,
    addPracticeHistory,
    addPracticeHandling,
    addPracticeRecoveries,
    addPracticeFindings,
    addPracticeCarbon,
    draftGainshareInvoice,
    sealHistories,
    setSla,
    saveView,
    tickStep,
    keepForecast,
    setTarget,
    rfqWrite,
    record,
    awardRfq,
    setLateness,
    boardPin,
    boardUnpin,
    boardOrder,
    boardShare,
    approveNotice,
    skipNotice,
    attachDoc,
    reviewDocHs,
    decideMismatch,
    startLesson,
    recordEmptyRelease,
    recordReturn,
    decideDamage,
    suggestDamage,
    attachSamplePhotos,
    addPracticePrices,
    recordRelease,
    setSensorLimits,
    simSensors,
    openClaim,
    claimStep,
    saveClientRate,
    raiseCreditNote,
    decideCreditNote,
    draftClientInvoice,
    decideClientInvoice,
    saveGstSettings,
  };
  const actions = useMemo<KernelActions>(
    () =>
      Object.fromEntries(
        ACTION_KEYS.map((key) => [key, (...args: unknown[]) => (actionsRef.current[key] as (...a: unknown[]) => unknown)(...args)]),
      ) as KernelActions,
    [],
  );
  return (
    <DataCtx.Provider value={data}>
      <ActionsCtx.Provider value={actions}>
        <ClockCtx.Provider value={now}>{children}</ClockCtx.Provider>
      </ActionsCtx.Provider>
    </DataCtx.Provider>
  );
}

