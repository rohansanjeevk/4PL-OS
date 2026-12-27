// Role permissions, checked action by action (#99).
//
//   viewer       reads everything, writes nothing
//   contributor  runs the day: exceptions, shipments, orders, intake, claims, the ops room within its limits,
//                drafts of invoices, credit notes and tenders, bids
//   admin        also changes what the business has agreed or decided: SLA thresholds, lateness costs, rates
//                and rate cards, exchange rates, reference data, approving client invoices and credit notes,
//                carrier invoice approvals and settlements, tender awards, promoting self-written code and
//                adopting a rewritten strategy, and the ops room's limits for acting alone (#247)
//
// The kernel refuses an event the writer's role does not allow (kernel.tsx `put`), whatever the screen does,
// and the screens disable what a role cannot do with `k.can(type)`. Writes by the system itself (the radar,
// the simulator, recorded reviews) carry actor 'system' and are not a person's action.
export type Role = 'viewer' | 'contributor' | 'admin';
export const ROLE_LABEL: Record<Role, string> = { viewer: 'Viewer', contributor: 'Contributor', admin: 'Admin' };
const RANK: Record<Role, number> = { viewer: 0, contributor: 1, admin: 2 };

export const ADMIN_ONLY = new Set<string>([
  'RETENTION_SET', // #392: the team's retention periods for personal data
  'PERSONAL_DATA_PURGED', // #392: written only by the worker (service role)
  'SLA_SET',
  'LATENESS_SET',
  'CLIENT_RATE_SET',
  'ROAD_TIMING_SET', // #459
  'NO_ENTRY_SET', // #459
  'GST_SETTINGS_SET', // the team's GSTIN, state and rates per SAC code (#384)
  'TAX_MARKETS_SET', // #559
  'DATA_SHARING_SET', // the data-sharing agreement (#545); migration 20261222070000_pooled_store.sql (#546)
  'FREIGHT_BUDGET_SET', // the freight budget (#496); migration 20261222080000_freight_budget_admin_rule.sql
  'TEAM_PLAN_SET', // the team's plan (#495); migration 20261222120000_shipper_signup_plans.sql
  'PARCEL_SERVICE_PUBLISHED', // a parcel rate sheet published, like a rate card (#698); migration 20261222090000_parcel_admin_rule.sql (#701)
  'ACCT_SETTINGS_SET', // ledger names, bank details and bank layouts for the accounting export (#386)
  'CLIENT_INVOICE_DECIDED',
  'CLIENT_CREDIT_DECIDED',
  'CLIENT_TARGET_SET',
  'CLIENT_STAGE_SET', // moving a client through its lifecycle stages (#720); migration 20261222100000_client_lifecycle_admin_rule.sql (#766)
  'CLIENT_CHANGE_DECIDED', // approving or rejecting a client change request (#720); same migration
  'EMISSIONS_TARGET_SET',
  'ELECTRIC_PLAN_SET',
  'RETURN_DECIDED',
  'RETURN_RATE_SET',
  'TARIFF_IMPORTED', // #460
  'TARIFF_EXEMPTION_SET', // #460
  'RATECARD_PUBLISHED',
  'FX_RATE_SET',
  'DIESEL_PRICE_SET', // weekly diesel prices behind the fuel clauses (#387)
  'MARKET_SETTINGS_SET', // the margin above market that flags a carrier, and when a market figure is out of date (#398)
  'SHOULD_COST_SET', // the inputs behind the should-cost estimate per lane (#407)
  'TOLLS_SET', // tolls per lane and truck for the should-cost estimate (#407)
  'REF_CLIENT_SET',
  'REF_LOCATION_SET',
  'REF_PARTY_SET',
  'REF_LANE_SET', // a lane the team defines (#370)
  'INVOICE_APPROVED',
  'DISPUTE_SETTLED',
  'CLAIM_SETTLED',
  'RFQ_COUNTER_LIMITS_SET',
  'RFQ_AWARDED',
  'COMPLIANCE_CLEARED',
  'CLIENT_CONTRACT_SET',
  'SHARED_LOAD_RULE_SET', // how a shared load's cost is split between clients (#420)
  'CARRIER_BLOCK_LIFTED',
  'LABOUR_RATES_SET',
  'AUTONOMY_BARS_SET',
  'OPS_LIMITS_SET',
  'MEASURE_TARGET_SET',
  'MEASURE_TARGET_REMOVED',
  'PAYRUN_DECIDED',
  'PAY_TERMS_SET',
  'CARRIER_TAX_SET', // a carrier's PAN and transporter declaration decide its TDS (#385)
  'TDS_RATES_SET',
  'TEAM_DETAILS_SET', // the name, address and GSTIN printed on documents the OS makes (#389)
  'ALLOCATION_SET',
  'ALLOCATION_REMOVED',
  'RFQ_CANCELLED',
  'MODULE_PROMOTED',
  'LEARNED_ETA_ADOPTED', // a learned model replaces the built-in arrival prediction (#315)
  'STRATEGY_ADOPTED',
  'STOCK_PLAN_SET', // how stock moves are weighed, the cover settings and cross-border transfers (#421)
  'PRODUCT_CATEGORY_SET', // the guessed density and package for a type of goods (#462)
  'GAINSHARE_TERMS_SET', // a client's share of realised recoveries (#566, database rule #569)
  'GAINSHARE_STATEMENT_SHARED', // a month's statement shared with the client portal (#569)
  'CLIENT_REPORT_SHARED', // a month's SLA scorecard and value report shared with the client portal (#489)
  'REVIEW_PACK_SHARED', // a quarterly review pack shared with the client portal (#489)
  'RATE_REQUEST_SET', // a weekly rate request to transporters: lanes, trucks, who is asked (#406)
  'CLIENT_PROTECTED', // a client kept from the marketplace, by PAN or by name (#504)
  'MARKET_LISTING_SET', // the team's marketplace listing (#503); written by the database for an admin
  // a reviewer publishes, sets aside or withdraws a playbook drawn from experience (#547, database rule #555)
  'PLAYBOOK_DRAFT_PUBLISHED',
  'PLAYBOOK_DRAFT_SET_ASIDE',
  'PLAYBOOK_WITHDRAWN',
  'OUTREACH_ALONE_SET', // which kinds of carrier message the outreach agent may send alone (#561); starts at none
  // an approved payment run posted to accounting, its payout instruction and the bank's reference (#562)
  'RUN_POSTED',
  'PAYOUT_INSTRUCTED',
  'PAYOUT_CONFIRMED',
  'CONNECTION_SET', // a connection to a client's or partner's ERP, TMS or WMS and its field mapping (#550)
  // the team's people (#377): written by the database when an admin changes them, never by the page
  'TEAM_MEMBER_SET',
  'TEAM_MEMBER_REMOVED',
  'CLIENT_USER_SET',
  'CLIENT_USER_REMOVED',
  'TEAM_INVITED',
  'TEAM_INVITE_CANCELLED',
  'WEBHOOK_PAUSED', // written by the worker (#383); admins see it in the bell
  'WEATHER_FEED_SET', // the forecast source's switches and thresholds (#425)
  'WEATHER_FEED_RUN', // written by the worker when it fetches forecasts (#425); it paces the free plan's calls
  // database rule #1042: one migration for the 18 types the page enforced before the database did
  'EMISSION_FACTOR_SET', // an emission factor the team sets (#463)
  'DISRUPTION_DELAY_ADOPTED', // a learned disruption delay replaces the fixed assumption (#464)
  'BRAND_RETURN_RULE_SET', // a brand's return routing rules and webhook address (#518)
  'CLIENT_AI_SET', // AI off for a client or every client (#487)
  'SPOT_AWARDED', // awarding a spot leg spends money (#189)
  'REPLAN_THRESHOLDS_SET', // the gains a re-planning proposal must clear (#696)
  'SPOT_LIMITS_SET', // the spot award and counter-offer limits an admin sets (#189)
  'PATH_DEFAULT_SET', // an admin's default path per role or person (#729)
  'MASTER_OWNER_SET', // who owns a master domain (#727)
  'MASTER_CHANGE_DECIDED', // approving or rejecting a master-data change (#727)
  'TDABC_RATES_SET', // TDABC activity times and rates are admin-set master data (#721)
  'CONTRACT_RECORD_SET', // a recorded carrier, warehouse or client contract and its indexation (#722)
  'RISK_ENTRY_SET', // the risk register is management's record (#723)
  'DECARBON_TARGET_SET', // a science-based emissions target per client or team (#726)
  'SOE_WEEK_PLAN_SET', // the week's share of the IBP plan and its gap thresholds (#719)
  'STOCK_SERVICE_LEVELS_SET', // service level by ABC/XYZ class (#714)
  'STOCK_POLICY_DECIDED', // adopting a target-stock policy feeds the supply plan (#714)
  'LONG_ASSUMPTIONS_SET', // the long-horizon plan's stage chances, loss chance and capacity assumptions (#718)
  'EUA_PRICE_SET', // EU allowance prices behind the carbon surcharge estimate (#1034, #1104)
  'WMS_CUSTOMER_SET', // a warehouse customer's storage and handling rates are what it is charged (#516)
  'EARLYPAY_DECIDED', // accepting early payment changes who a payment run pays (#515)
  'AUDIT_TOLERANCE_SET', // how far a billed line may sit from the contract and still match (#1219, database rule #1224)
  'AGENT_BOOKING_LIMITS_SET', // what the Carrier desk may book alone (#1173, database rule #1176); starts at zero
  'AGENT_NEGOTIATION_LIMITS_SET', // the floor, ceiling and rounds of its counter-offers (#1185, database rule #1215); starts at zero
  'PLAN_RULE_SET', // a client's standing rule for the one plan changes every later plan for that client (#1387, #1452)
  // adding, using and removing a small app: code every member then opens (#1388, #1462)
  'APP_VERSION_ADDED',
  'APP_VERSION_USED',
  'APP_REMOVED',
  'AGENT_SHARED_LIMIT_SET', // the daily limit all agents share (#1459, database rule #1464); live once `SHARED_ON_LIVE` is turned on
]);
/**
 * Admin-only types the page enforces before the database knows them. A type moves into ADMIN_ONLY in the pull request
 * whose migration adds it to `admin_event_types` (code session); until then a contributor's write is refused by the
 * kernel but not yet by the database. Keep this list short and name the issue that carries the migration.
 */
