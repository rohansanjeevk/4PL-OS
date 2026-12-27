// The ocean carriers' Track & Trace APIs (issue #95), all DCSA Track & Trace 2.2: GET <base>/events with
// equipmentReference= or transportDocumentReference=, returning a JSON array of events.
//
// A carrier is switched on only when its key is set as an Edge Function secret (CARRIER_<SCAC>_KEY). Its
// address and key header can be overridden (CARRIER_<SCAC>_URL, CARRIER_<SCAC>_HEADER). CMA CGM's are
// CONFIRMED (23 December, #95: the request this code makes returned 200 with the KeyId header). The others are
// UNVERIFIED: they come from public descriptions of each portal, and are to be checked against the portal's
// own documentation when the account is approved. Access as of 2026-12-27:
//   MAEU Maersk         developer.maersk.com, self-service with a company email; applied, awaiting approval
//   CMDU CMA CGM        api-portal.cma-cgm.com, public tier with an API key; approved 22 December, key set
//   HLCU Hapag-Lloyd    api-portal.hlag.com, customers and partners after review; not applied
//   ONEY ONE, MSCU MSC, EGLV Evergreen, HDMU HMM, YMLU Yang Ming, ZIMU ZIM: through each carrier; not applied
import type { DcsaEvent } from './dcsa';

export interface Carrier {
  scac: string;
  name: string;
  url: string; // the events endpoint
  header: string; // the header that carries the key
  /** a second header for carriers that issue an id and a secret (CARRIER_<SCAC>_SECRET) */
  secretHeader?: string;
  /** The carrier sends a vessel's arrival as ACT and PLN, never EST: read its latest PLN arrival (by
   *  eventCreatedDateTime) as the expected arrival, noted as the carrier's schedule (#1252). An EST, where one
   *  exists, still wins, and an actual is never overwritten. */
  plannedAsExpected?: boolean;
}

export const CARRIERS: Carrier[] = [
  { scac: 'MAEU', name: 'Maersk', url: 'https://api.maersk.com/track-and-trace-private/events', header: 'Consumer-Key' },
  { scac: 'CMDU', name: 'CMA CGM', url: 'https://apis.cma-cgm.net/operation/trackandtrace/v1/events', header: 'KeyId', plannedAsExpected: true }, // PVA/PVD come as PLN (#1252)
  { scac: 'HLCU', name: 'Hapag-Lloyd', url: 'https://api.hlag.com/hlag/external/v2/events/', header: 'X-IBM-Client-Id', secretHeader: 'X-IBM-Client-Secret' },
  { scac: 'ONEY', name: 'Ocean Network Express', url: '', header: 'apikey' },
  { scac: 'MSCU', name: 'MSC', url: '', header: 'Ocp-Apim-Subscription-Key' },
  { scac: 'EGLV', name: 'Evergreen', url: '', header: 'apikey' },
  { scac: 'HDMU', name: 'HMM', url: '', header: 'apikey' },
  { scac: 'YMLU', name: 'Yang Ming', url: '', header: 'apikey' },
  { scac: 'ZIMU', name: 'ZIM', url: '', header: 'apikey' },
];

export interface CarrierClient {
  carrier: Carrier;
  events(q: { kind: 'equipment' | 'document'; ref: string }, signal?: AbortSignal): Promise<DcsaEvent[]>;
}

export type CarrierEnv = Record<string, string | undefined>;

/** The carriers that are switched on in this environment, by SCAC. */
export function carrierClients(env: CarrierEnv, fetchImpl: typeof fetch = fetch): Map<string, CarrierClient> {
  const out = new Map<string, CarrierClient>();
  for (const c of CARRIERS) {
    const key = env[`CARRIER_${c.scac}_KEY`]?.trim();
    const url = (env[`CARRIER_${c.scac}_URL`]?.trim() || c.url).replace(/\/+$/, '');
    if (!key || !url) continue;
    const carrier: Carrier = { ...c, url, header: env[`CARRIER_${c.scac}_HEADER`]?.trim() || c.header };
    const secret = env[`CARRIER_${c.scac}_SECRET`]?.trim();
    out.set(c.scac, {
      carrier,
      async events(q, signal) {
        const p = new URLSearchParams({ [q.kind === 'equipment' ? 'equipmentReference' : 'transportDocumentReference']: q.ref, limit: '100' });
        const headers: Record<string, string> = { accept: 'application/json', [carrier.header]: key };
        if (carrier.secretHeader && secret) headers[carrier.secretHeader] = secret;
        const r = await fetchImpl(`${url}?${p}`, { headers, signal });
        if (r.status === 404) return []; // the carrier does not know this reference
        if (!r.ok) throw new Error(`${carrier.name} tracking ${r.status}`);
        const body = (await r.json()) as unknown;
        // DCSA 2.2 returns an array; tolerate a wrapper with an events list
        const list = Array.isArray(body) ? body : Array.isArray((body as { events?: unknown })?.events) ? (body as { events: unknown[] }).events : [];
        return list as DcsaEvent[];
      },
    });
  }
  return out;
}
