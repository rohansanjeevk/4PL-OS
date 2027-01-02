// Ask for a screen (#1411): a question into a page, by rule, with no AI. The names, states and periods are read by
// `parseQuestion` (ask.ts), the same reader Ask the OS uses; this file adds what the question is after and lays out the page.
// tests/logic/askpagetest.ts scores it on the questions in askpagequestions.ts.
import { parseQuestion, type State } from '../ask';
import { CLIENTS, LOCATIONS } from '../ref';
import type { AppId } from '../paths';
import type { Mode } from '../types';
import { cityOf, unknownName } from './names';
import { mentioned, MODE_WORDS, notUnderstood } from './used';
import { isPast, isWhen, type OpenId, type PageBlock, type PageFilter, type PageSpec } from './spec';

export type Reading =
  | { kind: 'page'; page: PageSpec; filter: PageFilter; /** only the name or the filter was understood: an overview, and the page says it is not an answer */ overview?: true }
  /** it says "this client" and none is open */
  | { kind: 'which-client' }
  /** nothing on record answers it */
  | { kind: 'cannot'; why: string; open?: Elsewhere; /** known to be out of reach, so nobody else is asked */ sure?: true }
  /** it names somebody or somewhere not on record */
  | { kind: 'unknown-name'; name: string; near: string[] };

/** What the screen behind the question is showing, for "this client". */
export interface AskContext {
  client?: string;
}

const THIS_CLIENT = /\b(this|that|the) (client|customer|account|shipper)\b/;
/** Somebody already spoken of: the carrier when the question names one, else a client. */
const THEY = /\b(they|them|their)\b/;
const CARRIERS = /\b(carriers?|airlines?|hauliers?|truckers?|shipping lines?|ocean lines?|transporters?)\b/;
const CLIENTS_WORD = /\b(clients?|customers?|accounts?)\b/;

/** A place by its city alone ("Bhiwandi" for Bhiwandi DC), when only one place has it or the mode settles which. */
function cityPlace(t: string, mode?: Mode): string | undefined {
  const hits = LOCATIONS.filter((l) => {
    const city = cityOf(l.name);
    return city.length >= 4 && new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t);
  });
  if (hits.length === 1) return hits[0].id;
  const kind = mode === 'ocean' ? 'port' : mode === 'air' ? 'airport' : null;
  const fit = hits.filter((l) => l.kind === kind);
  return fit.length === 1 ? fit[0].id : undefined;
}

export function readFilterWords(q: string, now: number): PageFilter {
  const p = parseQuestion(q, now);
  const t = q.toLowerCase();
  const mode = p.mode ?? MODE_WORDS.find(([, re]) => re.test(t))?.[0];
  const place = p.place ?? cityPlace(t, mode);
  const when = p.window?.label;
  return {
    ...(p.client ? { client: p.client } : {}),
    ...(mode ? { mode } : {}),
    ...(p.carrier ? { carrier: p.carrier } : {}),
    ...(place ? { place } : {}),
    ...(p.refs.length ? { refs: p.refs.slice(0, 5) } : {}),
    ...(p.states.length ? { states: p.states } : {}),
    ...(isWhen(when) ? { when } : {}),
  };
}

const BY: [string, RegExp][] = [
  ['carrier', /\b(by|per|each|across|between) (carrier|airline|haulier|line|transporter)s?\b/],
  ['client', /\b(by|per|each|across|between) (client|customer|account)s?\b/],
  ['lane', /\b(best|worst|\w+est) (\w+ )?(lane|route)s?\b|\b(which|what) (\w+ )?(lane|route)s?\b|\b(by|per|each|across|between) (lane|route)s?\b|\b(lane|route)s? with (the )?\w+est\b/],
  ['mode', /\b(by|per|each|across|between) modes?\b|\b(which|what) mode\b/],
  ['month', /\b(by|per|each) month\b|\bmonthly\b/],
  ['week', /\b(by|per|each) week\b|\bweekly\b|\bover time\b|\btrends?\b|\b(getting|become|becoming) (better|worse)\b|\bimproving\b/],
  ['origin', /\b(by|per) origins?\b/],
  ['destination', /\b(by|per) (destination|site)s?\b/],
];
const COMPARES = /\b(which|who|what|best|worst|compare|rank|top|bottom|(most|least) \w+|\w+est)\b/;

