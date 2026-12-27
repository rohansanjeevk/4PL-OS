// Which of a rate card's prices a truck or container size means (#1476, #1499): one rule, for a new client's first
// orders, for the offer a load makes to a carrier and for the invoice check. A price of another size is never used.

/** A truck or container size as it is compared: "40' HC", "40HC" and "40 ft high cube" are one. */
export function sizeKey(s: string): string {
  return s.toLowerCase().replace(/['’′]/g, ' ft ').replace(/high[\s-]?cube|\bhq\b/g, 'hc').replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/[^a-z0-9.]+/g, ' ').split(' ').filter((w) => w && !/^(?:ft|feet|foot|truck|trailer|lorry|vehicle|container|cntr|box|body|gp|dv|dc|std|standard|dry|general|purpose|x|one)$/.test(w)).map((w) => (/^(?:mt|ton|tons|tonne|tonnes)$/.test(w) ? 't' : w)).sort().join(' ');
}
/** The one price among a card's sizes that a trip's size means; undefined when none does, or more than one may. */
export function priceFor(base: Record<string, number>, size: string | undefined): string | undefined {
  const keys = Object.keys(base);
  if (!size) return keys.length === 1 ? keys[0] : undefined;
  const want = sizeKey(size);
  const same = keys.filter((k) => sizeKey(k) === want);
  if (same.length === 1) return same[0];
  if (keys.length === 1 && keys[0] === '*') return '*';
  // "19 ft" on the shipment and "19 ft closed" on the sheet, where the sheet has one of 19 ft; a high cube is never taken for a plain box
  const part = (a: string, b: string) => { const [x, y] = [a.split(' '), b.split(' ')]; return x.every((w) => y.includes(w)); };
  const near = keys.filter((k) => { const have = sizeKey(k); return /\d/.test(want) && /\d/.test(have) && (part(want, have) || part(have, want)) && /\bhc\b/.test(want) === /\bhc\b/.test(have); });
  return near.length === 1 ? near[0] : undefined;
}
/** The price a leg is due on a card: its own size, else the card's price for any size, else none. */
export function sizeOnCard(base: Record<string, number>, size: string | undefined): string | undefined {
  if (size && base[size] != null) return size;
  return priceFor(base, size) ?? (base['*'] != null ? '*' : undefined);
}
