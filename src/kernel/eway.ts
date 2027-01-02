// The e-way bill on a road leg inside India, as it was last recorded (#1220).
//
// A bill's number and validity come with the shipment. When the transporter extends it or raises a new one, a person
// records what the new bill says, and where they saw it, as an event; the projector puts the newest on the leg, so the
// expiry rule, the road papers check, carrier outreach and intake all read the same bill. A validity is never worked out
// or assumed: it is typed by a person, or read from a message by the rules below and then confirmed by a person.
import type { FamilyId } from './eventfamily';
import type { LegState, ShipmentState } from './types';
import { zonedToUtc } from './zonedtime';
import { LOC } from './ref';

export type EwayEvent = {
  type: 'EWAY_BILL_SET';
  legSeq: number;
  /** the 12-digit number; an extended bill keeps the one it had */
  number: string;
  validUntil: number;
  /** where the person saw it, in their words, or the message it was read from */
  basis: string;
  /** the intake item it was confirmed from */
  itemId?: string;
};
export const EWAY_EVENT_FAMILY: Record<EwayEvent['type'], FamilyId> = { EWAY_BILL_SET: 'shipments' };

const TZ = 'Asia/Kolkata'; // e-way bills are Indian, and their validity is stated in India time
const DAY = 24 * 3600_000;
/** No bill runs this long; a later date is a slip in the year. */
export const EWAY_MAX_DAYS = 366;

export interface EwayInput {
  number: string;
  validUntil?: number;
  basis: string;
}
/** What stops a bill being recorded, and what a person should look at first. */
export function checkEway(leg: Pick<LegState, 'mode' | 'from' | 'to' | 'details'> | undefined, x: EwayInput, now: number): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!leg || !needsEway(leg)) errors.push('Only a road leg inside India carries an e-way bill.');
  if (!/^\d{12}$/.test(ewayDigits(x.number))) errors.push('An e-way bill number has 12 digits.');
  if (x.validUntil == null || !Number.isFinite(x.validUntil)) errors.push('Enter the date and time the bill is valid until.');
  else if (x.validUntil > now + EWAY_MAX_DAYS * DAY) errors.push('That is more than a year away. Check the date.');
  else {
    const had = leg?.details.ewayExpiresAt;
    if (typeof had === 'number' && x.validUntil < had) warnings.push('This is earlier than the validity on record. Save it only to correct a mistake.');
    if (x.validUntil <= now) warnings.push('This validity has already passed, so the exception stays open.');
  }
  if (!x.basis.trim()) errors.push('Say where you saw it, such as the transporter’s message or the bill itself.');
  return { errors, warnings };
}
export const ewayDigits = (s: string) => s.replace(/[\s-]/g, '');
export const needsEway = (l: Pick<LegState, 'mode' | 'from' | 'to'>) => l.mode === 'road' && LOC[l.from]?.country === 'IN' && LOC[l.to]?.country === 'IN';

/** The leg a bill belongs to: the one that carries its number, else the only leg still running that needs one. */
export function ewayLeg(s: ShipmentState, number?: string): LegState | undefined {
  const legs = s.legs.filter(needsEway);
  const own = number ? legs.find((l) => ewayDigits(String(l.details.ewayBill ?? '')) === ewayDigits(number)) : undefined;
  const open = legs.filter((l) => l.status !== 'done');
  return own ?? (open.length === 1 ? open[0] : undefined);
}

// ---------- reading it from a message or a document ----------
export interface EwayRead {
  number?: string;
  validUntil?: number;
  /** the words it was read from */
  evidence: string;
  /** what a person must settle, when the words leave something open */
  doubt?: string;
}
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WHEN = String.raw`(\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}(?:st|nd|rd|th)?[ -](?:${MON.join('|')})[a-z]*[ ,-]+\d{4})(?:(?:,? (?:at )?|T)(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?(?: ?([ap])\.?m\b\.?)?)?(?: ?(?:hrs?|hours))?( ?(?:UTC|GMT|Z)\b)?`;
const VALID = new RegExp(String.raw`\b(?:valid(?:ity)?(?: (?:is|now|period))*(?: extended)? ?(?:up ?to|until|till|to|through|date)?|extended (?:up ?)?(?:to|till|until))[ :.-]{0,4}${WHEN}`, 'gi');
/** Words that make a date a wish, a plan or the past rather than the bill's validity. */
const NOT_YET = /\b(?:not|never|please|kindly|request(?:ed|ing)?|will be|to be|being|shall|need(?:s|ed)? to|should|must|apply|applied|trying|if)\b/i;
const PAST = /\b(?:was|expired|lapsed|earlier|previous(?:ly)?|old)\b/i;

