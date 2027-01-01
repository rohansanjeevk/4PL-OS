import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTIES } from '@/kernel/ref';
import { factorKey, factorLabel, filterFactors, projectFactors, validFactor, type Factor, type FactorQueue } from '@/kernel/carbonfactors';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

const field = 'block w-full rounded border border-line bg-bg px-2 py-1 text-ink';

export function CarbonFactors() {
  const k = useKernel();
  const rows = useMemo(() => projectFactors(k.events, k.mode), [k.events, k.mode]);
  const [mode, setMode] = useState<Factor['mode']>('road');
  const [carrier, setCarrier] = useState('');
  const [message, setMessage] = useState('');
  const [queue, setQueue] = useState<FactorQueue>('all');
  const queueOptions: readonly QueueOption<FactorQueue>[] = [
    ['carrier', 'Carrier figures', 'Queue: carrier emission factors', filterFactors(rows, 'carrier').length],
    ['glec', 'GLEC defaults', 'Queue: GLEC default emission factors', filterFactors(rows, 'glec').length],
    ['road', 'Road', 'Queue: road emission factors', filterFactors(rows, 'road').length],
    ['ocean', 'Container ship', 'Queue: container ship emission factors', filterFactors(rows, 'ocean').length],
    ['air', 'Air', 'Queue: air emission factors', filterFactors(rows, 'air').length],
    ['all', 'All factors', 'Queue: every emission factor', filterFactors(rows, 'all').length],
  ];
  const shown = queueShown(rows, filterFactors(rows, queue), queueOptions.map(([, , , count]) => count));
  const admin = k.mode === 'local' && k.can('EMISSION_FACTOR_SET');
  const save = async (row: Factor, removed = false) => {
    if (!validFactor(row)) {
      setMessage('Check the source, version, month, factor and matching fields.');
      return false;
    }
    const clean = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined)) as Factor;
    await k.record({ type: 'EMISSION_FACTOR_SET', row: clean, removed }, 'co2factor', String(Date.now()));
    setMessage(removed ? 'Factor removed.' : 'Factor saved.');
    return true;
  };
  return (
    <details className="border-b border-line p-4 text-[12.5px]">
      <summary className="cursor-pointer font-semibold">Emission factors · {rows.length} saved</summary>
      {k.mode !== 'local' && <p className="my-2 text-muted">Factor entry is available only in local storage until shared permissions are enforced.</p>}
      <p className="my-2 text-muted">Estimates use current rows, including for earlier shipments. Carrier figures take priority. Without a match the estimate uses an indicative mode factor and a simulated carrier index.</p>
      {!!rows.length && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={rows.length} shown={shown.length} groupLabel="Emission factors queue" countTestId="emission-factors-queue-count" className="mt-2" />
      )}
      {!!rows.length && !shown.length && <p className="my-2 text-muted">No factors in this queue.</p>}
      {shown.map(row => (
        <div key={factorKey(row)} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
          <span>{row.mode} · {factorLabel(row)} · {row.grams} g CO2e per tonne-km</span>
          {admin && <button className="min-h-[36px] px-1 underline sm:min-h-0" onClick={() => void save(row, true)}>Remove</button>}
        </div>
      ))}
      {admin && (
        <form className="mt-3" onSubmit={async e => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = new FormData(form);
          const get = (key: string) => String(data.get(key) ?? '').trim();
          const row: Factor = {
            mode, partyId: carrier || undefined, source: get('source'), version: get('version'), month: get('month'), grams: Number(get('grams')),
            vehicle: get('vehicle') || undefined, loadPct: get('loadPct') ? Number(get('loadPct')) : undefined,
            trade: get('trade').toUpperCase() || undefined, vesselTeu: get('vesselTeu') ? Number(get('vesselTeu')) : undefined,
            equipment: get('equipment') || undefined, aircraft: (get('aircraft') || undefined) as Factor['aircraft'],
          };
          if (await save(row)) { form.reset(); setMode('road'); setCarrier(''); }
        }}>
          <p>Enter only figures you have permission to use. Give the source table and row or carrier document. Saving the same combination replaces its figure.</p>
          <div className="my-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            <label>Mode<select className={field} value={mode} onChange={e => { setMode(e.target.value as Factor['mode']); setCarrier(''); }}>
              <option value="road">Road</option><option value="ocean">Container ship</option><option value="air">Air</option>
            </select></label>
            <label>Figure from<select className={field} value={carrier} onChange={e => setCarrier(e.target.value)}>
              <option value="">GLEC default</option>
              {PARTIES.filter(p => p.kind === mode).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></label>
            <label>Well-to-wheel g CO2e per tonne-km<input className={field} name="grams" type="number" min="0" step="any" required /></label>
            <label>Source and row<input className={field} name="source" required maxLength={160} /></label>
            <label>Version number<input className={field} key={carrier} name="version" placeholder="3.3" pattern="[0-9]+([.][0-9]+)*" required /></label>
            <label>Publication month<input className={field} name="month" type="month" required /></label>
          </div>
          <p>Leave matching fields blank for averages. Only recorded details count. The closest load or ship capacity wins among equally specific matches.</p>
          <div key={mode} className="my-2 grid gap-2 sm:grid-cols-3">
            {mode === 'road' ? <>
              <label>Truck class or equipment<input className={field} name="vehicle" /></label>
              <label>Load (%)<input className={field} name="loadPct" type="number" step="any" min="0" max="100" /></label>
            </> : mode === 'ocean' ? <>
              <label>Trade (e.g. IN-DE)<input className={field} name="trade" /></label>
              <label>Ship capacity (TEU)<input className={field} name="vesselTeu" type="number" min="1" /></label>
              <label>Equipment (e.g. 40HC)<input className={field} name="equipment" /></label>
            </> : <label>Aircraft<select className={field} name="aircraft"><option value="">Any</option><option value="freighter">Freighter</option><option value="belly">Belly cargo</option></select></label>}
          </div>
          <button className="rounded bg-ink px-3 py-1 text-bg" type="submit">Save factor</button>
          <span className="ml-2" role="status">{message}</span>
        </form>
      )}
    </details>
  );
}
