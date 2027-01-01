// The shipment reference index (#2123): audit matching reads it on the first screen, while the rest of
// intake.ts only arrives with the intake screens and the posting action, so buildIndex and the normal
// form it shares with intake's resolve live here. intake.ts re-exports buildIndex for its existing callers.
import type { ShipmentState } from './types';

// A reference already upper-case with nothing to strip is its own normal form (#1472); anything
// else (lower-case, spaces, hyphens, other punctuation) takes the general path
export const norm = (s: string) => {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (!((c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 35 || c === 46 || c === 47 || c === 58 || c === 95)) return s.toUpperCase().replace(/[\s-]/g, '');
  }
  return s;
};

export function buildIndex(list: ShipmentState[]) {
  const idx = new Map<string, string>(); // `${type}:${norm}` -> shipmentId
  for (const s of list) {
    idx.set(`shipment:${norm(s.plan.ref)}`, s.id);
    // the REF_KEYS fields read directly, in REF_KEYS order (#1472): nine key lookups per
    // shipment through the entries list dominated matching at 10,000. A new reference key
    // in REF_KEYS needs its line here
    const r = s.plan.refs;
    if (r['Container']) idx.set(`container:${norm(r['Container'])}`, s.id);
    if (r['MBL']) idx.set(`mbl:${norm(r['MBL'])}`, s.id);
    if (r['HBL']) idx.set(`hbl:${norm(r['HBL'])}`, s.id);
    if (r['MAWB']) idx.set(`mawb:${norm(r['MAWB'])}`, s.id);
    if (r['HAWB']) idx.set(`hawb:${norm(r['HAWB'])}`, s.id);
    if (r['LR']) idx.set(`lr:${norm(r['LR'])}`, s.id);
    if (r['E-way bill']) idx.set(`eway:${norm(r['E-way bill'])}`, s.id);
    if (r['PO']) idx.set(`po:${norm(r['PO'])}`, s.id);
    if (r['Shipment no']) idx.set(`shipment:${norm(r['Shipment no'])}`, s.id);
    // a message may still quote the e-way bill the shipment came with, after a renewal under a new number (#1220)
    for (const l of s.plan.legs ?? []) if (l.details?.ewayBill) idx.set(`eway:${norm(String(l.details.ewayBill))}`, s.id);
    for (const l of s.legs) {
      if (l.details.container) idx.set(`container:${norm(String(l.details.container))}`, s.id);
      if (l.details.lr) idx.set(`lr:${norm(String(l.details.lr))}`, s.id);
      if (l.details.ewayBill) idx.set(`eway:${norm(String(l.details.ewayBill))}`, s.id);
    }
  }
  return idx;
}
