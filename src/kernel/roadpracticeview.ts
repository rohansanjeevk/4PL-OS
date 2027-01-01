// A read-only view of explicitly supplied simulated road document records, through the sources seam.
import { sources } from './sources';
import type { LoadState } from './orders';
import type { Workspace } from './work';

type DocumentName = 'registration' | 'fitness' | 'insurance' | 'permit' | 'tax' | 'licence';
export interface RoadDocumentRow { document: DocumentName; validThrough?: string; status: 'covered' | 'warning' | 'not checked'; reason?: string }
export interface RoadDocumentLeg { seq: number; rows: RoadDocumentRow[]; refused: string[] }
const vehicleDocs: DocumentName[] = ['registration', 'fitness', 'insurance', 'permit', 'tax'];

export async function roadPracticeView(ws: Workspace, load: LoadState, vehicleText: string, licenceText: string, drivers: Record<number, string>): Promise<{ legs: RoadDocumentLeg[]; errors: string[] }> {
  if (ws !== 'sandbox' || !load.simulated || load.status !== 'Booked') return { legs: [], errors: ['This check is available only for booked simulated loads in the sandbox.'] };
  const m = await sources.practiceRoadDocuments.load(); // on demand (#2123)
  const vehicles = m.readPracticeVehicles(ws, vehicleText);
  const licences = m.readPracticeLicences(ws, licenceText);
  const assignments = Object.entries(drivers).filter(([, licence]) => licence.trim()).map(([seq, licence]) => ({ simulated: true as const, loadId: load.id, legSeq: Number(seq), licence: licence.trim() }));
  const checked = m.checkPracticeRoadDocuments(ws, [load], vehicles.records, licences.records, assignments);
  const errors = [vehicles.error, licences.error, ...vehicles.refused.map(r => `Vehicle record ${r.index}: ${r.reason}`), ...licences.refused.map(r => `Licence record ${r.index}: ${r.reason}`)].filter((s): s is string => !!s);
  const legs = load.legs.filter(l => l.mode === 'road').map(leg => {
    const refused = checked.refused.filter(r => r.loadId === load.id && r.legSeq === leg.seq).map(r => r.reason);
    const vs = vehicles.records.filter(v => v.plate === leg.accepted?.vehicle);
    const ds = licences.records.filter(d => d.licence === (drivers[leg.seq] ?? '').trim());
    const vehicle = vs.length === 1 ? vs[0] : undefined, licence = ds.length === 1 ? ds[0] : undefined;
    const rows = [...vehicleDocs, 'licence' as const].map(document => {
      const validThrough = document === 'licence' ? licence?.validThrough : vehicle?.validity[document];
      const finding = checked.findings.find(f => f.legSeq === leg.seq && f.document === document);
      const reference = document === 'licence' ? licence?.licence : vehicle?.plate;
      const wasChecked = checked.checked.some(c => c.loadId === load.id && c.legSeq === leg.seq && c.document === document && c.reference === reference);
      return { document, validThrough, status: finding ? 'warning' as const : wasChecked ? 'covered' as const : 'not checked' as const, ...(finding ? { reason: finding.reason } : {}) };
    });
    return { seq: leg.seq, rows, refused };
  });
  return { legs, errors };
}
