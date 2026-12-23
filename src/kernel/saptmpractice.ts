// Synthetic SAP TM FreightOrder OData V4 practice reader; no network or writes.
import type { LoadState } from './orders';
import type { Workspace } from './work';

const str = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0 && s.length <= 200;
const norm = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('SAP TM practice is available only in the sandbox.'); }
export function sapTmPracticeSample(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, text: JSON.stringify({ value: [{ TransportationOrderUUID: '11111111-1111-4111-8111-111111111111', TransportationOrder: 'SAMPLE-LOAD', TransportationOrderType: 'SFO1', TransportationMode: '01', Carrier: 'SAMPLE-CARRIER' }] }) };
}
export function readSapTmPractice(ws: Workspace, raw: string, loads: readonly LoadState[]) {
  sandbox(ws);
  const result: { simulated: true; candidates: { loadId: string; reference: string; uuid: string; orderType: string; transportationMode: string; carrier?: string; simulated: true }[]; refused: { index: number; reason: string }[]; error?: string } = { simulated: true, candidates: [], refused: [] };
  const fail = (error: string) => ({ ...result, error });
  if (new TextEncoder().encode(raw).length > 1_000_000) return fail('Payload exceeds the practice size limit.');
  let p: unknown; try { p = JSON.parse(raw); } catch { return fail('Invalid JSON.'); }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return fail('Expected an OData response object.');
  const response = p as Record<string, unknown>;
  if (response['@odata.nextLink'] != null) return fail('Incomplete paged responses are refused.');
  const rows = Array.isArray(response.value) ? response.value : response.TransportationOrder != null ? [response] : [];
  if (!rows.length || rows.length > 500) return fail('Expected 1 to 500 freight orders.');
  const seen = new Set<string>();
  rows.forEach((value, index) => {
    const refuse = (reason: string) => result.refused.push({ index: index + 1, reason });
    if (!value || typeof value !== 'object' || Array.isArray(value)) return refuse('Freight order must be an object.');
    const r = value as Record<string, unknown>;
    if (!str(r.TransportationOrder) || !norm(r.TransportationOrder) || !str(r.TransportationOrderUUID) || !/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(r.TransportationOrderUUID) || !str(r.TransportationOrderType) || !str(r.TransportationMode)) return refuse('Order reference, UUID, type and transportation mode are required.');
    if (r.Carrier != null && r.Carrier !== '' && !str(r.Carrier)) return refuse('Carrier must be text when supplied.');
    const key = norm(r.TransportationOrder), id = r.TransportationOrderUUID.toLowerCase();
    if (seen.has(key) || seen.has(id)) return refuse('Duplicate order reference or UUID.');
    seen.add(key); seen.add(id);
    const hits = loads.filter(l => norm(l.ref) === key);
    if (hits.length !== 1 || !hits[0].simulated) return refuse('Freight order does not uniquely match a simulated load.');
    result.candidates.push({ loadId: hits[0].id, reference: r.TransportationOrder, uuid: r.TransportationOrderUUID, orderType: r.TransportationOrderType, transportationMode: r.TransportationMode, ...(str(r.Carrier) ? { carrier: r.Carrier } : {}), simulated: true });
  });
  return result;
}
