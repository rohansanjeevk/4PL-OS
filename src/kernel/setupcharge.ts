// What the client pays the team, read from the client's own papers (#1476). Without it nothing can be billed: the rate
// sheets say what a carrier costs, and only the agreement says what goes on top of that.
//
// Two ways of charging are read, and both together: a percentage on the carrier's price, and a fixed amount for each
// shipment or order. A reading is settled only when an agreement says it plainly, once, with no condition; anything else
// is a question that shows the sentence. How each company writes it differs, so the words are looked for by what they are
// about (who earns, on top of what, for each what), never by one form of sentence.
import type { Ccy } from './orders';
import type { Line } from './setupleft';
import { wordNumber } from './setuptext';

export interface Charge {
  /** per cent on top of the carrier's price */
  pct?: number;
  /** a fixed amount for each shipment */
  fee?: number;
  ccy?: Ccy;
}
export interface ChargeRead extends Charge {
  said: string;
  at: number;
  /** why a careful person would ask before using it; '' when the sentence says it plainly */
  doubt: string;
}
export interface ChargesIn {
  list: ChargeRead[];
  /** the sentence that says the carrier's price is passed on as it is */
  passOn?: { said: string; at: number };
  /** the sentence that says the client pays the carriers itself */
  direct?: { said: string; at: number };
  /** the sentence that leaves the charge to be agreed */
  open?: { said: string; at: number };
}

const ONE = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand';
const NUMBER = new RegExp(`\\b(?:${ONE})(?:(?:(?<=hundred|thousand)\\s+and\\s+|[ -]+)(?:${ONE}))*\\b(\\s+and\\s+a\\s+(?:half|quarter))?`, 'gi');
const thousands = (w: string) => { const [a, b] = w.toLowerCase().split(/\bthousand\b/); return b === undefined ? wordNumber(w) : (a.trim() ? wordNumber(a.trim()) : 1) * 1000 + (b.trim() ? wordNumber(b.trim().replace(/^and\s+/, '')) : 0); };
/** Every number in figures, and a share of a hundred as per cent: "nine rupees for every hundred rupees" is 9%. */
export function inFigures(s: string): string {
  return s
    .replace(/\bhalf (?:of )?(?:a|one)\s+(?=per\s?cent|percent|%)/gi, '0.5 ')
    .replace(/\ba hundred\b/gi, 'one hundred')
    .replace(/\band (?:one[ -]|1\/)(half|quarter|2|4)\b/gi, (_m, w: string) => `and a ${/half|2/i.test(w) ? 'half' : 'quarter'}`)
    .replace(NUMBER, (m, part?: string) => String(thousands(part ? m.slice(0, -part.length) : m) + (!part ? 0 : /half/i.test(part) ? 0.5 : 0.25)))
    .replace(/(\d)\s+and\s+a\s+half\b/gi, '$1.5')
    .replace(/(\d)\s*½/g, '$1.5')
    .replace(/(\d),(?=\d{3}\b|\d{2},)/g, '$1')
    .replace(/(\d),(\d{2})\b(?!,)/g, '$1.$2') // "37,50 euros"
    .replace(/(\d)\s*(?:per\s?cent|percent|pct\.?|p\.c\.)(?![a-z])/gi, '$1%')
    .replace(/(\d+(?:\.\d+)?)\s*(?:[a-z]+\s+)?(?:for|on|in|out of|of)\s+(?:every|each|the|a)?\s*(?:INR|USD|EUR|Rs\.?|[₹$€])?\s*100\b(?:\s*(?:rupees|euros?|dollars?))?/gi, '$1%')
    .replace(/(\d+(?:\.\d+)?)\s+paise\s+(?:in|on|for|per)\s+(?:the|every|each|a)\s+rupee\b/gi, '$1%');
}
const MONEY = /(?:\b(INR|USD|EUR|Rs\.?|rupees|euros?|dollars)|([₹$€]))\s?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?(?:\/-\s*)?(?:(INR|USD|EUR|rupees|euros?|dollars|Rs)\b|([₹$€]))/gi;
const ccyOf = (s: string): Ccy => (/usd|\$|dollar/i.test(s) ? 'USD' : /eur|€/i.test(s) ? 'EUR' : 'INR');
/** Money that names a currency the OS keeps; "forty dirhams" is none. */
export const amounts = (s: string) => [...s.matchAll(MONEY)].map((m) => ({ v: Number(m[3] ?? m[4]), ccy: ccyOf(m[1] ?? m[2] ?? m[5] ?? m[6]), at: m.index!, end: m.index! + m[0].length })).filter((x) => x.v > 0);

