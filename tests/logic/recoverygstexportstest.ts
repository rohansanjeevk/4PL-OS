// Recovery and GST exports (#1127): the stable exports of src/kernel/recovery.ts and src/kernel/gst.ts that
// recoverytest.ts and gsttest.ts do not import directly — labels, constants, validation, chase/age helpers,
// gainshare period helpers, GSTIN cleaning, state names, split eligibility and the effective rate.
import { ok, done } from './_ok';
import {
  AGE_BUCKETS,
  CHASE_DAYS,
  GAINSHARE_ADMIN,
  HOW_LABEL,
  OPEN,
  RECOVERY_EVENT_FAMILY,
  SIM_CHASE_NOTE,
  STATUS_LABEL,
  ageDays,
  bucketOf,
  candidates,
  chaseDue,
  isOpen,
  monthBounds,
  monthKey,
  periodEnds,
  realiseErrors,
  recoveryTypes,
  shareLineId,
  shareOf,
  shareStatementKey,
  termsAt,
  termsErrors,
  type GainshareTerms,
  type TermsVersion,
} from '../../src/kernel/recovery';
import {
  GST_EVENT_FAMILY,
  GST_STATES,
  SAC_LABEL,
  canSplit,
  cleanGstin,
  effectivePct,
  stateName,
  validGstin,
  type InvoiceGst,
} from '../../src/kernel/gst';

const D = 864e5;
const T0 = Date.UTC(2026, 0, 1);

// ---------- recovery: types, labels, constants ----------
const types = recoveryTypes();
ok('recovery types are listed once each, with a label, source and blurb', types.length >= 14 && new Set(types.map((t) => t.id)).size === types.length && types.every((t) => t.label && t.blurb && ['audit', 'claim', 'manual'].includes(t.from)));
ok('the built-in recovery types include overcharge, duplicate, claim and other', ['overcharge', 'duplicate', 'no-evidence', 'claim', 'service-failure', 'demurrage', 'other'].every((id) => types.some((t) => t.id === id)));
const copy = recoveryTypes();
copy.pop();
ok('recoveryTypes hands back a copy, not the registry', recoveryTypes().length === types.length);
ok('how money came back is labelled in plain words', HOW_LABEL['credit-note'] === 'Credit note received' && HOW_LABEL.deduction === 'Deducted from a payment run' && HOW_LABEL.refund === 'Refunded' && Object.keys(HOW_LABEL).length === 3);
ok('every recovery event is in the audit family', Object.keys(RECOVERY_EVENT_FAMILY).length === 9 && Object.values(RECOVERY_EVENT_FAMILY).every((f) => f === 'audit') && RECOVERY_EVENT_FAMILY.GAINSHARE_TERMS_SET === 'audit');
ok('gainshare terms are the admin-only event', GAINSHARE_ADMIN === 'GAINSHARE_TERMS_SET');
ok('status labels cover every status', STATUS_LABEL.raised === 'Raised' && STATUS_LABEL['written-off'] === 'Written off' && Object.keys(STATUS_LABEL).length === 6);
ok('open statuses are raised, acknowledged and agreed', OPEN.join(',') === 'raised,acknowledged,agreed');
ok('chase intervals are by status', CHASE_DAYS.raised === 10 && CHASE_DAYS.acknowledged === 14 && CHASE_DAYS.agreed === 7);
ok('age buckets are the four ageing bands', AGE_BUCKETS.join('|') === '0 to 30 days|31 to 60 days|61 to 90 days|Over 90 days');
ok('bucketOf puts a case in its ageing band, boundaries included', bucketOf(0) === 0 && bucketOf(30) === 0 && bucketOf(31) === 1 && bucketOf(60) === 1 && bucketOf(61) === 2 && bucketOf(90) === 2 && bucketOf(91) === 3);
ok('the practice chase note says not to send it', /simulated/.test(SIM_CHASE_NOTE) && /Do not send/.test(SIM_CHASE_NOTE));

