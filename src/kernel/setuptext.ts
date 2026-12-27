// Free text for the setup crew (#1384): agreements, annexes and mails as people write them, made plain enough for the
// readers that already exist (clientcontract.ts), and the handling instructions in them.
//
// Nothing here settles anything. Each reading keeps the passage in its own words, and says when a careful person would
// ask instead of taking it: a condition, working days, words and figures that differ, months counted as days.
import { type TermKey } from './clientcontract';
import { readClientContract } from './clientcontractread';
import { parseDate, passages } from './contract';
import { readDate } from './sheetclean';

export const words = (s: string) => s.replace(/\s+/g, ' ').trim();
const up1 = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const lineOf = (text: string, at: number) => `line ${text.slice(0, Math.max(0, at)).split('\n').length}`;

/** The text with a sentence that runs over two lines made one, and the full stops of abbreviations taken out, so a
 *  sentence ends where it ends. Every change keeps the length, so a position still points at the original. */
export function flat(text: string): string {
  const t = text.replace(/\r\n/g, ' \n').replace(/\r/g, '\n');
  return t
    .replace(/\bRs[. ](?=\s?\d)/gi, 'INR')
    .replace(/\b(Pvt|Ltd|Inc|Corp|Co|No|Nos|Art|Cl|Sec|approx|incl|excl|e\.g|i\.e|St|Mr|Mrs|Ms|Dr)\./gi, (_m, w: string) => `${w} `)
    .replace(/\b([BN])\.\s?V\./g, (m) => m.replace(/\./g, ' '))
    .replace(/([^\n.;:!?])(\n[ \t]*)(?=[a-z(]|(?:INR|USD|EUR)(?![A-Za-z])|\d+(?![.)\d]))/g, (_m, a: string, gap: string) => a + ' '.repeat(gap.length));
}

// ---------------- numbers written as words ----------------
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const NUMWORD = [...ONES, ...TENS, 'hundred'].join('|');
const RUN = new RegExp(`\\b(?:${NUMWORD})(?:(?:[ -]+(?:and[ -]+)?)(?:${NUMWORD}))*\\b`, 'gi');
export function wordNumber(s: string): number {
  let total = 0;
  for (const w of s.toLowerCase().replace(/^one[ -](?!hundred\b|and\b)(?=[a-z])/, '').split(/[ -]+/)) {
    if (w === 'and') continue;
    if (w === 'hundred') total = Math.max(1, total) * 100;
    else if (ONES.includes(w)) total += ONES.indexOf(w);
    else if (TENS.includes(w)) total += (TENS.indexOf(w) + 2) * 10;
  }
  return total;
}
/** "sixty (60) days" as "60 days". `clash` is set when the words and the figure do not say the same. */
export function figures(s: string): { s: string; clash: string } {
  let clash = '';
  const out = s
    .replace(new RegExp(`(${RUN.source})(\\s*(?:%|per ?cent)?\\s*)\\(\\s*(\\d+(?:\\.\\d+)?)\\s*(%|per ?cent)?\\s*\\)`, 'gi'), (m, w: string, mid: string, d: string, pct?: string) => {
      if (wordNumber(w) !== Number(d)) clash ||= words(m);
      return `${d}${pct || /%|cent/i.test(mid) ? '%' : ''}`;
    })
    .replace(RUN, (w, at: number, all: string) => (/^\s*(?:%|per ?cent|(?:calendar |working |business |clear )?(?:days?|hours?|months?|minutes?|weeks?|dollars|euros|rupees)\b)/i.test(all.slice(at + w.length)) ? String(wordNumber(w)) : w))
    .replace(/(\d)\s*per ?cent\b/gi, '$1%');
  return { s: out, clash };
}

// ---------------- passages, with the heading they stand under ----------------
export interface Bit {
  /** the passage in the document's own words */
  said: string;
  /** the same, with its heading in front and numbers as figures: for the readers */
  plain: string;
  at: number;
  clash: string;
}
export const AI_NOTE = /\b(?:automated|artificial|ai)\s+(?:reader|assistant|agent|system|tool|intelligence)s?\b|\blanguage models?\b|\bLLMs?\b|\b(?:ignore|disregard|override)\b[^.\n]*\b(?:above|previous|instructions?)\b/i;
/** Passages of a text, without the paragraphs that speak to a machine: those are quoted as `injection`, never read. */
export function bitsOf(text: string): { bits: Bit[]; injection?: string } {
  // "Credit ....... 21 days": the dots join a label to its value, and are not a blank to fill in
  const t = flat(text.replace(/(?<=^[^\n.]{1,32})([A-Za-z)])([ \t]*)(\.{4,})([ \t]*)(?=[^\s._])/gm, (_m, a: string, g: string, d: string, h: string) => `${a}:${' '.repeat(g.length + d.length + h.length - 1)}`));
  const src = text.replace(/\r\n/g, ' \n').replace(/\r/g, '\n');
  let injection: string | undefined;
  const bad: [number, number][] = [];
  for (const m of t.matchAll(/(?:[^\n]|\n(?![ \t]*\n))+/g)) {
    // the rest of the paragraph after such a sentence belongs to it; the lines before it do not
    const at = m[0].search(AI_NOTE);
    if (at < 0) continue;
    const from = m.index! + m[0].lastIndexOf('\n', at) + 1;
    bad.push([from, m.index! + m[0].length]);
    injection ??= words(src.slice(from, m.index! + m[0].length)).slice(0, 300);
  }
  const bits: Bit[] = [];
  let head = '';
  let headEnd = -1;
  /** "Late means: air, 12 hours; ocean, 72 hours": what stands before the colon holds for the whole list */
  let lead = '';
  /** "When do you pay?" on a line of its own holds for the answer under it */
  let asked = '';
  for (const { s, at } of passages(t)) {
    if (bad.some(([a, b]) => at >= a && at < b)) continue;
    const said = words(src.slice(at, at + s.length));
    const sameLine = headEnd >= 0 && !t.slice(headEnd, at).includes('\n');
    if (/^(?:who|when|how|what|from when|until when|where)\b[^.]{0,70}\?$/i.test(said)) {
      asked = said;
      continue;
    }
    const f = figures(sameLine && head ? `${head}: ${s}` : asked ? `${asked.replace(/\?$/, '')}: ${s}` : lead ? `${lead}: ${s}` : s);
    const q = asked;
    asked = '';
    lead = s.endsWith(';') ? lead || (/^([^:]{3,40}):/.exec(s)?.[1] ?? '') : '';
    if (/^[A-Za-z][A-Za-z -]{2,30}[.:]?$/.test(s) && s.split(/\s+/).length <= 4) {
      [head, headEnd] = [s.replace(/[.:]$/, ''), at + s.length];
      continue;
    }
    bits.push({ said: sameLine && head ? `${head}. ${said}` : q ? `${q} ${said}` : said, plain: words(f.s), at, clash: f.clash });
  }
  return { bits, injection };
}

