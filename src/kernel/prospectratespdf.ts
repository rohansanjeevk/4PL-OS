// Rate sheets and agreements that arrive as PDFs, for the free invoice audit (#1402): the placed text of each page
// (docscan.ts readPdfPlaced, the reader the PDF invoices use, #1349) is read by rules into the same rate rows a prospect's
// Excel file would hold. Tables are read by their headings; sentences by the contract reader's rules (contract.ts, #17)
// and, for what those do not cover, the rules here.
//
// Nothing here reaches the audit by itself. Each row stands beside the words it came from, a person corrects and confirms
// it, and only then does `rateRows` make the table the audit's own reader (`readProspectRates`) takes. What the document
// does not say (the currency, the unit, the dates, whether an unlisted charge is allowed) is asked for, never filled in.
// A clause that names a charge or an amount and was not made into a row is listed, and needs an answer.
// Pure, no AI, nothing sent anywhere.
import { chargeFromText } from './audit';
import { readByRules } from './contract';
import { hash } from './ids';
import { locationChoices, resolveLocation } from './intake';
import { LOC } from './ref';
import { ANY_CHARGE, carrierKey, dateOf, modeOf, normEquipment, placeKey, PROSPECT_FIELDS, readProspectRates, LISTS_ALL } from './prospect';
import { ccysIn, columnOf, COMPANY, dateIn as dateFound, isMoney, labelled, letterhead, linesOf, minConf, POOR_SCAN, SCAN_FLOOR, type Cell, type Line, type PlacedPage } from './prospectpdf';
import { guessMapping, type Field, type SheetMapping } from './sheets';

const D = 24 * 3600_000;

/** The rate file's own fields (prospect.ts), so a PDF and a spreadsheet can never drift apart. */
export type RateKey = 'carrier' | 'origin' | 'destination' | 'rate' | 'charge' | 'per' | 'equipment' | 'currency' | 'mode' | 'validFrom' | 'validTo' | 'free' | 'min' | 'reverseCharge';
export type RateCells = Partial<Record<RateKey, string>>;
/** What an agreement says once, in the order the screen asks for it. */
export const RATE_HEAD: RateKey[] = ['carrier', 'validFrom', 'validTo', 'currency', 'per', 'mode', 'origin', 'destination', 'min', 'reverseCharge'];

export interface PdfRate {
  id: string;
  page: number;
  /** the words on the page this row was read from */
  text: string;
  cells: RateCells;
  use: boolean;
  /** why a person should look twice */
  unsure?: string;
  /** its table has places for a lane and this row's are empty: it is not a charge for every lane */
  needLane?: boolean;
  /** one step of a rate that changes by weight: shown, and not something the audit can price */
  step?: string;
}
/**
 * What a person says a clause means: `included` in the freight (billed on its own, it is a finding); `open`, allowed with no
 * amount stated (never checked, never a finding); `row`, typed in as a row; `none`, not a charge the audit is about.
 */
export type ClauseAnswer = 'included' | 'open' | 'row' | 'none';
export interface PdfClause {
  id: string;
  page: number;
  text: string;
  /** the charge it names, when it names one */
  charge?: string;
  /** the lane or dates it stands under */
  cells: RateCells;
  why: string;
  /** given by the document's own words, or by a person; without it the agreement cannot be confirmed */
  answer?: ClauseAnswer;
  /** a charge in steps: allowed and not checked, whatever else is said, so nobody can turn it into a claim */
  locked?: boolean;
}
export interface PdfAgreement {
  id: string;
  name: string;
  /** the same for two copies of one document */
  print: string;
  head: RateCells;
  rows: PdfRate[];
  clauses: PdfClause[];
  /** charges the agreement does not list: `none` is allowed, or they may be (`open`). Missing until the document or a person says. */
  others?: 'none' | 'open';
  /** a person says the agreement gives no start or no end, so its rates count for every date on that side */
  noDates?: boolean;
  /** it mentions a minimum charge whose amount was not read */
  minSaid?: boolean;
  /** some of it was read from a picture, where whole rows can go missing */
  scanned?: boolean;
  /** how many rates a person counted on the pages */
  counted?: string;
  /** the counts a person said are meant to differ, as they stood then */
  differs?: string;
  notes: string[];
  hints: string[];
  refused?: string;
}

// ---------------------------------------------------------------------------------------------------------------
// words: units, equipment, charges, lanes

const BOX = /\b(?:20|40|45)\s?(?:['’]|ft\.?|feet|foot)?\s?(?:HC|HQ|GP|DV|DC|RF|RH|reefer|high ?cube|dry|standard|std)\b|\b(?:20|40|45)\s?(?:['’]|(?:ft|feet|foot)\b\.?)/i;
const TRUCK = /\b\d{2}\s?(?:ft|feet|foot|['’])\.?\s?(?:SXL|MXL|XXL|TXL|open|closed|trailer|truck)(?:\s(?:open|closed))?\b|\b(?:tata|eicher|ashok leyland)\s?\d{3,4}\b|\b(?:SXL|MXL)\s?\d{2}\s?(?:ft|feet|['’])|\b\d{1,2}(?:\.\d)?\s?(?:MT|T|ton(?:ne)?)\s(?:truck|vehicle|trailer)\b/i;
const equipIn = (s: string) => TRUCK.exec(s)?.[0].trim() ?? BOX.exec(s)?.[0].trim();
const isBox = (s?: string) => !!s && /^(?:20|40|45)(?:GP|HC|RF)$/.test(normEquipment(s));

/** The unit some words name, as the audit's reader spells it; undefined when they name none it knows. */
function unitOf(raw: string): string | undefined {
  const t = raw.trim().toLowerCase();
  if (/^%|percent|\bpct\b/.test(t)) return 'percent';
  if (/\bteus?\b|\bfeus?\b/.test(t)) return undefined; // a 40 ft box is two TEU: a person says what the price is for
  if (/pallet/.test(t)) return 'pallet-day';
  if (/\bkgs?\b|\bkilo/.test(t)) return 'kg';
  if (/\bday\b|diem/.test(t)) return 'day';
  if (/\bhours?\b|\bhrs?\b/.test(t)) return 'hour';
  if (/\bkms?\b|kilomet|\bcbm\b|\bcu\.? ?m|\bw\/?m\b/.test(t)) return undefined; // units the audit cannot price
  if (/\btonnes?\b|\btons?\b|\bmt\b/.test(t)) return 'tonne';
  if (/container|\bbox\b|\bcntr\b|\bctr\b/.test(t) || (BOX.test(t) && !TRUCK.test(t))) return 'container';
  if (/\btrips?\b|truck|vehicle|\bload\b/.test(t) || TRUCK.test(t)) return 'trip';
  if (/\bstops?\b|\bdrops?\b|\bpoints?\b/.test(t)) return 'stop';
  if (/shipment|consignment|\bb\/?l\b|bill of lading|\bh?m?awb\b|air ?waybill|\blr\b|docket|document|\bset\b|\bjob\b|booking|\bcn\b|invoice/.test(t)) return 'shipment';
  return undefined;
}
/** The unit after "per", "/" or "each" in some words, and nothing else. */
function perIn(s: string): string | undefined {
  const all = [...s.matchAll(/(?:\bper\b|\/|\beach\b|\bevery\b)\s*([a-z0-9'’][a-z0-9'’/. ]{0,34})/gi)];
  for (const m of all) {
    // the unit is the first thing after "per"; what follows is another subject
    const t = m[1].split(/\b(?:and|for|from|with|on|to|plus|after|in)\b|[,;.]\s/i)[0];
    const u = unitOf(/\bday\b/i.test(t) ? t : t.split(' ').slice(0, 3).join(' '));
    if (u) return u;
  }
  return undefined;
}
const TEU = /\b(?:teu|feu)s?\b/i;

/** The charges a clause can name, as an invoice would. */
const NAMES: [RegExp, string][] = [
  [/\bfuel ?eu\b/i, 'FuelEU Maritime surcharge'],
  [/\b(?:eu ?)?ets\b|emissions? (?:surcharge|trading)|carbon surcharge/i, 'EU ETS surcharge'],
  [/\bbaf\b|\bbunker(?: adjustment(?: factor)?| surcharge)?|\b(?:low sulphur|low sulfur) (?:fuel )?surcharge|\bfuel(?: surcharge)?\b|\bdiesel(?: (?:surcharge|escalation))?\b|\bfsc\b|\blss\b/i, 'Fuel surcharge'],
  [/\bd?thc\b|\bterminal handling(?: charges?)?/i, 'Terminal handling'],
  [/\bdelivery order(?: fee)?|\bd\/?o (?:fee|charges?)/i, 'Delivery order fee'],
  [/\bdocumentation\b|\bdoc(?:ument)? (?:fee|charges?)|\bb\/?l (?:fee|charges?)|\bbill of lading fee|\bm?awb (?:fee|charges?)|\bair ?way ?bill(?: (?:fee|charges?))?|\bdocket (?:fee|charges?)|\bbill of lading charges?|\blr charges?/i, 'Documentation fee'],
  [/\bdemurrage\b/i, 'Demurrage'],
  [/\bdetention\b/i, 'Detention'],
  [/\bhalting\b/i, 'Halting charges'],
  [/\b(?:storage|warehousing)\b/i, 'Storage'],
  [/(?<!\b(?:port|place|point|date|station) of )\bun-?loading\b(?! port| point| place| station)/i, 'Unloading'],
  [/(?<!\b(?:port|place|point|date|station) of )\bloading\b(?! port| point| place| station)/i, 'Loading'],
  [/\btolls?\b|\bfastag\b/i, 'Toll'],
  [/\b(?:multi[- ]?(?:point|drop|stop)|(?:extra|additional) (?:stops?|drops?|points?|deliver(?:y|ies)))\b/i, 'Extra stop'],
  [/\bpeak season(?: surcharge)?|\bpss\b/i, 'Peak season surcharge'],
  [/\bcongestion(?: surcharge)?/i, 'Congestion surcharge'],
  [/\bwar risk(?: surcharge)?/i, 'War risk surcharge'],
  [/\bsecurity (?:screening |surcharge|fee|charges?)(?:surcharge|fee|charges?)?|\bisps\b|\bssc\b|^security$/i, 'Security surcharge'],
  [/\bcurrency adjustment(?: factor)?|\bcaf\b/i, 'Currency adjustment'],
  [/\bcustoms (?:clearance|examination)\b/i, 'Customs clearance'],
  [/\bhamali\b|\blabou?r (?:charges?|cost)/i, 'Labour charges'],
  [/\bgreen tax\b/i, 'Green tax'],
  [/\bseal (?:fee|charges?)/i, 'Seal fee'],
  [/\b(?:vgm|ams|ens|isf|aci) (?:fee|filing|charges?|surcharge)/i, 'Filing fee'],
  [/\b(?:empty )?(?:repositioning|equipment imbalance)/i, 'Repositioning charge'],
  [/\b(?:airport|ground|terminal|cargo) handling\b|\bhandling(?= (?:at|charges?|fee)\b)/i, 'Handling charge'],
  [/\b(?:general )?rate increase\b|\bgri\b/i, 'General rate increase'],
];
interface Named {
  name: string;
  at: number;
  end: number;
}
function namesIn(s: string): Named[] {
  const out: Named[] = [];
  for (const [re, name] of NAMES) {
    const m = re.exec(s);
    if (m && !out.some((o) => o.at < m.index + m[0].length && o.end > m.index)) out.push({ name, at: m.index, end: m.index + m[0].length });
  }
  return out.sort((a, b) => a.at - b.at);
}

const MONEY = /(USD|US\$|EUR|INR|\$|€|₹)\s*(\d+(?:,\d+)*(?:\.\d+)?)|(\d+(?:,\d+)*(?:\.\d+)?)\s*(USD|EUR|INR)\b/gi;
const PERCENT = /(\d+(?:\.\d+)?)\s*(?:%|per ?cent\b)/gi;
/** Rupees one way, so no "Rs." ends a sentence and the contract reader sees one spelling. */
const plain = (s: string) => s.replace(/\bRs\.?\s*(?=\d)|₹\s*/gi, 'INR ').replace(/(\d)\s*\/-/g, '$1').replace(/[“”]/g, '"').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
/** Several currencies in one place name none of them. */
const oneCcy = (s: string) => {
  const c = ccysIn(s);
  return c.length === 1 ? c[0] : undefined;
};

