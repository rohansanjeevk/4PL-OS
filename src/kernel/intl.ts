// Date and number formatters, made once for each locale and set of options. Making one takes far longer than using it, and the engines
// write a date or an amount for every shipment they read: it was over a third of a practice run's time.
const dates = new Map<string, Intl.DateTimeFormat>();
const numbers = new Map<string, Intl.NumberFormat>();
const once = <F, O>(kept: Map<string, F>, make: (locale: string, o: O) => F) => (locale: string, o: O): F => {
  const key = `${locale}${JSON.stringify(o)}`;
  let f = kept.get(key);
  if (!f) kept.set(key, (f = make(locale, o)));
  return f;
};
/** `new Intl.DateTimeFormat`, kept. Throws on an unknown time zone, as that does. */
export const dateFormat = once(dates, (locale, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o));
export const numberFormat = once(numbers, (locale, o: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, o));

/**
 * An amount as it stands, for anything a carrier reads (#1574): the paise or cents when there are any, none when there are not. Screens
 * round to whole rupees, and a letter whose amounts are each rounded does not add up. A price per unit goes through `rateMoney`.
 */
// The same card rate is written into the working of every leg it prices (#1472): at 10,000 shipments
// Stock by site formatted about 97,000 amounts, nearly all repeats of a few dozen rates, and the
// formatting was most of its route-cost time. Answers are kept by value, currency and places; a
// value that rounds to zero is not kept, since -0 and 0 write differently and share a key.
const moneyWords = new Map<string, string>();
const moneyFormats = new Map<string, Intl.NumberFormat>();
export const exactMoney = (v: number, c: 'INR' | 'USD' | 'EUR', places = 2) => {
  const x = +v.toFixed(places);
  const key = x !== 0 && Number.isFinite(x) ? `${c}|${places}|${x}` : null;
  if (key) {
    const kept = moneyWords.get(key);
    if (kept !== undefined) return kept;
  }
  const fkey = `${c}|${places}|${Number.isInteger(x) ? 0 : 2}`;
  let format = moneyFormats.get(fkey);
  if (!format) moneyFormats.set(fkey, (format = numberFormat(c === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: c, minimumFractionDigits: Number.isInteger(x) ? 0 : 2, maximumFractionDigits: places })));
  const words = format.format(x);
  if (key) {
    if (moneyWords.size >= 4096) moneyWords.clear();
    moneyWords.set(key, words);
  }
  return words;
};
/** A price per kg, tonne, trip or unit, or an exchange rate, with the decimals it was agreed at (#1591): ₹6.35 a kg, never ₹6. */
export const rateMoney = (v: number, c: 'INR' | 'USD' | 'EUR') => exactMoney(v, c, 4);
/** A price per unit that is worked out, such as an average: whole from 1,000 up, where the decimals say nothing. */
export const aboutRate = (v: number, c: 'INR' | 'USD' | 'EUR') => exactMoney(Math.abs(v) >= 1000 ? Math.round(v) : v, c);