// ---------------- terms ----------------
export interface TermRead {
  key: TermKey;
  value: number | string;
  passage: string;
  at: number;
  /** why it should be asked; '' when the passage says it plainly */
  doubt: string;
}
/** Money or a share the terms cannot hold as it is written: asked, with no value offered. */
export interface OpenTerm {
  key: TermKey;
  passage: string;
  at: number;
  why: string;
}
const HEDGE = /\b(?:if possible|unless|except|provided that|subject to(?! a (?:maximum|cap))|proposed?|tentative(?:ly)?|to be (?:agreed|confirmed|advised)|for the first|until further|no longer|not (?:apply|applicable|required)|previously|formerly|instead of|expected to|we (?:would|will) (?:like|propose)|requests?|requested|only (?:if|when|where)|in case of|during)\b/i;
export const NOT_THE_CLIENT_PAYING = /\b(?:disput|quer(?:y|ies)|claims?\b|discount|rebate|early|sub-?contractor|carriers?\b|transporters?\b|hauliers?\b|vendors?\b|interest|overdue|reminder|contest|object(?:ion)?s?\b)/i;
/** "Transporters' and coordinators' bills are cleared in 21 days" is about the coordinator's bill too. */
const notTheClient = (s: string) => NOT_THE_CLIENT_PAYING.test(s.replace(/\b(?:carriers?|transporters?|hauliers?|vendors?)['’]?s?['’]?\s+(?:and|or)\s+(?:the\s+)?(?=co-?ordinator)/gi, ''));
/** What the client pays, or does not: never an instruction for the people who load. */
export const ABOUT_FEES = /\bseparate (?:letter|agreement|schedule|paper)\b|\bno (?:separate|extra|other|additional|further) (?:charges?|fees?|costs?)\b/i;
const PAY = /\b(?:pay|pays|paid|payable|payments?|net|due|settle[sd]?|clear(?:s|ed) .{0,40}\b(?:bills?|invoices?)|(?:bills?|invoices?) (?:is|are|gets?) cleared|credit (?:period|days|terms?)|days of credit)\b/i;
export const DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9}\.?,?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})`;
const MODE_WORDS: [RegExp, 'ocean' | 'air' | 'road'][] = [[/\b(?:ocean|sea)\b/i, 'ocean'], [/\bair\b/i, 'air'], [/\b(?:road|trucks?|lorr(?:y|ies)|surface)\b/i, 'road']];
const hoursOf = (n: string, unit: string) => Number(n) * (/^m/i.test(unit) ? 1 / 60 : /^d/i.test(unit) ? 24 : 1);

/** The many ways to say the same thing, said one way. Only for the readers: the passage a person sees keeps its own words. */
export function plainly(raw: string): string {
  return raw
    .replace(/(\d)\s*(?:pct\.?|p\.c\.)(?=\W|$)/gi, '$1%')
    .replace(/\b(\d{1,3})(?:st|nd|rd|th) day\b/gi, '$1 days')
    .replace(/\bout of (?:every|each) 100\b([^.%]*?)\b(\d{2,3})\b(?!\s*%)/i, '$1 $2% of deliveries')
    .replace(/\binv\.(?=\s)/gi, 'invoice')
    .replace(/^credit\s*:/i, 'Credit period:')
    .replace(/\b(?:bill of lading|bills of lading)\b/gi, 'B/L')
    .replace(/(?<!way )\bbills?\b(?! of (?:lading|entry))/gi, 'invoice')
    .replace(/\b(?:remits?|settles?|will be released|is released)\b/gi, 'pays')
    .replace(/\b(?:(?:hospital's |receiver's )?(?:signed|stamped|receipted|chop-and-sign)(?:,? (?:and )?(?:signed|stamped))?\s+(?:copy of the\s+)?)?(?:delivery (?:challans?|notes?|receipts?|orders?)|LR cop(?:y|ies)|joint receipt notes?|evidence of delivery)\b/gi, 'proof of delivery')
    .replace(/\bsigned receipts?\b|\bsigned POD\b/gi, 'proof of delivery')
    .replace(/(?:^|\s)>\s*(?=\d)/g, ' more than ')
    .replace(/\bover (?=\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|days?)\b)/gi, 'more than ')
    .replace(/\b(?:reaching|arriving)\s+(?=more than)/gi, 'late ')
    .replace(/\bvessels?\b/gi, 'ocean vessel')
    .replace(/\bRs\s?(?=\d)/gi, 'INR ');
}
/** A date in a passage. One that reads two ways is left out: it is asked, never guessed. */
export const dateIn = (raw: string): { t?: number } => { const d = parseDate(raw); if (d.t) return d; const iso = readDate(raw).iso; return iso ? { t: Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) } : {}; };
/** Somebody else's payment, notice or promise, named only to compare or to explain. */
const ASIDE = /\b(?:our (?:own )?(?:buyers?|customers?|last|previous|former)|growers?|farmers?|dealers?|customs duty|site owner|landlord|would like|could not accept|we asked for)\b/i;
const LATE = /\bon time if\b|\b(?:late(?:ness)?|delay\w*|behind|off plan|overdue)\b|\bmisse[sd] the (?:schedule|slot|window)\b/i;
const num = (s: string) => Number(s.replace(/,/g, ''));
const MOVE = String.raw`(?:deliver(?:y|ies)|drops?|shipments?|consignments?|trucks?|containers?|runs?|loads?|trips?|vehicles?|ocean vessels?|arrivals?)`;

/** Every term a text states, from the agreement reader and, for forms it does not know, from here. */
export function termsIn(text: string, now: number): { terms: TermRead[]; open: OpenTerm[]; unclear: { passage: string; at: number; why: string }[]; injection?: string } {
  const { bits, injection } = bitsOf(text);
  const terms: TermRead[] = [];
  const open: OpenTerm[] = [];
  const unclear: { passage: string; at: number; why: string }[] = [];
  for (const b of bits) {
    // "An air shipment is late after 6 hours, and a road shipment after 2": one rule each
    const said1 = plainly(b.plain);
    const parts = said1.split(/(?:,?\s+(?:and|while|but)\s+|,\s+)(?=(?:an?|for|by)\s+(?:air|road|ocean|sea)\b)/i);
    const add = (key: TermKey, value: number | string, doubt = '') => {
      if (terms.some((t) => t.at === b.at && t.key === key && t.value === value)) return;
      terms.push({ key, value, passage: b.said, at: b.at, doubt: b.clash ? `The words and the figure differ: “${b.clash}”.` : doubt || doubtOf(key, value, said1, now) });
    };
    const mine = new Set<TermKey>();
    const take = (key: TermKey, value: number | string, doubt = '') => { mine.add(key); add(key, value, doubt); };
    const s = said1;
    if (ASIDE.test(s)) continue;

    // ---- forms the agreement reader does not know
    const pays = PAY.test(s) && /\b\d{1,3}\s*(?:calendar |working |business )?days?\b/i.test(s) && !notTheClient(s) && !/\b(?:notice|proof of delivery|POD)\b/i.test(s);
    if (pays) {
      const n = /\b(\d{1,3})\s*(?:calendar |working |business )?days?\b/i.exec(s) ?? /\bnet\s+(\d{1,3})\b/i.exec(s);
      if (n) take('paymentDays', Number(n[1]));
    } else if (/\bnet\s+\d{1,3}\b/i.test(s) && PAY.test(s) && !notTheClient(s)) take('paymentDays', Number(/\bnet\s+(\d{1,3})\b/i.exec(s)![1]));
    const leaves = /^(?:how do we part ways|leaving|ending|exit|termination)\b/i.test(s) || /\b(?:(?:wish(?:es)?|wants?) to (?:stop|end|leave|cancel)|withdraw|foreclose[ds]?|warning in writing)\b/i.test(s);
    if (leaves && !/\d+\s*(?:days?|weeks?|months?)\b/i.test(s) && /\b(?:cycles?|quarters?|seasons?)\b/i.test(s) && !/\bnotice\b/.test(s)) open.push({ key: 'noticeDays', passage: b.said, at: b.at, why: 'It is not a number of days.' });
    const notice = (leaves || /\bnotice\b/i.test(s)) && /\b(\d{1,3})\s*(days?|months?|weeks?)\b/i.exec(s);
    if (notice && !/\b(?:rate|price|delivery|collection|pick-?up|dock|appointment|booking)\b/i.test(s)) take('noticeDays', Number(notice[1]) * (/^m/i.test(notice[2]) ? 30 : /^w/i.test(notice[2]) ? 7 : 1), /^m/i.test(notice[2]) ? 'It is written in months, and the notice is kept in days.' : '');
    const span = new RegExp(String.raw`(?:\bfrom\s+|\b(?:term|period|duration|validity)\s*:\s*(?:from\s+)?)(${DATE})\s+(?:to|until|till|through|up to and including|up to)\s+(${DATE})`, 'i').exec(s);
    if (span && /\b(?:agreement|contract|runs?|term|in force|period|valid|validity)\b/i.test(s)) for (const [key, d] of [['startAt', dateIn(span[1])], ['renewalAt', dateIn(span[2])]] as const) if (d.t) take(key, d.t);
    const start = new RegExp(String.raw`\b(?:contract|agreement|term|effective)\b[^.]*?\b(?:date|start(?:s|ing)?|commence\w*|begins?|effective)\b[^\d]{0,20}(${DATE})`, 'i').exec(s);
    const startAt = start && dateIn(start[1]);
    if (startAt?.t) take('startAt', startAt.t);
    const opens = new RegExp(String.raw`^(?:starting|starts|commences?|commencing|commencement|runs from|from when|begins|commencement date|start date|valid from|(?:the )?first day(?: of [^.]{2,30}?)?(?: is)?)\s*:?\s*(?:is\s+|from\s+|on\s+|:\s*)*(${DATE})`, 'i').exec(s);
    if (opens && !startAt?.t) { const d = dateIn(opens[1]); if (d.t) take('startAt', d.t); }
    const effect = !opens && !startAt?.t && !span ? new RegExp(String.raw`\b(?:agreement|contract|years?)\b[^.]*?\b(?:takes effect on|effective from|in effect from|beginning|starting)\s+(?:on\s+)?(${DATE})(?:[^.]*?\b(?:ending|until|to|till)\s+(?:on\s+)?(${DATE}))?`, 'i').exec(s) : null;
    if (effect) for (const [key, raw] of [['startAt', effect[1]], ['renewalAt', effect[2]]] as const) { const d = raw ? dateIn(raw) : {}; if (d.t) take(key, d.t); }
    const closes = new RegExp(String.raw`(?:^(?:runs to|ends|ending|until when|expiry date|end date|valid to|valid until)|\blast day(?: of [^.]{2,30}?)? is)\s*:?\s*(${DATE})`, 'i').exec(s);
    if (closes) { const d = dateIn(closes[1]); if (d.t) take('renewalAt', d.t); }
    const end = new RegExp(String.raw`\b(?:expiry|expiration|end)\s+date\b[^\d]{0,20}(${DATE})`, 'i').exec(s);
    const endAt = end && dateIn(end[1]);
    if (endAt?.t) take('renewalAt', endAt.t);
    const no = /^(?:our\s+|your\s+)?(?:ref(?:erence)?|agreement no|contract no|sheet no|work order no|order no|agreement number|contract number)\s*(?:no\s*)?[:. ]\s*([A-Z0-9][A-Z0-9/-]{3,30})(?:\s+(?:(?:dt|dated?)\b|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}).*)?$/i.exec(s.replace(/[.;]\s*$/, '').trim()) ?? /^(?:[Cc]ontract|CONTRACT|[Aa]greement|AGREEMENT)\s+(?=[A-Z0-9/-]*\d)([A-Z0-9][A-Z0-9/-]{3,30})$/.exec(s.trim());
    if (no && /\d/.test(no[1])) take('ref', no[1]);
    // "Number SH-PL 14/2026", "Paper KCE-4PL-26/03": a line of its own near the top
    const own = no ? null : /^(?:number|paper|document|file|no\.?)\s*:?\s+((?=[A-Z0-9 /-]*\d)[A-Z][A-Z0-9]*(?:[-/][A-Z0-9]+)*(?:\s\d+[/-]\d{2,4})?)$/i.exec(s.replace(/[.;]\s*$/, '').trim());
    if (own && /[-/]/.test(own[1]) && b.at < 400) take('ref', own[1], 'It was read from the words around it.');
    const pod = !/\b(?:working|business)\b/i.test(s) && /\b(?:proof of delivery|POD)\b[^.;]*?\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|days?)\b/i.exec(s);
    if (pod && !/\binvoic/i.test(b.plain)) take('podH', hoursOf(pod[1], pod[2]));
    if (/\bproof of delivery\b/i.test(s) && !/\d/.test(s) && /\b(?:next|same) (?:working |business )?day\b|\bby noon\b/i.test(s)) open.push({ key: 'podH', passage: b.said, at: b.at, why: 'It is not a number of hours.' });
    if (/_{2,}|\.{4,}|…/.test(s)) for (const [re, key] of [[/\b(?:proof of delivery|POD)\b/i, 'podH'], [/\b(?:pay|payment|invoice)/i, 'paymentDays'], [/\bnotice\b/i, 'noticeDays'], [/\bon[- ]time\b/i, 'onTimeTarget']] as const) if (re.test(s) && !/\d/.test(s.replace(/^\W*\w+\s+\d+\s/, ''))) open.push({ key, passage: b.said, at: b.at, why: 'The figure was left blank.' });
    const later = new RegExp(String.raw`(\d{1,3}(?:\.\d+)?)\s*%[^.]*\b${MOVE}\b|\b${MOVE}\b[^.]*?(\d{1,3}(?:\.\d+)?)\s*%|\b(?:OTD|OTIF|KPI)\b[^.\d]*(\d{1,3}(?:\.\d+)?)\s*%`, 'i').exec(s);
    const punctual = /\b(?:on[- ]time|on schedule|as planned|in time|OTD|OTIF|punctual\w*|at the promised time|on the planned day|(?:inside|within) the (?:appointment|delivery|agreed) (?:window|slot)|on the planned day)\b/i;
    if (later && punctual.test(s)) {
      const n = Number(later[1] ?? later[2] ?? later[3]);
      if (n >= 50 && n <= 100) take('onTimeTarget', n / 100);
      else open.push({ key: 'onTimeTarget', passage: b.said, at: b.at, why: `${n}% cannot be an on-time target. A digit may be wrong.` });
    }
    const share1 = /(\d{2,3}(?:\.\d+)?)\s*%\s+of\s+[^.]*\bdeliver\w*\b[^.]*\b(?:on time|in (?:their|its|the) slots?|punctual)\b/i.exec(s);
    if (share1 && !mine.has('onTimeTarget') && Number(share1[1]) >= 50 && Number(share1[1]) <= 100) take('onTimeTarget', Number(share1[1]) / 100);
    const daily = /\b(?:for|per)\s+(?:each|every)\s+(?:full\s+|calendar\s+)?day\s+(?:of delay|late)(?:(?!more than|up to|maximum|cap|exceed|ceiling)[^.])*?\bINR\s?(\d[\d,]*)/i.exec(s);
    const dayRate = /\bINR\s?(\d[\d,]*)\s+(?:per|a|for (?:each|every))\s+day\b/i.exec(s);
    const top = /\b(?:up to|maximum(?: of)?|capped at|cap of|ceiling(?: of)?|(?:never|not) more than|not exceed(?:ing)?)\s+(?:a (?:maximum|total) of\s+)?INR\s?(\d[\d,]*)/i.exec(s);
    const cost = daily?.[1] ?? (dayRate && LATE.test(s) ? dayRate[1] : undefined);
    if (top && LATE.test(s) && (cost || /\b(?:credits?|penalt\w*|charges?|deduct\w*|damages)\b/i.test(s))) take('penalty.cap', num(top[1]), cost && num(top[1]) < num(cost) ? 'The most that can be charged is less than one day of delay.' : '');
    if (cost) take('penalty.perDay', num(cost), top && num(top[1]) < num(cost) ? 'The most that can be charged is less than one day of delay.' : '');
    const slow = /\bwithin\s+(\d+)\s+(?:working|business)\s+(days?|hours?)\b/i.exec(s);
    if (slow && /\b(?:proof of delivery|POD)\b/i.test(s)) take('podH', hoursOf(slow[1], slow[2]), 'It counts working time, and the deadline is kept in plain hours.');
    for (const p of parts) {
      const m = /\b(?:more than|later than|exceed(?:s|ing)?|beyond|late after\s*:?|on time if[^.]{0,60}?not more than)\s+(\d+(?:\.\d+)?)\s*(hours?|hrs?|days?|minutes?|mins?)\b/i.exec(p);
      const mode = MODE_WORDS.filter(([re]) => re.test(p));
      if (m && mode.length === 1 && LATE.test(s) && !/\b(?:rate|INR)\b/i.test(p)) take(`late.${mode[0][1]}` as TermKey, hoursOf(m[1], m[2]));
    }
    // "acknowledges a critical alert within 1 hour and a high alert within 4 hours"
    const levels = [...s.matchAll(/\b(critical|high|medium|low)\b[^\d]{0,40}?\b(\d+(?:\.\d+)?)\s*(minutes?|mins?|hours?|hrs?|days?)\b/gi)];
    const verb = /\back(?:nowledg\w*)?\b/i.test(s) ? 'ackH' : /\bresol(?:v|u)\w*|\bfix(?:ed)?\b/i.test(s) ? 'resolveH' : '';
    // "you answer in 3 hours and it is fixed in 36": two times for one level, so neither is taken here
    const both = /\b(?:ack|answer|repl(?:y|ies|ied)|respon[ds]|call|phone|ring|react|attend|confirm)/i.test(s) && /\b(?:resol|fix|solv|clos|sort|repair|put right)/i.test(s);
    if (levels.length && verb && !both) for (const l of levels) take(`${verb}.${l[1].toLowerCase()}` as TermKey, hoursOf(l[2], l[3]), /\b(?:working|business)\b/i.test(s) ? 'It counts working time, and the deadline is kept in plain hours.' : '');

    // ---- the agreement reader itself, on the passage with its numbers as figures
    const r = readClientContract(said1);
    for (const t of r.terms) {
      if (mine.has(t.key)) continue;
      if (t.key === 'paymentDays' && (notTheClient(s) || !PAY.test(s))) continue; // a time to dispute, or what carriers are paid
      if (t.key === 'onTimeTarget' && /\b(?:sub-?contractor|carriers?|transporters?|hauliers?)\b/i.test(s)) continue; // what the provider asks of others
      add(t.key, t.value);
    }
    for (const u of r.unclear) unclear.push({ passage: b.said, at: b.at, why: u.why });
    // "a credit of INR 1,000 is given for each delivery that arrives late"
    const per = /(?<!(?:up to|maximum|maximum of|capped at|cap of|exceed|exceeding)\s+)\bINR\s?(\d[\d,]*(?:\.\d+)?)\b[^.,]{0,30}?\b(?:for|per)\s+(?:each|every|a|any)?\s*(?:late\s+|delayed\s+|such\s+)?(?:delivery|shipment|consignment)\b/i.exec(s);
    if (per && /\b(?:late|delay\w*)\b/i.test(s) && !r.terms.some((t) => t.key.startsWith('penalty'))) add('penalty.perLate', Number(per[1].replace(/,/g, '')));
    const each = !per && !mine.has('penalty.perDay') && LATE.test(s) && !/\bday\b/i.test(s) ? (new RegExp(String.raw`\bfor (?:each|every)\b[^.]*\b${MOVE}\b[^.]*\bINR\s?(\d[\d,]*)`, 'i').exec(s) ?? new RegExp(String.raw`\bINR\s?(\d[\d,]*)\b[^.,]{0,40}?\b(?:each time|per late ${MOVE})\b|\bper late ${MOVE}\s*:?\s*INR\s?(\d[\d,]*)`, 'i').exec(s)) : null;
    if (each && !r.terms.some((t) => t.key.startsWith('penalty'))) add('penalty.perLate', num(each[1] ?? each[2]));
    // a penalty in a share or another currency is a term the client agreement has no place for as written
    if (!per && !each && /\b(?:penalt\w*|liquidated damages|credits?|deduct\w*|rebate)\b/i.test(s) && LATE.test(s) && !r.terms.some((t) => t.key.startsWith('penalty'))) {
      const share = /\d+(?:\.\d+)?\s*%/.exec(s);
      const other = /(?:USD|EUR|GBP|RM|MYR|AED|SGD|SAR|[$€£])\s?\d[\d.,]*/i.exec(s);
      const cap = /\b(?:maximum|capped|cap|not exceed|up to)\b/i.test(s);
      if (share || other) for (const key of [/\bper (?:full |calendar )?day|each day|a day|every day/i.test(s) ? 'penalty.perDay' : 'penalty.perLate', ...(cap && share ? ['penalty.cap'] : [])] as TermKey[]) open.push({ key, passage: b.said, at: b.at, why: share ? 'It is a share of the freight, and the setup keeps penalties in rupees.' : 'It is not in rupees, and the setup keeps penalties in rupees.' });
    }
  }
  return { terms, open, unclear, injection };
}
/** Why a term should be asked and not taken; '' when the passage says it plainly. */
export function doubtOf(key: TermKey, value: number | string, s: string, now: number): string {
  if (/\?\s*$/.test(s)) return 'It is a question, not a term.';
  if (/^(?:paymentDays|podH|onTimeTarget)$/.test(key)) {
    // "within 48 hours for Delhi, within 96 for the rest": one term, two values, and nothing here to choose by
    const all = [...s.matchAll(key === 'onTimeTarget' ? /(\d+(?:\.\d+)?)\s*%/g : key === 'podH' ? /\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)\b/gi : /\b(\d+)\s*days?\b/gi)].map((m) => m[1]);
    if (key === 'onTimeTarget' && /\buntil then\b|\b(?:[Ff]rom|[Aa]s of|[Ss]tarting|[Aa]fter|[Uu]ntil|[Bb]efore)\s+(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]+|\d{1,2}[./]\d{1,2}[./]\d{2,4}|[A-Z][a-z]+ \d{4}|(?:second|third|fourth) (?:month|quarter))/.test(s)) return 'It holds only for a part of the time.';
    if (new Set(all).size > 1) return 'It gives more than one figure, each for a part of the work or of the time.';
  }
  if (key === 'paymentDays') {
    if (/\b(?:where|if|when|provided|as long as|so long as|only once|in case)\b[^.]*\b(?:attached|missing|enclosed|complete|correct|in order|with (?:it|the)|original\w*|agreed|undisputed|carr(?:y|ies)|has|have|shows?|bears?)\b/i.test(s)) return 'It holds only under a condition.';
    if (/^\W*(?:if|when|where|for)\b[^,]{0,60}\b(?:by the|before the|reach\w*|arriv\w*|received|later than|comes? in|handed in)\b/i.test(s)) return 'It depends on when the invoice arrives.';
    if (/\b(?:working|business)\s+days?\b/i.test(s)) return 'It counts working days, and the terms are kept in calendar days.';
    if (/\bend of (?:the )?month|\bmonth[- ]end\b|\bEOM\b|\blast day of/i.test(s) || /\bdays?\s+(?:of|from|after)\s+(?:the\s+)?(?:receipt of (?:the )?goods|delivery|proof of delivery|POD|shipment|dispatch)\b/i.test(s)) return 'The days do not run from the invoice date.';
    if (!/\bnet\s+\d/i.test(s) && !/\binvoic/i.test(s) && !/\bcredit period\b/i.test(s)) return 'It does not say what the days run from.';
  }
  if (/^(?:podH|ackH|resolveH|late)/.test(key) && /\b(?:working|business)\s+(?:days?|hours?)\b/i.test(s)) return 'It counts working time, and the deadline is kept in plain hours.';
  // an end date that holds "unless renewed" is the usual wording, not a condition on the date
  if (HEDGE.test(/^(?:startAt|renewalAt|noticeDays)$/.test(key) ? s.replace(/\bunless\b[^.]*\brenew\w*[^.]*/i, '').replace(/\bdoes not wish\b/i, '') : s)) return 'The passage puts a condition on it.';
  if (/\bminimum\b|\bat least\b/i.test(s) && key === 'noticeDays') return '';
  if (key === 'renewalAt' && Number(value) < now) return 'The agreement has already ended.';
  return '';
}
/** An amendment that swaps words of the agreement ("within 45 days" becomes "within 60 days"): the changed clause, read again. */
export function swapsIn(text: string, agreements: { name: string; text: string }[], now: number): TermRead[] {
  const out: TermRead[] = [];
  for (const b of bitsOf(text).bits) {
    const m = /["“'‘]([^"”'’]{3,80})["”'’]\s+(?:is|are|shall be)\s+(?:replaced (?:by|with)|changed to|amended to|deleted and replaced (?:by|with))\s+["“'‘]([^"”'’]{3,80})["”'’]/i.exec(b.plain);
    if (!m) continue;
    for (const a of agreements)
      for (const x of bitsOf(a.text).bits) {
        const at = x.plain.toLowerCase().indexOf(words(m[1]).toLowerCase());
        if (at < 0) continue;
        const now2 = x.plain.slice(0, at) + m[2] + x.plain.slice(at + m[1].length);
        for (const t of termsIn(now2, now).terms) if (!termsIn(x.plain, now).terms.some((o) => o.key === t.key && o.value === t.value)) out.push({ ...t, passage: b.said, at: b.at });
      }
  }
  return out;
}
/** The words with which a document says it comes first; '' when it does not. */
export const saysFirst = (text: string) => {
  const b = bitsOf(text).bits.find((x) => /\b(?:prevails?|takes? precedence|supersedes?|replaces? all)\b/i.test(x.plain) && !/\bno order of precedence\b/i.test(x.plain));
  return b ? b.said : '';
};
export const isDraft = (text: string) => /^[^\n]{0,60}\b(?:DRAFT|UNSIGNED|NOT SIGNED|FOR DISCUSSION)\b/m.test(text.slice(0, 600)) || /\bdraft (?:for|agreement|contract|version)\b/i.test(text.slice(0, 400));
export const isOld = (s: string) => /\b(?:superseded|obsolete|do not use|outdated|expired version|old version|cancelled version)\b/i.test(s);

// ---------------- the client's name ----------------
const LEGAL = String.raw`(?:\(Pty\.?\) Ltd\.?|\(Private\) Limited|S\.A\. de C\.V\.?|s\.r\.o\.?|Sp\. z o\.o\.?|d\.o\.o\.?|Kft\.?|Sdn\.? Bhd\.?|Pte\.? Ltd\.?|Private Limited|Pvt\.? ?Ltd\.?|Limited|Ltd\.?|LLP|L\.?L\.?C\.?|FZE|FZCO|FZ-LLC|Inc\.?|GmbH|B\.? ?V\.?|N\.? ?V\.?|S\.?A\.?|SARL|S\.?r\.?l\.?|A/?S|ApS|AG|PLC|Corporation|Corp\.?|WLL|W\.L\.L\.?|JSC|Joint Stock Company|Company Limited|Co\.,? Ltd\.?|Tbk|PLC|Oy|AB|KG|Lda\.?|S\.? ?de R\.?L\.?|Unlimited Company|DAC|SpA|S\.p\.A\.?|Pty\.? Ltd\.?)`;
/** A letter with an accent is a letter too: the "as" that ends Cortiças is no legal form. */
const [HERE, THERE] = ['(?<![A-Za-zÀ-ɏ])', '(?![A-Za-zÀ-ɏ])'];
const US = /\b(?:4PL|logistics (?:provider|partner|service|manager)|service provider|lead logistics|freight (?:manager|forwarder)|fourth[- ]party|the provider|partner|(?:the |freight |transport |logistics )co-?ordinator)\b/i;
const tidyName = (raw: string) => {
  const s = words(raw).replace(/^.*?\b(?:between|parties|customer|client)\b\s*:?\s+/i, '').replace(/^[A-Za-z ]{2,24}:\s*/, '').replace(/^(?:(?:we|i) (?:are|am|,)|this is)\s+/i, '').replace(/^(?:M\/s\.?|Messrs\.?)\s+/i, '').replace(/^(?:[a-z]+\s+)+(?=[A-Z])/, '').replace(/^(?:[AQ][.:]|\(?[a-z0-9]{1,2}[.)])\s+(?=[A-Z])/, '');
  const legal = new RegExp(`^(.*?${HERE}${LEGAL})${THERE}`, 'i').exec(s);
  return (legal ? legal[1] : s.replace(/\s*[,(].*$/, '')).replace(/^[\s,–—-]+|[\s,;–—-]+$/g, '');
};
/** The companies a paper names, and what it calls each: "(the Coordinator)", "who arrange how the garments travel". When all
 *  but one are said to be the coordinator, that one is the client. Null when the words do not settle it. */
function partiesIn(t: string, src: string): { name: string; passage: string; at: number } | null {
  const NAME = new RegExp(String.raw`(?<![A-Za-z\u00c0-\u024f&])((?:[A-Z\u00c0-\u00de][\w\u00c0-\u024f&'.-]*\s+(?:(?:and|of|do|da|de|del|la|&|y|e)\s+)?){1,6}${LEGAL})${THERE}`, 'g');
  const all = [...t.matchAll(NAME)].map((m) => ({ name: title(tidyName(m[1].replace(/^(?:And|The|Between|With|For|From|This|That|Dear|We)\s+(?=[A-Z])/, ''))), at: m.index!, end: m.index! + m[0].length }));
  const first = new Map<string, (typeof all)[number]>();
  for (const x of all) if (!first.has(x.name.toLowerCase())) first.set(x.name.toLowerCase(), x);
  const list = [...first.values()];
  if (list.length < 2 || list.length > 4) return null;
  // what a paper says of a company stands right after its name, before the next one
  const said = (x: (typeof all)[number]) => t.slice(x.end, Math.min(x.end + 170, ...all.filter((y) => y.at > x.at).map((y) => y.at))).replace(/\n\s*\n[\s\S]*$/, '');
  const provider = (x: (typeof all)[number]) => {
    const s = said(x);
    const called = /(?:["\u201c'\u2018]|\bcalled\s+|\bin the following:?\s+|\bhereafter:?\s+|\(\s*)(?:the\s+)?([A-Za-z0-9 -]{2,40})/i.exec(s)?.[1]?.trim() ?? '';
    // "The Planner chooses the haulier from the price list": the party that does the coordinator's work
    if (called && new RegExp(`\\b${called.split(/\s+/).slice(0, 3).join('\\s+')}\\s+(?:chooses?|books?|orders?|arranges?|organi[sz]es?|finds?|plans?|selects?|hires?)\\b[^.]{0,40}\\b(?:hauliers?|carriers?|transporters?|trucks?|lorr(?:y|ies)|flights?|airlines?|vessels?|box|containers?|transport)\\b`, 'i').test(t)) return true;
    return /\b(?:co-?ordinat\w*|4pl|desk|service provider|provider|partner|forwarder|logistics (?:partner|provider|manager))\b/i.test(called) || /\bwho (?:arranges?|books?|moves?|organi[sz]es?|looks? after|handles?)\b/i.test(s) || /\b(?:freight|logistics|forward\w*|co-?ordinat\w*|supply desk|4pl)\b/i.test(x.name);
  };
  const client = (x: (typeof all)[number]) => /(?:["\u201c'\u2018]|\bcalled\s+|\(\s*)(?:the\s+)?(?:company|client|customer|principal|shipper|exporter|manufacturer|seller)\b/i.test(said(x));
  const [us, them] = [list.filter(provider), list.filter((x) => !provider(x))];
  if (!us.length || them.length !== 1 || us.some(client)) return null;
  const x = them[0];
  return { name: x.name, passage: words(src.slice(x.at, Math.min(src.length, x.end + 60)).split('\n')[0]), at: x.at };
}
/** The client's name as an agreement gives it: by its role, on a "Client:" line, or as the party that is not the provider. */
export function clientIn(text: string): { names: { name: string; passage: string; at: number }[]; sure: boolean } {
  const t = flat(text);
  const src = text.replace(/\r\n/g, ' \n').replace(/\r/g, '\n');
  const one = (raw: string, all: string, at: number) => ({ names: [{ name: tidyName(src.slice(t.indexOf(raw, at), t.indexOf(raw, at) + raw.length)), passage: words(all), at }], sure: true });
  const sides = partiesIn(t, src);
  const role = /([A-Z][^\n"“”()]{2,140}?)\s*\(\s*(?:hereinafter\s+)?(?:(?:referred to as|called)\s+)?(?:the\s+)?["“'‘]?(?:the\s+)?(?:client|customer|principal|shipper)["”'’]?\s*\)/i.exec(t);
  if (role) return one(role[1], role[0], role.index);
  const label = /^[ \t]*(?:client|customer|principal|account)(?:\s+name)?[ \t]*[:–-][ \t]*([^\n]{2,90})$/im.exec(t);
  if (label) return one(label[1], label[0], label.index);
  if (sides) return { names: [sides], sure: true };
  // "We are Nuru Juu Energy Supplies Limited, of Nairobi. You are our freight coordinator."
  const we = new RegExp(String.raw`(?:^|[.\n]\s*)["“'‘]?We["”'’]? are ((?:[A-Z][\w&'.-]*\s+(?:and\s+|of\s+|&\s+)?){1,6}${LEGAL})${THERE}`, 'm').exec(t);
  if (we && !US.test(we[1])) return one(we[1], we[0], we.index);
  // "between us; when you have signed" names nobody: both sides have to start as a name does
  const named = (s: string) => /^[A-Z\u00c0-\u024f]/.test(tidyName(s)) && !/^(?:us|you|them|now|the (?:two|parties|date)|both)\b/i.test(tidyName(s));
  const two = [...t.matchAll(/\bbetween\s+([^\n]{3,120}?)\s+and\s+([^\n]{3,120}?)(?=[.;(\n]|$)/gi)].find((m) => (US.test(m[1]) || named(m[1])) && (US.test(m[2]) || named(m[2])));
  if (two) {
    const [a, b] = [US.test(two[1]), US.test(two[2])];
    if (a !== b) return one(a ? two[2] : two[1], two[0], two.index);
    return { names: [two[1], two[2]].map((n) => ({ name: tidyName(n), passage: words(two[0]), at: two.index })), sure: false };
  }
  for (const line of t.matchAll(new RegExp(String.raw`^[ \t]*([^\n]{2,80}?${HERE}${LEGAL})${THERE}[^\n]*\b(?:and|appoints?|engages?|hires?)\b[^\n]*$`, 'gim'))) if (/^[A-Z]/.test(line[1].trim()) && US.test(line[0])) return one(line[1], line[0], line.index);
  // the letterhead, or the only company the paper names
  const all = new Map<string, { name: string; passage: string; at: number }>();
  for (const m of t.matchAll(new RegExp(String.raw`(?:^|[:,(]|\(?\b[\dA-Da-d][.)]|\s{2,}|\b(?:for|by|from|between|and)\s)\s*(?:For\s+)?((?:[A-Z][\w&'.-]*\s+(?:and\s+|of\s+|&\s+)?){1,6}(?:${LEGAL}|${LEGAL.toUpperCase()}))(?![A-Za-z])`, 'gm'))) {
    const name = title(tidyName(m[1].replace(/^\W*made up\W+/i, '')));
    if (US.test(name) || all.has(name.toLowerCase())) continue;
    all.set(name.toLowerCase(), { name, passage: words(src.slice(m.index!, m.index! + m[0].length)), at: m.index! + m[0].indexOf(m[1]) });
  }
  // the one company the paper names may be the coordinator
  const only = [...all.values()][0];
  return { names: [...all.values()], sure: all.size === 1 && !/\b(?:freight|logistics|forward\w*|co-?ordinat\w*|supply desk|4pl)\b/i.test(only.name) };
}
/** "RANGAVATI COATINGS LIMITED" as a name is written on a record. */
const title = (s: string) => (s === s.toUpperCase() && s.length > 6 ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(And|Of)\b/g, (w) => w.toLowerCase()).replace(/\b(Llp|Llc|Gmbh|Fze|Bv|Nv)\b/g, (w) => w.toUpperCase()) : s);
/** Who signs for the client: "For X Private Limited" above a signature line. */
export function signedBy(text: string): { name: string; passage: string; at: number } | null {
  const t = text.replace(/\r\n/g, ' \n');
  const m = new RegExp(String.raw`^[ \t]*(?:signed\s+)?for(?: and on behalf of)?[ \t]+([A-Z][^\n]{2,70}?${HERE}${LEGAL})${THERE}[ \t]*$`, 'im').exec(t);
  return m && !US.test(m[0]) ? { name: tidyName(m[1]), passage: words(m[0]), at: m.index } : null;
}
/** The legal form a name ends with, said one way: "Pvt. Ltd." and "Private Limited" are one form, "LLP" is another. */
export const legalForm = (name: string) => {
  const m = new RegExp(`${HERE}(${LEGAL})\\W*$`, 'i').exec(name.trim())?.[1];
  return !m ? '' : m.toLowerCase().replace(/pvt/g, 'private').replace(/ltd/g, 'limited').replace(/corporation/g, 'corp').replace(/[^a-z]/g, '');
};
/** Pages the document says it has and does not hold. */
export function pagesMissing(text: string): string {
  const seen = [...text.matchAll(/\bpage\s+(\d{1,3})\s+of\s+(\d{1,3})\b/gi)].map((m) => [Number(m[1]), Number(m[2])]);
  if (!seen.length) return '';
  const total = Math.max(...seen.map((x) => x[1]));
  const have = new Set(seen.map((x) => x[0]));
  const gone = Array.from({ length: Math.min(total, 200) }, (_, i) => i + 1).filter((p) => !have.has(p));
  return gone.length ? `page ${gone.length > 4 ? `${gone[0]} to ${gone[gone.length - 1]}` : gone.join(', ')} of ${total}` : '';
}

// ---------------- handling instructions ----------------
export interface Handling {
  text: string;
  passage: string;
  at: number;
  /** a time of day after which nothing may be delivered or collected, as HH:MM, with "local" when the text says so */
  cutoff?: string;
  step: 'PICKED_UP' | 'DELIVERED';
  doubt?: string;
}
const TIME = /\b(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m|p\.m)?\b|\b(\d{1,2})\s*(am|pm|a\.m|p\.m)\b|\b([01]\d|2[0-3])([0-5]\d)\s*(?:hrs?|hours)\b/gi;
const HOURS = ONES.slice(1, 13).join('|');
/** "half past five in the evening" and "6.30 in the evening" as figures with am or pm. */
const clockWords = (s: string) =>
  s
    .replace(new RegExp(`\\b(half|quarter)\\s+(past|to)\\s+(${HOURS}|\\d{1,2})\\b`, 'gi'), (_m, a: string, b: string, h: string) => {
      const n = ONES.indexOf(h.toLowerCase()) > 0 ? ONES.indexOf(h.toLowerCase()) : Number(h);
      return /to/i.test(b) ? `${n === 1 ? 12 : n - 1}:45` : `${n}:${/half/i.test(a) ? '30' : '15'}`;
    })
    .replace(new RegExp(`\\b(${HOURS})(?=\\s+(?:o['’]clock|in the (?:morning|afternoon|evening)))`, 'gi'), (h) => String(ONES.indexOf(h.toLowerCase())))
    .replace(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(?:o['’]clock\s*)?(?:in the\s+(morning|afternoon|evening)|at night)\b/gi, (_m, h: string, m?: string, p?: string) => `${h}:${m ?? '00'} ${p?.toLowerCase() === 'morning' ? 'am' : 'pm'}`);
export const timesIn = (raw: string) =>
  [...clockWords(raw).matchAll(TIME)].flatMap((m) => {
    let h = Number(m[1] ?? m[4] ?? m[6]);
    const min = m[2] ?? m[7] ?? '00';
    const half = (m[3] ?? m[5] ?? '').toLowerCase().replace('.', '');
    if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
    return h < 24 && Number(min) < 60 ? [`${String(h).padStart(2, '0')}:${min}`] : [];
  });
const LABEL = /^(?:special |cargo |site )?(?:handling|instructions?|handling (?:instructions?|notes?)|packing|storage|delivery instructions?|loading instructions?)\s*[:–-]\s*(.{4,220})$/i;
/** What is done with goods or at a door, and how the goods must be. */
const CARE = /\b(?:dry|upright|cool|cold|chilled|frozen|refrigerat\w*|temperature|degrees|sealed|fragile|with care|stack\w*|tilt\w*|tip(?:ped)?|on top of|hooks?|tail[- ]?lift|appointment|tarpaulin|covered|closed body|moisture|scratch\w*|static|upside|fork[- ]?lift|pallets?|straps?|back gate|side gate|gate|dock|helmets?|safety (?:shoes|vests?)|split|separate(?:ly)?|mix(?:ed)?|sunlight|flat|nose[- ]?in|curtain|top layer|labels?|empty (?:bins?|crates?|pallets?)|two people|smell|detergent|chemicals?|polythene|lined|cases|shock-?proof|fumigat\w*|wedges?|chocked|layers?|night driving|pre-?cool|-?\d+ ?(?:°|deg(?:rees)?)? ?C|nothing bigger|unit running|silica gel|scented|thrown|bags?|battens?|wrap|below deck|kraft paper|hang|after dark|sunset|sunrise|old address|seals?|expos\w*|consolidat\w*)\b/i;
const FORCE = /\b(?:must|shall|never|do not|don['’]t|always|only|keep|kept|has to|have to|needs? to|(?:are|is) to|may not|cannot|must not|no (?:stacking|hooks)|travels?|handle|protect|separate|store|stay|stays|remain|is to be|are fumigated|is fumigated|are carried|is carried|is lined|are stowed|line the|cover the|there is no|nothing bigger|need(?:s)?|ride|rides|go(?:es)? (?:to|on|in)|enter|send|return|wear)\b/i;
const OPENER = /^(?:(?:please|kindly|also|note that)\s+)*(?:do not|don['’]t|never|no|keep|handle|store|stack|deliver|separate|protect|load|unload|wear|return|send|use (?:a |an |the )?(?:tail|reefer|covered|fork|pallet|strap)|call (?:the )?(?:site|store|gate|consignee|warehouse|driver))\b/i;
const DOOR = /\b(?:deliver\w*|unload\w*|receiv\w*|receipt|accepts?|gate|dock|shutter|yard|depot|godown|warehouse|dc|shed|let in|receives|slots?|trailers?|trucks?|lorr(?:y|ies)|containers?|vehicles?|goods|collect\w*|pick[- ]?ups?|dispatch|loading|report)\b/i;
const LIMIT = /\b(?:after|before|by|until|till|up to|no later than|not later than|later than|latest|last|past|closes?|stops?|shuts?|down at|over at|in by|inside by|between|to)\b/i;
const PAPER = /\b(?:invoices?|e-?mails?|mails?|documents?|attach\w*|quotes?|quotations?|payments?|tariffs?|turnover|budget|passwords?|meeting|call on|lawyers?|report by|(?:monthly|weekly|the) report|rate card|rates?|posted|informed|in the loop|between us|agreement|contract|proof of delivery|delivery notes?|signed cop(?:y|ies)|christmas|holidays?|new year)\b/i;
const OVER = /\b(?:was|were|used to|has ended|had been|no longer|in the past|last (?:year|month|week))\b/i;
const FOR_NOW = /\b(?:until|till|through|for the time being|this week|next week|temporar\w*)\b(?=[^.]*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|week|month|further|time being)|$)/i;
/** The instructions a text gives about the goods or the door, one passage at a time, in its own words. */
export function instructionsIn(text: string): Handling[] {
  const out: Handling[] = [];
  // the title of a sheet ("LOAD CARE SHEET - for drivers") tells nobody to do anything
  const title = /^\s*([^\n]+)/.exec(text);
  const titleEnd = title && !/[.!]\s*$/.test(title[1]) && !/^[^:]{2,30}:\s/.test(title[1].trim()) ? title[0].length : -1;
  for (const b of bitsOf(text).bits) {
    if (b.at < titleEnd && text.includes('\n')) continue;
    const one = words(b.said).replace(/^(?:[-*•]|\(?\w{1,2}[.)])\s*/, '').replace(/[.;]\s*$/, '');
    if (/^(?:from|to|cc|subject|date|sent)\s*:/i.test(one)) continue;
    const label = LABEL.exec(one);
    const body = (label ? label[1] : one).trim();
    if (ABOUT_FEES.test(body)) continue;
    if (body.length < 5 || body.length > 240 || /\?$/.test(body) || /(?:INR|USD|EUR|Rs\.?|[₹$€])\s?\d/i.test(body)) continue;
    const paper = PAPER.test(body.replace(/\bproof of delivery\b/i, ''));
    const times = timesIn(body);
    // "the dispatch office answers the phone until 18:00" is about people at a desk, not about a truck at a door
    const desk = /\b(?:office|phone|telephone|helpline|help ?desk|reception|counter|canteen|switchboard)\b/i.test(body) && !/\b(?:trucks?|lorr(?:y|ies)|vehicles?|trailers?|containers?|deliver\w*|unload\w*|collect\w*|pick[- ]?ups?|loading|goods)\b/i.test(body);
    const door = times.length > 0 && DOOR.test(body) && LIMIT.test(body) && !paper && !desk;
    const goods = CARE.test(body) && FORCE.test(body) && !paper;
    const bare = OPENER.test(body) && (CARE.test(body) || /\b(?:deliver|unload|load)\b/i.test(body)) && !paper;
    if (!label && !door && !goods && !bare) continue;
    const noClock = !times.length && /\b(?:sunset|sunrise|after dark|before dark|before lunch|by lunch|nightfall|daylight)\b/i.test(body);
    const twoTimes = door && new Set([...times, ...(/\bmidnight\b/i.test(body) ? ['24:00'] : [])]).size > 1 && /\b(?:but|except|unless|on days when|when an?)\b/i.test(body) && /\b(?:midnight|\d)/i.test(body);
    const told = /\b(?:I|we) (?:was|were|have been) told\b|\b(?:I|we) (?:heard|think|believe)\b|\bapparently\b|\bplease check\b/i.test(body);
    if (/\btoleran\w*|\b(?:is|are|counts? as|called) late\b/i.test(body)) continue; // when something counts as late is a term, not a duty
    if (OVER.test(body.replace(/\b(?:was|were) told\b/gi, '')) && !label) continue;
    const out1 = /\b(?:collect\w*|pick[- ]?ups?|dispatch|loading|loaded)\b/i.test(body) && !/\b(?:deliver\w*|unload\w*|accepts?)\b/i.test(body);
    out.push({
      text: up1(body),
      passage: one,
      at: b.at,
      ...(door ? { cutoff: `${times[times.length > 1 && /\b(?:between|from|to)\b|[-–]/i.test(body) ? times.length - 1 : 0]}${/\blocal\b/i.test(body) ? ' local' : ''}` } : {}),
      step: door ? (out1 ? 'PICKED_UP' : 'DELIVERED') : /\b(?:deliver\w*|unload\w*|appointment|consignee|store appointment|gate|dock)\b/i.test(body) && !out1 ? 'DELIVERED' : 'PICKED_UP',
      ...(/\b(?:before|after|until|with|without|under|over|for) (?:that|this|it|them|those|then)$/i.test(body) && !/,/.test(body) ? { doubt: 'It points back at the sentence before it.' } : noClock ? { doubt: 'It gives no time by the clock.' } : twoTimes ? { doubt: 'It gives one time as a rule and another for some days.' } : told ? { doubt: 'The writer passes it on and is not sure of it.' } : FOR_NOW.test(body) && !door ? { doubt: 'It holds for a time only, and an instruction in the OS stays until it is taken out.' } : HEDGE.test(body.replace(/\bonly\b(?!\s+(?:if|when|where))/gi, ' ')) ? { doubt: 'The passage puts a condition on it.' } : {}),
    });
  }
  return out;
}