/** Who moves the goods, or the price they ask for it. */
const FREIGHT = /\b(?:freight|carriers?|hauliers?|haulage|hauliers|transporters?|airlines?|shipping lines?|trucke?r?s?|lorr(?:y|ies)|transport|truckers?)\b/i;
/** The coordinator's own earning. */
const EARN = /\b(?:management|service|handling|co-?ordinati(?:on|ng)|co-?ordinator'?s?|agency|admin\w*|our|your|its|their|partner'?s?|4pl'?s?)\s+(?:own\s+)?(?:\w+\s+)?(?:fees?|charges?|commission|remuneration|earnings?|income|margin|mark-?\s?up|cut|share|work|part|reward|pay)\b|\bfees?\b|\bcommission\b|\bmark-?\s?up\b|\bremunerat\w*|\bfor (?:your|its|their|the)(?: own)? (?:trouble|work|services?|efforts?|pains)\b|\bearn(?:s|ings?)?\b/i;
const ON_TOP = /\b(?:on top|plus|adds?|added|adding|over and above|in addition|additional|extra|then|besides|as well as|together with|increased by|further|put|puts)\b/i;
/** A heading or a sentence before it that is about what the client pays the team. */
const ABOUT = /\b(?:remunerat\w*|(?:pay|pays|paid|owe|owes) (?:you|us|the)|(?:you|we|4pl|partner|coordinator|co-ordinator|provider) (?:is|are|gets?|will be|shall be) paid|is paid|fees?|charges?|charging|commercial\w*|billing|bills?|prices?|money|invoic\w*|payment)\b/i;
/** Money about something else: lateness, waiting, insurance, tax, tolls. */
const OTHER = /\b(?:late|lateness|delay\w*|deduct\w*|penalt\w*|hold back|held back|with(?:hold|held)\w*|damages?|credit(?:s|ed)? (?:the|us|you|\w+ with)|rebate|discount|refund\w*|interest|insur\w*|liab\w*|cover|turnover|waiting|detention|demurrage|halt\w*|re-?deliver\w*|second attempt|storage|pallets?|unloading|labou?r|overtime|cancel\w*|deposit|on time|punctual\w*|stock|samples?|wast\w*|accura\w*|upper limit|ceiling|last (?:year|season|month))\b/i;
const TAX = /\b(?:gst|vat|tax(?:es)?|igst|cgst|sgst)\b/i;
const UNIT = '(?:shipments?|orders?|consignments?|deliver(?:y|ies)|dispatch(?:es)?|despatch(?:es)?|bookings?|jobs?|movements?|files?|trips?|loads?)';
const PER = new RegExp(`\\b(?:per|each|every|for each|for every|on each|on every|by the|a|an|any)\\s+(?:single\\s+|one\\s+|separate\\s+|\\w+ed\\s+)?${UNIT}\\b`, 'i');
const PER_BOX = /\b(?:per|each|every|a|by the)\s+(?:\w+\s+)?(?:containers?|box(?:es)?|trucks?|lorr(?:y|ies)|trailers?|vehicles?|boxes|flights?|tonnes?|kgs?|kilos?|pallets?|cartons?|km|months?|weeks?|days?|years?|quarters?)\b/i;
const IF = /\b(?:if|when|whenever|where the|unless|until|till|once|provided|only (?:for|on|when|if)|except|other than|beyond|below|under|up to|at least|minimum|maximum|(?:not|never|no) (?:less|more|lower|higher) than|least|lowest|floor|(?:in|for|during) the first|capped?|first \d+|from the \w+ (?:month|year|shipment|order)|after the|review\w*|for (?:ocean|sea|air|road|domestic|export|import)\b|by (?:sea|air|road))\b/i;
const MAYBE = /\b(?:propos\w*|suggest\w*|pencil\w*|perhaps|maybe|might|could|would|think|thinking|hop(?:e|ing)|discuss\w*|draft|to be (?:agreed|confirmed|decided|settled|fixed)|not (?:yet )?(?:agreed|final|decided|confirmed)|under review|asked for|offer\w*|expect\w*)\b/i;
const PASS = /\b(?:pass(?:es|ed)?(?: \w+){0,6} (?:on|through|along|across)|passed[- ]?(?:on|through)|at (?:its |their )?cost|(?:the )?same (?:amount|figure|price|sum)|without (?:a |any )?(?:chang\w*|mark-?\s?up|adding|addition|margin)|untouched|unchanged|no more and no less|neither more nor less|as (?:it is |they are )?(?:billed|invoiced|charged|quoted|it stands|they stand)|hands? on|handed on|repays?|reimburse\w*|goes? through your books|exactly (?:what|as)|to the (?:last )?(?:rupee|cent|paisa)|(?:the )?(?:shipping line|airline|haulier|transporter|carrier)s?['’]?s? own (?:freight|price|bill)|at (?:the )?(?:shipping line|airline|haulier|transporter|carrier)s?['’]s? (?:rate|price|cost)|as it is)\b/i;
/** Said outright who pays whom: "the Company pays the Coordinator", "we bill you". */
const PAYS = /\bpays? (?:you|us|the (?:co-?ordinator|partner|4pl|provider|service provider|lead logistics \w+))\b|\b(?:we|you) (?:bill|charge|invoice) (?:you|us)\b|\bcost[- ]plus\b|\b(?:we|you|4pl|co-?ordinator|partner|provider|company|firm) (?:\w+ )?(?:adds?|puts?|gets?|receives?|keeps?|earns?)\b/i;
const OPEN = /\b(?:(?:is|are|be|remains?|still)\s+(?:yet\s+)?(?:to be\s+)?(?:agreed|settled|decided|fixed|discussed)\b(?=.{0,30}\b(?:separately|later|next|between|when|in)\b)|to be (?:agreed|settled|decided|fixed|discussed)|not (?:yet )?(?:been )?(?:agreed|settled|decided|fixed)|left open|agree(?:d)? separately|separate(?:ly)? (?:letter|agreement|schedule))\b/i;

/** What the lines of one file say the client pays the team. */
export function chargesIn(lines: Line[]): ChargesIn {
  const out: ChargesIn = { list: [] };
  let near = '';
  for (const l of lines) {
    const s = inFigures(l.said.replace(/\bRs\.\s*/gi, 'Rs '));
    const around = `${l.head}. ${l.near || near}`;
    near = s;
    if (OTHER.test(s) && !(EARN.test(s) && ON_TOP.test(s) && FREIGHT.test(s))) continue;
    const about = EARN.test(s) || PAYS.test(s) || ABOUT.test(around) || EARN.test(around);
    const freight = FREIGHT.test(s) || /\bcost[- ]plus\b/i.test(s) || (FREIGHT.test(around) && /\b(?:that|this|the same|it|its)\b/i.test(s));
    if (PASS.test(s) && freight) out.passOn ??= { said: l.said, at: l.at };
    if (freight && /\bdirect(?:ly)?\b/i.test(s) && /\b(?:pay\w*|settle\w*|bill\w*|invoice\w*)\b/i.test(s)) out.direct ??= { said: l.said, at: l.at };
    if (/\b(?:abolish\w*|scrapped|no longer|dropped|withdrawn|ceased|done away)\b/i.test(s)) continue;
    const plain = s.replace(/\bover and above\b/gi, 'plus').replace(/\bunder (?:this|the|our|that) (?:\w+ )?(?:agreement|contract|letter|arrangement|paper|order)\b/gi, '');
    const range = /\bbetween \d+(?:\.\d+)?\s*%? and \d|\d\s*%?\s*(?:to|or|-|–)\s*\d+(?:\.\d+)?\s*%/.test(plain);
    const why = range ? 'It gives a range, not one figure.' : MAYBE.test(plain) ? 'It reads as something not agreed yet.' : IF.test(plain) ? 'It holds only under a condition, or within a limit.' : '';
    // a percentage on top of the carrier's price
    const pcts = [...plain.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => ({ v: Number(m[1]), at: m.index!, end: m.index! + m[0].length })).filter((p) => p.v > 0 && p.v < 50 && !TAX.test(plain.slice(p.end, p.end + 18)) && !TAX.test(plain.slice(Math.max(0, p.at - 14), p.at)));
    const overFreight = freight || /\b(?:of|on) (?:that|this|it|the (?:amount|price|bill|figure|same|rate|cost))\b/i.test(plain);
    const before = EARN.test(l.near) && /^(?:it|this|that|these|the same)\b/i.test(plain); // "Your own earning sits below it. It is ..."
    if (pcts.length && (EARN.test(plain) || before || (ON_TOP.test(plain) && about)) && overFreight) {
      for (const p of pcts) out.list.push({ pct: p.v, said: l.said, at: l.at, doubt: why || (pcts.length > 1 ? 'The sentence gives more than one percentage.' : '') });
    } else if (pcts.length && (EARN.test(s) || (ON_TOP.test(s) && (about || freight))) && !/\b(?:fuel|diesel|toll|surcharge|on time|advance)\b/i.test(s)) for (const p of pcts) out.list.push({ pct: p.v, said: l.said, at: l.at, doubt: why || (freight ? 'It does not say that this is your charge.' : 'It does not say what the percentage is taken on.') });
    // a fixed amount for each shipment
    const money = amounts(plain);
    if (money.length && (EARN.test(plain) || before || (ON_TOP.test(plain) && (about || !!out.passOn)) || (about && FREIGHT.test(around) && PER.test(plain))) && (PER.test(plain) || PER_BOX.test(plain))) {
      const unit = PER.test(plain) ? '' : `It is counted ${PER_BOX.exec(plain)![0].toLowerCase()}, and the OS charges by the shipment.`;
      for (const m of money) out.list.push({ fee: m.v, ccy: m.ccy, said: l.said, at: l.at, doubt: why || unit || (money.length > 1 ? 'The sentence gives more than one amount.' : '') });
      if (freight && ON_TOP.test(plain)) out.passOn ??= { said: l.said, at: l.at };
    }
    if (!pcts.length && !money.length && OPEN.test(plain) && (EARN.test(plain) || /\bpays?\b/i.test(plain)) && about) out.open ??= { said: l.said, at: l.at };
  }
  return out;
}

/** What a person typed: "8%", "INR 2250", "42 EUR a shipment", "4% + INR 2250". Null when it is none of these. */
export function readCharge(raw: string): Charge | null {
  const s = inFigures(raw);
  const pct = /(\d+(?:\.\d+)?)\s*%/.exec(s);
  const fee = amounts(s.replace(/(\d+(?:\.\d+)?)\s*%/g, ' '))[0];
  if (!pct && !fee) return /^\s*(?:0|nothing|none|no charge|at cost)\s*$/i.test(raw) ? { pct: 0 } : null;
  if (pct && Number(pct[1]) >= 100) return null;
  return { ...(pct ? { pct: Number(pct[1]) } : {}), ...(fee ? { fee: fee.v, ccy: fee.ccy } : {}) };
}

/** A sentence with a price for a shipment, a truck or a stop in it that no rule used: it may belong on the client's bill. */
export function mayCharge(said: string): boolean {
  const s = inFigures(said.replace(/\bRs\.\s*/gi, 'Rs '));
  if (/\b(?:abolish\w*|scrapped|no longer)\b/i.test(s)) return false;
  if (/\b(?:late|lateness|delay\w*|deduct\w*|penalt\w*|credit note|discount|rebate|insur\w*|liab\w*|turnover|last (?:year|season|month)|salar\w*|value of|worth)\b/i.test(s)) return false;
  return (amounts(s).length > 0 && (PER.test(s) || /\b(?:per|each|every|a)\s+(?:\w+\s+)?(?:containers?|box(?:es)?|trucks?|trailers?|vehicles?|pallets?|kgs?|kilos?|tonnes?)\b/i.test(s) || /\b(?:charge\w*|extra|surcharge|fee|billed?|pays?|costs?)\b/i.test(s))) || (/\d\s*%/.test(s) && /\b(?:surcharge|fuel|diesel|on (?:the )?freight)\b/i.test(s));
}