function time(m: RegExpMatchArray): number | undefined {
  const [, d, hh, mm, ap, utc] = m;
  let y: number, mo: number, day: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  const num = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(d);
  const word = /^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]{3})[a-z]*[ ,-]+(\d{4})$/i.exec(d);
  if (iso) [y, mo, day] = [+iso[1], +iso[2], +iso[3]];
  else if (num) [day, mo, y] = [+num[1], +num[2], +num[3]]; // day first, as India writes it
  else if (word) [day, mo, y] = [+word[1], MON.indexOf(word[2].toLowerCase()) + 1, +word[3]];
  else return undefined;
  const real = new Date(Date.UTC(y, mo - 1, day));
  if (mo < 1 || real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== day) return undefined;
  // a validity given as a day runs to the end of it
  let h = hh ? +hh : 23;
  const min = hh ? +mm : 59;
  if (ap) h = (h % 12) + (ap.toLowerCase() === 'p' ? 12 : 0);
  if (h > 24 || min > 59) return undefined;
  return zonedToUtc(y, mo, day, h, min, utc ? 'UTC' : TZ);
}

/**
 * An e-way bill's number and validity in a message or a document, by rules. Undefined when the text gives neither a
 * validity nor says the bill was renewed. "Please extend it" and "is being extended to" are not a validity.
 */
export function readEway(text: string): EwayRead | undefined {
  const t = text.replace(/[ \t\u00a0]+/g, ' ').slice(0, 60_000);
  if (!/\be-?\s?way\s?-?bill|\bewb\b/i.test(t)) return undefined;
  const found: { at: number; quote: string }[] = [];
  for (const m of t.matchAll(VALID)) {
    const from = Math.max(t.lastIndexOf('\n', m.index), t.lastIndexOf('. ', m.index), t.lastIndexOf('; ', m.index)) + 1;
    const lead = t.slice(from, m.index + m[0].length - m[1].length);
    if (NOT_YET.test(lead) || PAST.test(lead)) continue;
    const at = time(m as RegExpMatchArray);
    if (at != null) found.push({ at, quote: t.slice(from, m.index + m[0].length).trim().slice(-200) });
  }
  if (!found.length) return undefined;
  const numbers = [...new Set([...t.matchAll(/(?:\be-?\s?way\s?-?bill|\bewb)[^\d\n]{0,30}(\d{4}[ -]?\d{4}[ -]?\d{4})(?!\d)/gi)].map((m) => ewayDigits(m[1])))];
  const times = [...new Set(found.map((f) => f.at))];
  const doubts = [times.length > 1 ? 'the message gives more than one validity' : '', numbers.length > 1 ? 'the message names more than one e-way bill' : ''].filter(Boolean);
  return { ...(numbers.length === 1 ? { number: numbers[0] } : {}), ...(times.length === 1 ? { validUntil: times[0] } : {}), evidence: found[0].quote, ...(doubts.length ? { doubt: `${doubts.join(', and ')}: read the original and enter the right one` } : {}) };
}

/** Whether what a message says is already on the leg. */
export const ewayOnRecord = (l: LegState, r: Pick<EwayRead, 'number' | 'validUntil'>) => r.validUntil != null && l.details.ewayExpiresAt === r.validUntil && (!r.number || ewayDigits(String(l.details.ewayBill ?? '')) === r.number);
/** Whether an intake item's bill was recorded from it. */
export const ewayRecordedFrom = (s: ShipmentState | undefined, itemId: string) => !!s?.events.some((e) => e.type === 'EWAY_BILL_SET' && e.itemId === itemId);
export const storedEway = (x: unknown): EwayRead | undefined => (x && typeof x === 'object' && typeof (x as EwayRead).evidence === 'string' ? (x as EwayRead) : undefined);
