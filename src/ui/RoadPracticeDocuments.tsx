import { useEffect, useState } from 'react';
import { sources } from '@/kernel/sources';
import { roadPracticeView } from '@/kernel/roadpracticeview';
import type { LoadState } from '@/kernel/orders';

/** Mounted only for a booked simulated load in the sandbox. No records are saved. */
export function RoadPracticeDocuments({ load }: { load: LoadState }) {
  const [vehicles, setVehicles] = useState('');
  const [licences, setLicences] = useState('');
  const [drivers, setDrivers] = useState<Record<number, string>>({});
  const [view, setView] = useState<Awaited<ReturnType<typeof roadPracticeView>>>({ legs: [], errors: [] });
  // the practice reader loads on demand (#2123), so the sample arrives after this section mounts
  useEffect(() => {
    let live = true;
    void sources.practiceRoadDocuments.load().then((m) => {
      if (!live) return;
      const sample = m.roadDocumentPracticeSamples('sandbox');
      setVehicles((v) => v || sample.vehicle);
      setLicences((v) => v || sample.licence);
    });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    let live = true;
    void roadPracticeView('sandbox', load, vehicles, licences, drivers).then((v) => { if (live) setView(v); });
    return () => { live = false; };
  }, [load, vehicles, licences, drivers]);
  return (
    <section className="border-b border-line bg-bg px-4 py-3" aria-label="Practice road document check">
      <h3 className="text-section font-semibold">Road documents (simulated)</h3>
      <p className="mt-1 text-small text-muted">Practice records only, not a real lookup. Match the vehicle plate and explicitly enter the driver’s practice licence for each leg. Nothing is saved or blocked.</p>
      <details className="mt-2 text-small"><summary className="cursor-pointer">Practice records</summary>
        <label className="mt-2 block">Vehicle records<textarea className="mt-1 h-20 w-full border border-line bg-raise p-1" value={vehicles} onChange={e => setVehicles(e.target.value)} aria-label="Simulated vehicle records" /></label>
        <label className="mt-2 block">Licence records<textarea className="mt-1 h-16 w-full border border-line bg-raise p-1" value={licences} onChange={e => setLicences(e.target.value)} aria-label="Simulated licence records" /></label>
      </details>
      {view.errors.map((error, i) => <p key={i} className="mt-1 text-small text-red">{error}</p>)}
      {view.legs.map(leg => <div key={leg.seq} className="mt-3 text-small">
        <div className="font-medium">Road leg {leg.seq} · truck {load.legs.find(l => l.seq === leg.seq)?.accepted?.vehicle || 'not provided'}</div>
        <label className="mt-1 block">Driver’s practice licence <input className="border border-line bg-raise px-1" value={drivers[leg.seq] ?? ''} onChange={e => setDrivers({ ...drivers, [leg.seq]: e.target.value })} aria-label={`Practice driver licence for leg ${leg.seq}`} /></label>
        {leg.refused.map((reason, i) => <p key={i} className="mt-1 text-amber">Not checked: {reason}</p>)}
        <ul className="mt-1 space-y-0.5">{leg.rows.map(row => <li key={row.document} className={row.status === 'warning' ? 'text-red' : 'text-muted'}>{row.document}: {row.validThrough ? `valid until ${row.validThrough}` : 'validity not provided'} · {row.status}{row.reason ? ` · ${row.reason}` : ''}</li>)}</ul>
      </div>)}
    </section>
  );
}