// ---------- recovery: gainshare terms validation ----------
const terms: GainshareTerms = { sharePct: 20, period: 'quarter', prevention: 'reported' };
ok('sensible gainshare terms pass', termsErrors(terms).length === 0 && termsErrors({ ...terms, sharePct: 0, capInr: 1000, minimumInr: 0 }).length === 0 && termsErrors({ ...terms, sharePct: 100 }).length === 0);
ok('a share outside 0 to 100 is refused', termsErrors({ ...terms, sharePct: 101 }).length === 1 && termsErrors({ ...terms, sharePct: -1 }).length === 1 && termsErrors({ ...terms, sharePct: NaN }).length === 1);
ok('a per-type share outside 0 to 100 names the type', /Overcharge/.test(termsErrors({ ...terms, byType: { overcharge: 150 } })[0]) && termsErrors({ ...terms, byType: { overcharge: 10, claim: 0 } }).length === 0);
ok('a cap must be above 0 and a minimum not below 0', termsErrors({ ...terms, capInr: 0 }).length === 1 && termsErrors({ ...terms, minimumInr: -5 }).length === 1);
ok('the minimum cannot be above the cap', /minimum cannot be above the cap/.test(termsErrors({ ...terms, capInr: 100, minimumInr: 200 }).join(' ')) && termsErrors({ ...terms, capInr: 200, minimumInr: 200 }).length === 0);
ok('period and prevention must be one of the choices', termsErrors({ ...terms, period: 'week' as GainshareTerms['period'] }).length === 1 && termsErrors({ ...terms, prevention: 'shown' as GainshareTerms['prevention'] }).length === 1);
ok('a charged prevention share is checked only when charged', termsErrors({ ...terms, prevention: 'charged', preventionPct: 101 }).length === 1 && termsErrors({ ...terms, prevention: 'charged', preventionPct: 50 }).length === 0 && termsErrors({ ...terms, prevention: 'hidden', preventionPct: 101 }).length === 0);

// ---------- recovery: realising, openness, age, chase ----------
ok('a valid realisation passes, including the full amount asked', realiseErrors({ status: 'agreed', amount: 1000 }, 'credit-note', 'CN-1', 1000).length === 0 && realiseErrors({ status: 'raised', amount: 1000 }, 'refund', 'R-1', 1).length === 0);
ok('realising an unknown case says so, alone', realiseErrors(undefined, 'refund', 'R-1', 10).join() === 'No such case.');
ok('only an open case can be realised', /Only an open case/.test(realiseErrors({ status: 'realised', amount: 100 }, 'refund', 'R-1', 10)[0]) && /Only an open case/.test(realiseErrors({ status: 'written-off', amount: 100 }, 'refund', 'R-1', 10)[0]));
ok('realising needs a known how, a reference and a positive amount', realiseErrors({ status: 'raised', amount: 100 }, 'cash', ' ', 0).length === 3);
ok('more than was asked cannot be realised, half a paise of rounding aside', realiseErrors({ status: 'raised', amount: 100 }, 'deduction', 'PR-1', 100.01).length === 1 && realiseErrors({ status: 'raised', amount: 100 }, 'deduction', 'PR-1', 100.005).length === 0);
ok('isOpen follows the open statuses', isOpen({ status: 'acknowledged' }) && !isOpen({ status: 'rejected' }) && !isOpen({ status: 'realised' }));
ok('ageDays counts whole days from raised to now', ageDays({ raisedAt: T0 }, T0 + 10 * D + 3600e3) === 10 && ageDays({ raisedAt: T0 }, T0) === 0);
ok('ageDays stops at closing and never goes below 0', ageDays({ raisedAt: T0, closedAt: T0 + 5 * D }, T0 + 99 * D) === 5 && ageDays({ raisedAt: T0 + D }, T0) === 0);
ok('a chase is due at or after its date, never when closed', chaseDue({ nextChase: T0 }, T0) && chaseDue({ nextChase: T0 - 1 }, T0) && !chaseDue({ nextChase: T0 + 1 }, T0) && !chaseDue({ nextChase: null }, T0));
const none = candidates([], [], new Map(), { cases: [] });
ok('no invoices and no claims means nothing to open', none.invoices.length === 0 && none.claims.length === 0);

// ---------- recovery: months, periods, terms in force, shares, keys ----------
ok('monthKey is the UTC month', monthKey(Date.UTC(2026, 11, 31, 23)) === '2026-12' && monthKey(T0) === '2026-01');
const feb = monthBounds('2024-02');
ok('monthBounds spans the month, leap February included', feb.from === Date.UTC(2024, 1, 1) && feb.to === Date.UTC(2024, 2, 1) && (feb.to - feb.from) / D === 29);
const dec = monthBounds('2026-12');
ok('monthBounds rolls December into the next year', dec.from === Date.UTC(2026, 11, 1) && dec.to === Date.UTC(2027, 0, 1));
ok('a month period ends every month', periodEnds('2026-01', 'month') && periodEnds('2026-12', 'month'));
ok('a quarter ends in March, June, September and December', ['2026-03', '2026-06', '2026-09', '2026-12'].every((m) => periodEnds(m, 'quarter')) && !periodEnds('2026-04', 'quarter') && !periodEnds('2026-11', 'quarter'));
ok('a year ends in December only', periodEnds('2026-12', 'year') && !periodEnds('2026-06', 'year'));
const v = (from: number, t: GainshareTerms | null): TermsVersion => ({ terms: t, from, by: 'admin1', at: from, sample: false });
const versions = [v(T0, { ...terms, sharePct: 10 }), v(T0 + 30 * D, { ...terms, sharePct: 25 }), v(T0 + 60 * D, null)];
ok('no terms versions means no terms in force', termsAt(undefined, T0) === null && termsAt([], T0) === null && termsAt(versions, T0 - 1) === null);
ok('termsAt gives the latest version holding from before the moment', termsAt(versions, T0 + 29 * D)?.sharePct === 10 && termsAt(versions, T0 + 31 * D)?.sharePct === 25);
ok('a version holding from exactly the moment is not yet in force, and a cleared version clears', termsAt(versions, T0) === null && termsAt(versions, T0 + 61 * D) === null);
ok('shareOf prefers the per-type share, including 0', shareOf({ ...terms, byType: { claim: 5, duplicate: 0 } }, 'claim') === 5 && shareOf({ ...terms, byType: { duplicate: 0 } }, 'duplicate') === 0 && shareOf(terms, 'claim') === 20);
ok('statement and line keys name client, month and part', shareStatementKey('KES', '2026-01', 2) === 'gainshare-shared:KES:2026-01:2' && shareLineId('KES', '2026-01', 'prev') === 'gainshare:KES:2026-01:prev' && shareLineId('KES', '2026-01', 'rec') !== shareLineId('KES', '2026-01', 'min'));