/** The screen that does answer, when a page cannot. */
export interface Elsewhere {
  app: AppId;
  tab?: string;
  label: string;
}
const PAYABLES: Elsewhere = { app: 'audit', tab: 'pay', label: 'Open Payables & cash' };
const FUEL: Elsewhere = { app: 'audit', tab: 'diesel', label: 'Open Diesel prices' };
const BILLS: Elsewhere = { app: 'audit', tab: 'invoices', label: 'Open Freight audit' };
const FORECASTS: Elsewhere = { app: 'analytics', tab: 'fc', label: 'Open Forecasts' };
/** Asked to do something, or about something no part of a page holds. A page about the next best thing would be a wrong answer. */
const CANNOT: [RegExp, string, Elsewhere?][] = [
  [/^(please )?(send|email|e-mail|mail|message|write|draft|call|tell|book|cancel|order|pay|delete|remove|change|update|move)\b/, 'A page can show things and open the screen where you decide. It cannot do them for you.'],
  [/\b(diesel|fuel)\b/, 'No part of a page shows fuel prices. The weekly diesel prices on record are on their own screen, and none of them is a forecast.', FUEL],
  [/\b(owe[ds]?|owing|payables?|receivables?|unpaid|paid|payments?|outstanding|cash ?flow|overdue (invoices?|payments?|bills?))\b/, 'No part of a page shows what is owed to or by anyone. That is worked out from approved invoices and payments on its own screen.', PAYABLES],
  [/\b((over|under)?charg(e|es|ed|ing)|(over|under)?bill(s|ed|ing)?|surcharges?|refund\w*|disput\w*)\b/, 'No part of a page shows what was billed against what was agreed. Freight audit checks every carrier invoice line by line.', BILLS],
  [/\b(demurrage|detention|free time)\b/, 'No part of a page shows demurrage or detention. They have their own screen.', { app: 'audit', tab: 'dnd', label: 'Open Demurrage and detention' }],
  [/\b(stock|inventory|warehouse space|days of cover)\b(?! price)/, 'No part of a page shows stock. It is counted by site on its own screen.', { app: 'orders', tab: 'stock', label: 'Open Stock by site' }],
  [/\b(forecasts?|predict\w*)\b|\b(will|going to|next (week|month|quarter|year))\b.*\b(costs?|prices?|rates?|spend|margins?|revenue|volumes?|emissions?)\b|\b(costs?|prices?|rates?|spend|margins?|revenue|volumes?|emissions?)\b.*\b(will|going to|next (week|month|quarter|year))\b/, 'A page measures what has been delivered. It does not say what a figure will be.', FORECASTS],
  [/\b(rain|snow|sunny|weather)\b|\btemperature\b(?! excursions?| breach| problems?| issues?| alerts?)/, 'Weather is not something a page can answer from your shipments. Warnings on record are on the map.'],
  [/\b(share price|stock price|competitors?|rivals?)\b/, 'There is nothing on record about other companies’ prices or markets here.'],
  [/^who (approved|decided|did|changed|wrote|sent|booked|cancelled|signed)\b|\b(person|people|colleagues?|staff|employees?)\b.*\bteam\b|\bmy team\b/, 'A page does not say who did what, or rate the people who work here.'],
  [/\b(proof of delivery|pod)\b[^?]*\b(missing|not|no)\b|\b(missing|no)\b[^?]*\b(proof of delivery|pod)\b/, 'No part of a page lists deliveries without proof. Proof sits on each shipment, and billing holds what is waiting for it.', { app: 'shipments', label: 'Open Shipments' }],
  [/^how (do|can|would) (i|we|you) (?!know)/, 'A page shows what is on record. It does not explain how to do something; the Academy does.'],
];

const head = (about: 'shipments' | 'client' | 'decisions', filter: PageFilter): PageBlock => ({ kind: 'headline', about, filter });
const headM = (measure: string, filter: PageFilter, by?: string, end?: 'best' | 'worst'): PageBlock => ({ kind: 'headline', about: 'measure', measure, filter, ...(by && by !== 'week' && by !== 'month' ? { by, end: end ?? 'worst' } : {}) });
const fig = (measure: string, filter: PageFilter): PageBlock => ({ kind: 'figure', measure, filter });
const chart = (measure: string, by: string, filter: PageFilter): PageBlock => ({ kind: 'chart', measure, by, filter });
const table = (of: 'shipments' | 'exceptions', filter: PageFilter): PageBlock => ({ kind: 'table', of, filter });
const act = (open: OpenId, filter: PageFilter): PageBlock => ({ kind: 'action', open, filter });

