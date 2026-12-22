// The reference a passport preparation file's QR code carries (#1037). It is ours, not a registered identifier.
// Kept apart from passport.ts so the shell and the search box can read a link and the lesson can name its item, without loading the field list.
export interface PassportRef {
  shipmentId: string;
  /** order line, counted from 1 */
  line: number;
}
/** Practice items that are batteries. A product class is never inferred from a SKU, so a live item is never one. */
export const PRACTICE_BATTERIES: Record<string, string> = { 'VEL-BAT-EV60': 'Practice electric vehicle battery packs' };

const ID = '[A-Za-z0-9_-]{1,80}';
const CODE = new RegExp(`(?:^|#)(?:4PLDPP/|passport=)(${ID})[/.](\\d{1,4})$`);

export const passportCode = (r: PassportRef) => `4PLDPP/${r.shipmentId}/${r.line}`;
/** A link that opens the record, for the standalone app. Whoever opens it still needs the workspace's data. */
export const passportUrl = (page: string, r: PassportRef) => `${page.split('#')[0]}#passport=${r.shipmentId}.${r.line}`;

/** Reads our code, or a link holding it; anything else is not ours: null. */
export function readPassportRef(text: string): PassportRef | null {
  const m = CODE.exec(text.trim());
  const line = m ? Number(m[2]) : 0;
  return m && line >= 1 ? { shipmentId: m[1], line } : null;
}

// The passport asked for by a link or the search box, until the shipment's panel has opened it.
let asked: PassportRef | null = null;
const listeners = new Set<() => void>();
export const askPassport = (r: PassportRef | null) => {
  asked = r;
  listeners.forEach((f) => f());
};
export const askedPassport = () => asked;
export const onPassportAsked = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
