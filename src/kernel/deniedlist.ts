// Light compliance seam (#2123): the denied-party list type and sample, the country-code reader and the
// clearance event family, kept apart from compliance.ts so the first screen does not download the
// screening, origin and road-papers projections only the Compliance screens show. compliance.ts
// re-exports these, so its readers are unchanged.
import type { FamilyId } from './eventfamily';

export interface DeniedEntry {
  id: string;
  name: string;
  list: string; // which list it is on
  country?: string;
}
export interface DeniedList {
  id: string;
  label: string;
  simulated: boolean;
  entries: DeniedEntry[];
}
/** Made-up names for the sandbox. Not a sanctions list. */
export const sampleDeniedList: DeniedList = {
  id: 'sample-denied',
  label: 'Sample denied-party list (made-up names, not a real list)',
  simulated: true,
  entries: [
    { id: 'sd1', name: 'Meridian Crest Trading FZE', list: 'Sample list A', country: 'AE' },
    { id: 'sd2', name: 'Volkhov Industrial Supply', list: 'Sample list A' },
    { id: 'sd3', name: 'Harbour Lantern Shipping Co', list: 'Sample list B', country: 'SG' },
    { id: 'sd4', name: 'Tavish & Rowe Components', list: 'Sample list B' },
  ],
};

export type ComplianceEvent = { type: 'COMPLIANCE_CLEARED'; sid: string; key: string; reason: string };

/** Security-pack family of each ComplianceEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const COMPLIANCE_EVENT_FAMILY: Record<ComplianceEvent['type'], FamilyId> = {
  COMPLIANCE_CLEARED: 'reference',
};

const COUNTRY: Record<string, string> = { india: 'IN', 'united arab emirates': 'AE', uae: 'AE', singapore: 'SG', china: 'CN', 'peoples republic of china': 'CN', germany: 'DE', netherlands: 'NL', 'united states': 'US', usa: 'US', 'united states of america': 'US' };
export const countryCode = (text: string): string | null => {
  const t = text.trim();
  if (/^[A-Z]{2}$/.test(t)) return t;
  return COUNTRY[t.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()] ?? null;
};
