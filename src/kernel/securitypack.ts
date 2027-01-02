// Security pack (#487): what a client's security reviewer asks for, generated from the code where the code knows the
// answer, so it cannot drift. Pure: no React, no storage.
//
//   data map     every event type in the log, by family, with the role that may write it (roles.ts), whether the
//                client portal can read it (portal.ts `PORTAL_EVENT_TYPES`) and the personal data it can carry.
//                `EVENT_FAMILY` is composed here from each kernel module's own `…_FAMILY` map (beside its event
//                union, typed over that union), so a new event type does not type-check until it is mapped in its
//                module, and two feature pull requests never edit the same lines; `securitypacktest` also checks
//                every store collection, database table and storage bucket against the code and the migrations
//   facts        sub-processors, retention, encryption, backups, access control and incident response as built,
//                taken from docs/security (the long-form evidence pack) and the code; anything planned says so and
//                names the issue that tracks it
//   certification  the plan to SOC 2 Type I and ISO/IEC 27001 with the control mapping. Nothing here claims a
//                certification, an audit or a penetration test: none has happened (`certificationClaims` finds such
//                a claim, and the test runs it over the pack and docs/security)
//   export       `packMarkdown()` is the whole pack as one Markdown document, and the admin screen downloads it.
//                docs/security/pack.md is a committed copy of this output, refreshed in docs/publish commits
//                (`npx tsx scripts/gen-security-pack.ts`), not in feature pull requests: the test regenerates the
//                pack in memory and checks its coverage, so a stale committed copy fails nothing
import { CORE_EVENT_FAMILY, type KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import { roleFor, type Role } from './roles';
import { PORTAL_EVENT_TYPES } from './portal';
// One line per event module, in alphabetical order of module: put a new one in its place, not at the end (#862).
import { LESSON_EVENT_FAMILY } from './academy';
import { ACCT_EVENT_FAMILY } from './acctexport';
import { AGENT_WORK_EVENT_FAMILY } from './agents/contract';
import { ROUTINE_EVENT_FAMILY } from './agents/taughtlist';
import { CLIENT_AI_EVENT_FAMILY } from './aipolicy';
import { ALLOCATION_EVENT_FAMILY } from './allocation';
import { APP_EVENT_FAMILY } from './apps/contract';
import { AUDIT_EVENT_FAMILY } from './audit';
import { AUTONOMY_EVENT_FAMILY } from './autonomy';
import { BILLING_EVENT_FAMILY } from './billing';
import { BOARD_EVENT_FAMILY } from './boards';
import { BOOKING_AGENT_EVENT_FAMILY } from './bookingagent';
import { BRAND_RETURN_EVENT_FAMILY } from './brandreturns';
import { BUDGET_EVENT_FAMILY } from './budget';
import { CAPA_EVENT_FAMILY } from './capa';
import { EMISSION_FACTOR_EVENT_FAMILY } from './carbonfactors';
import { EMISSIONS_TARGET_EVENT_FAMILY } from './carbonreport';
import { CARRIER_ACTION_EVENT_FAMILY } from './carrierreview';
import { CARTON_EVENT_FAMILY } from './cartons';
import { CATEGORY_EVENT_FAMILY } from './category';
import { CBAM_EVENT_FAMILY } from './cbam';
import { CHAIN_EVENT_FAMILY } from './chain';
import { CLAIM_EVENT_FAMILY } from './claims';
import { CLIENT_LIFE_EVENT_FAMILY } from './clientlife';
import { CLIENT_REPORT_EVENT_FAMILY } from './clientreport';
import { CONNECTOR_EVENT_FAMILY } from './connectors';
import { CONTRACT_LIFE_EVENT_FAMILY } from './contractlife';
import { CLIENT_CONTRACT_EVENT_FAMILY } from './contractseam';
import { COST_SERVE_EVENT_FAMILY } from './costserve';
import { CUSTOMS_READY_EVENT_FAMILY } from './customsasked';
import { CUSTOMS_FILING_EVENT_FAMILY } from './customsfiling';
import { DAMAGE_EVENT_FAMILY } from './damage';
import { DATA_FEED_EVENT_FAMILY } from './datafeeds';
import { SHARING_EVENT_FAMILY } from './datasharing';
import { DECARBON_EVENT_FAMILY } from './decarbon';
import { DEMAND_EVENT_FAMILY } from './demand';
import { COMPLIANCE_EVENT_FAMILY } from './deniedlist';
import { DND_EVENT_FAMILY } from './dnd';
import { DOCK_EVENT_FAMILY } from './docks';
import { DOC_MAKE_EVENT_FAMILY } from './docmake';
import { DOC_EVENT_FAMILY } from './docseam';
import { DUTYFIN_EVENT_FAMILY } from './dutyfin';
import { EARLYPAY_EVENT_FAMILY } from './earlypay';
import { PRACTICE_EDI_EVENT_FAMILY } from './edi/practice';
import { ELECTRIC_EVENT_FAMILY } from './electric';
import { E_TRADE_EVENT_FAMILY } from './etrade';
import { EU_CARBON_EVENT_FAMILY } from './eucarbon';
import { EVOLVE_EVENT_FAMILY } from './evolve';
import { EWAY_EVENT_FAMILY } from './eway';
import { FEED_HEALTH_EVENT_FAMILY } from './feedhealth';
import { FINANCE_AUDIT_EVENT_FAMILY } from './financeaudit';
import { FINDING_EVENT_FAMILY } from './findings';
import { FORECAST_EVENT_FAMILY } from './forecastseam';
import { GST_EVENT_FAMILY } from './gst';
import { IBP_CYCLE_EVENT_FAMILY } from './ibpcycle';
import { INBOUND_EVENT_FAMILY } from './inbound';
import { INSTRUCTION_EVENT_FAMILY } from './instructions';
import { INSURANCE_EVENT_FAMILY } from './insurance';
import { INVENTORY_EVENT_FAMILY } from './inventoryseam';
import { KNOW_HOW_EVENT_FAMILY } from './knowhow';
import { LABOUR_EVENT_FAMILY } from './labour';
import { LANE_COST_EVENT_FAMILY } from './lanecost';
import { LATENESS_EVENT_FAMILY } from './lateness';
import { DISRUPTION_DELAY_EVENT_FAMILY } from './learndisruption';
import { LEARNED_ETA_EVENT_FAMILY } from './learnedseam';
import { LONG_PLAN_EVENT_FAMILY } from './longplan';
import { MARKETPLACE_EVENT_FAMILY } from './marketplace';
import { PRACTICE_MARKET_EVENT_FAMILY } from './marketpractice';
import { PRACTICE_TRUST_EVENT_FAMILY } from './markettrust';
import { MARKET_WALL_EVENT_FAMILY } from './marketwall';
import { MASTER_DATA_EVENT_FAMILY } from './masterdata';
import { ML_WATCH_EVENT_FAMILY } from './mlwatch';
import { M_TARGET_EVENT_FAMILY } from './mtargets';
import { NEGOTIATION_EVENT_FAMILY } from './negotiation';
import { NOTE_EVENT_FAMILY } from './notes';
import { NOTICE_EVENT_FAMILY } from './noticeseam';
import { ONBOARDING_EVENT_FAMILY } from './onboarding';
import { WEATHER_FEED_EVENT_FAMILY } from './openmeteo';
import { OPS_EVENT_FAMILY } from './ops';
import { ORDER_EVENT_FAMILY } from './orders';
import { OUTREACH_EVENT_FAMILY } from './outreach';
import { OVERRIDE_EVENT_FAMILY } from './overrides';
import { PARCEL_EVENT_FAMILY } from './parcel';
import { PATH_EVENT_FAMILY } from './paths';
import { PAY_EVENT_FAMILY } from './payables';
import { PAYOUT_EVENT_FAMILY } from './payout';
import { PLAN_EVENT_FAMILY } from './plans';
import { PLANWHY_EVENT_FAMILY } from './planwhyevents';
import { PLAYBOOK_EVENT_FAMILY } from './playbooks';
import { PORTAL_QUESTION_EVENT_FAMILY } from './portalask';
import { PORTAL_QUOTE_EVENT_FAMILY } from './portalquote';
import { PRED_KEEP_EVENT_FAMILY } from './predkeep';
import { PRIVACY_EVENT_FAMILY } from './privacy';
import { PROCESS_CERT_EVENT_FAMILY } from './processes';
import { PRODUCT_EVENT_FAMILY } from './product';
import { PYJOB_EVENT_FAMILY } from './pyjobs';
import { QUOTE_EVENT_FAMILY } from './quote';
import { PRACTICE_RAIL_EVENT_FAMILY } from './railpractice';
import { RATE_REQUEST_EVENT_FAMILY } from './raterequest';
import { DOC_READER_EVENT_FAMILY } from './readersetting';
import { RECOVERY_EVENT_FAMILY } from './recovery';
import { REPLAN_EVENT_FAMILY } from './replanseam';
import { RETURN_EVENT_FAMILY } from './returns';
import { REVIEW_EVENT_FAMILY } from './review';
import { RFQ_EVENT_FAMILY } from './rfqseam';
import { RISK_EVENT_FAMILY } from './risk';
import { ROAD_TIME_EVENT_FAMILY } from './roadtime';
import { SCENARIO_EVENT_FAMILY } from './scenario';
import { SENSOR_EVENT_FAMILY } from './sensors';
import { SHARED_LIMIT_EVENT_FAMILY } from './sharedlimit';
import { SHARED_LOAD_EVENT_FAMILY } from './sharedloadseam';
import { SCORECARD_EVENT_FAMILY } from './sheets';
import { SHIP_SHEET_EVENT_FAMILY } from './shipsheet';
import { SLA_EVENT_FAMILY } from './sla';
import { TARGET_EVENT_FAMILY } from './slabudget';
import { SLOT_EVENT_FAMILY } from './slotting';
import { SOE_EVENT_FAMILY } from './soe';
import { SPEND_EVENT_FAMILY } from './spend';
import { SPOT_EVENT_FAMILY } from './spot';
import { QUERY_EVENT_FAMILY } from './sqltables';
import { STOCK_EVENT_FAMILY } from './stock';
import { STOCK_POLICY_EVENT_FAMILY } from './stockpolicy';
import { SUPPLY_PLAN_EVENT_FAMILY } from './supplyplan';
import { SUPPLIER_EVENT_FAMILY } from './supplyseam';
import { SURCHARGE_EVENT_FAMILY } from './surcharges';
import { TARIFF_EVENT_FAMILY } from './tariff';
import { TAX_MARKET_EVENT_FAMILY } from './taxmarkets';
import { TDS_EVENT_FAMILY } from './tds';
import { TEAM_EVENT_FAMILY } from './team';
import { TOUR_ROLE_EVENT_FAMILY } from './tourroles';
import { TRANSFER_COST_EVENT_FAMILY } from './transfercost';
import { TRIAGE_EVENT_FAMILY } from './triage';
import { VIEW_EVENT_FAMILY } from './views';
import { WEATHER_EVENT_FAMILY } from './weatherseam';
import { WEBHOOK_EVENT_FAMILY } from './webhooks';
import { WH_EVENT_FAMILY } from './whtwin';
import { WMS_EVENT_FAMILY } from './wms';
import { WORK_EVENT_FAMILY } from './work';
import { WORLD_EVENT_FAMILY } from './world';
import { NEWS_EVENT_FAMILY } from './worldnews';
import { YARD_EVENT_FAMILY } from './yard';

export type { FamilyId } from './eventfamily';
export type EventType = KernelEvent['type'];
export interface Family {
  label: string;
  holds: string;
  /** personal data (DPDP Act) the family can carry; empty when none by design */
  personal: string[];
  /** internal commercial data (rates, costs, margin): never in anything a client can see (rule 11) */
  commercial: boolean;
}

export const FAMILIES: Record<FamilyId, Family> = {
  shipments: { label: 'Shipments and milestones', holds: 'Shipment plans, legs, places, references, planned, estimated and actual times, delays, watches, container returns and releases, piece counts', personal: ['Consignee and contact names where a plan or reference carries them'], commercial: false },
  pod: { label: 'Proof of delivery', holds: 'The delivery flag, and what a driver sent from a delivery link: file paths of the photo and signature with their SHA-256, the receiver’s name, capture times, the phone’s location only if the driver allowed it', personal: ['Receiver’s name and signature (file path only; the file is in the private pod bucket)', 'Driver phone location, only when shared'], commercial: false },
  exceptions: { label: 'Exceptions, notes and client updates', holds: 'Exception acknowledgements, assignments, comments and resolutions, checklist ticks, notes, escalation drafts, client updates approved or skipped', personal: ['Free text that may name people', 'User ids of assignees and authors'], commercial: false },
  orders: { label: 'Orders, loads, tenders and trips', holds: 'Orders, loads, equipment, load tenders and replies, spot offers, bids, awards and limits, bookings, trips, dock bookings, returns, handling instructions, shared loads, carrier allocations, sales history for demand planning, supplier commitments and their replies', personal: ['Driver phone number and vehicle number in a tender reply'], commercial: true },
  warehouse: { label: 'Stock and warehouse', holds: 'Stock counts, receipts and moves, site capacity, warehouse and yard setups, slotting, labour plans, stock cost settings, inventory policy inputs, proposals and decisions, one scan per unit done at a warehouse step', personal: ['User id of the person who scanned each unit, with the scan time (a site’s pace is measured from one person’s consecutive scans)'], commercial: true },
  audit: { label: 'Carrier invoices, audit and recovery', holds: 'Rate cards, exchange rates, diesel prices, carrier invoices and their lines, approvals, disputes, recovery cases, gainshare terms and statements shared with a client, supplier GST statements', personal: ['Carrier contact names on invoices'], commercial: true },
  billing: { label: 'Client billing and payments', holds: 'Client rates, invoices and credit notes, GST settings, accounting exports, payment terms and runs, receipts, TDS, carrier tax details, the team’s printed details', personal: ['Carrier PAN (a tax identifier) and bank account details for payment runs'], commercial: true },
  claims: { label: 'Claims', holds: 'Cargo claims: opened, notice sent, filed, settled, closed', personal: ['Contact names in claim notes'], commercial: true },
  quotes: { label: 'Quotes and lane tenders', holds: 'Lane tenders, bids and awards, weekly rate requests to transporters and their answers, quotes drafted and sent, a client’s quote requests and answers', personal: ['Client user ids on portal requests'], commercial: true },
  terms: { label: 'Agreed terms and targets', holds: 'SLA thresholds, lateness costs, client contracts, recorded carrier and warehouse contracts and their obligations, client lifecycle stages, governance reviews and decisions, change requests and improvement commitments, on-time and measure targets, emissions targets, inventory service levels by ABC/XYZ class, electric plans, emission factors, lane cost assumptions, market figures', personal: [], commercial: true },
  reference: { label: 'Reference and partner data', holds: 'Clients, carriers, places, lanes, products, partner documents and onboarding steps, suppliers beyond the first tier, supply sources with lead times and capacity, carrier scorecards, compliance clearances, the customs tariff, exemptions and duty exemption claims, CBAM goods lines and producer emissions answers, master-data governance owners and change proposals and decisions', personal: ['Partner contact names and emails in master data and documents'], commercial: false },
  sensors: { label: 'Cargo sensors', holds: 'Temperature, humidity and shock readings, and the limits they are judged against', personal: [], commercial: false },
  automation: { label: 'AI, automation and planning', holds: 'Ops plans and decisions, moves ordered alone, demand forecasts, overrides and consensus plans, supply gap options chosen, reviews, self-written code proposals and promotions, small apps with their code and versions, learned arrival models, learned disruption delays adopted or retired, scenarios, month-end forecasts, limits for acting alone', personal: [], commercial: true },
  radar: { label: 'Radar, news and weather', holds: 'World events the radar raised, news signals and reviews, weather warnings', personal: [], commercial: false },
  people: { label: 'People, access and privacy settings', holds: 'Team members and roles, client users, invitations, webhook pauses, the data-sharing agreement, AI switched off for a client', personal: ['User ids', 'Invitee email addresses'], commercial: false },
  workspace: { label: 'Personal workspace and learning', holds: 'Saved views, boards, saved queries, predictions kept running on the ML bench, shift handovers, Academy progress, the chosen role for tours, playbooks learned from handled cases and the opt-out', personal: ['User ids', 'Names of colleagues credited on a playbook unless they opted out'], commercial: false },
  integrity: { label: 'Log integrity', holds: 'Hash-chain seals over each shipment’s events', personal: [], commercial: false },
};

/** Every event type in the log, by family, composed from each kernel module's own `…_FAMILY` map, in
 *  alphabetical order. The Record over the whole union is the backstop: a module whose map is not
 *  composed here, or a type mapped nowhere, does not type-check. Add a type's family in its own module. */
export const EVENT_FAMILY: Record<EventType, FamilyId> = {
  ...CORE_EVENT_FAMILY,
  // alphabetical order: put a new one in its place, not at the end (#862)
  ...ACCT_EVENT_FAMILY,
  ...AGENT_WORK_EVENT_FAMILY,
  ...ALLOCATION_EVENT_FAMILY,
  ...APP_EVENT_FAMILY,
  ...AUDIT_EVENT_FAMILY,
  ...AUTONOMY_EVENT_FAMILY,
  ...BILLING_EVENT_FAMILY,
  ...BOARD_EVENT_FAMILY,
  ...BOOKING_AGENT_EVENT_FAMILY,
  ...BRAND_RETURN_EVENT_FAMILY,
  ...BUDGET_EVENT_FAMILY,
  ...CAPA_EVENT_FAMILY,
  ...CARRIER_ACTION_EVENT_FAMILY,
  ...CARTON_EVENT_FAMILY,
  ...CATEGORY_EVENT_FAMILY,
  ...CBAM_EVENT_FAMILY,
  ...CHAIN_EVENT_FAMILY,
  ...CLAIM_EVENT_FAMILY,
  ...CLIENT_AI_EVENT_FAMILY,
  ...CLIENT_CONTRACT_EVENT_FAMILY,
  ...CLIENT_LIFE_EVENT_FAMILY,
  ...CLIENT_REPORT_EVENT_FAMILY,
  ...COMPLIANCE_EVENT_FAMILY,
  ...CONNECTOR_EVENT_FAMILY,
  ...CONTRACT_LIFE_EVENT_FAMILY,
  ...COST_SERVE_EVENT_FAMILY,
  ...CUSTOMS_FILING_EVENT_FAMILY,
  ...CUSTOMS_READY_EVENT_FAMILY,
  ...DAMAGE_EVENT_FAMILY,
  ...DATA_FEED_EVENT_FAMILY,
  ...DECARBON_EVENT_FAMILY,
  ...DEMAND_EVENT_FAMILY,
  ...DISRUPTION_DELAY_EVENT_FAMILY,
  ...DND_EVENT_FAMILY,
  ...DOC_EVENT_FAMILY,
  ...DOC_MAKE_EVENT_FAMILY,
  ...DOC_READER_EVENT_FAMILY,
  ...DOCK_EVENT_FAMILY,
  ...DUTYFIN_EVENT_FAMILY,
  ...E_TRADE_EVENT_FAMILY,
  ...EARLYPAY_EVENT_FAMILY,
  ...ELECTRIC_EVENT_FAMILY,
  ...EMISSION_FACTOR_EVENT_FAMILY,
  ...EMISSIONS_TARGET_EVENT_FAMILY,
  ...EU_CARBON_EVENT_FAMILY,
  ...EVOLVE_EVENT_FAMILY,
  ...EWAY_EVENT_FAMILY,
  ...FEED_HEALTH_EVENT_FAMILY,
  ...FINANCE_AUDIT_EVENT_FAMILY,
  ...FINDING_EVENT_FAMILY,
  ...FORECAST_EVENT_FAMILY,
  ...GST_EVENT_FAMILY,
  ...IBP_CYCLE_EVENT_FAMILY,
  ...INBOUND_EVENT_FAMILY,
  ...INSTRUCTION_EVENT_FAMILY,
  ...INSURANCE_EVENT_FAMILY,
  ...INVENTORY_EVENT_FAMILY,
  ...KNOW_HOW_EVENT_FAMILY,
  ...LABOUR_EVENT_FAMILY,
  ...LANE_COST_EVENT_FAMILY,
  ...LATENESS_EVENT_FAMILY,
  ...LEARNED_ETA_EVENT_FAMILY,
  ...LESSON_EVENT_FAMILY,
  ...LONG_PLAN_EVENT_FAMILY,
  ...M_TARGET_EVENT_FAMILY,
  ...MARKET_WALL_EVENT_FAMILY,
  ...MARKETPLACE_EVENT_FAMILY,
  ...MASTER_DATA_EVENT_FAMILY,
  ...ML_WATCH_EVENT_FAMILY,
  ...NEGOTIATION_EVENT_FAMILY,
  ...NEWS_EVENT_FAMILY,
  ...NOTE_EVENT_FAMILY,
  ...NOTICE_EVENT_FAMILY,
  ...ONBOARDING_EVENT_FAMILY,
  ...OPS_EVENT_FAMILY,
  ...ORDER_EVENT_FAMILY,
  ...OUTREACH_EVENT_FAMILY,
  ...OVERRIDE_EVENT_FAMILY,
  ...PARCEL_EVENT_FAMILY,
  ...PATH_EVENT_FAMILY,
  ...PAY_EVENT_FAMILY,
  ...PAYOUT_EVENT_FAMILY,
  ...PLAN_EVENT_FAMILY,
  ...PLANWHY_EVENT_FAMILY,
  ...PLAYBOOK_EVENT_FAMILY,
  ...PORTAL_QUESTION_EVENT_FAMILY,
  ...PORTAL_QUOTE_EVENT_FAMILY,
  ...PRACTICE_EDI_EVENT_FAMILY,
  ...PRACTICE_MARKET_EVENT_FAMILY,
  ...PRACTICE_RAIL_EVENT_FAMILY,
  ...PRACTICE_TRUST_EVENT_FAMILY,
  ...PRED_KEEP_EVENT_FAMILY,
  ...PRIVACY_EVENT_FAMILY,
  ...PROCESS_CERT_EVENT_FAMILY,
  ...PRODUCT_EVENT_FAMILY,
  ...PYJOB_EVENT_FAMILY,
  ...QUERY_EVENT_FAMILY,
  ...QUOTE_EVENT_FAMILY,
  ...RATE_REQUEST_EVENT_FAMILY,
  ...RECOVERY_EVENT_FAMILY,
  ...REPLAN_EVENT_FAMILY,
  ...RETURN_EVENT_FAMILY,
  ...REVIEW_EVENT_FAMILY,
  ...RFQ_EVENT_FAMILY,
  ...RISK_EVENT_FAMILY,
  ...ROAD_TIME_EVENT_FAMILY,
  ...ROUTINE_EVENT_FAMILY,
  ...SCENARIO_EVENT_FAMILY,
  ...SCORECARD_EVENT_FAMILY,
  ...SENSOR_EVENT_FAMILY,
  ...SHARED_LIMIT_EVENT_FAMILY,
  ...SHARED_LOAD_EVENT_FAMILY,
  ...SHARING_EVENT_FAMILY,
  ...SHIP_SHEET_EVENT_FAMILY,
  ...SLA_EVENT_FAMILY,
  ...SLOT_EVENT_FAMILY,
  ...SOE_EVENT_FAMILY,
  ...SPEND_EVENT_FAMILY,
  ...SPOT_EVENT_FAMILY,
  ...STOCK_EVENT_FAMILY,
  ...STOCK_POLICY_EVENT_FAMILY,
  ...SUPPLIER_EVENT_FAMILY,
  ...SUPPLY_PLAN_EVENT_FAMILY,
  ...SURCHARGE_EVENT_FAMILY,
  ...TARGET_EVENT_FAMILY,
  ...TARIFF_EVENT_FAMILY,
  ...TAX_MARKET_EVENT_FAMILY,
  ...TDS_EVENT_FAMILY,
  ...TEAM_EVENT_FAMILY,
  ...TOUR_ROLE_EVENT_FAMILY,
  ...TRANSFER_COST_EVENT_FAMILY,
  ...TRIAGE_EVENT_FAMILY,
  ...VIEW_EVENT_FAMILY,
  ...WEATHER_EVENT_FAMILY,
  ...WEATHER_FEED_EVENT_FAMILY,
  ...WEBHOOK_EVENT_FAMILY,
  ...WH_EVENT_FAMILY,
  ...WMS_EVENT_FAMILY,
  ...WORK_EVENT_FAMILY,
  ...WORLD_EVENT_FAMILY,
  ...YARD_EVENT_FAMILY,
};

export const EVENT_TYPES = Object.keys(EVENT_FAMILY) as EventType[];
const PORTAL = new Set<string>(PORTAL_EVENT_TYPES);

export interface EventRow {
  type: EventType;
  family: FamilyId;
  /** the least role that may write it (roles.ts) */
  writer: Role;
  /** the client portal reads a copy rebuilt from named fields (client_events) */
  portal: boolean;
}
export const eventRows = (): EventRow[] => EVENT_TYPES.map((type) => ({ type, family: EVENT_FAMILY[type], writer: roleFor(type), portal: PORTAL.has(type) }));

/** Where events live: the collections of the store (`Backend`, kernel/store.ts). */
export const STORE_COLLECTIONS: Record<string, { holds: string; retention: string }> = {
  events: { holds: 'The event log: one event or a batch of events per document', retention: 'Kept indefinitely; append-only. Event documents are removed only by compaction into the archive' },
  archive: { holds: 'Compacted histories of finished shipments', retention: 'Kept indefinitely' },
  telemetry: { holds: 'The latest position per moving shipment', retention: 'Replaced on each update' },
  staging: { holds: 'Working data such as intake candidates waiting for a person', retention: 'Until replaced or cleared' },
};

export interface TableRow {
  holds: string;
  personal: string;
  read: string;
}
/** Database tables on the standalone site (supabase/migrations). The test fails if a migration creates a table not listed here. */
export const TABLES: Record<string, TableRow> = {
  'public.teams': { holds: 'Team name', personal: '–', read: 'Members of the team' },
  'public.memberships': { holds: 'User, team, role, display name', personal: 'Display name', read: 'Members of the team; admins change them' },
  'public.client_members': { holds: 'Client portal users and their client', personal: 'Display name', read: 'Admins and the person' },
  'public.team_invites': { holds: 'Pending invitations', personal: 'Invitee email', read: 'Admins' },
  'public.team_founders': { holds: 'Who may create a team', personal: 'User id', read: 'Nobody signed in (server only)' },
  'public.admin_event_types': { holds: 'The event types only an admin may write', personal: '–', read: 'Anyone signed in' },
  'public.docs': { holds: 'The store collections above (events, archive, telemetry, staging)', personal: 'See the event families', read: 'Members of the team; contributors and admins write' },
  'public.client_events': { holds: 'The client-safe copy of allowlisted event types, rebuilt from named fields', personal: 'References and place names; the delivery flag only', read: 'That client’s portal users and team members' },
  'public.warehouse_refs': { holds: 'Which client a warehouse notice, pick list, dock slot or dispatch request belongs to', personal: '–', read: 'Members of the team' },
  'public.shipment_clients': { holds: 'Which client a shipment belongs to', personal: '–', read: 'Members of the team' },
  'public.agent_alone_spend': { holds: 'What each live document added to what agents spent alone, for the limit they share (#1464)', personal: '–', read: 'Nobody; only the database check' },
  'public.agent_shared_limits': { holds: 'Each team\u2019s latest daily limit all agents share, in the live workspace (#1464)', personal: '–', read: 'Nobody; only the database check' },
  'public.team_reference': { holds: 'Folded lanes, places and clients for the portal', personal: '–', read: 'Nobody signed in (functions only)' },
  'public.ai_calls': { holds: 'Log of Claude calls: size, tokens, cost, outcome. Never the prompt', personal: 'User id', read: 'The person’s own calls; admins the team’s' },
  'public.worker_runs': { holds: 'One row per team per scheduled run', personal: '–', read: 'Admins' },
  'public.notifications': { holds: 'Alerts', personal: 'User id, alert text', read: 'The person' },
  'public.notify_prefs': { holds: 'Each person’s alert settings', personal: 'User id, time zone', read: 'The person' },
  'public.action_links': { holds: 'Approve links; token stored only as SHA-256', personal: 'Maker’s user id', read: 'Nobody signed in (server only)' },
  'public.pod_links': { holds: 'Delivery links; token stored only as SHA-256', personal: 'Maker’s user id', read: 'Members of the team' },
  'public.tender_links': { holds: 'Carrier tender links; token stored only as SHA-256', personal: 'Maker’s user id; driver phone and vehicle number in an answer', read: 'Members of the team' },
  'public.tracking_links': { holds: 'Consignee tracking links; token stored only as SHA-256', personal: 'Maker’s user id', read: 'Members of the team; that client’s portal users' },
  'public.rate_request_links': { holds: 'Weekly rate request links to transporters; token stored only as SHA-256', personal: 'Maker’s user id', read: 'Members of the team' },
  'public.signup_settings': { holds: 'Whether self-serve sign-up is open (#495), one row; the owner sets it', personal: '–', read: 'Nobody signed in (functions only)' },
  'public.signup_purges': { holds: 'Self-serve teams deleted by the 30-day purge (#495): team id and name, the sign-up, when', personal: 'Team name', read: 'Nobody signed in (the owner, with the service role)' },
  'public.team_signups': { holds: 'Self-serve sign-ups (#495): who started which shipper team and when, for the rate limits; kept when the team is deleted', personal: 'User id, email address', read: 'Nobody signed in (functions only)' },
  'public.market_quotes': { holds: 'Marketplace quotes: rates per lane, transit days, validity', personal: 'Quoter’s user id', read: 'The quoting team and the asking team only' },
  'public.market_requests': { holds: 'Marketplace lane requests: lanes, volumes, dates, service needs; no prices or invoices', personal: 'Poster’s user id', read: 'The asking team; listed teams whose modes fit, while open' },
  'public.market_listings': { holds: 'Marketplace listings: name, modes, regions, lanes served and figures a team chooses to publish', personal: 'None', read: 'Members of any team' },
  'pool.training_runs': { holds: 'Which data version trained which model, with a note', personal: 'None', read: 'Service role only' },
  'pool.data_versions': { holds: 'Which pooled rows a training job read: use, highest row id, counts and a digest', personal: 'None', read: 'Service role only' },
  'pool.rows': { holds: 'Consented, anonymised rows from teams (lane by region, ISO week, counts, rounded medians); no names, places, references or margins', personal: 'None', read: 'Nobody through the API; pooled benchmarks only above 5 teams and 20 prices' },
  'pool.contributions': { holds: 'Pooled data store audit: every batch a team sent and every withdrawal, with use, rows, digest and time', personal: 'Sender’s user id', read: 'Nobody through the API; a team sees its own totals through pool_status' },
  'public.supplier_links': { holds: 'Supplier update links for inbound purchase orders; token stored only as SHA-256', personal: 'Maker’s user id', read: 'Members of the team' },
  'public.supply_commit_links': { holds: 'Supplier commitment links: the quantities a supply plan asks of one supplier by SKU, site and period, with no customer, demand or cost; token stored only as SHA-256', personal: 'Maker’s user id', read: 'Members of the team' },
  'public.feed_keys': { holds: 'Power BI feed keys, hash only', personal: 'Maker’s user id', read: 'Nobody signed in directly; admins list them through a function' },
  'public.sensor_keys': { holds: 'Sensor ingest keys, hash only', personal: 'Maker’s user id', read: 'Nobody signed in directly; admins through a function' },
  'public.sensor_devices': { holds: 'Devices linked to shipments', personal: '–', read: 'Members of the team' },
  'public.team_channels': { holds: 'Slack or Teams webhook address (a secret)', personal: '–', read: 'Nobody signed in (server only)' },
  'public.edi_files': { holds: 'Log of EDI files read, with hash and outcome', personal: 'Contact names inside partner files, possibly', read: 'Members of the team' },
  'public.webhooks': { holds: 'Client webhooks: address and kinds', personal: '–', read: 'Admins' },
  'public.webhook_secrets': { holds: 'Webhook signing secrets', personal: '–', read: 'Nobody signed in (server only)' },
  'public.webhook_deliveries': { holds: 'Webhook deliveries queued and sent', personal: 'References in the payload', read: 'Admins' },
  'public.webhook_attempts': { holds: 'Each delivery attempt and its answer', personal: '–', read: 'Admins' },
  'public.webhook_state': { holds: 'Failure counts per webhook', personal: '–', read: 'Nobody signed in (server only)' },
  'public.page_errors': { holds: 'Scrubbed page errors: kind, short message with no numbers or addresses, build and screen; never who or which team', personal: 'Sender address hash, blanked after an hour, for the rate limit only', read: 'Nobody signed in (server only)' },
  'backup.history': { holds: 'Every prior version of docs, memberships and client_members rows', personal: 'Everything in those rows', read: 'Nobody signed in (schema not served)' },
  'backup.kept_since': { holds: 'The earliest moment a restore can go back to', personal: '–', read: 'Nobody signed in (schema not served)' },
};

/** Storage buckets (private). */
export const BUCKETS: Record<string, TableRow> = {
  edi: { holds: 'Partner EDI and CSV files: inbox, processed, rejected, outbox; up to 5 MB each', personal: 'Contact names and addresses partner files carry', read: 'Members, their team’s folder' },
  pod: { holds: 'Delivery photos and signatures, JPEG or PNG up to 5 MB, redrawn at 1600 px so camera location data is dropped', personal: 'Receiver’s signature; photos may show people', read: 'Members, their team’s folder' },
};

export interface Processor {
  name: string;
  role: 'sub-processor' | 'outside service';
  purpose: string;
  data: string;
  location: string;
}
export const PROCESSORS: Processor[] = [
  { name: 'Supabase', role: 'sub-processor', purpose: 'Database, sign-in, file storage, scheduled worker', data: 'All customer data at rest; staff and client user emails', location: 'Mumbai, India (to confirm in the dashboard)' },
  { name: 'Cloudflare', role: 'sub-processor', purpose: 'Hosting the app and the Claude proxy function', data: 'Request metadata; AI prompts and replies in transit; nothing at rest', location: 'Global edge network (to confirm)' },
  { name: 'Anthropic', role: 'sub-processor', purpose: 'Claude API for AI features; the Claude artifact form', data: 'Prompts and replies, which can carry shipment facts and document text. None for a client whose AI is switched off', location: 'Outside India; to confirm (expected United States)' },
  { name: 'GitHub', role: 'outside service', purpose: 'Code, issues, CI, monitoring', data: 'No customer data', location: 'To confirm (United States)' },
  { name: 'Google Cloud (BigQuery)', role: 'outside service', purpose: 'Reading the public GDELT news dataset, when keyed', data: 'Positions rounded to about 11 km and carrier name patterns; no team, place or client names', location: 'To confirm' },
  { name: 'Ocean carriers', role: 'outside service', purpose: 'Track and trace, when keyed per carrier', data: 'Container or bill of lading numbers', location: 'Varies' },
  { name: 'Slack, Microsoft Teams', role: 'outside service', purpose: 'Optional team channel posts set by the customer’s admin', data: 'Plan name, counts, link; no costs or approve links', location: 'The customer’s workspace' },
];

export type ControlStatus = 'in place' | 'partial' | 'planned' | 'gap';
export interface Control {
  id: string;
  name: string;
  soc2: string[];
  iso: string[];
  status: ControlStatus;
  evidence: string;
  /** what is missing, and the issue that tracks it */
  gap?: string;
}
/** Controls as built, mapped to SOC 2 criteria and ISO/IEC 27001:2022 Annex A. The long form is docs/security/control-matrix.md. */
export const CONTROLS: Control[] = [
  { id: 'AC-1', name: 'Team isolation by row-level security', soc2: ['CC6.1'], iso: ['5.15', '8.3'], status: 'in place', evidence: 'Every public table has row-level security (supabase/migrations); backend tests in tests/backend' },
  { id: 'AC-2', name: 'Roles checked action by action', soc2: ['CC6.3'], iso: ['5.15', '5.18'], status: 'partial', evidence: 'src/kernel/roles.ts in the app; admin_event_types in the database', gap: 'Newer admin-only types (data sharing, AI off) are enforced in the app only until a migration adds them (code session, #487)' },
  { id: 'AC-3', name: 'Invitation only, sign-up off, last admin protected', soc2: ['CC6.2'], iso: ['5.16', '5.18'], status: 'in place', evidence: 'server/team, supabase/migrations/20261219010000_team_admin.sql; membership changes logged as events' },
  { id: 'AC-4', name: 'Multi-factor and single sign-on', soc2: ['CC6.1'], iso: ['5.17', '8.5'], status: 'planned', evidence: 'Emailed sign-in links only today', gap: 'Single sign-on and MFA for admins: #108' },
  { id: 'AC-5', name: 'Client portal sees only an allowlisted copy', soc2: ['C1.1', 'CC6.1'], iso: ['5.12', '8.3'], status: 'in place', evidence: 'client_events built by a trigger from named fields; src/kernel/portal.ts' },
  { id: 'CR-1', name: 'Secrets never in the browser or the build', soc2: ['CC6.1', 'CC6.7'], iso: ['8.24', '5.17'], status: 'in place', evidence: 'vite.config.ts refuses secret keys; scripts/check-build-secrets.mjs in the Security workflow' },
  { id: 'CR-2', name: 'Encryption in transit', soc2: ['CC6.7'], iso: ['8.24'], status: 'in place', evidence: 'HTTPS by the platforms; HSTS header written by scripts/security-headers.mjs' },
  { id: 'CR-3', name: 'Encryption at rest', soc2: ['CC6.1'], iso: ['8.24'], status: 'partial', evidence: 'Provided by the hosting vendor (vendor’s claim, to confirm against its current report); no encryption of our own on top', gap: 'Vendor report to collect for the vendor file (owner)' },
  { id: 'LG-1', name: 'Append-only, tamper-evident event log', soc2: ['PI1.1', 'CC7.2'], iso: ['8.15'], status: 'in place', evidence: 'No update policy on events; SHA-256 chains and seals (src/kernel/chain.ts); tools/verify-log.mjs' },
  { id: 'LG-2', name: 'Security event monitoring and alerting', soc2: ['CC7.2', 'CC7.3'], iso: ['8.16'], status: 'gap', evidence: 'Uptime and health checks every 30 minutes (.github/workflows/monitor.yml)', gap: 'Alerts on failed sign-ins and policy denials, and an uptime record: #108, #488' },
  { id: 'BK-1', name: 'Backups and restore', soc2: ['A1.2', 'CC7.5'], iso: ['8.13'], status: 'partial', evidence: '30-day in-database history with a rehearsed restore (supabase/migrations/20261218020000_backups.sql, tests/backend/backup.test.ts)', gap: 'Copy outside the project, Storage files: #108' },
  { id: 'AV-1', name: 'Availability commitment and status page', soc2: ['A1.1'], iso: ['5.30'], status: 'planned', evidence: 'Monitoring only', gap: 'Uptime record and status page: #488' },
  { id: 'VM-1', name: 'Vulnerability scanning in CI', soc2: ['CC7.1', 'CC8.1'], iso: ['8.8', '8.28'], status: 'partial', evidence: 'Secret scan, dependency audit, CodeQL and Dependabot (.github/workflows/security.yml)', gap: 'Not yet required checks (owner setting); no outside penetration test yet (owner, needs a vendor)' },
  { id: 'CM-1', name: 'Change management', soc2: ['CC8.1'], iso: ['8.32'], status: 'partial', evidence: 'Pull requests with five required CI checks; migrations as files', gap: 'No required human review; the owner can bypass protection' },
  { id: 'AI-1', name: 'Rule fallback for every AI feature', soc2: ['CC9.1', 'PI1.2'], iso: ['5.30'], status: 'in place', evidence: 'CLAUDE.md rule 3; src/kernel/ai.ts' },
  { id: 'AI-2', name: 'AI switched off per client (data stays in India)', soc2: ['C1.1', 'P4.1'], iso: ['5.34', '5.14'], status: 'partial', evidence: 'CLIENT_AI_SET; the guard in src/kernel/ai.ts holds back every browser call carrying that client’s data (tests/logic/aiofftest.ts)', gap: 'The Claude proxy and the scheduled worker must honour it on the server too (code session, #487)' },
  { id: 'AI-3', name: 'Prompts never logged; budgets per person and team', soc2: ['CC6.1', 'P4.2'], iso: ['5.34'], status: 'in place', evidence: 'ai_calls holds size, tokens and cost only; server/ai' },
  { id: 'PR-1', name: 'Retention and scheduled deletion of personal data', soc2: ['P4.2', 'CC6.5'], iso: ['5.33', '5.34', '8.10'], status: 'planned', evidence: 'Draft schedule (docs/security/policies/data-retention.md); backup history purged at 30 days', gap: 'Purge on a schedule: #392' },
  { id: 'IR-1', name: 'Incident response', soc2: ['CC7.3', 'CC7.4'], iso: ['5.24', '5.25', '5.26'], status: 'partial', evidence: 'Monitor opens incident issues; draft plan docs/security/policies/incident-response.md', gap: 'Plan not adopted or rehearsed (owner)' },
  { id: 'VE-1', name: 'Vendor management', soc2: ['CC9.2'], iso: ['5.19', '5.21', '5.23'], status: 'partial', evidence: 'Sub-processor list (docs/security/subprocessors.md)', gap: 'Vendor reports and signed DPAs on file (owner)' },
  { id: 'PO-1', name: 'Policies adopted', soc2: ['CC1.1', 'CC5.3'], iso: ['5.1'], status: 'gap', evidence: 'Drafts in docs/security/policies', gap: 'Owner signs and dates them' },
];

export interface CertStep {
  step: string;
  status: 'not started' | 'planned' | 'in progress';
  needs: string;
}
export const CERT_PLAN: CertStep[] = [
  { step: 'Close the open security items: database rules for the newer admin-only types and AI off on the server', status: 'in progress', needs: 'Code session (#487)' },
  { step: 'Production basics: single sign-on, MFA for admins, backups outside the project, monitoring and audit export', status: 'planned', needs: '#108' },
  { step: 'Uptime record and status page', status: 'planned', needs: '#488' },
  { step: 'Purge personal data on a schedule', status: 'planned', needs: '#392' },
  { step: 'Adopt the policies, a risk register and an asset inventory', status: 'not started', needs: 'The owner' },
  { step: 'Lawyer reviews the DPDP data processing agreement and privacy notice', status: 'not started', needs: 'The owner and a lawyer' },
  { step: 'Outside penetration test, fixes and retest', status: 'not started', needs: 'The owner and a testing vendor' },
  { step: 'SOC 2 Type I readiness, then the Type I report', status: 'not started', needs: 'The owner and a licensed CPA firm' },
  { step: 'SOC 2 Type II observation window and report', status: 'not started', needs: 'After Type I' },
  { step: 'ISO/IEC 27001: scope, Statement of Applicability, internal audit, Stage 1 and Stage 2 audits', status: 'not started', needs: 'The owner and an accredited certification body' },
];

/** Phrases that would claim a certification, audit or test that has not happened. */
const CLAIMS: RegExp[] = [
  /\b(is|are|we're|we are|been|now|fully)\s+(soc ?2|iso(\/iec)? ?27001)[^.\n]{0,20}\b(certified|compliant|audited|attested)/i,
  /\b(soc ?2|iso(\/iec)? ?27001)[\s-]+(certified|compliant|attested)\b/i,
  /\bcertified (to|under|against|for) (soc ?2|iso)/i,
  /(?<!\b(you|we|i|they) )\b(holds?|has|achieved|obtained|received|passed)\s+(a |an |our |the )?(soc ?2|iso(\/iec)? ?27001)\b/i,
  /\bwe (hold|have|achieved|obtained|received|passed)\s+(a |an |our |the )?(soc ?2|iso(\/iec)? ?27001)\b(?![^\n]*\?)/i,
  /\bpenetration test(ing)? (was |has been |have been )?(completed|passed|done|performed)\b/i,
  /\b(passed|completed) (a |an |our )?(penetration|pen) test/i,
];
/** Lines of `text` that claim a certification, audit or test. The pack must have none. */
export const certificationClaims = (text: string) => text.split('\n').filter((l) => CLAIMS.some((r) => r.test(l)));

const cell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const table = (head: string[], rows: string[][]) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
const ROLE_WORD: Record<Role, string> = { viewer: 'Viewer', contributor: 'Contributor', admin: 'Admin' };

export interface PackOptions {
  /** a line about this copy (team, workspace, AI settings, date); left out of the committed docs file */
  stamp?: string[];
}

/** The whole pack as one Markdown document. */
export function packMarkdown(opts: PackOptions = {}): string {
  const rows = eventRows();
  const byFamily = new Map<FamilyId, EventRow[]>();
  for (const r of rows) byFamily.set(r.family, [...(byFamily.get(r.family) ?? []), r]);
  const out: string[] = [];
  out.push('# Security and privacy pack');
  out.push('');
  out.push('4PL OS is a prototype, not yet sold. This pack states what is built. Nothing in it is a certification: no outside auditor or penetration tester has reviewed the product yet, and the steps to get there are listed under "Certification plan". The long-form evidence, with the file behind every statement, is in `docs/security/` of the repository.');
  out.push('');
  out.push('Generated from the code (`src/kernel/securitypack.ts`): the event list, the roles and the client portal column come from the kernel itself, so they cannot drift from it.');
  if (opts.stamp?.length) out.push('', ...opts.stamp.map((s) => `- ${s}`));
  out.push('', '## Contents', '', '1. Data map', '2. Where data is stored and who can read it', '3. Sub-processors', '4. Data retention', '5. AI processing and data residency', '6. Access control', '7. Encryption', '8. Backups and restore', '9. Incident response', '10. DPDP Act terms (draft for a lawyer’s review)', '11. Certification plan and control mapping');

  out.push('', '## 1. Data map', '');
  out.push(`Everything the product stores is an event in one append-only log. There are ${rows.length} event types in ${byFamily.size} families. "Writer" is the least role that may write the type; "Client portal" says whether a client’s users can read a copy (rebuilt from named fields, so costs, rates, margin, notes and people never reach it).`);
  out.push('');
  out.push(table(['Family', 'What it holds', 'Personal data', 'Commercial (internal only)', 'Types', 'Admin-only types', 'Client portal reads'], [...byFamily].map(([f, rs]) => [FAMILIES[f].label, FAMILIES[f].holds, FAMILIES[f].personal.join('; ') || 'None by design', FAMILIES[f].commercial ? 'Yes' : 'No', String(rs.length), String(rs.filter((r) => r.writer === 'admin').length), rs.filter((r) => r.portal).map((r) => r.type).join(', ') || 'None'])));
  out.push('', '### Every event type', '');
  out.push(table(['Event type', 'Family', 'Writer', 'Client portal'], rows.map((r) => [`\`${r.type}\``, FAMILIES[r.family].label, ROLE_WORD[r.writer], r.portal ? 'Yes (allowlisted copy)' : 'No'])));
  out.push('', 'Viewers read every event of their team and write none. Personal data categories: staff and client user emails and names, driver phone numbers and (only when shared) location, receivers’ names and signatures, partner contact details. No health data is collected by design. A carrier’s PAN is held for tax deducted at source; for an individual transporter it is personal data. A document a customer uploads to intake can carry whatever it holds.');

  out.push('', '## 2. Where data is stored and who can read it', '');
  out.push('Standalone (the product a customer uses): Supabase, with row-level security on every table. The Claude artifact form is a showcase on practice data and must not hold real customer data.');
  out.push('', '### Store collections', '');
  out.push(table(['Collection', 'What it holds', 'Retention today'], Object.entries(STORE_COLLECTIONS).map(([k, v]) => [`\`${k}\``, v.holds, v.retention])));
  out.push('', '### Database tables', '');
  out.push(table(['Table', 'What it holds', 'Personal data', 'Who can read'], Object.entries(TABLES).map(([k, v]) => [`\`${k}\``, v.holds, v.personal, v.read])));
  out.push('', '### File storage (private buckets)', '');
  out.push(table(['Bucket', 'What it holds', 'Personal data', 'Who can read'], Object.entries(BUCKETS).map(([k, v]) => [`\`${k}\``, v.holds, v.personal, v.read])));
  out.push('', 'Each signed-in browser keeps a copy of its team’s documents in IndexedDB, per person and team, deleted on sign-out.');

  out.push('', '## 3. Sub-processors', '');
  out.push(table(['Vendor', 'Role', 'Purpose', 'Data', 'Location'], PROCESSORS.map((p) => [p.name, p.role, p.purpose, p.data, p.location])));
  out.push('', 'Locations marked "to confirm" are checked in each vendor’s dashboard or contract before the list is given to a customer. Not chosen yet: an email provider for alerts, an identity provider for single sign-on (#108), and a backup copy outside the project (#108).');

  out.push('', '## 4. Data retention', '');
  out.push('As built today: the event log, the archive, proof-of-delivery photos and EDI files are kept indefinitely; the database’s change history is purged after 30 days; the browser copy is deleted on sign-out. A retention schedule is drafted (`docs/security/policies/data-retention.md`) and purging personal data on a schedule is planned (#392). Until then, deletion at the end of a contract is a manual step by the owner.');

  out.push('', '## 5. AI processing and data residency', '');
  out.push('AI features call the Claude API, which processes data outside India. Every AI feature has a rule-based answer that needs no AI. An admin can switch AI off for one client or for every client (Sim & data → Security and privacy). The setting is an event in the log (`CLIENT_AI_SET`), with who and when.');
  out.push('', 'While a client’s AI is off, the app’s gateway to Claude (`src/kernel/ai.ts`) holds back every call whose prompt carries that client’s data — its id, name, short name or GSTIN, or the id or a reference of one of its shipments — and the screen uses its rule-based answer. Images cannot be checked for a client’s name, so image reading stops while any client has AI off. A document that names none of these cannot be attributed to a client: the switch for every client covers that case.');
  out.push('', 'Built so far: the guard in the browser app, tested in `tests/logic/aiofftest.ts`. Planned: the Claude proxy and the scheduled worker honour the same setting on the server (code session, #487). Prompts are never stored: the call log keeps size, tokens and cost only.');

  out.push('', '## 6. Access control', '');
  out.push('- Roles: viewer (reads), contributor (runs the day), admin (changes agreed terms, approves money, manages people). The app refuses an event the writer’s role does not allow; the database refuses the admin-only types listed in `admin_event_types`. Newer admin-only types are enforced in the app until their migration lands (#487).');
  out.push('- Sign-up is off: an admin invites people. The last admin cannot be removed. Every change to the team’s people is an event in its log.');
  out.push('- Client users read only their client’s allowlisted copy. Links for people without an account (approve, delivery, tender, tracking, rate request) carry a 32-byte random token, stored only as a SHA-256 hash, after the # in the address, with an expiry.');
  out.push('- Sign-in is by emailed link. Single sign-on and multi-factor sign-in are planned (#108).');
  out.push('- Anything that contacts a client, and anything that spends money above an admin-set limit that starts at zero, needs a person’s approval, enforced in code.');

  out.push('', '## 7. Encryption', '');
  out.push('- In transit: HTTPS everywhere, provided by the hosting platforms; the standalone site sends HSTS and other security headers.');
  out.push('- At rest: provided by the database and storage vendor (the vendor’s claim, to confirm against its current report). There is no application-level encryption on top.');
  out.push('- Secrets: the browser holds only public values; the build refuses a key that looks secret; server secrets are platform secrets; link tokens and machine keys are stored only as hashes.');

  out.push('', '## 8. Backups and restore', '');
  out.push('The database keeps its own 30-day history of every change to the event store and memberships, and a team can be restored to a moment within those 30 days (dry run first; the restore is itself recorded). The restore is rehearsed by an automated test. Not covered yet: loss of the whole project, the file buckets, and a copy outside the project (#108).');

  out.push('', '## 9. Incident response', '');
  out.push('An automated monitor checks the site, the AI proxy and the scheduled worker every 30 minutes and opens an incident issue on failure. A draft incident response plan (`docs/security/policies/incident-response.md`) covers triage, containment, notification and review; it is not yet adopted or rehearsed. Breach notification timelines under the DPDP Act and CERT-In directions are for the lawyer’s review. Alerting on security events (failed sign-ins, policy denials) is planned (#108); an uptime record and status page are planned (#488).');

  out.push('', '## 10. DPDP Act terms (draft for a lawyer’s review)', '');
  out.push('**Draft. Not legal advice. Not reviewed by a lawyer. Not signed.** The full drafts are `docs/security/dpdp/data-processing-agreement.md` and `docs/security/dpdp/privacy-notice.md`. Outline of the proposed terms:');
  out.push('');
  out.push('- Roles: the customer (the 4PL) is the Data Fiduciary for its shipment, client and partner data; 4PL OS processes it as its Data Processor, only on the customer’s documented instructions.');
  out.push('- Purpose: running the customer’s logistics operations in the product. No sale of personal data; pooled data only under the separate data-sharing agreement, anonymised and off until an admin agrees.');
  out.push('- Sub-processors: the list in section 3, with advance notice of a new one.');
  out.push('- Transfers outside India: only to the sub-processors listed, never to a country the Government restricts; AI processing can be switched off per client (section 5).');
  out.push('- Security: the measures in sections 6 to 8.');
  out.push('- Breach: notice to the customer without undue delay, with what is known, so it can meet its own duties to the Data Protection Board and the people affected. Exact timelines for the lawyer.');
  out.push('- Rights of data principals: the processor helps the customer answer access, correction and erasure requests.');
  out.push('- Retention and return: data returned or deleted at the end of the contract (scheduled purging planned, #392).');

  out.push('', '## 11. Certification plan and control mapping', '');
  out.push('No certification is held, and no audit or penetration test has taken place. The plan, in order:');
  out.push('');
  out.push(table(['Step', 'Status', 'Needs'], CERT_PLAN.map((c) => [c.step, c.status, c.needs])));
  out.push('', '### Controls mapped to SOC 2 and ISO/IEC 27001:2022 Annex A', '');
  out.push(table(['Control', 'SOC 2 criteria', 'ISO 27001 Annex A', 'Status', 'Evidence', 'Gap'], CONTROLS.map((c) => [`${c.id} ${c.name}`, c.soc2.join(', '), c.iso.join(', '), c.status, c.evidence, c.gap ?? '–'])));
  const n = (s: ControlStatus) => CONTROLS.filter((c) => c.status === s).length;
  out.push('', `${CONTROLS.length} controls: ${n('in place')} in place, ${n('partial')} partial, ${n('planned')} planned, ${n('gap')} gaps. The full criteria-by-criteria matrix is \`docs/security/control-matrix.md\`.`);
  out.push('');
  return out.join('\n');
}