export const ADMIN_ONLY_AWAITING_DB = new Set<string>([
  // what an agent may do, and starting a stopped one again (#1181); the database rule is #1191 for the code session
  'AGENT_LIMITS_SET',
  'AGENT_MODE_SET',
  'AGENT_RESUMED',
  'AGENT_SHARED_LIMIT_SET', // the daily limit all agents share (#1459); sandbox only until the database has the rule (`SHARED_ON_LIVE`)
  // adding, using and removing a small app (#1388); sandbox workspace only until the database has the rule
  'APP_VERSION_ADDED',
  'APP_VERSION_USED',
  'APP_REMOVED',
]);
export const roleFor = (type: string): Role => (ADMIN_ONLY.has(type) || ADMIN_ONLY_AWAITING_DB.has(type) ? 'admin' : 'contributor');
export const allows = (role: Role, type: string) => RANK[role] >= RANK[roleFor(type)];
/** One event type, two levels: a client's cargo sensor limits are agreed terms (admins); one shipment's are the day's work (#197). */
export const roleForEvent = (e: { type: string; scope?: unknown }): Role => (e.type === 'SENSOR_LIMITS_SET' && e.scope === 'client' ? 'admin' : roleFor(e.type));
export const allowsEvent = (role: Role, e: { type: string; scope?: unknown }) => RANK[role] >= RANK[roleForEvent(e)];
/** The lower of two roles: an admin previewing the app as a contributor or viewer gets that role's permissions. */
export const lower = (a: Role, b: Role | null | undefined): Role => (b && RANK[b] < RANK[a] ? b : a);

export class RoleError extends Error {
  type: string;
  role: Role;
  constructor(type: string, role: Role, need: Role = roleFor(type)) {
    super(`${ROLE_LABEL[role]}s cannot do this (${type.toLowerCase().replace(/_/g, ' ')}): it needs ${ROLE_LABEL[need].toLowerCase()} access.`);
    this.type = type;
    this.role = role;
  }
}
/** The events in a stored document that the role may not write. System writes are not checked. */
export function refused(role: Role, doc: { kind?: string; event?: { type: string; actor?: string; scope?: unknown }; events?: { type: string; actor?: string; scope?: unknown }[] }): { type: string; scope?: unknown } | null {
  const evs = doc.kind === 'event' && doc.event ? [doc.event] : doc.kind === 'batch' && doc.events ? doc.events : [];
  return evs.find((e) => e.actor !== 'system' && !allowsEvent(role, e)) ?? null;
}