const NUMBERED = /^\s*(?:\(?(?:\d{1,2}(?:\.\d{1,2})*|[a-z]|[ivx]{1,4})[.)](?!\d)|\d{1,2}(?:\.\d{1,2})+|[•▪*–-])\s+/i;
const unnumbered = (s: string) => s.replace(NUMBERED, '').trim();
const tidy = (s: string) => s.replace(/\s*\((?:[A-Z]{5}|[A-Z]{3})\)\s*$/, '').replace(/^[\s:,-]+|[\s:,;.-]+$/g, '').trim();
const PLACE = String.raw`[A-Z][\w'()]*(?: (?:[A-Z(][\w'()]*|port|airport)){0,3}`;
const NOT_PLACE = /\b(?:valid|subject|rates?|charges?|prices?|days?|any|the|be|due|according|liable|up|per|this|agree\w*)\b/i;
// Recognition of a heading is not confirmation of its place; ambiguous cells are held in checkRates.
const looksLikePlace = (s: string) => !!resolveLocation(s) || locationChoices(s).length > 0;
/** The two ends of a lane a short line or a cell states. `sure`: it stands where a lane is expected. */
function laneOf(raw: string, sure = false): [string, string] | undefined {
  const s = unnumbered(raw).replace(/^(?:trade ?)?(?:lanes?|routes?|sectors?|service)\s*[:-]\s*/i, '').replace(/^(?:(?:road|ocean|sea|air|basic|base|fcl|lcl|ftl|import|export)\s+)*(?:freight|rates?|transport(?:ation)?|haulage)?(?:\s+(?:charges?|rates?))?\s*(?:[:–-]|\bfor\b|\bfrom\b|\bex\b)?\s*/i, '');
  const cut = (x: string) => tidy(x.split(/\s+(?:by|per|in|via|valid|for)\s+|[;|]|\s[–-]\s|,\s/i)[0]);
  const m = /^(.{2,40}?)\s+(?:to|->|→|–>|>)\s+(.{2,60})$/i.exec(s) ?? (sure ? /^(.{2,40}?)\s*(?:[-–/]|\bto\b)\s*(.{2,40})$/i.exec(s) : null);
  if (!m) return undefined;
  const a = tidy(m[1]);
  const b = cut(m[2]);
  if (!a || !b || NOT_PLACE.test(a) || NOT_PLACE.test(b)) return undefined;
  const known = !!resolveLocation(a) && !!resolveLocation(b);
  const named = /^[A-Z][\w.'() -]*$/.test(a) && /^[A-Z][\w.'() -]*$/.test(b) && a.split(' ').length <= 3 && b.split(' ').length <= 3;
  return known || sure || named ? [a, b] : undefined;
}
/** "from Nhava Sheva to Pune" inside a sentence. */
function laneWithin(s: string): [string, string] | undefined {
  const m = new RegExp(String.raw`\bfrom (${PLACE}) to (${PLACE})`).exec(s) ?? new RegExp(String.raw`\b(${PLACE}) to (${PLACE})`).exec(s);
  if (!m) return undefined;
  const a = tidy(m[1].replace(/^(?:Ocean|Sea|Air|Road|Basic|Base)\s+(?:Freight|Rate)\s*/i, ''));
  const b = tidy(m[2]);
  return a && b && !NOT_PLACE.test(a) && !NOT_PLACE.test(b) && !dateIn(m[0]) ? [a, b] : undefined;
}

/** Where everything on the page starts, when it says so and gives no other end: "our rates ex Mumbai". Only places the OS knows. */
function startIn(s: string): string | undefined {
  const m = new RegExp(String.raw`\b(?:[Ee]x|EX|[Ff]rom)\.? (${PLACE})(?! to\b)`).exec(s);
  const a = m && tidy(m[1]);
  return a && resolveLocation(a) && !NOT_PLACE.test(a) && !laneWithin(s) ? a : undefined;
}

/** The first date in some words, its month cut to three letters so that it fits its box. */
const dateIn = (s: string) => dateFound(s)?.replace(/([a-z]{3})[a-z]+/i, '$1');

