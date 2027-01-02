// Ask for a screen (#1411): what the question said that the page does not use. Silence is the fault this guards against: a page
// about ocean when the question said ocean and air, or about punctuality when it asked about a bill, reads as an answer.
//
// It looks only at the question and the finished page, so it holds for a page by rule, by Claude, or kept and opened again,
// and for rules not written yet. Three accounts have to balance:
//   names    every client, carrier, mode and place named is in a filter, or the page groups by that kind
//   topics   every topic raised (money, lateness, where, how many…) has a part on the page about it
//   words    by rule only: a word that is neither known vocabulary nor a name was not understood
import { GENERIC_CARRIER_WORDS } from '../ask';
import { CLIENTS, LOCATIONS, MODE_LABEL, PARTIES } from '../ref';
import type { Mode } from '../types';
import { cityOf } from './names';
import type { PageBlock, PageFilter, PageSpec } from './spec';

const plain = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const says = (t: string, w: string) => w.length > 1 && new RegExp(`(?<![\\w-])${plain(w)}(?:['’]?s)?(?![\\w-])`, 'i').test(t);
const bare = (s: string) => s.toLowerCase().replace(/\s*\(.*\)/, '');

export const MODE_WORDS: [Mode, RegExp][] = [
  ['ocean', /\b(ocean|sea|vessels?|ships(?!\s+(?:the\s+)?(?:most|more)\b)|fcl|lcl|containers?|on the water|at sea|shipping lines?|ocean lines?)\b/],
  ['air', /\b(air|awb|airlines?|air ?freight|flights?|planes?|flying)\b/],
  ['road', /\b(road|trucks?|trucking|ftl|ltl|lorry|lorries|hauliers?|truckers?)\b/],
];
/** Everybody and everything on record the question names, by kind. */
export function mentioned(q: string): { client: string[]; carrier: string[]; mode: Mode[]; place: string[] } {
  const carrier = PARTIES.filter((p) => {
    const first = bare(p.name).split(/[\s(]/)[0];
    return says(q, bare(p.name)) || (first.length >= 3 && !GENERIC_CARRIER_WORDS.includes(first) && says(q, first)) || (p.code.length >= 3 && says(q, p.code));
  });
  // "Air India" is a carrier, not a mode as well
  const t = carrier.reduce((s, p) => s.replace(new RegExp(plain(bare(p.name)), 'gi'), ' '), q.toLowerCase());
  const cities = new Set<string>();
  const place = LOCATIONS.filter((l) => (says(t, bare(l.name)) || says(t, cityOf(l.name)) || says(t, l.code)) && !cities.has(cityOf(l.name)) && !!cities.add(cityOf(l.name)));
  return { client: CLIENTS.filter((c) => says(q, c.short) || says(q, bare(c.name))).map((c) => c.id), carrier: carrier.map((p) => p.id), mode: MODE_WORDS.filter(([, re]) => re.test(t)).map(([m]) => m), place: place.map((l) => l.id) };
}

const filtersOf = (p: PageSpec): PageFilter[] => p.blocks.flatMap((b) => [b.filter, ...(b.kind === 'headline' && b.against ? [b.against] : [])]);
type On = (p: PageSpec) => boolean;
const measure = (...ids: string[]): On => (p) => p.blocks.some((b) => 'measure' in b && !!b.measure && ids.includes(b.measure));
const part = (f: (b: PageBlock) => boolean): On => (p) => p.blocks.some(f);
const state = (...s: string[]): On => (p) => filtersOf(p).some((f) => f.states?.some((x) => s.includes(x)));
const either = (...xs: On[]): On => (p) => xs.some((x) => x(p));
const shipments = part((b) => (b.kind === 'table' && b.of === 'shipments') || b.kind === 'map' || b.kind === 'timeline');
const service = measure('onTime', 'delay');
const late = either(state('late', 'at_risk'), service);

/** What a question can be about, and what on a page is about it. */
const TOPICS: [RegExp, On][] = [
  [/\b(costs?|costing|costly|spend\w*|expensive|cheap\w*|price[sy]?|budget)\b/, measure('cost', 'costPerKg', 'costPerShipment')],
  [/\b(margins?|profit\w*|unprofitable|revenue|bleed\w*|loss[- ]making|(?:made|make|makes|making) a loss|los(?:e|es|ing) (?:us )?money|mak\w+ (?:us )?money|earn\w*)\b/, measure('margin', 'marginPct', 'revenue')],
  // money words win over cargo loss, as in rules.ts: "shipments that made a loss" is margin, not an exception
  [/(?![^?]*\b(?:loss[- ]making|(?:made|make|makes|making) a loss|los(?:e|es|ing) (?:us )?money)\b)(?:\b(?:cargo|goods|freight|shipments?|consignments?|parcels?|packages?|cartons?|pallets?|boxes)\b[^?]*\b(?:loss|lost|missing|stolen|shortages?)\b|\b(?:loss|lost|missing|stolen)\b[^?]*\b(?:cargo|goods|freight|shipments|consignments?|parcels?|packages?)\b|\bloss and damage\b|\b(?:theft|pilferage|shortages?)\b)/, part((b) => b.kind === 'table' && b.of === 'exceptions')],
  [/\b(emissions?|carbon|co2e?|footprint|pollut\w*|green\w*|sustainab\w*)\b/, measure('co2', 'co2Measured', 'intensity')],
  [/\b(on[- ]time|punctual\w*|reliab\w*|slow\w*|promise[sd]?)\b/, late],
  [/\b(late|overdue|behind|delay(?:s|ed)?|at risk|slipping)\b/, late],
  [/\b(how many|number of|volumes?)\b/, either(measure('shipments'), shipments)],
  [/\b(weight|tonn\w*|kilos?)\b/, measure('weight', 'costPerKg')],
  [/\b(exceptions?|problems?|issues?|stuck|wrong|trouble|incidents?)\b/, either(part((b) => b.kind === 'table' && b.of === 'exceptions'), part((b) => b.kind === 'decisions'))],
  [/\b(customs|clearance)\b/, state('customs')],
  [/\b(excursions?|damage[ds]?)\b/, part((b) => b.kind === 'table' && b.of === 'exceptions')],
  [/\breefers?\b/, () => false],
  [/\b(where|map|track)\b(?! should| do i)/, either(shipments, measure('cost'), part((b) => b.kind === 'decisions'))],
  [/\b(right now|currently|at the moment|under ?way|moving|en route|on the (?:water|road|way)|out)\b/, either(state('in_transit', 'late', 'at_risk', 'customs', 'exceptions'), shipments, part((b) => b.kind === 'decisions'))],
  [/\binvoices?\b/, part((b) => b.kind === 'action' && (b.open === 'invoices' || b.open === 'clientInvoices'))],
  [/\bclaims?\b/, part((b) => b.kind === 'action' && b.open === 'claims')],
  [/\b(?:recover\w*|get (?:it |that |the money )?back|money back)\b/, part((b) => b.kind === 'recovery')],
  [/\b(?:turn\w* down|refus\w*|declin\w*|reject\w*)\b/, part((b) => b.kind === 'declines')],
  [/\b(?:chang\w*|new)\b[^?]*\b(?:since yesterday|overnight)\b/, part((b) => b.kind === 'changes')],
  [/\b(?:(?:over|under)?charg\w*|(?:over|under)?bill(?:s|ed|ing)?|refund\w*|disput\w*|owe[ds]?|paid|payments?|diesel|fuel|demurrage|detention|inventory|stock|forecasts?)\b/, () => false],
];

/** Words the rules know, or that ask for nothing by themselves. A word missing here is said to be not understood: that is the
 *  safe side, so add one only with the rule that uses it. */
const VOCABULARY = new Set(
  `a about again all always am an and any anything are around arrival arrivals arrive arrives arriving arrived as at back be been before being best better between both brief but by call came can causes cause catch client clients come coming compare compared could customer customers day decide decision decisions did do does doing each every everything far few find first focus for from get gets getting give go goes going good got had happen happened happening happens has have hello help hey hi how i in into is it its just keep keeps keeping know lately left let like list look looking make made making many me meeting minute minutes month most much must my need needs next no nobody not now of on one ones or our out over overview per performance performing perform please picked picture point prepare quick right see serve served serving service she should show shows since so some start status still summary tell warn ten than that the their them then there these they thing things this those through to today tomorrow top track trend trends up urgent us use using versus via vs want was we week weekly weeks well were what whats when where which who whos why will with worried worry worst worse would yes yet yesterday you your
  accounts account carrier carriers airline airlines haulier hauliers trucker truckers transporter transporters line lines lane lanes route routes mode modes origin origins destination destinations site sites port ports shipment shipments shipping load loads order orders freight cargo container containers consignment consignments delivery deliveries deliver delivered delivers delivering land lands landed landing due eta expected expect
  freight furious unhappy upset angry annoyed complain complains complaining escalate escalating frustrated disappointed leaving review happy
  approve approval approvals plan plans sign off waiting wait morning lunch priority priorities fire turning down changed refused overnight critical threatening leave pending new
  least highest lowest fast fastest slow slowest reliable cheapest greenest cleanest rate performance across lately recently number held hold clearance through happens running need money lose loses losing latest news under way moving water sky sea air ocean road truck trucks trucking vessel vessels flight flights plane planes happening happened share kg hit hitting meet meeting promise promised time times monthly date dates name today's move moved moves
  excursion excursions damage damaged reported temperature busiest sends ships average typical usually making alert alerts might may went transit open against check checking sit sits sitting progress state report update updates anybody somebody someone everyone
  loss losses goods lost missing stolen shortage shortages theft pilferage parcels packages cartons pallets boxes reports`.split(/\s+/),
);

/** The words that were not used, as they were written; empty when the page accounts for the whole question. */
export function unusedOf(q: string, page: PageSpec, by: 'rules' | 'claude'): string[] {
  const t = q.toLowerCase().replace(/[’]/g, "'");
  const fs = filtersOf(page);
  const groups = new Set(page.blocks.flatMap((b) => ('by' in b && b.by ? [b.by] : [])));
  const m = mentioned(q);
  const out: string[] = [];
  const covered = (kind: 'client' | 'carrier' | 'mode' | 'place', id: string) => fs.some((f) => f[kind] === id) || (kind === 'place' ? groups.has('origin') || groups.has('destination') : groups.has(kind));
  const name = { client: (id: string) => CLIENTS.find((c) => c.id === id)!.short, carrier: (id: string) => PARTIES.find((p) => p.id === id)!.name, mode: (id: string) => MODE_LABEL[id as Mode].toLowerCase(), place: (id: string) => cityOf(LOCATIONS.find((l) => l.id === id)!.name).replace(/^./, (c) => c.toUpperCase()) };
  if (!fs.some((f) => f.refs))
    for (const kind of ['client', 'carrier', 'place', 'mode'] as const)
      for (const id of m[kind]) if (!covered(kind, id) && !(kind === 'place' && fs.some((f) => f.place && cityOf(LOCATIONS.find((l) => l.id === f.place)!.name) === cityOf(LOCATIONS.find((l) => l.id === id)!.name)))) out.push(name[kind](id));
  for (const [re, on] of TOPICS) {
    const hit = re.exec(t);
    if (hit && !on(page)) out.push(hit[0]);
  }
  const when = page.blocks.some((b) => b.filter.when);
  for (const x of t.match(PERIODS) ?? []) if (!(when && fs.some((f) => f.when && x.includes(f.when))) && !(x === 'since yesterday' && page.blocks.some((b) => b.kind === 'changes'))) out.push(x);
  for (const x of t.match(AMOUNTS) ?? []) out.push(x.trim());
  if (by === 'rules') out.push(...notUnderstood(q).filter((w) => !out.some((x) => x.includes(w))));
  return [...new Set(out)];
}
const PERIODS = /\b(?:since|before|after|until) (?:yesterday|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(?:this|last|next) (?:quarter|year)\b|\b(?:this|last|next) (?:week|month)\b|\b(?:last|next) \d+ days\b|(?<!since |before |until |after )\byesterday\b/g;
const AMOUNTS = /\b(?:over|under|above|below|more than|less than|at least) [\d.,]+ ?[a-z%]*/g;

/** Words that are neither known vocabulary, nor a topic, nor part of a name, reference or number. */
export function notUnderstood(q: string): string[] {
  let t = q.toLowerCase().replace(/[’]/g, "'").replace(/\b[a-z0-9]{2,6}-\d{4}-\d{3,6}\b/g, ' ').replace(PERIODS, ' ').replace(AMOUNTS, ' ');
  for (const n of [...CLIENTS.flatMap((c) => [bare(c.name), bare(c.short)]), ...PARTIES.flatMap((p) => [bare(p.name), bare(p.name).split(' ')[0], p.code.toLowerCase()]), ...LOCATIONS.flatMap((l) => [bare(l.name), cityOf(l.name), l.code.toLowerCase()])].sort((a, b) => b.length - a.length)) if (n.length > 1) t = t.replace(new RegExp(`(?<![\\w-])${plain(n)}(?:'?s)?(?![\\w-])`, 'g'), ' ');
  for (const [re] of TOPICS) t = t.replace(new RegExp(re.source, 'g'), ' ');
  return [...new Set((t.match(/[a-z][a-z'-]*/g) ?? []).map((w) => w.replace(/'s$|'$/, '')).filter((w) => w.length > 1 && !VOCABULARY.has(w) && !VOCABULARY.has(w.replace(/'/g, ''))))];
}

const WHY = /\b(why|how come|what caused|reasons? (?:for|behind))\b/;
const MOVED = /\b(up|down|go|went|gone|ris(?:e|en|ing)|rose|increas\w*|drop\w*|fell|fall\w*|jump\w*|chang\w*)\b/;
const OTHER_PERIOD = /\b(?:than|vs|versus|against|compared? (?:to|with)) (?:the )?(?:last|this|previous) (?:week|month|quarter|year|\d+ days)\b|\bthan (?:before|yesterday)\b/;
const SHOWN: [RegExp, On, string][] = [
  [/\b(costs?|costing|costly|spend\w*|expensive|cheap\w*|price[sy]?|budget)\b/, measure('cost', 'costPerKg', 'costPerShipment'), 'costs'],
  [/\b(margins?|profit\w*|revenue|money)\b/, measure('margin', 'marginPct', 'revenue'), 'margin'],
  [/\b(emissions?|carbon|co2e?|footprint)\b/, measure('co2', 'co2Measured', 'intensity'), 'emissions'],
  [/\b(volumes?|weight)\b/, measure('shipments', 'weight'), 'volumes'],
];
/** What the page shows but does not answer, in whole sentences: a reason it does not know, two periods it does not set side
 *  by side. Late shipments keep their "why": their page lists the causes on record. */
export function cautionsOf(q: string, page: PageSpec): string[] {
  const t = q.toLowerCase().replace(/[’]/g, "'");
  const out: string[] = [];
  if (/\b(?:best|top) (?:client|customer|account)\b/.test(t) && measure('onTime')(page)) out.push('Here “best” means the highest on-time delivery rate among clients with enough delivered shipments, not the most valuable client.');
  if (/\bwho should i call first\b/.test(t)) out.push('The exceptions are ordered by urgency; decide whom to call from the recorded details.');
  if (OTHER_PERIOD.test(t)) out.push('This page does not compare the two periods you ask about.');
  const what = WHY.test(t) ? SHOWN.find(([re, on]) => re.test(t) && on(page)) : undefined;
  if (what) out.push(`This page shows ${what[2]}, not ${MOVED.test(t) ? `why ${what[2] === 'margin' ? 'it' : 'they'} changed` : `the reason for ${what[2] === 'margin' ? 'it' : 'them'}`}.`);
  return out;
}
