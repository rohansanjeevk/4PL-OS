// Invented VAHAN/Sarathi-style records, NOT real ULIP formats. Sandbox review only; no network or writes.
import { evtId } from './ids';
import { dateFormat } from './intl';
import type { LoadState } from './orders';
import type { Workspace } from './work';

export const VEHICLE_DOCS = ['registration', 'fitness', 'insurance', 'permit', 'tax'] as const;
export type VehicleDoc = (typeof VEHICLE_DOCS)[number];
export interface PracticeVehicle { simulated: true; plate: string; validity: Record<VehicleDoc, string> }
export interface PracticeLicence { simulated: true; licence: string; validThrough: string }
/** An explicit practice assignment is required: the current booked leg has no driver licence field. */
export interface PracticeDriverAssignment { simulated: true; loadId: string; legSeq: number; licence: string }
export interface PracticeDocFinding { id: string; loadId: string; legSeq: number; document: VehicleDoc | 'licence'; reference: string; validThrough: string; deliveryDate: string; reason: string; simulated: true }
/** Evidence that a specific simulated document was actually compared with the planned delivery date. */
export interface PracticeDocChecked { loadId: string; legSeq: number; document: VehicleDoc | 'licence'; reference: string }
const object = (v: unknown): Record<string, unknown> | undefined => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
const identifier = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9-]{3,60}$/.test(v);
function sandbox(ws: Workspace) { if (ws !== 'sandbox') throw new Error('Road document practice is available only in the sandbox.'); }
/** A date is inclusive of its last calendar day. */
function validDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const y = +v.slice(0, 4), m = +v.slice(5, 7), d = +v.slice(8, 10), dt = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
export function roadDocumentPracticeSamples(ws: Workspace) {
  sandbox(ws);
  return { simulated: true as const, notice: 'Invented practice format; not a real ULIP response.', vehicle: JSON.stringify([{ simulated: true, plate: 'SIM-TRUCK-01', validity: { registration: '2027-02-01', fitness: '2026-12-28', insurance: '2027-02-01', permit: '2027-02-01', tax: '2027-02-01' } }]), licence: JSON.stringify([{ simulated: true, licence: 'SIM-DL-01', validThrough: '2026-12-29' }]) };
}
function parse(ws: Workspace, raw: string) {
  sandbox(ws);
  if (new TextEncoder().encode(raw).length > 1_000_000) return { error: 'Practice file is too large.', rows: [] as unknown[] };
  try { const rows: unknown = JSON.parse(raw); if (Array.isArray(rows) && rows.length > 0 && rows.length <= 500) return { rows }; } catch { /* reported below */ }
  return { error: 'Expected 1 to 500 practice records in a JSON array.', rows: [] as unknown[] };
}
export function readPracticeVehicles(ws: Workspace, raw: string) {
  const input = parse(ws, raw), records: PracticeVehicle[] = [], refused: { index: number; reason: string }[] = [];
  const keys = input.rows.map(v => object(v)?.plate);
  input.rows.forEach((v, index) => {
    const x = object(v), validity = object(x?.validity), plate = x?.plate;
    if (x?.simulated !== true || !identifier(plate) || keys.filter(k => k === plate).length !== 1 || !validity || VEHICLE_DOCS.some(k => !validDate(validity[k]))) { refused.push({ index: index + 1, reason: 'A unique simulated plate and all five valid expiry dates are required.' }); return; }
    records.push({ simulated: true, plate, validity: Object.fromEntries(VEHICLE_DOCS.map(k => [k, validity[k]])) as Record<VehicleDoc, string> });
  });
  return { simulated: true as const, records, refused, ...(input.error ? { error: input.error } : {}) };
}
export function readPracticeLicences(ws: Workspace, raw: string) {
  const input = parse(ws, raw), records: PracticeLicence[] = [], refused: { index: number; reason: string }[] = [];
  const keys = input.rows.map(v => object(v)?.licence);
  input.rows.forEach((v, index) => {
    const x = object(v), licence = x?.licence;
    if (x?.simulated !== true || !identifier(licence) || keys.filter(k => k === licence).length !== 1 || !validDate(x.validThrough)) { refused.push({ index: index + 1, reason: 'A unique simulated licence and valid expiry date are required.' }); return; }
    records.push({ simulated: true, licence, validThrough: x.validThrough });
  });
  return { simulated: true as const, records, refused, ...(input.error ? { error: input.error } : {}) };
}
/** Compare dates in India: an expiry date remains valid through the whole named calendar day. */
function deliveryDay(at: number): string | undefined {
  if (!Number.isFinite(at) || Math.abs(at) > 8640000000000000) return;
  const parts = dateFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (type: string) => parts.find(p => p.type === type)?.value;
  const day = `${get('year')}-${get('month')}-${get('day')}`;
  return validDate(day) ? day : undefined;
}
export function checkPracticeRoadDocuments(ws: Workspace, loads: readonly LoadState[], vehicles: readonly PracticeVehicle[], licences: readonly PracticeLicence[], assignments: readonly PracticeDriverAssignment[]) {
  sandbox(ws);
  const out: { simulated: true; findings: PracticeDocFinding[]; checked: PracticeDocChecked[]; refused: { loadId: string; legSeq: number; reason: string }[] } = { simulated: true, findings: [], checked: [], refused: [] };
  for (const load of loads) {
    if (!load.simulated || load.status !== 'Booked') continue;
    for (const leg of load.legs.filter(l => l.mode === 'road')) {
      const no = (reason: string) => out.refused.push({ loadId: load.id, legSeq: leg.seq, reason });
      const day = deliveryDay(load.plannedDelivery), plate = leg.accepted?.vehicle;
      if (!day || leg.accepted?.status !== 'accepted') { no('A booked road leg needs an accepted tender and planned delivery date.'); continue; }
      if (loads.filter(l => l.id === load.id).length !== 1 || load.legs.filter(l => l.seq === leg.seq).length !== 1) { no('The booked load and leg must be unique.'); continue; }
      const add = (document: VehicleDoc | 'licence', reference: string, validThrough: string) => {
        out.checked.push({ loadId: load.id, legSeq: leg.seq, document, reference });
        if (validThrough < day) out.findings.push({ id: evtId('roaddocpractice', JSON.stringify([load.id, leg.seq, document, reference, validThrough, day])), loadId: load.id, legSeq: leg.seq, document, reference, validThrough, deliveryDate: day, reason: `${document} expires ${validThrough}, before planned delivery ${day} (India date).`, simulated: true });
      };
      if (!identifier(plate)) no('The accepted tender needs an explicit truck plate.');
      else {
        const vs = vehicles.filter(v => v.simulated === true && v.plate === plate);
        if (vs.length !== 1 || VEHICLE_DOCS.some(k => !validDate(vs[0]?.validity?.[k]))) no('One complete matching simulated vehicle record is required.');
        else for (const doc of VEHICLE_DOCS) add(doc, plate, vs[0].validity[doc]);
      }
      const ds = assignments.filter(a => a.simulated === true && a.loadId === load.id && a.legSeq === leg.seq);
      if (ds.length !== 1 || !identifier(ds[0].licence)) { no('One explicit simulated driver assignment is required.'); continue; }
      const dl = licences.filter(l => l.simulated === true && l.licence === ds[0].licence);
      if (dl.length !== 1 || !validDate(dl[0].validThrough)) { no('One matching simulated licence with its expiry is required.'); continue; }
      add('licence', dl[0].licence, dl[0].validThrough);
    }
  }
  return out;
}