const DATEISH = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?[ \-/]*[a-z]{3,9}\.?[ \-/,]*\d{2,4}|[a-z]{3,9}\.? \d{1,2}(?:st|nd|rd|th)?,? \d{4})`;
const FROM_TO = new RegExp(String.raw`(${DATEISH})\s*(?:to|until|till|through|thru|up ?to|and|-|–)\s*(?:and including\s*)?(${DATEISH})`, 'i');
const END = new RegExp(String.raw`\b(?:valid (?:until|till|to|up ?to|through)|until|till|expir\w*(?: date)?(?: on)?|valid to|validity (?:until|till|to|up ?to)|ends? on)\s*:?\s*(${DATEISH})`, 'i');
const START = new RegExp(String.raw`\b(?:valid from|with effect from|applicable from|w\.?e\.?f\.?|effective(?: from| date)?|commenc\w*(?: on| from)?|in force from|starts? on)\s*:?\s*(${DATEISH})`, 'i');
interface Window {
  from?: string;
  to?: string;
}
/** The dates some words give rates for; dates of anything else (an agreement's signing, a payment) are not taken. */
function windowIn(s: string, sure = false): Window | undefined {
  if (!sure && !/\bvalid|\beffective|\beffect\b|w\.?e\.?f|\bexpir|\bin force|\bapplicable\b|\bperiod\b|\bterm\b|\bcommenc|\bfrom\b/i.test(s)) return undefined;
  const both = FROM_TO.exec(s);
  if (both) {
    const from = dateIn(both[1]);
    const to = dateIn(both[2]);
    if (from && to) return { from, to };
  }
  const from = START.exec(s);
  const to = END.exec(s);
  const w = { ...(from && dateIn(from[1]) ? { from: dateIn(from[1]) } : {}), ...(to && dateIn(to[1]) ? { to: dateIn(to[1]) } : {}) };
  return w.from || w.to ? w : undefined;
}
/** 05/06/2026 is two dates; the audit reads the day first, so that is said. */
const eitherWay = (s?: string) => {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}$/.exec(s ?? '');
  return !!m && +m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2];
};

// ---------------------------------------------------------------------------------------------------------------
// what stands above a row: the section it is in

interface Ctx {
  lane?: [string, string];
  mode?: string;
  window?: Window;
  currency?: string;
  per?: string;
}
const cellsOf = (c: Ctx): RateCells => ({
  ...(c.lane?.[0] ? { origin: c.lane[0] } : {}),
  ...(c.lane?.[1] ? { destination: c.lane[1] } : {}),
  ...(c.mode ? { mode: c.mode } : {}),
  ...(c.window?.from ? { validFrom: c.window.from } : {}),
  ...(c.window?.to ? { validTo: c.window.to } : {}),
});
/** The same for a charge: where everything starts says nothing about which lanes a charge is on, only a whole lane does. */
const whole = (c: Ctx): RateCells => cellsOf(c.lane?.[0] && c.lane[1] ? c : { ...c, lane: undefined });
const MODE_HEAD = /\b(ocean|sea|air|road|fcl|lcl|ftl|surface)\b[^.]{0,20}\b(?:freight|rates?|tariff|transport\w*|haulage)\b/i;
const RESETS = /\b(?:additional|other|local|common|general|accessorial|ancillary|(?:destination|origin) (?:charges|local)|all lanes|surcharges?|terms|conditions|notes?|remarks|charges)\b/i;
const CCY_SAID = /\b(?:rates?|prices?|amounts?|charges?|figures?|currency|quoted|stated|payable)\b[^.;]{0,40}?(?:\bin\b|:)\s*(?:the )?((?:USD|US\$|US dollars?|INR|Indian rupees?|rupees?|Rs\.?|EUR|euros?|₹|\$|€))/i;
const PER_SAID = /\b(?:rates?|prices?|freight|charges?|amounts?|figures?)\b[^.;,]{0,60}?\bper\s+([a-z0-9' ]{2,24})/i;

interface Draft {
  rows: Omit<PdfRate, 'id' | 'use'>[];
  off: Set<Omit<PdfRate, 'id' | 'use'>>;
  clauses: (Omit<PdfClause, 'id'> & { mention?: boolean })[];
  /** said for the whole document, wherever it stands */
  currency?: string;
  per?: string;
  windows: { w: Window; at: number }[];
  reverseCharge?: string;
  others?: 'none';
  notes: Set<string>;
  hints: Set<string>;
  /** minimums stated for freight or a charge, apart from its rate */
  mins: { value: string; charge?: string; cells: RateCells }[];
  /** the words of each minimum whose amount was read */
  minRead: string[];
  /** the lanes that stand over a part of the page, in order */
  sections: [string, string][];
  /** sentences that give free time without a charge */
  free: string[];
}

// ---------------------------------------------------------------------------------------------------------------
// tables

const extra: Partial<Record<RateKey, string[]>> = {
  carrier: ['carrier name', 'transporter name', 'vendor name', 'shipping line', 'line', 'airline'],
  origin: ['port of loading', 'load port', 'loading port', 'origin port', 'origin city', 'from city', 'loading point', 'airport of origin', 'origin airport', 'source location', 'loading location', 'pickup location', 'origin location', 'airport of departure', 'pickup', 'source', 'ex'],
  destination: ['port of discharge', 'discharge port', 'dest', 'destination port', 'destination city', 'to city', 'delivery point', 'unloading point', 'airport of destination', 'destination airport', 'delivery location', 'unloading location', 'destination location', 'delivery', 'discharge'],
  rate: ['rates', 'ocean freight', 'sea freight', 'air freight', 'road freight', 'basic freight', 'base freight', 'freight rate', 'contract rate', 'agreed rate', 'agreed freight', 'freight charges', 'rate per trip', 'rate per kg', 'rate per container', 'unit rate', 'unit price', 'price per unit', 'charge amount', 'all in', 'all in rate', 'all inclusive rate'],
  charge: ['charge name', 'charge code', 'charges', 'surcharges', 'surcharge name', 'particulars', 'accessorial', 'service', 'item', 'additional charge', 'other charges', 'type of charge', 'nature of charge', 'charge description', 'description of charge', 'fee', 'head'],
  per: ['charged on', 'charge basis', 'rate basis', 'calculation basis', 'application', 'applied per', 'applies per', 'charge unit', 'unit of measure', 'measure'],
  equipment: ['size', 'container size', 'vehicle type', 'type of vehicle', 'truck size', 'size type', 'container size type', 'equipment type', 'type', 'cntr type', 'vehicle size'],
  validFrom: ['effective date', 'from date', 'validity from', 'start date', 'wef', 'valid since'],
  validTo: ['to date', 'effective to', 'effective till', 'effective until', 'validity to', 'expiry date', 'end date', 'valid till', 'validity until'],
  currency: ['curr', 'rate currency'],
  free: ['free period', 'free time days', 'freetime', 'free days at destination'],
};
const TABLE_FIELDS: Field[] = (PROSPECT_FIELDS.rates.fields as Field[]).filter((f) => f.key !== 'reverseCharge').map((f) => ({ ...f, aliases: [...f.aliases, ...(extra[f.key as RateKey] ?? [])] }));
const LANE_COL = /^(?:trade ?)?(?:lane|route|routing|sector|from ?[-/] ?to|from to|origin ?[-/] ?destination|port pair|city pair)$/i;
const DATES_COL = /^(?:validity|valid|validity period|period|valid from ?[-/] ?to)$/i;
const REMARK_COL = /^(?:remarks?|notes?|comments?|conditions?|inclusions?|exclusions?)$/i;
const BREAK = /^(?:[+<>≥-]\s?\d{2,4}\s?(?:kgs?|k)?|\d{2,4}\s?(?:kgs?|k)?\s?(?:-|–|to)\s?\d{2,4}\s?(?:kgs?|k)?|\d{2,4}\s?(?:kgs?|k)\s?\+?|N|normal)$/i;
const MINIMUM = /^(?:min(?:imum)?\.?(?: (?:charges?|chgs?|freight|rate|amount|billing|bill))?|M)$/i;

interface Col {
  x0: number;
  x1: number;
  name: string;
  key?: RateKey | 'lane' | 'dates' | 'remark';
  equip?: string;
  breakAt?: string;
  min?: boolean;
  /** a place at the head of its column: a table with one end of the lane down the side and the other across the top */
  place?: string;
  /** a whole lane at the head of its column, with the equipment down the side */
  over?: [string, string];
  /** its heading is itself a charge ("BAF", "Loading") */
  charge?: string;
  ccy?: string;
  per?: string;
  teu?: boolean;
  allIn?: boolean;
}
interface Head {
  cols: Col[];
  score: number;
}
const bare = (s: string) =>
  s
    .replace(/\((?:[^()]*(?:USD|INR|EUR|Rs\.?|₹|\$|€|\bper\b|\/|\bin\b|days?|hours?|hrs?|kgs?|containers?|trip|truck)[^()]*)\)/gi, ' ')
    .replace(/\b(?:in )?(?:USD|INR|EUR|US\$|Rs\.?)(?![a-z])|[₹€$]/gi, ' ')
    .replace(/\s*(?:\/|\bper\b)\s*[a-z.]+\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s:.-]+$/, '')
    .trim();
const amountLike = (s: string) => /^(?:USD|INR|EUR|US\$|Rs\.?|[₹$€])?\s*\d[\d,]*(?:\.\d+)?\s*(?:\/-)?\s*(?:USD|INR|EUR|%)?$/i.test(s.trim());

function headFrom(cells: (Cell & { over?: string })[]): Head | undefined {
  if (cells.length < 2 || cells.some((c) => c.s.length > 60 || (amountLike(c.s) && !/^(?:20|40|45)$/.test(c.s.trim())) || (/[.;]$/.test(c.s) && c.s.length > 10))) return undefined;
  const names = cells.map((c) => bare(c.s));
  // places across the top, one end of the lane down the side
  const corner = names[0];
  const side = /^(?:from|origin)\b/i.test(corner) ? 'origin' : /^(?:to|destination)\b/i.test(corner) ? 'destination' : undefined;
  const places = cells.slice(1).filter((c) => looksLikePlace(c.s)).length;
  if (side && cells.length > 2 && places * 2 >= cells.length - 1 && cells.slice(1).every((c) => /^[A-Z][A-Za-z .()-]+$/.test(c.s)) && !cells.slice(1).some((c) => TABLE_FIELDS.some((f) => guessMapping([bare(c.s)], [f])[f.key]))) return { cols: cells.map((c, i) => (i ? { x0: c.x0, x1: c.x1, name: c.s, place: c.s } : { x0: c.x0, x1: c.x1, name: corner, key: side })), score: cells.length };
  // two headings with one name map to the first only, as the spreadsheet reader does
  const across = cells.map((c) => (/\s(?:to|[-–])\s/i.test(c.s) && !namesIn(c.s).length ? laneOf(c.s) ?? laneOf(c.s, true) : undefined));
  const lanes = across.filter((l) => l && l.some((x) => resolveLocation(x))).length;
  if (lanes && lanes >= cells.length - 1 && !cells.some((c) => dateIn(c.s))) {
    const cols: Col[] = cells.map((c, i) => (across[i] ? { x0: c.x0, x1: c.x1, name: c.s, over: across[i] } : { x0: c.x0, x1: c.x1, name: names[i], key: 'equipment' }));
    if (cols[0].over) cols.unshift({ x0: 0, x1: cells[0].x0 - 12, name: '', key: 'equipment' });
    return { cols, score: lanes + 1 };
  }
  const m = guessMapping(names, TABLE_FIELDS);
  // a bare From and To can be places or dates, so the headings alone do not say (sheets.ts): they stand for places until
  // the cells under them turn out to be dates (`flush`), and for dates where other headings name the places
  const [fromAt, toAt] = [names.find((x) => /^from$/i.test(x)), names.find((x) => /^to$/i.test(x))];
  if (fromAt && toAt && !Object.values(m).some((x) => x === fromAt || x === toAt)) {
    if (!m.origin && !m.destination) [m.origin, m.destination] = [fromAt, toAt];
    else if (!m.validFrom && !m.validTo) [m.validFrom, m.validTo] = [fromAt, toAt];
  }
  const taken = new Set<string>();
  const cols: Col[] = cells.map((c, i) => {
    const said = `${c.over ?? ''} ${c.s}`;
    const col: Col = { x0: c.x0, x1: c.x1, name: names[i], ccy: oneCcy(said), per: perIn(said), ...(TEU.test(said) ? { teu: true } : {}) };
    const eq = TRUCK.exec(c.s)?.[0] ?? BOX.exec(c.s)?.[0] ?? /^(?:20|40|45)$/.exec(names[i])?.[0];
    if (eq && names[i].length <= 26) return { ...col, equip: names[i].replace(/^(?:rate|freight|price)\s*(?:for)?\s*/i, '') || eq };
    const key = TABLE_FIELDS.find((f) => m[f.key] === names[i])?.key as RateKey | undefined;
    if (key && !taken.has(key)) {
      taken.add(key);
      return { ...col, key, ...(/all[- ]in/i.test(names[i]) ? { allIn: true } : {}) };
    }
    if (LANE_COL.test(names[i])) return { ...col, key: 'lane' };
    if (DATES_COL.test(names[i])) return { ...col, key: 'dates' };
    if (REMARK_COL.test(names[i])) return { ...col, key: 'remark' };
    if (MINIMUM.test(names[i])) return { ...col, min: true };
    if (BREAK.test(c.s.trim())) return { ...col, breakAt: c.s.trim() };
    const named = namesIn(names[i]);
    if (named.length === 1) return { ...col, charge: names[i] };
    return col;
  });
  // a group's name often stands over the first of its columns only
  cols.forEach((c, i) => {
    const before = cols[i - 1];
    if (!before || !(c.equip || c.breakAt) || !(before.equip || before.breakAt || before.min)) return;
    c.ccy ??= before.ccy;
    c.per ??= before.per;
  });
  const n = (f: (c: Col) => unknown) => cols.filter(f).length;
  const keyed = n((c) => c.key && c.key !== 'remark');
  const pays = n((c) => c.key === 'rate' || c.equip || c.breakAt || c.charge);
  if (!pays || keyed + n((c) => c.equip || c.charge || c.breakAt) < 2 || (!keyed && n((c) => c.equip) < 2 && !(cols.length > 1 && cols.every((c) => c.charge)))) return undefined;
  // a heading that also gives the currency or the unit says more
  return { cols, score: keyed + pays + (cols.some((c) => c.ccy) ? 0.25 : 0) + (cols.some((c) => c.per) ? 0.25 : 0) };
}
/** A heading printed over two or three lines: words over their second half, or one heading over several columns. */
function headOver(lines: Line[]): Head | undefined {
  const cells = lines.flatMap((l) => l.cells);
  const lies = (x: Cell, y: Cell) => x !== y && x.x0 < y.x1 && x.x1 > y.x0;
  // one that stands over two or more that do not touch each other is a group's name, not a column
  const group = new Set(cells.filter((c) => {
    const own = cells.filter((x) => lies(c, x));
    return own.some((x) => own.some((y) => x !== y && !lies(x, y)));
  }));
  const cols: (Cell & { over?: string })[] = [];
  for (const c of cells) {
    if (group.has(c)) continue;
    const at = cols.find((x) => x.x0 < c.x1 && x.x1 > c.x0);
    if (at) Object.assign(at, { s: `${at.s} ${c.s}`, x0: Math.min(at.x0, c.x0), x1: Math.max(at.x1, c.x1) });
    else cols.push({ ...c, over: [...group].filter((g) => g.x0 < c.x1 && g.x1 > c.x0).map((g) => g.s).join(' ') });
  }
  return headFrom(cols.sort((x, y) => x.x0 - y.x0));
}
const SIZE = /^(?:20|40|45)$/;
/** The heading that starts at a line, and how many lines it takes. */
function headAt(lines: Line[], i: number): { head: Head; n: number } | undefined {
  const first = lines[i];
  // cards side by side, each with its own words and amounts, are not a table with lanes across the top
  if (lines[i + 1] && lanesAcross(first) && sideBySide(lines[i + 1])) return undefined;
  // a sentence over a table is read as text; it is not a heading's first line
  const starts = first.cells.length > 1 || (first.text.length < 50 && !/[.;:]$/.test(first.text) && !windowIn(first.text));
  // one cell alone starts a heading only as the name over several columns
  const over = (l?: Line) => (l?.cells.filter((c) => c.x0 < first.cells[0].x1 && c.x1 > first.cells[0].x0).length ?? 0) > 1;
  const named = first.cells.length > 1 || over(lines[i + 1]) || over(lines[i + 2]);
  let best: { head: Head; n: number } | undefined;
  for (let n = 1; n <= 3; n++) {
    const l = lines[i + n - 1];
    if (!l || l.page !== first.page || l.cells.some((c) => amountLike(c.s) && !SIZE.test(c.s.trim()))) break;
    if (n > 1 && (!starts || !named || l.y - lines[i + n - 2].y > Math.max(l.h, lines[i + n - 2].h) * 2.4)) break;
    const head = n === 1 ? headFrom(first.cells) : headOver(lines.slice(i, i + n));
    if (head && head.score > (best?.head.score ?? 0)) best = { head, n };
  }
  if (!best || best.n === 1) return best;
  // the lines under the first are the whole heading by themselves: the first is something else
  const rest = headOver(lines.slice(i + 1, i + best.n));
  return rest && rest.score >= best.head.score ? undefined : best;
}

interface Amount {
  rate: string;
  ccy?: string;
  per?: string;
}
/** A cell that is a rate, with the currency or the unit it carries itself: "USD 1,750", "28,500/-", "3.20/kg", "12.5%". */
function amountIn(raw: string): Amount | undefined {
  const s = plain(raw);
  const pct = /^(\d+(?:\.\d+)?)\s*%\s*(.{0,40})$/.exec(s);
  if (pct) return { rate: `${pct[1]}%`, ...(/freight/i.test(pct[2]) ? { per: 'percent' } : {}) };
  const m = /^(USD|US\$|EUR|INR|\$|€)?\s*(\d[\d,]*(?:\.\d+)?)\s*(USD|EUR|INR)?\s*((?:\/|per\b).{1,30})?$/i.exec(s);
  if (!m) return undefined;
  const ccy = oneCcy(m[1] ?? m[3] ?? '');
  const per = m[4] ? perIn(m[4]) : undefined;
  return { rate: m[2], ...(ccy ? { ccy } : {}), ...(per ? { per } : {}) };
}
/** Words that say, or seem to say, that a carrier bills no less than some amount or weight. */
const MIN = /\bminimum\b|\bmin\b\.?(?=\s*(?:charge|chg|chargeable|weight|wt|freight|bill|of\b|USD|INR|EUR|Rs|₹|\$|€|\d|\)|$))|\bnot less than\b[^.]{0,40}\b(?:per|kgs?|shipment|consignment|awb)\b/i;
const MIN_ELSE = /\bminimum (?:annual |monthly |quarterly )?(?:volumes?|commitments?|notice|guarantee|age|temperature|insurance|period|wages?|quantity commitment)\b/gi;
const minIn = (s: string) => MIN.exec(s.replace(MIN_ELSE, ' '));
const NOTHING = /^(?:-+|–|—|nil|n\/?a|na|0+(?:\.0+)?)$/i;
const SLAB = /^(?:[+<>≥≤]\s?\d{2,5}(?:\s?kgs?)?|\d{1,5}\s?(?:kgs?)?\s?(?:-|–|to)\s?\d{2,5}\s?kgs?|(?:up ?to|above|over|below|under)\s\d{2,5}\s?kgs?)$/i;
const STEP = 'The rate changes by weight, which the audit cannot price, so freight on this lane is not checked.';
const INCL_CELL = /^(?:incl(?:uded|usive|\.)?|all[- ]in)\b/i;
const OPEN_CELL = /^(?:(?:as per |at )?(?:actuals?|cost)|extra|as applicable|as per (?:receipt|tariff|line)|vatos|on request|tba|tbc|tbd|at actuals?.*)$/i;

interface Item {
  ln: Line;
  ctx: Ctx;
  text: string;
  cells: Partial<Record<NonNullable<Col['key']>, string>>;
  pays: { col: Col; raw: string }[];
  unsure: string[];
  noLane?: boolean;
  /** a charge named in a column the rules have no name for */
  stray?: string;
  /** the weight range the row's rate is for */
  slab?: string;
  /** amounts in such columns */
  unread: string[];
}
const LANE_KEYS = ['origin', 'destination', 'lane'] as const;

/**
 * Which rows each merged cell covers, from where its text stands: a merged cell's text is at the middle of its rows, so
 * the first row and the middle give the last. Undefined unless the labels cover every row exactly.
 */
function topped(rows: number[], labels: number[]): [number, number][] | undefined {
  const at = labels.map((y) => rows.findIndex((r) => Math.abs(r - y) <= 1));
  return at[0] === 0 && at.every((x) => x >= 0) ? at.map((x, i) => [x, (at[i + 1] ?? rows.length) - 1]) : undefined;
}
function centred(rows: number[], labels: number[]): [number, number][] | undefined {
  const out: [number, number][] = [];
  let from = 0;
  for (const y of labels) {
    let to = from;
    while (to < rows.length && Math.abs((rows[from] + rows[to]) / 2 - y) > 2.6) to++;
    if (to >= rows.length) return undefined;
    out.push([from, to]);
    from = to + 1;
  }
  return from === rows.length ? out : undefined;
}

class TableReader {
  items: Item[] = [];
  words: Item[] = [];
  head: Head;
  private out: Draft;
  constructor(head: Head, out: Draft) {
    this.head = head;
    this.out = out;
  }
  names() {
    return this.head.cols.map((c) => c.name).join('|');
  }
  /** Takes a line that belongs to the table; false when it does not. */
  take(ln: Line, ctx: Ctx): boolean {
    const it: Item = { ln, ctx: { ...ctx }, text: ln.text, cells: {}, pays: [], unsure: [], unread: [] };
    for (const c of ln.cells) {
      const col = columnOf(c, this.head.cols);
      if (col.key === 'rate' || col.place || col.over || col.equip || col.breakAt || col.charge || col.min) {
        const at = it.pays.find((p) => p.col === col);
        if (at) at.raw += ` ${c.s}`;
        else it.pays.push({ col, raw: c.s });
      } else if (col.key === 'remark' && c.s.length < 30 && perIn(c.s) && !namesIn(c.s.replace(/\bb\/?l\b|\bawb\b/i, '')).length) it.cells.per = c.s;
      else if (col.key) it.cells[col.key] = it.cells[col.key] ? `${it.cells[col.key]} ${c.s}` : c.s;
      else if (SLAB.test(c.s.trim())) it.slab ??= c.s;
      else if (!amountIn(c.s)) {
        // a column whose heading the rules do not know can still hold a lane or a charge, and says so itself
        const l = /\s?[-–]\s?|\bto\b/i.test(c.s) ? laneOf(c.s, true) : undefined;
        if (l?.every((x) => resolveLocation(x))) it.cells.lane ??= c.s;
        else if (namesIn(c.s).length === 1 && c.s.length < 40) it.stray ??= c.s;
      } else if (isMoney(c.s) && !/\b(?:distance|kms?|weight|kgs?|days?|time|value|no|hsn|sac|total)\b/i.test(col.name)) it.unread.push(`${c.s}${col.name ? ` under "${col.name}"` : ''}`);
    }
    const paid = it.pays.filter((p) => amountIn(p.raw) || INCL_CELL.test(p.raw) || OPEN_CELL.test(p.raw) || NOTHING.test(p.raw));
    if (ln.cells.length === 1 && ln.cells[0].s.split(' ').length > 6) return false;
    // a line of units under the amounts: "per container   per B/L"
    if (it.pays.length && !paid.length && !Object.keys(it.cells).length && it.pays.every((p) => /\bper\b|\//i.test(p.raw))) {
      for (const p of it.pays) p.col.per ??= perIn(p.raw);
      return true;
    }
    if (paid.length) {
      this.items.push(it);
      return true;
    }
    const last = this.items[this.items.length - 1];
    // words with no amount: the rest of a cell printed over two lines, or a lane printed beside several rows
    if ((!last || last.ln.page === ln.page) && !it.pays.length && Object.keys(it.cells).length && ln.cells.every((c) => c.s.length <= 40) && (!last || ln.y - last.ln.y < ln.h * 3.5)) {
      this.words.push(it);
      return true;
    }
    return false;
  }
  flush() {
    const { items, out } = this;
    if (!items.length) return;
    // "From" and "To" over dates are the dates the rates are for
    const ends = this.head.cols.filter((c) => (c.key === 'origin' && /^from$/i.test(c.name)) || (c.key === 'destination' && /^to$/i.test(c.name)));
    if (ends.length === 2 && items.every((i) => i.cells.origin && i.cells.destination && dateIn(i.cells.origin) && dateIn(i.cells.destination))) {
      for (const c of ends) c.key = c.key === 'origin' ? 'validFrom' : 'validTo';
      for (const i of items) {
        [i.cells.validFrom, i.cells.validTo] = [i.cells.origin, i.cells.destination];
        delete i.cells.origin;
        delete i.cells.destination;
      }
    }
    const has = (k: NonNullable<Col['key']>) => this.head.cols.some((c) => c.key === k);
    const laned = LANE_KEYS.some(has);
    const lanes = LANE_KEYS.filter(has);
    // with places across the top the other end of the lane is the column's
    const matrix = this.head.cols.some((c) => c.place || c.over);
    let beside = false;
    // a cell printed over two lines, with its row's other cells between them, is one label
    const labels: { key: (typeof LANE_KEYS)[number] | 'carrier'; y: number; s: string; page: number }[] = [];
    for (const w of this.words) {
      const near = items.filter((i) => i.ln.page === w.ln.page).sort((a, b) => Math.abs(a.ln.y - w.ln.y) - Math.abs(b.ln.y - w.ln.y))[0];
      for (const [k, v] of Object.entries(w.cells) as [NonNullable<Col['key']>, string][]) {
        const close = near && Math.abs(near.ln.y - w.ln.y) <= w.ln.h * 1.7;
        if (close && near.cells[k]) {
          near.cells[k] = w.ln.y > near.ln.y ? `${near.cells[k]} ${v}` : `${v} ${near.cells[k]}`;
          near.text = w.ln.y > near.ln.y ? `${near.text} / ${w.text}` : `${w.text} / ${near.text}`;
          near.unsure.push('Part of this row is printed on another line. Check it against the page.');
        } else if (k === 'origin' || k === 'destination' || k === 'lane' || k === 'carrier') {
          const half = labels.find((l) => l.key === k && l.page === w.ln.page && w.ln.y - l.y > 0 && w.ln.y - l.y < w.ln.h * 2.2);
          if (half) Object.assign(half, { s: `${half.s} ${v}`, y: (half.y + w.ln.y) / 2 });
          else labels.push({ key: k, y: w.ln.y, s: v, page: w.ln.page });
        } else if (near) near.unsure.push(`"${v}" is printed near this row and was not used.`);
      }
    }
    for (const k of [...lanes, 'carrier'] as const) {
      if (!has(k) || items.every((i) => i.cells[k])) continue;
      const pages = [...new Set(items.map((i) => i.ln.page))];
      for (const page of pages) {
        const rows = items.filter((i) => i.ln.page === page);
        const own = [...labels.filter((l) => l.key === k && l.page === page), ...rows.filter((i) => i.cells[k]).map((i) => ({ y: i.ln.y, s: i.cells[k]! }))].sort((a, b) => a.y - b.y);
        const ys = rows.map((i) => i.ln.y);
        // text at the top of a merged cell and text at its middle can both fit; two rows of one cell that are the same
        // in everything else rule a reading out, and if two are left the page does not say
        const others = (['origin', 'destination', 'equipment', 'charge', 'dates', 'validFrom'] as const).filter((x) => x !== k && has(x));
        const fits = [centred(ys, own.map((l) => l.y)), topped(ys, own.map((l) => l.y))].filter((x) => x && (!others.length || x.every(([from, to]) => new Set(rows.slice(from, to + 1).map((i) => others.map((o) => i.cells[o] ?? '').join('|'))).size === to - from + 1)));
        const spans = fits.length && fits.every((x) => JSON.stringify(x) === JSON.stringify(fits[0])) ? fits[0] : undefined;
        if (spans) spans.forEach(([from, to], n) => rows.slice(from, to + 1).forEach((i) => {
          if (i.cells[k]) return;
          i.cells[k] = own[n].s;
          i.text = `${own[n].s}  ${i.text}`;
          if (from < to) i.unsure.push(`"${own[n].s}" is printed once for ${to - from + 1} rows.`);
        }));
        else if (k !== 'carrier' && (fits.length > 1 || labels.some((l) => l.key === k && l.page === page) || !rows[0].cells[k])) beside = true;
      }
    }
    const end = (i: Item, k: 'origin' | 'destination') => i.cells[k] || i.ctx.lane?.[k === 'origin' ? 0 : 1];
    const lane = (i: Item) => (matrix && (this.head.cols.some((c) => c.over) || !!(i.cells.origin || i.cells.destination))) || !!i.cells.lane || !!(end(i, 'origin') && end(i, 'destination'));
    items.forEach((it, n) => {
      const prev = items[n - 1];
      if (laned && !lane(it)) {
        const from = prev && !beside && !(it.cells.origin && !it.cells.destination) ? prev : undefined;
        if (from && lane(from)) {
          for (const k of LANE_KEYS) it.cells[k] ??= from.cells[k];
          it.unsure.push('Its lane is empty on the page and was taken from the row above.');
        } else {
          it.noLane = true;
          it.unsure.push(beside ? 'The lane is printed beside several rows here, so which rows it is for was not read. Enter it.' : 'The page gives this row no full lane.');
        }
      }
      if (has('carrier') && !it.cells.carrier && prev?.cells.carrier && !beside) it.cells.carrier = prev.cells.carrier;
      if (has('charge') && has('rate') && has('equipment') && !it.cells.charge && prev?.cells.charge && !laned) it.cells.charge = prev.cells.charge;
    });
    if (this.head.cols.some((c) => c.min)) out.minRead.push('minimum', 'min');
    for (const it of items) this.rows(it);
  }
  private rows(it: Item) {
    const { out } = this;
    const base: RateCells = cellsOf(it.ctx);
    for (const k of ['carrier', 'origin', 'destination', 'equipment', 'mode', 'validFrom', 'validTo'] as const) if (it.cells[k]) base[k] = k === 'validFrom' || k === 'validTo' ? (dateIn(it.cells[k]) ?? it.cells[k]) : it.cells[k];
    if (it.cells.lane) {
      const l = laneOf(it.cells.lane, true);
      if (l) [base.origin, base.destination] = l;
      else it.unsure.push(`The lane "${it.cells.lane}" could not be split into two places.`), (it.noLane = true);
    }
    if (it.cells.dates) {
      const w = windowIn(it.cells.dates, true);
      if (w?.from) base.validFrom = w.from;
      if (w?.to) base.validTo = w.to;
      if (!w) it.unsure.push(`The dates "${it.cells.dates}" could not be read.`);
    }
    const page = it.ln.page;
    const conf = it.ln.cells.reduce<number | undefined>((a, c) => minConf(a, c.conf), undefined);
    if (conf != null && conf < 0.7) it.unsure.push(`The scan was hard to read here (${Math.round(conf * 100)}% sure).`);
    const freeText = it.cells.free ?? '';
    const freeN = /\d+(?:\.\d+)?/.exec(freeText)?.[0];
    // the row's own minimum: for its freight, or for its one charge; for anything else on the row its amount is not known
    const least = it.pays.find((p) => p.col.min);
    const leastIn = least && !NOTHING.test(least.raw.trim()) ? amountIn(least.raw) : undefined;
    const minimum = least && !NOTHING.test(least.raw.trim()) ? (leastIn && !leastIn.rate.endsWith('%') ? `${leastIn.ccy ? `${leastIn.ccy} ` : ''}${leastIn.rate}` : 'unknown') : undefined;
    const paying = it.pays.filter((p) => !p.col.min).length;
    for (const { col, raw } of it.pays) {
      if (col.min || NOTHING.test(raw.trim())) continue;
      // "Direct" under "Service" says how, not what is charged; under "Charge" any words are a charge
      const vague = /^(?:service|item|type|particulars|details|description)$/i.test(this.head.cols.find((c) => c.key === 'charge')?.name ?? '');
      const word = it.cells.charge ?? it.stray;
      const name = (col.charge && spelt(col.charge)) ?? (word && vague && !namesIn(word).length && !baseName(word) && !/charge|fee\b|cost\b/i.test(word) ? undefined : word && spelt(word));
      const isBase = !name || baseName(name);
      const a = amountIn(raw);
      const where: RateCells = { ...(base.origin ? { origin: base.origin } : {}), ...(base.destination ? { destination: base.destination } : {}), ...(base.validFrom ? { validFrom: base.validFrom } : {}), ...(base.validTo ? { validTo: base.validTo } : {}), ...(base.mode ? { mode: base.mode } : {}), ...(base.carrier ? { carrier: base.carrier } : {}) };
      if (!a) {
        if (isBase || (!INCL_CELL.test(raw.trim()) && !OPEN_CELL.test(raw.trim()))) out.clauses.push({ page, text: it.text, ...(isBase ? {} : { charge: name }), cells: where, why: `"${raw.trim()}" is not an amount.` });
        else out.clauses.push({ page, text: it.text, charge: name, cells: where, ...(INCL_CELL.test(raw.trim()) ? { answer: 'included', why: 'The table says it is included.' } : { answer: 'open', why: 'The table allows it without an amount.' }) });
        continue;
      }
      const cells: RateCells = { ...base, rate: a.rate };
      if (col.over) [cells.origin, cells.destination] = col.over;
      if (col.place) cells[base.origin && it.cells.origin ? 'destination' : 'origin'] = col.place;
      if (!isBase) {
        cells.charge = name;
        if (!it.cells.origin && !base.destination) delete cells.origin;
      }
      const equip = col.equip ?? it.cells.equipment;
      if (equip) cells.equipment = equip;
      const unsure = [...it.unsure];
      // the unit: the cell's own, the row's, the heading's, the section's; a price under a container size is for that container
      const own = it.cells.per?.trim();
      const teu = col.teu || TEU.test(`${own ?? ''} ${raw}`);
      let per = a.per ?? (own ? unitOf(own) : undefined) ?? (own ? undefined : (col.per ?? (teu ? undefined : it.ctx.per)));
      if (!per && !teu && !own && isBase && isBox(equip)) {
        per = 'container';
        out.hints.add('A price under a container size was taken as a price per container.');
      }
      if (a.rate.endsWith('%')) per = a.per ?? (own && /freight/i.test(own) ? 'percent' : undefined);
      if (teu) unsure.push('The page prices this per TEU, and a 40 ft box counts as two. Enter the price per container and the unit.');
      else if (own && !per) unsure.push(`The page says it is charged per "${own}", which the audit cannot price.`);
      if (per) cells.per = per;
      const ccy = a.ccy ?? oneCcy(it.cells.currency ?? '') ?? col.ccy ?? it.ctx.currency;
      if (ccy) cells.currency = ccy;
      else if (it.cells.currency) cells.currency = it.cells.currency;
      if (freeN && !isBase) freeOf(cells, freeN, /hour|hrs?\b/i.test(`${freeText} ${this.head.cols.find((c) => c.key === 'free')?.per ?? ''}`));
      if (minimum) cells.min = paying === 1 || isBase ? minimum : 'unknown';
      if (it.slab) unsure.push(STEP);
      const row: Draft['rows'][number] = { page, text: it.text, cells, ...(col.breakAt ?? it.slab ? { step: col.breakAt ?? it.slab } : {}), ...(it.noLane ? { needLane: true } : {}), ...(unsure.length ? { unsure: [...new Set(unsure)].join(' ') } : {}) };
      out.rows.push(row);
      if (col.breakAt) {
        row.unsure = `The rate for ${col.breakAt}${/kg/i.test(col.breakAt) ? '' : ' kg'}. ${row.unsure ?? ''}`.trim();
        row.unsure += ` ${STEP}`;
      }
      if (col.allIn) {
        out.others ??= 'none';
        out.hints.add('The rates are headed "all-in", so a charge that is not listed counts as not allowed.');
      }
    }
    const timed = namesIn(it.text).find((x) => TIMED.test(x.name))?.name;
    for (const u of it.unread) if (timed) out.clauses.push({ page, text: it.text, charge: timed, cells: {}, why: STEPS, answer: 'open', locked: true });
    else out.clauses.push({ page, text: it.text, cells: {}, why: `${u} was not read: the rules do not know what this column is.` });
    if (it.cells.remark) readSentence(it.cells.remark, page, it.text, { ...it.ctx, ...(base.origin && base.destination ? { lane: [base.origin, base.destination] as [string, string] } : {}) }, out);
  }
}
/** A charge as the page writes it, unless the audit would take those words for another charge ("Air waybill fee" for air freight). */
function spelt(s: string): string {
  const [n, more] = namesIn(s);
  return n && !more && !baseName(s) && chargeFromText(s) !== chargeFromText(n.name) ? n.name : s;
}
const baseName = (s: string) => /^(?:base|freight|(?:base|basic|ocean|sea|air|road|line ?haul) (?:freight|rate)|freight (?:rate|charges?)|line ?haul|rate|transport(?:ation)?(?: charges?)?)$/i.test(s.trim());
/** Free time as the audit's reader takes it: hours for a charge by the hour, days for the rest. */
function freeOf(cells: RateCells, n: string, hours: boolean) {
  const v = Number(n);
  cells.free = cells.per === 'hour' ? String(hours ? v : v * 24) : String(hours ? Math.round((v / 24) * 100) / 100 : v);
}

// ---------------------------------------------------------------------------------------------------------------
// sentences

const TIMED = /^(?:Demurrage|Detention|Halting charges|Storage)$/;
const STEPS = 'Its charge changes with the days, the equipment or the calendar, which the audit cannot price. What is billed for it is listed as not checked.';
const IN = /\b(?:inclusive of|includ(?:es|ed|ing|e)|incl\.?|covers?|all[- ]in(?:clusive)?)\b/i;
const OUT = /\b(?:not includ\w*|do(?:es)? not include|exclud\w*|exclusive of|extra|additional(?:ly)?|in addition|at actuals?|as per actuals?|at cost|payable separately|billed separately|charged separately|separately|over and above)\b/i;
const MAYBE = /\b(?:may (?:apply|levy|charge|impose|be (?:charged|levied|applied|imposed))|subject to (?!an? min|min)|at (?:the )?(?:\w+'?s?|its|our) (?:sole )?discretion|as applicable|if applicable|to be (?:advised|agreed|confirmed)|tba|tbc|on request|prevailing|from time to time)\b/i;
const CHANGES = /\bsubject to (?:change|revision|review|(?:general )?(?:rate )?increase|gri)|\bfrom time to time\b|\bdiscretion\b|\bwithout notice\b/i;
const NOT_A_RATE = /\b(?:liabilit\w*|insur\w*|penalt\w*|interest|deposit|guarantee|payment|credit (?:period|limit)|invoices? (?:shall|will|must|are|is)|claims?|turnover|volume commitment|minimum volume|damages|compensat\w*|capped|loss of)\b/i;
const NONE = /^(?:no|nil)\b[^.]{0,60}\b(?:charges?|surcharges?|fees?)\b|\b(?:shall|will|are|is) not (?:be )?(?:payable|charged|levied|applicable|billed)\b/i;
const NO_OTHERS = /\bno (?:other|additional|further|extra) (?:charges?|surcharges?|costs?|fees?)\b|\ball[- ]inclusive\b|\bnothing (?:else|further) (?:is|shall be) (?:payable|charged)/i;

function readSentence(raw: string, page: number, words: string, ctx: Ctx, out: Draft, at = 0) {
  const s = plain(unnumbered(raw));
  if (s.length < 4) return;
  const money = [...s.matchAll(MONEY)];
  const pct = [...s.matchAll(PERCENT)];
  const names = namesIn(s);
  const where = whole(ctx);
  const clause = (why: string, charge?: string, answer?: ClauseAnswer, mention = false) => out.clauses.push({ page, text: words, ...(charge ? { charge } : {}), cells: where, why, ...(answer ? { answer } : {}), ...(mention ? { mention } : {}) });

  // tax: only who pays it matters here; the audit checks GST by its own rule
  if (/\bgst\b|\btax(?:es)?\b/i.test(s) && !names.length && !money.length) {
    if (/reverse charge|\brcm\b/i.test(s)) {
      const not = /\bnot\b[^.]{0,30}(?:reverse|rcm)|\bforward charge\b/i.test(s);
      out.reverseCharge = not ? 'no' : 'yes';
      out.hints.add(not ? 'It says GST is not under reverse charge.' : 'It says GST is under reverse charge, so a GST line on an invoice would be a finding.');
    }
    return;
  }
  // a sentence that both includes and excludes is two sentences
  const both = /^(.+?)(?:\s*[,;]?\s+but\s+|\s*;\s*|\s*,?\s+and\s+(?=(?:are |is )?(?:exclu|not incl)))(.+)$/i.exec(s);
  if (both && names.length > 1 && IN.test(s) && OUT.test(s) && namesIn(both[1]).length && namesIn(both[2]).length) {
    readSentence(both[1], page, words, ctx, out, at);
    readSentence(both[2], page, words, ctx, out, at);
    return;
  }
  const said = NO_OTHERS.test(s);
  if (said) {
    out.others = 'none';
    out.hints.add(`It says "${s.length > 90 ? `${s.slice(0, 87)}...` : s}", so a charge that is not listed counts as not allowed.`);
  }
  if (!money.length && !pct.length) {
    if (/\bfree\b/i.test(s) && /\d+\)?\s*(?:\w+ )?(?:days?|hours?|hrs?)\b/i.test(s)) out.free.push(words);
    if (!names.length) {
      if (!said && CHANGES.test(s) && /\b(?:rates?|charges?|surcharges?|tariffs?|freight)\b/i.test(s)) clause('It lets rates or charges change without saying by how much.');
      return;
    }
    const w = windowIn(s);
    for (const n of names) {
      if (n.name === 'Fuel surcharge' && /diesel|\bindex|linked/i.test(s)) out.rows.push({ page, text: words, cells: { ...where, charge: n.name, per: 'clause' }, unsure: 'It follows the diesel price, so what is billed is allowed and not checked.' });
      else if (NONE.test(s)) clause('It says this is not payable.', n.name, 'included');
      else if (OUT.test(s)) clause('It says this is charged on top, and gives no amount.', n.name, 'open');
      else if (IN.test(s)) clause('It says this is included in the rate.', n.name, 'included');
      else if (MAYBE.test(s)) clause('It says this may be charged, and gives no amount.', n.name);
      else clause(w ? 'It names a charge and dates, and gives no amount.' : 'It names this charge and gives no amount.', n.name, undefined, true);
    }
    return;
  }
  // amounts that are not freight or a charge on it
  if (NOT_A_RATE.test(s) && !/\b(?:freight|rate) (?:is|of|shall be|:)/i.test(s) && !names.some((n) => n.at < (money[0]?.index ?? 0))) return clause('It has a figure and reads as a term, not a rate.', undefined, 'none');
  if (IN.test(s) && !OUT.test(s) && names.length && !/\brate|freight\b.{0,40}\d/i.test(s)) {
    for (const n of names) clause('It gives an amount and also says it is included.', n.name);
    return;
  }
  if (MAYBE.test(s)) {
    for (const n of names.length ? names : [undefined]) clause('The amount is left open, so it cannot be held to a number.', n?.name);
    return;
  }
  if (!names.length && !money.length) return clause('It has a percentage, and does not say of what.');
  // fuel by the diesel price, or a share of the freight
  const fuel = names.find((n) => n.name === 'Fuel surcharge');
  if (fuel && /diesel|\blit(?:re|er)|\bindex/i.test(s)) {
    out.rows.push({ page, text: words, cells: { ...where, charge: fuel.name, per: 'clause' }, unsure: 'It follows the diesel price, so what is billed is allowed and not checked.' });
    return;
  }
  // "12% of freight, minimum Rs. 500": the amount is the least of the share
  if (fuel && pct.length === 1 && money.length === 1 && minIn(s.slice(0, money[0].index)) && !/%/.test(s.slice(money[0].index))) {
    out.minRead.push(s);
    out.rows.push({ page, text: words, cells: { ...where, charge: fuel.name, rate: `${pct[0][1]}%`, min: `${oneCcy(money[0][0]) ?? ''} ${money[0][2] ?? money[0][3]}`.trim(), ...(/\bfreight\b/i.test(s) ? { per: 'percent' } : {}) } });
    return;
  }
  if (pct.length && !money.length) {
    if (fuel && names.length === 1 && pct.length === 1) out.rows.push({ page, text: words, cells: { ...where, charge: fuel.name, rate: `${pct[0][1]}%`, ...(/\b(?:of|on)\b[^.]{0,20}\bfreight\b/i.test(s) ? { per: 'percent' } : {}) }, ...(/\bfreight\b/i.test(s) ? {} : { unsure: 'It does not say what this is a percentage of. The audit takes it on base freight: write percent if that is right.' }) });
    else for (const n of names) clause('It is a percentage. The audit prices a percentage only for one fuel surcharge.', n.name);
    return;
  }
  const lane = laneWithin(s);
  const cells: RateCells = { ...where, ...(lane ? { origin: lane[0], destination: lane[1] } : {}) };
  const own = windowIn(s);
  if (own?.from) cells.validFrom = own.from;
  if (own?.to) cells.validTo = own.to;
  // free time and a daily or hourly charge after it
  const timed = names.find((n) => TIMED.test(n.name));
  if (timed && names.length === 1) return time(timed.name, s, money, cells, page, words, out, ctx);
  // what is left is an amount or several, each for freight or for a charge
  let read = 0;
  let last: { name?: string; per?: string; equip?: string; row: Draft['rows'][number] } | undefined;
  const isBase = (t: string) => /\b(?:freight|rate|tariff|haulage|transport\w*)\b/i.test(t);
  // "20GP $260, 40HC $390" puts the equipment right before its amount, "$260 per 20GP and $390 per 40HC" after it
  const beside = (t: string) => {
    const e = equipIn(t);
    return e && /^[\s:=@–-]*(?:(?:at|is|rate|container|truck|vehicle)\b[\s:]*)?$/i.test(t.slice(t.lastIndexOf(e) + e.length)) ? e : undefined;
  };
  money.forEach((m, i) => {
    const end = m.index + m[0].length;
    const before = s.slice(i ? money[i - 1].index + money[i - 1][0].length : 0, m.index);
    const after = s.slice(end, money[i + 1]?.index ?? s.length);
    const row: RateCells = { ...(lane ? {} : cellsOf(ctx)), ...cells, rate: m[2] ?? m[3], currency: oneCcy(m[1] ?? m[4]) };
    if (minIn(before) || (!money[i + 1] && /^\s*\(?min(?:imum)?\b/i.test(after))) {
      const value = `${row.currency ? `${row.currency} ` : ''}${row.rate}`;
      const named = names.filter((n) => n.at < end + after.length);
      if (last) last.row.cells.min = value;
      else if (named.length === 1) out.mins.push({ value, charge: named[0].name, cells: where });
      else if (!named.length && isBase(`${before} ${after}`)) out.mins.push({ value, cells: where });
      else return void read++; // a minimum for nobody knows what: left for the sweep to mark as not known
      out.minRead.push(s);
      read++;
      return;
    }
    const ahead = names.filter((n) => n.at < m.index && n.at >= m.index - before.length);
    // a charge the list of names does not have, standing right before its amount
    const other = i > 0 && !ahead.length && !isBase(before) && !equipIn(before) ? /(?:^|[,;&+]|\band\b|\bplus\b)\s*((?!(?:and|plus|then|thereafter|or|to)\b)[a-z][\w/ -]{1,30}?)\s*(?:charges?)?\s*(?:\bof|\bat|\bis|@|:|=|-)?\s*$/i.exec(before)?.[1] : undefined;
    const mine = ahead[0] ?? (other ? { name: other.trim() } : undefined) ?? (i === 0 || !last ? names.find((n) => n.at >= end && n.at < end + after.length && !isBase(before)) : undefined);
    const name = mine?.name ?? (isBase(before) ? undefined : last?.name);
    if (!mine && !isBase(before) && !last && !(equipIn(before) || equipIn(after))) return;
    if (name) {
      row.charge = name;
      if (!cells.origin) delete row.origin;
    }
    const nextOwns = money[i + 1] ? beside(after) : undefined;
    const equip = beside(before) ?? (nextOwns ? undefined : equipIn(after)) ?? (i === 0 ? equipIn(before) : undefined);
    // a second amount beside one with equipment, and none of its own: whose it is was not read
    if (!name && !equip && last && !last.name && last.equip) return;
    if (equip) row.equipment = equip;
    const unsure: string[] = [];
    const teu = TEU.test(after);
    const unit = perIn(after);
    if (unit) row.per = unit;
    else if (teu) unsure.push('The page prices this per TEU, and a 40 ft box counts as two. Enter the price per container and the unit.');
    else if (last?.per && last.name === name) {
      row.per = last.per;
      unsure.push('Its unit was taken from the amount before it in the same sentence.');
    } else if (!name && isBox(equip)) {
      row.per = 'container';
      out.hints.add('A price for a container size was taken as a price per container.');
    } else if (!name && ctx.per) row.per = ctx.per;
    // "Loading and unloading Rs. 500" names two charges and one amount
    for (const n of ahead.slice(1)) clause(`It names ${ahead[0].name.toLowerCase()} and this beside one amount (${m[0]}).`, n.name);
    read++;
    // "INR 162 per kg above 100 kg" is one step of a rate by weight
    const slab = !name && /\b(?:above|over|up ?to|below|under|exceeding|from)\s+\d[\d,]*\s*(?:-|to)?\s*\d*\s*kgs?\b|[+<>]\s?\d{2,5}\s?kgs?\b/i.exec(`${before} ${after}`)?.[0];
    if (slab) unsure.push(STEP);
    const made: Draft['rows'][number] = { page, text: words, cells: row, ...(slab ? { step: slab } : {}), ...(unsure.length ? { unsure: unsure.join(' ') } : {}) };
    last = { name, per: row.per, equip, row: made };
    out.rows.push(made);
  });
  if (read < money.length) clause(read ? `Only ${read} of its ${money.length} amounts were read.` : 'It has an amount, and does not say in words the rules know what it is for.', names.length === 1 && !read ? names[0].name : undefined);
}

/** Demurrage, detention and storage: the contract reader's own rules first, then a charge by the hour or the day. */
function time(name: string, s: string, money: RegExpMatchArray[], cells: RateCells, page: number, words: string, out: Draft, ctx: Ctx) {
  if (money.length > 1 || /\bslabs?\b|\bdays? \d+ ?(?:-|–|to|\+)|\bworking\b|\bbusiness\b|\bweekends?\b|\bholidays?\b/i.test(s)) return void out.clauses.push({ page, text: words, charge: name, cells: whole(ctx), why: STEPS, answer: 'open', locked: true });
  const [t] = readByRules(s).terms;
  const row: RateCells = { ...cells, charge: name, rate: money[0][2] ?? money[0][3], currency: oneCcy(money[0][1] ?? money[0][4]) };
  if (t && (t.kind === 'demurrage' || t.kind === 'detention' || t.kind === 'storage') && t.perDay != null) {
    row.per = t.kind === 'storage' ? 'kg' : 'day';
    freeOf(row, String(t.freeHours ?? t.freeDays), t.freeHours != null || new RegExp(String.raw`\b${t.freeDays}\s*(?:free )?(?:hours?|hrs?)`, 'i').test(s));
  } else {
    const per = perIn(s.slice(money[0].index! + money[0][0].length));
    if (per) row.per = per;
    const free = /(\d+)\s*(?:\(\w+\)\s*)?(?:free |calendar )*(days?|hours?|hrs?)\b/i.exec(s.replace(MONEY, ''));
    if (free) freeOf(row, free[1], /^h/i.test(free[2]));
  }
  out.rows.push({ page, text: words, cells: row });
}

// ---------------------------------------------------------------------------------------------------------------
// the document

/** Sentences of a paragraph; a full stop after "No", "Ltd" or "approx" does not end one. */
function sentences(s: string): string[] {
  const kept = s.replace(/\b(No|Nos|Pvt|Ltd|Co|approx|incl|excl|e\.g|i\.e|Dt|St|Rs|Min|Max|w\.e\.f)\.(?=\s)/gi, '$1\u0001');
  return kept.split(/(?<=[.;])\s+(?=["(]?[A-Z0-9])/).map((x) => x.replace(/\u0001/g, '.').trim()).filter(Boolean);
}
/** "32 ft MXL   Rs. 62,000   32 ft MXL   Rs. 54,000": cards printed side by side, each its own words and amount. */
function sideBySide(ln: Line): { x: number; text: string }[] | undefined {
  if (ln.cells.length < 4 || ln.cells.length % 2) return undefined;
  const out: { x: number; text: string }[] = [];
  for (let i = 0; i < ln.cells.length; i += 2) {
    const [a, b] = [ln.cells[i], ln.cells[i + 1]];
    if (amountLike(a.s) || !/[a-z]{2}/i.test(a.s) || !amountLike(b.s)) return undefined;
    out.push({ x: a.x0, text: `${a.s} ${b.s}` });
  }
  return out;
}
/** "Mumbai - Delhi   Pune - Chennai": a lane at the head of each card, at least one of them between places the OS knows. */
function lanesAcross(ln: Line): { x: number; lane: [string, string] }[] | undefined {
  const out = ln.cells.map((c) => ({ x: c.x0, lane: /\s(?:[-–]|to)\s/i.test(c.s) && !/\d/.test(c.s) ? laneOf(c.s, true) : undefined }));
  return out.every((o) => o.lane && o.lane.every((x) => /^[A-Z]/.test(x))) && out.some((o) => o.lane!.every((x) => looksLikePlace(x))) ? (out as { x: number; lane: [string, string] }[]) : undefined;
}
interface Para {
  page: number;
  text: string;
  words: string;
}

function readDocument(lines: Line[]): Draft {
  const out: Draft = { rows: [], off: new Set(), clauses: [], windows: [], notes: new Set(), hints: new Set(), mins: [], minRead: [], sections: [], free: [] };
  let ctx: Ctx = {};
  let table: TableReader | undefined;
  let para: (Para & { last: Line }) | undefined;
  let across: { x: number; lane: [string, string] }[] = [];
  // a page of short lines has no full ones
  const wide = Math.max(500, ...lines.map((l) => l.cells[l.cells.length - 1].x1));
  const endPara = () => {
    if (!para) return;
    const p = para;
    para = undefined;
    const all = sentences(unnumbered(p.text));
    for (const [n, s] of all.entries()) {
      const t = plain(unnumbered(s));
      // "5. Congestion surcharge." before the clause itself is its title
      if (!n && all.length > 1 && t.split(' ').length <= 4 && !/\d/.test(t)) continue;
      const start = startIn(t);
      if (start && !ctx.lane) ctx.lane = [start, ''];
      const hasFigure = [...t.matchAll(MONEY)].length > 0 || /\d\s*%/.test(t);
      const w = windowIn(t);
      if (w && !hasFigure && !namesIn(t).length) {
        out.windows.push({ w, at: out.rows.length });
        ctx.window = w;
      }
      const ccy = CCY_SAID.exec(t);
      if (ccy && !hasFigure) {
        const c = oneCcy(ccy[1]) ?? (/rupee/i.test(ccy[1]) ? 'INR' : undefined);
        if (/\ball\b|\bcurrency\b|\bagreement\b/i.test(t)) out.currency ??= c;
        else ctx.currency = c;
      }
      const per = PER_SAID.exec(t);
      if (per && !hasFigure && !namesIn(t).length && unitOf(per[1])) {
        if (/\ball\b/i.test(t)) out.per ??= unitOf(per[1]);
        else ctx.per = unitOf(per[1]);
      }
      readSentence(s, p.page, s, ctx, out);
    }
  };
  const close = () => {
    table?.flush();
    table = undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    const next = lines[i + 1];
    const near = next && next.page === ln.page && next.y - ln.y < Math.max(ln.h, next.h) * 2.4;
    const at = headAt(lines, i);
    if (at) {
      endPara();
      const { head } = at;
      // the same heading at the top of the next page: one table, so a lane left empty there is still the one above
      if (table && table.items.length && table.names() === head.cols.map((c) => c.name).join('|') && ln.page !== table.items[table.items.length - 1].ln.page) table.head = head;
      else {
        close();
        table = new TableReader(head, out);
      }
      i += at.n - 1;
      continue;
    }
    const cards = !table && lanesAcross(ln);
    if (cards) {
      endPara();
      across = cards;
      if (cards.length === 1) ctx = { ...ctx, lane: cards[0].lane };
      continue;
    }
    const pairs = !table && across.length > 1 && sideBySide(ln);
    if (pairs) {
      endPara();
      for (const p of pairs) {
        const over = [...across].reverse().find((c) => c.x <= p.x + ln.h);
        readSentence(p.text, ln.page, over ? `${over.lane.join(' to ')}: ${p.text}` : p.text, { ...ctx, lane: over?.lane }, out);
      }
      continue;
    }
    across = [];
    // a line across the table that names the lane, the service or the dates of the rows under it
    const headline = ln.cells.length <= 2 && ln.text.length <= 90 && !/\d\s*%/.test(ln.text) && !plain(ln.text).match(MONEY);
    const lane = headline ? laneOf(ln.cells[0].s) : undefined;
    const mode = headline ? MODE_HEAD.exec(ln.text)?.[1] : undefined;
    const bySelf = headline && ln.cells.length === 1 && !/[.;]$/.test(ln.text) && ln.text.split(' ').length <= 9;
    const section = bySelf && RESETS.test(ln.text) && !namesIn(ln.text).length;
    // a heading stands clear of the table above it; words close under a row are the rest of that row
    const clear = section && lines[i - 1]?.page === ln.page && ln.y - lines[i - 1].y > ln.h * 1.9;
    if (table && !lane && !clear && !(mode && ln.cells.length === 1) && table.take(ln, ctx)) continue;
    if (lane || (mode && bySelf) || section || (bySelf && /^(?:other|additional|local) (?:charges|surcharges)/i.test(unnumbered(ln.text)))) {
      endPara();
      const wasIn = table && (lane || mode) ? table : undefined;
      if (!wasIn) close();
      const w = windowIn(ln.text);
      if (w) out.windows.push({ w, at: out.rows.length });
      const kind = mode ? modeOf(mode) : undefined;
      ctx = { // a lane or a service under a period is in that period; a section of its own is not
        ...(w ? { window: w } : (lane || kind) && ctx.window ? { window: ctx.window } : {}), ...(lane ? { lane } : {}), ...(kind ? { mode: kind } : lane && ctx.mode ? { mode: ctx.mode } : {}), ...(oneCcy(ln.text) ? { currency: oneCcy(ln.text) } : {}), ...(perIn(ln.text) ? { per: perIn(ln.text) } : {}) };
      if (lane) out.sections.push(lane);
      const start = lane ? undefined : startIn(ln.text);
      if (start) ctx.lane = [start, ''];
      continue;
    }
    close();
    if (bySelf && !windowIn(ln.text) && /\b(?:rates?|freight|tariff|charges|prices?)\b/i.test(ln.text) && !namesIn(ln.text).length) {
      const c = oneCcy(ln.text);
      const u = perIn(ln.text);
      if (c || u) ctx = { ...ctx, ...(c ? { currency: c } : {}), ...(u ? { per: u } : {}) };
    }
    // labelled places above a table: "Port of loading: Shanghai   Port of discharge: Nhava Sheva"
    // a line with a price takes nothing from the line under it: that may be the next lane
    const priced = !!plain(ln.text).match(MONEY);
    const hits = labelled(near && !priced && !headAt(lines, i + 1) ? [ln, next] : [ln]);
    const o = hits.find((h) => h.key === 'origin')?.value;
    const d = hits.find((h) => h.key === 'destination')?.value;
    const l = hits.find((h) => h.key === 'lane')?.value;
    const before = ctx.lane;
    // a new origin starts a new lane, so its rates are never left under the one before; a new destination keeps the origin
    let place: Ctx['lane'];
    if (l && laneOf(l, true)) place = laneOf(l, true);
    if (!priced && o) place = [tidy(o), d ? tidy(d) : tidy(o) === before?.[0] ? before[1] : ''];
    else if (!priced && d && before) place = [before[0], tidy(d)];
    if (place && (place[0] !== before?.[0] || place[1] !== before?.[1])) {
      // the words above belong to the lane they stood under
      endPara();
      ctx = { ...ctx, lane: place };
      if (place[0] && place[1]) out.sections.push(place);
    }
    // the rest is text: lines run on into one paragraph until one stops short, or a new number or bullet starts
    const text = ln.cells.map((c) => c.s).join(' ');
    const runsOn = para && ln.cells.length === 1 && para.last.cells.length === 1 && para.last.page === ln.page && ln.y - para.last.y < ln.h * 1.9 && !NUMBERED.test(text) && para.last.cells[0].x1 > wide * 0.8 && Math.abs(para.last.h - ln.h) < 1.5;
    if (runsOn && para) {
      para.text += ` ${text}`;
      para.words = para.text;
      para.last = ln;
    } else {
      endPara();
      para = { page: ln.page, text, words: text, last: ln };
    }
  }
  endPara();
  close();
  return out;
}

/**
 * A scan's words stand where their ink does: a table's rules are read as marks of their own or make a word's box too tall,
 * and a comma or a "p" hangs lower than its line. Put back on one line, so that a row is a row.
 */
function level(p: PlacedPage): PlacedPage {
  if (p.via !== 'ocr') return p;
  const words = p.items.filter((i) => /[a-z0-9$€₹%]/i.test(i.s)).map((i) => ({ ...i, s: i.s.replace(/^[|[\]{}_]+|[|[\]{}_]+$/g, '') }));
  const hs = words.map((w) => w.h).sort((a, b) => a - b);
  const usual = hs[Math.floor(hs.length / 2)] ?? 0;
  const mid = (w: (typeof words)[number]) => w.y - w.h / 2;
  const rows: (typeof words)[] = [];
  for (const w of [...words].sort((a, b) => mid(a) - mid(b))) {
    const row = rows.find((r) => Math.abs(r.reduce((t, x) => t + mid(x), 0) / r.length - mid(w)) < usual * 0.55);
    if (row) row.push(w);
    else rows.push([w]);
  }
  return { ...p, items: rows.flatMap((r) => {
    const y = r.reduce((t, x) => t + mid(x), 0) / r.length + usual / 2;
    return r.map((w) => ({ ...w, y, h: Math.min(w.h, usual * 1.5) }));
  }) };
}

const TITLEISH = /\b(?:rates?|tariff|agreement|contract|quotation|annex\w*|schedule|proposal|offer|effective|valid|sample|page|dated?|ref)\b/i;
/** Who the carrier is: named as the carrier, a party the agreement calls the carrier, or the name at the top of the page. */
function carrierOf(lines: Line[], hints: Set<string>): string | undefined {
  const text = lines.map((l) => l.text).join(' ').replace(/\s+/g, ' ');
  const m = /\b(?:between|by and between)\s+(.{3,110}?)\s+and\s+(.{3,140}?)(?:\.\s|$)/i.exec(text);
  if (m) {
    const role = /\(?["'“‘]?(?:hereinafter |referred to as |called |the )*["'“‘]?(?:carrier|transporter|airline|service provider|vendor|shipping line|line)\b["'”’]?\)?/i;
    const clean = (x: string) => x.replace(/\s*\(.*$/, '').replace(/,.*$/, '').replace(/^m\/s\.?\s*/i, '').trim();
    const sides = [m[1], m[2]].filter((x) => role.test(x.replace(clean(x), '')));
    if (sides.length === 1) return clean(sides[0]);
  }
  const named = labelled(lines).filter((h) => h.key === 'carrier').map((h) => h.value);
  const one = [...new Map(named.map((v) => [carrierKey(v), v])).values()];
  if (one.length === 1) return one[0];
  if (one.length > 1) return undefined;
  const first = lines.filter((l) => l.page === lines[0].page).slice(0, 8).map((l) => ({ ...l, cells: l.cells.filter((c) => COMPANY.test(c.s) && !TITLEISH.test(c.s)) })).filter((l) => l.cells.length);
  const top = first.length ? letterhead(first, lines) : undefined;
  if (top) hints.add('The carrier’s name was taken from the top of the page. Check that it is the carrier and not the customer.');
  return top;
}

export const NOT_A_RATE_SHEET = 'No rates were found in this PDF. If it is a rate sheet, type its rates into an Excel or CSV file instead.';
export const IS_AN_INVOICE = 'This looks like an invoice, not a rate sheet. Choose it under Carrier invoices.';

/** Reads one PDF into its rate rows, and lists what it says about charges that did not become a row. */
export function readRatesPdf(name: string, pages: PlacedPage[], notes: string[] = []): PdfAgreement {
  const text = pages.map((p) => p.items.map((i) => i.s).join(' ')).join('\n').replace(/\s+/g, ' ').trim();
  const id = `rates-${hash(`${name}|${text}`)}`;
  const file: PdfAgreement = { id, name, print: hash(text), head: {}, rows: [], clauses: [], notes: [...notes], hints: [] };
  // a page that could not be read at all is noted there; rows can be missing just the same
  if (notes.length || pages.some((p) => p.via === 'ocr')) file.scanned = true;
  const scanned = pages.flatMap((p) => (p.via === 'ocr' ? p.items : []));
  if (pages.every((p) => p.via === 'ocr')) {
    const mean = scanned.reduce((a, x) => a + (x.conf ?? 0), 0) / (scanned.length || 1);
    if (!scanned.length || mean < SCAN_FLOOR) return { ...file, refused: POOR_SCAN.replace('charges', 'rates') };
  }
  if (scanned.length) file.notes.push('Some of this file is a scan, read by its picture. Rows of a scanned table are often missed and figures misread, so check each one against the page.');
  const lines = pages.map(level).flatMap(linesOf);
  if (!lines.length) return { ...file, refused: NOT_A_RATE_SHEET };
  if (lines.slice(0, 14).some((l) => /\btax invoice\b/i.test(l.text)) || (labelled(lines.slice(0, 20)).some((h) => h.key === 'invoice' && h.rank === 3) && !/\b(?:rate (?:sheet|card|agreement)|tariff|agreement|contract)\b/i.test(lines.slice(0, 8).map((l) => l.text).join(' ')))) return { ...file, refused: IS_AN_INVOICE };
  const head0: RateCells = {};
  const d = readDocument(lines);
  if (!d.rows.length) return { ...file, refused: NOT_A_RATE_SHEET };

  // minimums: the ones read go to their rows; words about one that was not read leave its amount unknown for every row
  let unknownMin = false;
  for (const m of d.mins) {
    const on = d.rows.filter((r) => (m.charge ? r.cells.charge && chargeFromText(r.cells.charge) === chargeFromText(m.charge) && (chargeFromText(m.charge) !== 'OTHER' || r.cells.charge === m.charge) : !r.cells.charge) && (!m.cells.origin || !r.cells.origin || r.cells.origin === m.cells.origin) && (!m.cells.destination || !r.cells.destination || r.cells.destination === m.cells.destination));
    for (const r of on) r.cells.min ??= m.value;
    if (!on.length) unknownMin = true;
  }
  const flat = (x: string) => plain(x).toLowerCase().replace(/[^a-z0-9]/g, '');
  const known = d.minRead.map(flat);
  const loose = lines.flatMap((l) => l.cells).filter((c) => {
    const m = minIn(c.s);
    // the word and a little after it, to know it again in the sentence it was read from
    return m && !known.some((k) => k.includes(flat(c.s.replace(MIN_ELSE, ' ').slice(m.index, m.index + 16))) || (k.length < 8 && MINIMUM.test(bare(c.s))));
  });
  if (loose.length || unknownMin) {
    head0.min = 'unknown';
    d.notes.add(`${loose.length ? `It says "${loose[0].s.length > 90 ? `${loose[0].s.slice(0, 87)}...` : loose[0].s}", and` : 'A minimum charge is stated, and'} what that comes to was not read. Enter the minimum charge if you know it. While it says unknown, a line billed above the worked-out amount is listed as not checked and nothing is claimed.`);
  }

  // the audit takes one amount for a charge: one priced by equipment stays on the page as it is, and is not checked
  const code = (c: RateCells) => (c.charge ? chargeFromText(c.charge) : 'BASE');
  const key = (c: RateCells) => [c.carrier, c.origin, c.destination, c.validFrom, c.validTo, c.charge].map((x) => (x ?? '').toLowerCase()).join('|');
  const bySize = new Map<string, Draft['rows']>();
  for (const r of d.rows) if (r.cells.charge && r.cells.equipment) bySize.set(key(r.cells), [...(bySize.get(key(r.cells)) ?? []), r]);
  for (const rows of bySize.values()) if (new Set(rows.map((r) => `${r.cells.rate}${r.cells.currency}`)).size > 1) for (const r of rows) r.unsure = `${r.unsure ? `${r.unsure} ` : ''}This charge is priced by equipment. The audit takes one amount for a charge, so what is billed for it is allowed and not checked.`;

  // charges only under the last of several lanes may be for that lane or for all of them: the page does not say
  const under = d.sections;
  if (new Set(under.map((l) => JSON.stringify(l))).size > 1) {
    // the two ends are compared one by one: a place as printed can hold any mark, "Mundra | Adani" too
    const last = under[under.length - 1];
    const inLast = (c: RateCells) => c.origin === last[0] && c.destination === last[1];
    const byLane = d.rows.filter((r) => r.cells.charge && !r.cells.equipment && r.cells.origin && r.cells.destination);
    if (byLane.length && byLane.every((r) => inLast(r.cells))) for (const r of byLane) {
      delete r.cells.origin;
      delete r.cells.destination;
      r.needLane = true;
      r.unsure = `${r.unsure ? `${r.unsure} ` : ''}It is printed after the last lane, ${last.join(' to ')}, and the page does not say whether it is for that lane or for every lane.`;
    }
    for (const c of d.clauses) if (inLast(c.cells) && !byLane.length) {
      delete c.cells.origin;
      delete c.cells.destination;
    }
  }
  // a charge only named in passing is no question when a row prices it; one said to be included and also priced is
  const priced = new Set(d.rows.filter((r) => r.cells.charge).map((r) => `${code(r.cells)}|${code(r.cells) === 'OTHER' ? r.cells.charge!.toLowerCase() : ''}`));
  const isPriced = (c: string) => priced.has(`${chargeFromText(c)}|${chargeFromText(c) === 'OTHER' ? c.toLowerCase() : ''}`);
  const seen = new Set<string>();
  const clauses = d.clauses.filter((c) => {
    if (c.charge && !c.locked && isPriced(c.charge)) {
      if (c.mention || (c.answer === 'open' && /on top/.test(c.why))) return false;
      if (c.answer === 'included') {
        delete c.answer;
        c.why = 'It says this is included, and a row above gives it a price.';
      }
    }
    const k = `${c.charge ?? c.text}|${c.answer ?? ''}|${c.charge && c.mention ? '' : c.why}|${c.cells.origin ?? ''}|${c.cells.destination ?? ''}|${c.cells.validFrom ?? ''}`;
    return !seen.has(k) && !!seen.add(k);
  });

  for (const r of d.rows) if (d.free.length && !r.cells.free && /^(?:DEMURRAGE|DETENTION|STORAGE)$/.test(code(r.cells))) r.unsure = `${r.unsure ? `${r.unsure} ` : ''}Free time is given elsewhere: "${d.free[0]}"`;

  if (scanned.length) for (const r of d.rows) if (/^\d{1,3}\.\d{3}$/.test(r.cells.rate ?? '')) r.unsure = `${r.unsure ? `${r.unsure} ` : ''}A scan can turn a comma into a point: check whether this is ${r.cells.rate} or ${r.cells.rate!.replace('.', ',')}.`;

  // what every row says is said once
  const head: RateCells = { ...head0 };
  const carrier = d.rows.some((r) => r.cells.carrier) ? undefined : carrierOf(lines, d.hints);
  if (carrier) head.carrier = carrier;
  const once = (keys: RateKey[], cond = true) => {
    const vals = new Set(d.rows.map((r) => keys.map((k) => r.cells[k] ?? '').join('|')));
    const v = [...vals][0];
    if (!cond || vals.size !== 1 || !v.replace(/\|/g, '')) return;
    for (const k of keys) {
      if (d.rows[0].cells[k]) head[k] = d.rows[0].cells[k];
    }
    for (const x of [...d.rows, ...clauses]) if (keys.every((k) => (x.cells[k] ?? '') === (head[k] ?? ''))) for (const k of keys) delete x.cells[k];
  };
  const windows = new Map(d.windows.map(({ w }) => [`${w.from ?? ''}|${w.to ?? ''}`, w]));
  if (windows.size === 1) {
    // said once, wherever it stands: it is the agreement's
    const [w] = windows.values();
    for (const x of [...d.rows, ...clauses]) if ((!x.cells.validFrom || x.cells.validFrom === w.from) && (!x.cells.validTo || x.cells.validTo === w.to)) {
      delete x.cells.validFrom;
      delete x.cells.validTo;
    }
    if (w.from) head.validFrom = w.from;
    if (w.to) head.validTo = w.to;
  } else once(['validFrom', 'validTo']);
  once(['carrier']);
  once(['origin', 'destination'], !d.rows.some((r) => r.needLane));
  once(['mode']);
  if (d.currency) head.currency = d.currency;
  once(['currency'], !d.currency || d.rows.every((r) => r.cells.currency));
  if (d.per) head.per = d.per;
  if (d.reverseCharge) head.reverseCharge = d.reverseCharge;
  for (const v of new Set([head.validFrom, head.validTo, ...d.rows.flatMap((r) => [r.cells.validFrom, r.cells.validTo])])) if (eitherWay(v)) d.hints.add(`${v} is read with the day first.`);
  return {
    ...file,
    head,
    rows: d.rows.map((r, i) => ({ ...r, id: `${id}-${i + 1}`, use: !d.off.has(r) })),
    clauses: clauses.map(({ mention: _m, ...c }, i) => ({ ...c, id: `${id}-c${i + 1}` })),
    ...(d.others ? { others: d.others } : {}),
    ...(head0.min ? { minSaid: true } : {}),
    notes: [...file.notes, ...d.notes],
    hints: [...d.hints],
  };
}

/** Adds files to those already read. A second copy of the same document is left out. */
export function addRatePdfs(have: PdfAgreement[], more: PdfAgreement[]): PdfAgreement[] {
  const out = [...have];
  for (const f of more) {
    const twin = !f.refused ? out.find((x) => !x.refused && x.print === f.print) : undefined;
    out.push(twin ? { ...f, id: `${f.id}-copy${out.length}`, rows: [], clauses: [], refused: `This is the same document as ${twin.name}, so it is used once.` } : f);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// what a person checks, and the rows it becomes

const FIELDS = PROSPECT_FIELDS.rates.fields;
export const RATE_LABEL = Object.fromEntries(FIELDS.map((f) => [f.key, f.label])) as Record<RateKey, string>;
const HEADERS = FIELDS.map((f) => f.label);

/** A row's value for a field: its own, else what the agreement says once. */
export const rateCell = (a: PdfAgreement, r: { cells: RateCells }, k: RateKey): string => (r.cells[k] ?? a.head[k] ?? '').trim();

interface Wide extends RateCells {
  /** the row or clause it came from */
  from: string;
  file: string;
}
const isBaseRow = (c: RateCells) => !c.charge || chargeFromText(c.charge) === 'BASE';
const ist = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);
const lo = (s?: string) => (s && dateOf(s) != null ? dateOf(s)! : -Infinity);
const hi = (s?: string) => (s && dateOf(s) != null ? dateOf(s)! : Infinity);

interface Laid {
  rows: Wide[];
  /** by row or clause id */
  problems: Map<string, Set<string>>;
}
/**
 * The rows with the agreement's own values in them. A charge that names no lane is for every lane its agreement has a
 * rate for, and one that names no dates is for each period of that lane. A charge for part of a period cuts the period
 * in two, because the audit takes one set of charges for each.
 */
function layOut(all: PdfAgreement[]): Laid {
  const problems: Laid['problems'] = new Map();
  const say = (id: string, t: string) => problems.set(id, (problems.get(id) ?? new Set()).add(t));
  const wide = (a: PdfAgreement, x: { id: string; cells: RateCells }): Wide => {
    const w: Wide = { from: x.id, file: a.id };
    for (const f of FIELDS) {
      const v = rateCell(a, x, f.key as RateKey);
      if (v) w[f.key as RateKey] = v;
    }
    return w;
  };
  const docs = all.map((a) => {
    const rows = a.rows.filter((r) => r.use).map((r) => {
      const w = wide(a, r);
      // one step of a rate that changes by weight: the lane is priced, and by nothing the audit can use
      if (r.step) {
        if (!w.mode && w.per === 'kg') w.mode = 'air';
        w.per = 'clause';
        delete w.rate;
        delete w.min;
      }
      return { w, needLane: !!r.needLane };
    });
    const open = a.clauses.filter((c) => c.answer === 'open').map((c) => ({ w: { ...wide(a, { id: c.id, cells: c.cells }), charge: c.charge ?? ANY_CHARGE, per: 'clause' }, needLane: false }));
    if (a.others === 'open' && rows.length) open.push({ w: { ...wide(a, { id: `${a.id}-others`, cells: {} }), charge: ANY_CHARGE, per: 'clause' }, needLane: false });
    for (const o of open) for (const k of ['rate', 'equipment', 'currency', 'free', 'min'] as const) delete o.w[k];
    return { a, rows: [...rows, ...open] };
  });
  const bases = docs.flatMap((d) => d.rows.filter((r) => isBaseRow(r.w) && r.w.origin && r.w.destination));
  const lane = (w: Wide) => `${carrierKey(w.carrier ?? '')}|${placeKey(w.origin ?? '')}|${placeKey(w.destination ?? '')}`;
  const out: Wide[] = [];
  for (const { a, rows } of docs) {
    const mine = bases.filter((b) => b.w.file === a.id);
    const pool = mine.length ? mine : bases.filter((b) => carrierKey(b.w.carrier ?? '') === carrierKey(a.head.carrier ?? ''));
    for (const r of rows) {
      const w = r.w;
      if (isBaseRow(w)) {
        out.push(w);
        continue;
      }
      if (r.needLane && !(w.origin && w.destination)) {
        out.push(w);
        continue;
      }
      const places = pool.filter((b) => (!w.carrier || !b.w.carrier || carrierKey(w.carrier) === carrierKey(b.w.carrier)) && (!w.origin || placeKey(w.origin) === placeKey(b.w.origin!)) && (!w.destination || placeKey(w.destination) === placeKey(b.w.destination!)) && (!w.mode || !b.w.mode || modeOf(w.mode) === modeOf(b.w.mode)));
      // one of each lane and period
      const at = [...new Map(places.map((b) => [`${lane(b.w)}|${b.w.validFrom ?? ''}|${b.w.validTo ?? ''}`, b.w])).values()];
      if (!at.length) {
        if (!w.origin || !w.destination) say(w.from, 'No freight rate here has a lane this charge could belong to. Enter its origin and destination.');
        out.push(w);
        continue;
      }
      let kept = 0;
      for (const b of at) {
        const from = lo(w.validFrom) > lo(b.validFrom) ? w.validFrom : b.validFrom;
        const to = hi(w.validTo) < hi(b.validTo) ? w.validTo : b.validTo;
        if (lo(from) > hi(to)) continue;
        kept++;
        const { validFrom: _a, validTo: _b, ...rest } = w;
        out.push({ ...rest, carrier: w.carrier ?? b.carrier, origin: b.origin, destination: b.destination, ...(w.mode ?? b.mode ? { mode: w.mode ?? b.mode } : {}), ...(from ? { validFrom: from } : {}), ...(to ? { validTo: to } : {}) });
      }
      if (!kept) say(w.from, 'Its dates are outside those of the freight rates on its lane.');
    }
  }
  // cut each freight period where a charge starts or stops inside it, and every charge with it
  const cuts = new Map<string, Set<number>>();
  for (const w of out) if (!isBaseRow(w) && w.origin && w.destination) {
    const c = cuts.get(lane(w)) ?? new Set<number>();
    if (lo(w.validFrom) > -Infinity) c.add(lo(w.validFrom));
    if (hi(w.validTo) < Infinity) c.add(hi(w.validTo) + D);
    cuts.set(lane(w), c);
  }
  const rows = out.flatMap((w) => {
    const from = lo(w.validFrom);
    const to = hi(w.validTo);
    const inside = [...(cuts.get(lane(w)) ?? [])].filter((c) => c > from && c <= to).sort((x, y) => x - y);
    // only where some charge starts or stops part of the way through a freight period
    const real = inside.filter((c) => !bases.some((b) => lane(b.w) === lane(w) && lo(b.w.validFrom) === c && lo(b.w.validFrom) > from));
    if (!real.length) return [w];
    const starts = [from, ...real];
    return starts.map((s, i) => ({ ...w, ...(i ? { validFrom: ist(s) } : {}), ...(i < starts.length - 1 ? { validTo: ist(starts[i + 1] - D) } : {}) }));
  });
  // two prices for one thing: the audit would take one of them and not say which
  const price = new Map<string, Wide>();
  for (const w of rows) {
    if (!w.rate || (w.charge && chargeFromText(w.charge) === 'OTHER')) continue;
    const c = `${w.charge && !isBaseRow(w) ? chargeFromText(w.charge) : 'BASE'} ${normEquipment(w.equipment)}`;
    const k = `${lane(w)}|${lo(w.validFrom)}|${hi(w.validTo)}|${c}`;
    const had = price.get(k);
    if (had && had.from !== w.from && (had.rate !== w.rate || had.currency !== w.currency || had.per !== w.per)) for (const x of [had, w]) say(x.from, 'Another row gives a different price for the same lane, charge, equipment and dates. Keep one.');
    else if (!had) price.set(k, w);
  }
  return { rows, problems };
}

export interface RateTable {
  /** the rate table, headings first, as the audit's reader takes it */
  rows: string[][];
  map: SheetMapping;
}
/** The rows a person has confirmed, and only those with a tick. */
export function rateRows(all: PdfAgreement[]): RateTable {
  const full = new Set(all.filter((a) => a.others === 'none').map((a) => a.id));
  const map = guessMapping(HEADERS, FIELDS);
  const rows = layOut(all).rows.map((w) => ({ w, cells: FIELDS.map((f) => w[f.key as RateKey] ?? '') }));
  if (!full.size) return { rows: [HEADERS, ...rows.map((r) => r.cells)], map };
  return { rows: [[...HEADERS, LISTS_ALL], ...rows.map((r) => [...r.cells, full.has(r.w.file) ? 'yes' : ''])], map: { ...map, [LISTS_ALL]: LISTS_ALL } };
}

export interface RateCheck {
  /** what stops the agreement being confirmed, once for the whole of it */
  head: string[];
  /** and by row id */
  rows: Record<string, string[]>;
  /** clauses with no answer yet */
  open: number;
  used: number;
  /** for a scan: the count a person gave and the rows ticked, and whether that settles it */
  count?: 'asked' | 'differs' | 'settled';
}
const readable = (msg: string, w: Wide) => {
  const none = /^no (.+)$/.exec(msg);
  if (none) return `Enter the ${none[1]}.`;
  const date = /^unreadable date "(.*)"$/.exec(msg);
  if (date) return `The date "${date[1]}" cannot be read. Write it as 21 Dec 2026.`;
  if (/is not a unit the audit knows/.test(msg)) return `"${w.per}" is not a unit the audit knows. Use container, kg, trip, shipment, day, hour, stop, tonne or pallet-day.`;
  if (/^rate "" /.test(msg)) return 'Enter the rate.';
  if (/^valid to is not after/.test(msg)) return 'The end date is not after the start date.';
  return `${msg.replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, '')}.`;
};
/** What was said when the counts did not agree, as they stood: a row added or taken off asks again. */
export const countsNow = (a: PdfAgreement, used = a.rows.filter((r) => r.use).length) => `${(a.counted ?? '').trim()}/${used}`;
function countOf(a: PdfAgreement, used: number): NonNullable<RateCheck['count']> {
  if (!/^\d{1,4}$/.test((a.counted ?? '').trim())) return 'asked';
  return Number(a.counted) === used || a.differs === countsNow(a, used) ? 'settled' : 'differs';
}
/** Runs the audit's own reader over the rows, and adds what the document left unsaid, so all of it is put right before anyone confirms. */
export function checkRates(all: PdfAgreement[]): Record<string, RateCheck> {
  const { rows, problems } = layOut(all);
  const read = readProspectRates([HEADERS, ...rows.map((w) => FIELDS.map((f) => w[f.key as RateKey] ?? ''))], guessMapping(HEADERS, FIELDS));
  const dateless = new Set(rows.filter((w) => !w.validFrom || !w.validTo).map((w) => w.from));
  const said = new Map<string, Set<string>>([...problems].map(([k, v]) => [k, new Set(v)]));
  const say = (id: string, t: string) => said.set(id, (said.get(id) ?? new Set()).add(t));
  for (const e of read.errors) if (rows[e.row - 2]) say(rows[e.row - 2].from, readable(e.msg, rows[e.row - 2]));
  for (const w of rows) {
    for (const [name, place] of [['origin', w.origin], ['destination', w.destination]] as const) {
      const choices = place ? locationChoices(place) : [];
      if (place && !resolveLocation(place) && choices.length) say(w.from, `Confirm the ${name} “${place}”; possible places: ${choices.map(id => `${LOC[id].name} (${LOC[id].code})`).join(', ')}.`);
    }
    if (w.per === 'clause') continue;
    const code = w.charge ? chargeFromText(w.charge) : 'BASE';
    if (!w.currency && !/%$/.test(w.rate ?? '')) say(w.from, 'Enter the currency.');
    if (!w.per) say(w.from, 'Enter what the rate is charged per.');
    if ((code === 'DEMURRAGE' || code === 'DETENTION' || code === 'STORAGE') && !w.free) say(w.from, 'Enter the free time, or 0 when there is none.');
  }
  return Object.fromEntries(
    all.map((a) => {
      const used = a.rows.filter((r) => r.use);
      const out: RateCheck = { head: [], rows: {}, open: a.clauses.filter((c) => !c.answer).length, used: used.length };
      if (!used.length) return [a.id, { ...out, open: 0 }];
      if (a.scanned) out.count = countOf(a, used.length);
      const n = new Map<string, number>();
      for (const r of used) for (const t of said.get(r.id) ?? []) n.set(t, (n.get(t) ?? 0) + 1);
      for (const r of used) for (const t of said.get(r.id) ?? []) {
        // the same thing missing from every row is missing from the agreement
        if (used.length > 1 && n.get(t) === used.length && /^Enter (?:the (?:carrier|origin|destination|currency)|what the rate is charged per)\.$/.test(t)) {
          if (!out.head.includes(t)) out.head.push(t);
        } else (out.rows[r.id] ??= []).push(t);
      }
      const undated = used.filter((r) => dateless.has(r.id));
      if (undated.length && !a.noDates) {
        const what = undated.every((r) => rateCell(a, r, 'validFrom')) ? 'end date' : undated.every((r) => rateCell(a, r, 'validTo')) ? 'start date' : 'start or end date';
        out.head.push(`${undated.length === used.length ? `No ${what} was found.` : `${undated.length} of the rows ${undated.length === 1 ? 'has' : 'have'} no ${what}.`} Enter what the agreement says, or tick that it gives none.`);
      }
      if (a.minSaid && !a.head.min?.trim()) out.head.push('It mentions a minimum charge. Enter its amount, 0 when there is none, or unknown.');
      if (!a.others) out.head.push('Say what the agreement means for a charge it does not list.');
      return [a.id, out];
    }),
  );
}
export const rateReady = (c?: RateCheck) => !!c && (!c.used || (!c.head.length && !Object.keys(c.rows).length && !c.open && (!c.count || c.count === 'settled')));
export const canConfirmRates = (all: PdfAgreement[], checks = checkRates(all)) => all.some((a) => checks[a.id].used) && all.every((a) => rateReady(checks[a.id]));
/** A blank row for a rate or charge the reader missed, for a person to fill in. */
export const blankRate = (a: PdfAgreement, from?: PdfClause): PdfRate => ({ id: `${a.id}-m${a.rows.length + 1}`, page: from?.page ?? a.rows[0]?.page ?? 1, text: from ? `Added by you from: ${from.text}` : 'Added by you', cells: { ...(from?.cells ?? {}), ...(from?.charge ? { charge: from.charge } : {}) }, use: true });