const MARGIN = /\b(margins?|profit\w*|revenue|loss(?:es|[- ]making)?|making a loss|mak\w+ (us )?money|(make|made|making) (on|from|off|with)|los\w+ (us )?money|worth it|earn\w*|bleed\w*|unprofitable)\b/;
/** Money words that win over the cargo-loss rule below, even beside “shipments”. */
const MONEY_LOSS = /\b(loss[- ]making|(?:made|make|makes|making) a loss|los(?:e|es|ing) (?:us )?money)\b/;
const COST = /\b(costs?|costing|spend\w*|expensive|cheap\w*|price[sy]?|budget|paying)\b/;
const CARBON = /\b(emissions?|carbon|co2e?|footprint|pollut\w*|green\w*|sustainab\w*|climate)\b/;

export function pageByRules(q: string, now: number, ctx: AskContext = {}): Reading {
  const t = q.toLowerCase().replace(/[’]/g, "'").trim();
  const f = readFilterWords(q, now);
  const is = (re: RegExp) => re.test(t);
  const tellClient = !!f.client && /^(tell|warn|update)\b/.test(t);
  const no = (tellClient ? CANNOT.slice(1) : CANNOT).find(([re]) => re.test(t));
  if (no) return { kind: 'cannot', why: no[1], sure: true, ...(no[2] ? { open: no[2] } : {}) };
  // These three blocks have no filters; never drop a requested scope silently. The words vary, the scope does not:
  // a named client, carrier, place, mode or period falls through to a page that can carry it, or says what was left out.
  if (!Object.keys(f).length && is(/\b(recover\w*|get (?:it |that |the money )?back|money back)\b/) && !is(/\bclaims?\b/)) return { kind: 'page', filter: f, page: { blocks: [{ kind: 'recovery', filter: f }] } };
  if (!Object.keys(f).length && is(/\b(?:turn\w* down|refus\w*|declin\w*|reject\w*)\b[^?]*\b(?:loads?|bookings?|tenders?)\b|\b(?:loads?|bookings?|tenders?)\b[^?]*\b(?:turn\w* down|refus\w*|declin\w*|reject\w*)\b/)) return { kind: 'page', filter: f, page: { blocks: [{ kind: 'declines', filter: f }] } };
  if (!Object.keys(f).length && is(/\b(?:chang\w*|new|different)\b[^?]*\b(?:since yesterday|overnight|since last night)\b|\b(?:since yesterday|overnight)\b[^?]*\b(?:chang\w*|new)\b/)) return { kind: 'page', filter: f, page: { blocks: [{ kind: 'changes', filter: f }] } };
  // a reference says which shipment by itself
  const who0 = f.refs ? undefined : unknownName(q);
  if (who0) return { kind: 'unknown-name', ...who0 };

  const clientSafe = is(/\b(show|share|send|give) (it )?(to )?(the |my |our )?(client|customer)\b|\bclient[- ]safe\b|\bfor (the|a) client to see\b/);
  const page = (blocks: PageBlock[], filter = f): Reading => ({ kind: 'page', filter, page: { blocks, ...(clientSafe ? { clientSafe: true as const } : {}) } });

  /** A page laid out because of a name alone. Unless the words ask for just that, it owns up to being an overview. */
  const asked = is(/\b(how (is|are|'s|has|have)|doing|picture|overview|status|summary|summarise|about|tell|going on|happening|happened|keep using|any good|good|bad|reliab\w*|perform\w*|compare|where|map|track|better|worse)\b/) || !notUnderstood(q).length;
  const overview = (r: Reading): Reading => (r.kind === 'page' && !asked ? { ...r, overview: true } : r);

  const upset = is(/\b(unhappy|upset|angry|furious|annoyed|complain\w*|escalat\w*|frustrated|disappointed|leaving)\b|\b(?:threaten\w*|wants?|going) to leave\b/);
  const meeting = is(/\b(review|call with|meeting|brief me|prepare|prep|catch[- ]?up|need to know)\b/);
  if (!f.client && !f.refs && (is(THIS_CLIENT) || (is(THEY) && !f.carrier)) && !clientSafe) {
    if (!ctx.client || !CLIENTS.some((c) => c.id === ctx.client)) return { kind: 'which-client' };
    f.client = ctx.client;
  }
  // figures are about delivered shipments: they take who and where, and a period, but not a state like "late"
  const who: PageFilter = { ...(f.client ? { client: f.client } : {}), ...(f.mode ? { mode: f.mode } : {}), ...(f.carrier ? { carrier: f.carrier } : {}), ...(f.place ? { place: f.place } : {}) };
  const past: PageFilter = { ...who, ...(f.when ? { when: f.when } : {}) };
  const states = (...s: State[]): PageFilter => ({ ...who, states: s });
  const by = BY.find(([, re]) => re.test(t))?.[0];
  const which = is(COMPARES);
  // "which" wants one named: the headline names the one at that end
  const end = is(/\b(best|top|most (reliable|punctual)|fastest|cheapest|greenest|cleanest|earn\w*)\b/) ? 'best' : 'worst';
  const named = (dim: string) => (which ? dim : undefined);

  // one shipment
  if (f.refs) return page([head('shipments', f), { kind: 'timeline', filter: f }, { kind: 'map', filter: f }, table('exceptions', f), act('shipments', f)]);

  // two of a kind side by side: both, never the first one alone
  const m = mentioned(q);
  const vs = is(/\b(vs|versus|compare[ds]?|against|than|or|between)\b/);
  const pair = (['client', 'carrier', 'mode', 'place'] as const).find((k) => m[k].length === 2 && (vs || (k !== 'mode' && k !== 'place')));
  const later = !!f.when && !isPast(f.when) && !/^(this|today)/.test(f.when);
  if (pair && !clientSafe && !later && (!f.states || f.states.every((s) => s === 'delivered'))) {
    const side = (id: string): PageFilter => ({ ...past, [pair]: id });
    const [a, b] = m[pair].map(side);
    const ms = is(MARGIN) ? ['marginPct', 'margin'] : is(COST) ? ['costPerKg', 'costPerShipment', 'cost'] : is(CARBON) ? ['intensity', 'co2', 'co2Measured'] : is(/\b(weight|tonn\w*|kilos?)\b/) ? ['weight', 'shipments'] : is(/\b(volumes?|how many|number of)\b/) ? ['shipments', 'onTime'] : ['onTime', 'delay', 'shipments'];
    return page([{ kind: 'headline', about: 'measure', measure: ms[0], filter: a, against: b }, ...ms.flatMap((x) => [fig(x, a), fig(x, b)])], past);
  }

  // A daily picture is current work plus today’s delivered figures, not the
  // default 90-day performance dressed up as today.
  if (is(/\b(?:quick )?(?:picture|summary|overview) of (?:the day|today)\b|\bhow are things today\b|\bhow is today going\b/)) {
    const today: PageFilter = { ...who, when: 'today' };
    return page([head('decisions', who), { kind: 'decisions', filter: who }, table('exceptions', who), table('shipments', states('late', 'at_risk')), fig('shipments', today), fig('onTime', today), act('exceptions', who)], who);
  }
  // These are triage views of recorded open exceptions; a person decides
  // whom to contact and nothing on the page makes the call.
  if (is(/\b(?:anything|something|what(?: is|’s|'s)?) on fire\b/) || is(/\bwho should i call first\b/) || is(/\b(?:anything|something|what(?: is|'s)?) critical\b/) || is(/\bneeds? (?:my )?attention\b|\bwhat should i worry about\b|\banything to worry about\b/)) {
    return page([head('decisions', who), table('exceptions', who), { kind: 'decisions', filter: who }, act('exceptions', who)], who);
  }

  // money and papers
  if (is(/\binvoices?\b/)) return page([head('decisions', who), { kind: 'decisions', filter: who }, act(is(/\bclient|\bcustomer|\bours?\b/) ? 'clientInvoices' : 'invoices', who)], who);
  if (is(/\bclaims?\b/)) return page([head('decisions', who), { kind: 'decisions', filter: who }, act('claims', who)], who);
  // cargo that is lost, missing, stolen or short is an exception on record, not a margin figure:
  // "loss" beside cargo/goods/shipments (or loss and damage, theft, shortage) goes to exceptions,
  // while money words win even beside shipments: "which shipments are loss making",
  // "shipments that made a loss" and "shipments losing money" stay with margin below,
  // as do "our losses" and "loss per shipment"
  if (!is(MONEY_LOSS) && is(/\b(?:cargo|goods|freight|shipments?|consignments?|parcels?|packages?|cartons?|pallets?|boxes)\b[^?]*\b(?:loss|lost|missing|stolen|shortages?)\b|\b(?:loss|lost|missing|stolen)\b[^?]*\b(?:cargo|goods|freight|shipments|consignments?|parcels?|packages?)\b|\bloss and damage\b|\b(?:theft|pilferage|shortages?)\b/)) return page([head('decisions', who), table('exceptions', who), act('exceptions', who)], who);
  if (is(MARGIN)) {
    const dim = by ?? (is(/\blanes?\b/) || f.client ? 'lane' : 'client');
    return page([which ? headM('marginPct', past, dim, end) : headM('margin', past), fig('margin', past), fig('marginPct', past), fig('revenue', past), chart('marginPct', dim, past)], past);
  }
  if (is(COST)) {
    const dim = by ?? (which && is(CARRIERS) ? 'carrier' : 'lane');
    return page([which && (by || is(CARRIERS)) ? headM('costPerKg', past, dim, end) : headM(is(/per kg|expensive|cheap/) ? 'costPerKg' : 'cost', past), fig('cost', past), fig('costPerKg', past), fig('costPerShipment', past), chart('costPerKg', dim, past), act('invoices', who)], past);
  }
  if (is(CARBON)) { const dim = by ?? (is(CARRIERS) ? 'carrier' : is(CLIENTS_WORD) ? 'client' : 'mode'); return page([headM('intensity', past, named(dim), end), fig('co2', past), fig('co2Measured', past), fig('intensity', past), chart('intensity', dim, past)], past); }

  // most shipments is a count by kind, never punctuality dressed as volume
  if ((which && is(/\b(most|least|top|fewest)\b/) && is(/\b(shipments?|volumes?|loads?|orders?|freight|ships)\b/) && (is(CLIENTS_WORD) || is(CARRIERS) || is(/\b(sends?|ships)\b/))) || is(/\bbusiest\b/)) {
    const dim = is(/\blanes?\b/) ? 'lane' : is(CARRIERS) ? 'carrier' : 'client';
    return page([headM('shipments', past, dim, is(/\b(least|fewest)\b/) ? 'worst' : 'best'), fig('shipments', past), chart('shipments', dim, past)], past);
  }
  // an excursion or damage on record raises an exception; it is not weather, and the page shows those exceptions
  if (is(/\b(excursions?|damage[ds]?|temperature (?:breach|problems?|issues?|alerts?))\b/)) return page([head('decisions', who), table('exceptions', who), act('exceptions', who)], who);

  if (is(/\b(?:average|typical|usual) delay\b|\bhow late are we\b/)) return page([headM('delay', past), fig('delay', past), fig('onTime', past), chart('delay', by ?? 'week', past)], past);

  // what to decide
  const decide = is(/\b(decide|decisions?|approv\w*|sign off|sign-off|urgent\w*|priorit\w*|to-?do|focus)\b|\bneeds? (me|my)\b|\bwaiting (for|on)\b|\bdo (first|next|now)\b|\b(should|do) i (start|begin|do|look)\b|\bmy (day|morning|list)\b/);
  if (decide && !f.states && !upset) return page([head('decisions', who), { kind: 'decisions', filter: who }, table('exceptions', who), act('plans', who), act('exceptions', who)], who);

  // a client, and how it is going for them
  const clientPage = (): Reading => page([head('client', who), fig('onTime', past), fig('delay', past), table('shipments', states('late', 'at_risk')), table('exceptions', who), chart('onTime', 'week', past), act('updates', who), act('exceptions', who)], past);
  // what there is to tell a client is what is late, at risk or open for them, and the screen where a person
  // decides the update: not the whole client picture with its figures and chart
  if (f.client && !upset && !meeting && is(/\b(tell|warn|update|let\b[^?]*\bknow)\b/)) return page([head('client', who), table('shipments', states('late', 'at_risk')), table('exceptions', who), act('updates', who)], past);
  const general = !f.states && !by;
  if (f.client && (upset || meeting || (general && !f.when && !is(/\b(where|map|arriv\w*|due|land\w*|carriers?|how many|volume|weight|on[- ]time)\b/)))) return upset || meeting ? clientPage() : overview(clientPage());
  if (!f.client && !by && ((is(CLIENTS_WORD) && (which || upset || is(/\bworr\w+/))) || (upset && is(/^who\b/)))) return page([headM('onTime', past, 'client', end), fig('onTime', past), chart('onTime', 'client', past), table('exceptions', who), act('updates', who)], past);

  // carriers against each other, or one of them
  if (!f.carrier && is(CARRIERS) && which && !f.states) return page([headM('onTime', past, 'carrier', end), fig('onTime', past), fig('delay', past), chart('onTime', 'carrier', past)], past);
  const service = is(/\b(on[- ]time|punctual\w*|reliab\w*|perform\w*|service|promise[sd]?|how (did|have) we|how are we|good|bad|better|worse|doing)\b/);
  const volume = is(/\b(volumes?|how many|number of|deliver(ed|ies|y)|throughput|shipped)\b/);
  const weight = is(/\b(weight|tonn\w*|kg|kilos?)\b/);
  if (f.carrier && !f.states && !f.when && !is(/\b(where|map)\b/)) return overview(page([headM('onTime', past), fig('onTime', past), fig('delay', past), fig('exceptions', past), chart('onTime', by ?? 'lane', past), table('shipments', states('late', 'at_risk'))], past));

  // the ones that came in, by name
  if (f.when && isPast(f.when) && is(/\b(what|which|show|list)\b/) && !is(/\bhow (many|much)\b/) && is(/\b(landed|arrived|came in|deliver\w*)\b/)) {
    const g: PageFilter = { ...past, states: ['delivered'] };
    return page([head('shipments', g), { kind: 'timeline', filter: g }, table('shipments', g), fig('onTime', past), act('shipments', g)], g);
  }
  // how many are out now is not how many were delivered
  if (!f.states && !f.when && volume && is(/\b(out|now|currently|at the moment|under ?way)\b/)) f.states = ['in_transit'];

  // how it went. A period still to come, or a state such as late, is about shipments under way instead
  const ahead = !!f.when && /^(next|tomorrow)/.test(f.when);
  const onlyDelivered = !f.states || f.states.every((s) => s === 'delivered');
  if (!ahead && onlyDelivered && (service || volume || weight)) {
    const m = weight ? 'weight' : volume && !service ? 'shipments' : 'onTime';
    return page([headM(m, past, named(by ?? ''), end), fig(m, past), ...(m === 'onTime' ? [fig('delay', past), fig('shipments', past), fig('exceptions', past)] : [fig(m === 'weight' ? 'shipments' : 'onTime', past)]), chart(m, by ?? 'week', past)], past);
  }

  // shipments under way
  if (!f.states && is(/\b(problems?|wrong|trouble|stuck|incidents?|blocked)\b/)) f.states = ['exceptions'];
  if (f.states?.includes('exceptions') && f.states.length === 1) return page([head('shipments', f), table('exceptions', f), table('shipments', f), act('exceptions', f)]);
  if (!f.states && is(/\b(water|sea|sky|en route|on the way|moving)\b/)) f.states = ['in_transit'];
  if (is(/\b(where|map|track\w*|locat\w*|positions?)\b/) || f.states?.includes('in_transit')) return page([head('shipments', f), { kind: 'map', filter: f }, table('shipments', f.states ? f : { ...f, states: ['in_transit'] }), act('shipments', f)]);
  if (f.states) return page([head('shipments', f), { kind: 'timeline', filter: f }, table('shipments', f), table('exceptions', f), act('shipments', f), act('exceptions', f)]);
  if (f.when && !isPast(f.when)) return page([head('shipments', f), { kind: 'timeline', filter: f }, table('shipments', f), act('shipments', f)]);
  if (f.client) return overview(clientPage());
  if (Object.keys(f).length) return overview(page([head('shipments', f), { kind: 'map', filter: f }, table('shipments', f), act('shipments', f)]));
  if (by) return page([headM('onTime', past, named(by), end), fig('onTime', past), chart('onTime', by, past)], past);
  // said truly: what was not understood, not that nothing was
  const lost = notUnderstood(q);
  return { kind: 'cannot', why: `The question was read, but it was not clear what to show.${lost.length ? ` Not understood: ${lost.map((x) => `“${x}”`).join(', ')}.` : ''} It helps to name a client, carrier, lane or place, a period, or what to measure.` };
}