// ---------- GST: states, GSTIN cleaning, labels ----------
ok('GST state codes name the states', GST_STATES['27'] === 'Maharashtra' && GST_STATES['29'] === 'Karnataka' && GST_STATES['07'] === 'Delhi' && GST_STATES['97'] === 'Other territory');
ok('every GST state code is two digits with a name, and retired codes are absent', Object.entries(GST_STATES).every(([k, name]) => /^\d{2}$/.test(k) && name.length > 0) && !('25' in GST_STATES) && !('28' in GST_STATES));
ok('stateName names a code, echoes an unknown one and blanks none', stateName('27') === 'Maharashtra' && stateName('99') === '99' && stateName(undefined) === '' && stateName('') === '');
ok('cleanGstin upper-cases and strips whitespace', cleanGstin(' 27aapfu 0939f1zv ') === '27AAPFU0939F1ZV' && cleanGstin(undefined) === '' && cleanGstin('') === '');
ok('validGstin accepts a good GSTIN however typed, and nothing else', validGstin('27AAPFU0939F1ZV') && validGstin(' 27aapfu0939f1zv ') && !validGstin('27AAPFU0939F1ZW') && !validGstin(undefined) && !validGstin(''));
ok('SAC labels name the codes, warehousing included', SAC_LABEL['9965'] === 'Goods transport' && /Supporting services/.test(SAC_LABEL['9967']) && SAC_LABEL['9968'] === 'Courier' && SAC_LABEL['996729'] === 'Storage and warehousing' && Object.keys(SAC_LABEL).length === 4);
ok('GST settings are in the billing family', GST_EVENT_FAMILY.GST_SETTINGS_SET === 'billing' && Object.keys(GST_EVENT_FAMILY).length === 1);

// ---------- GST: split eligibility and the effective rate ----------
ok('a split needs both states known', canSplit({ supplier: { state: '27' }, recipient: { state: '29' } }) && !canSplit({ supplier: { state: '27' }, recipient: {} }) && !canSplit({ supplier: {}, recipient: { state: '29' } }) && !canSplit(undefined));
ok('a split can rest on GSTINs alone, but not on a bad state code', canSplit({ supplier: { gstin: '27AAPFU0939F1ZV' }, recipient: { state: '29' } }) && !canSplit({ supplier: { state: '99' }, recipient: { state: '29' } }));
const gst = (lines: InvoiceGst['lines']): InvoiceGst => ({ kind: 'inter', supplierState: '27', recipientState: '29', placeOfSupply: '29', stateHead: 'SGST', lines });
const line = (ratePct: number, taxInr: number, reverseCharge = false): InvoiceGst['lines'][number] => ({ sac: '9965', taxableInr: 1000, ratePct, cgstInr: 0, sgstInr: 0, igstInr: taxInr, taxInr, reverseCharge, rcmInr: reverseCharge ? taxInr : 0 });
ok('one rate is the effective rate, whatever the subtotal', effectivePct(gst([line(18, 180), line(18, 90)]), 1500) === 18 && effectivePct(gst([line(12, 120)]), 0) === 12);
ok('several rates give collected tax over the subtotal', effectivePct(gst([line(18, 180), line(12, 60)]), 1500) === 16);
ok('reverse-charge lines do not set the effective rate', effectivePct(gst([line(18, 180), line(5, 50, true)]), 1000) === 18);
ok('no collected rate and no subtotal is 0, not a guess', effectivePct(gst([line(5, 50, true)]), 0) === 0 && effectivePct(gst([]), 0) === 0);

done();
