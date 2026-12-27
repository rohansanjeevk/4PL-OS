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
