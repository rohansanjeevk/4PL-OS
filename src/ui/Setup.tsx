import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, LOCATIONS, PARTIES, PARTY, isBuiltin, type Client, type Location, type Party } from '@/kernel/ref';
import { refId } from '@/kernel/work';
import { useUi } from './Shell';
import { Btn, cx } from './bits';
import { allLanes } from '@/kernel/lanes';
import { LaneBook } from './LaneSetup';
import { Loading, SheetImport } from './screens';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const KIND_LABEL: Record<Party['kind'], string> = { ocean: 'Ocean carrier', air: 'Airline', road: 'Road haulier', warehouse: 'Warehouse' };
const PLACE_LABEL: Record<Location['kind'], string> = { port: 'Port', airport: 'Airport', dc: 'Distribution centre', plant: 'Plant', customer: 'Customer site' };

function AddClient({ compact }: { compact?: boolean }) {
  const k = useKernel();
  const [name, setName] = useState('');
  const [short, setShort] = useState('');
  const [sla, setSla] = useState('standard');
  const [busy, setBusy] = useState(false);
  const ok = name.trim().length >= 2;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ok || busy) return;
        setBusy(true);
        try {
          const n = name.trim();
          await k.saveClient({ id: refId(n, (id) => !!CLIENT[id]), name: n, short: (short.trim() || n.split(/\s+/)[0]).slice(0, 18), sla });
          setName('');
          setShort('');
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="text-[12px] text-muted">
        Client name
        <input className={cx(field, 'mt-0.5 block w-56')} value={name} onChange={(e) => setName(e.target.value)} placeholder="Registered name" />
      </label>
      <label className="text-[12px] text-muted">
        Short name
        <input className={cx(field, 'mt-0.5 block w-32')} value={short} onChange={(e) => setShort(e.target.value)} placeholder="As shown in lists" />
      </label>
      <label className="text-[12px] text-muted">
        Service level
        <select className={cx(field, 'mt-0.5 block')} value={sla} onChange={(e) => setSla(e.target.value)}>
          <option value="standard">Standard</option>
          <option value="premium">Premium (tighter clocks)</option>
        </select>
      </label>
      <Btn kind="solid" type="submit" disabled={!ok || busy || !k.canWrite}>
        {busy ? 'Adding…' : compact ? 'Add' : 'Add client'}
      </Btn>
    </form>
  );
}

/** First run of the live workspace: what a team needs before real work can start. */
export function LiveSetup() {
  const k = useKernel();
  const ui = useUi();
  const clients = k.customRef.clients.filter((c) => !c.removed);
  const hasCards = k.rateCards.size > 0;
  const Step = ({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) => (
    <li className="flex gap-3 border-b border-line py-4 last:border-b-0">
      <span className={cx('tnum mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold', done ? 'bg-okbg text-ok' : 'bg-hover text-muted')} aria-label={done ? 'Done' : 'To do'}>
        {done ? '✓' : n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold">{title}</div>
        <div className="mt-1 space-y-2 text-[12.5px]">{children}</div>
      </div>
    </li>
  );
  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-line bg-raise px-6 py-4">
        <div className="text-[12px] font-medium text-ok">Live workspace</div>
        <h1 className="text-[20px] font-semibold leading-tight">Set up your live workspace</h1>
        <p className="mt-1 max-w-[80ch] text-[12.5px] text-muted">
          This book holds only what your team brings in. The simulator is off here and nothing simulated is shown. To practise or run the guided demo, switch to Sandbox at the top right; the two never mix.
        </p>
      </div>
      <ol className="max-w-[900px] px-6">
        <Step n={1} done={clients.length > 0} title="Add the clients you work for">
          {clients.length > 0 && (
            <p>
              {clients.map((c) => c.short).join(', ')} <span className="text-muted">· {clients.length} added</span>
            </p>
          )}
          <AddClient />
        </Step>
        <Step n={2} done={k.customRef.parties.length + k.customRef.locations.length > 0} title="Check your carriers and places">
          <p className="text-muted">
            {PARTIES.length} carriers and partners and {LOCATIONS.length} ports, airports and sites are built in. Add the ones you use that are missing.
          </p>
          <Btn kind="line" onClick={() => ui.go('network')}>
            Open master data
          </Btn>
        </Step>
        <Step n={3} done={k.customRef.lanes.some((l) => !l.removed)} title="Define your lanes">
          <p className="text-muted">The routes you run, leg by leg, with planned transit hours. Orders are planned on them and clients ask for quotes on them. The live workspace starts with none. Add them in Master data → Lanes.</p>
          <Btn kind="line" onClick={() => ui.go('network')}>
            Open master data
          </Btn>
        </Step>
        <Step n={4} done={k.list.length > 0 || k.orders.size > 0} title="Bring in your shipments">
          <p className="text-muted">Register freight that is already booked, with its real references and planned dates. Or start earlier, from a client order, and tender it to carriers. Once a shipment exists, Intake matches carrier documents, emails and spreadsheets to it by reference.</p>
          <div className="flex flex-wrap gap-2">
            <Btn kind="solid" disabled={!clients.length} onClick={ui.newShipment}>
              New shipment
            </Btn>
            <Btn kind="line" disabled={!clients.length} onClick={() => ui.go('orders')}>
              Start from an order
            </Btn>
            {!clients.length && <span className="self-center text-muted">Add a client first.</span>}
          </div>
        </Step>
        <Step n={5} done={hasCards} title="Publish your contracted rates">
          <p className="text-muted">Freight audit checks every carrier invoice against these. You can do this later; invoices wait in review until a rate applies.</p>
          <Btn kind="line" onClick={() => ui.go('audit')}>
            Open freight audit
          </Btn>
        </Step>
      </ol>
    </div>
  );
}

/** Clients, carriers and places a team has added, in the workspace it is in. */
export function MasterData() {
  const k = useKernel();
  const [tab, setTab] = useState<'clients' | 'parties' | 'places' | 'lanes'>('clients');
  const [importing, setImporting] = useState(false);
  const live = k.workspace === 'live';
  const [p, setP] = useState({ name: '', kind: 'road' as Party['kind'], code: '' });
  const [l, setL] = useState({ name: '', code: '', kind: 'dc' as Location['kind'], country: '', lat: '', lon: '' });
  const lat = Number(l.lat),
    lon = Number(l.lon);
  const placeOk = l.name.trim().length >= 2 && /^[A-Za-z]{2}$/.test(l.country.trim()) && l.lat !== '' && l.lon !== '' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const head = 'border-b border-line px-3 py-1.5 text-left text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line px-3 py-1.5';
  const Tag = ({ builtin }: { builtin: boolean }) => <span className={cx('rounded-[3px] px-1.5 py-0.5 text-[11px]', builtin ? 'bg-hover text-muted' : 'bg-okbg text-ok')}>{builtin ? (live ? 'Built in' : 'Sample') : 'Added by the team'}</span>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="border-b border-line bg-raise px-4 py-3">
        <h1 className="text-[16px] font-semibold">Master data · {live ? 'Live' : 'Sandbox'}</h1>
        <p className="mt-0.5 max-w-[95ch] text-[12.5px] text-muted">
          The clients, carriers and places this workspace works with. What you add here appears in every list and filter, and is kept as events like everything else. {live ? 'The sample shippers are not offered in Live.' : 'The sample shippers and carriers stay available in the sandbox.'}
        </p>
        <div className="mt-2 flex overflow-hidden rounded-[4px] border border-line text-[12.5px]" style={{ width: 'fit-content' }}>
          {(
            [
              ['clients', `Clients (${CLIENTS.length})`],
              ['parties', `Carriers and partners (${PARTIES.length})`],
              ['places', `Places (${LOCATIONS.length})`],
              ['lanes', `Lanes (${allLanes().length})`],
            ] as const
          ).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} className={cx('h-[26px] px-2.5', tab === id ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {label}
            </button>
          ))}
        </div>
        <div className="mt-2">
          <Btn kind={importing ? 'solid' : 'line'} disabled={!k.can('REF_CLIENT_SET')} title={k.can('REF_CLIENT_SET') ? 'Clients, carriers and sites from Excel or CSV, checked row by row first' : 'Needs an admin'} onClick={() => setImporting(!importing)}>
            {importing ? 'Close the import' : 'Import from Excel'}
          </Btn>
        </div>
      </div>
      {importing && (
        <div className="border-b border-line" aria-label="Import from Excel" role="region">
          <Loading>
            <SheetImport kinds={['clients', 'parties', 'sites']} initial={tab === 'places' ? 'sites' : tab === 'lanes' ? 'clients' : tab} />
          </Loading>
        </div>
      )}

      {tab === 'lanes' && <LaneBook />}

      {tab === 'clients' && (
        <div>
          <div className="border-b border-line px-4 py-3">
            <AddClient compact />
          </div>
          {CLIENTS.length === 0 ? (
            <p className="px-4 py-4 text-[12.5px] text-muted">No clients yet. Add the first one above.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr>
                  <th className={head}>Client</th>
                  <th className={head}>Short name</th>
                  <th className={head}>Service level</th>
                  <th className={head}>Source</th>
                  <th className={head} />
                </tr>
              </thead>
              <tbody>
                {CLIENTS.map((c: Client) => (
                  <tr key={c.id}>
                    <td className={cell}>
                      {c.name} <span className="mono text-[11.5px] text-faint">{c.id}</span>
                    </td>
                    <td className={cell}>{c.short}</td>
                    <td className={cell}>{c.sla === 'premium' ? 'Premium' : 'Standard'}</td>
                    <td className={cell}>
                      <Tag builtin={isBuiltin.client(c.id)} />
                    </td>
                    <td className={cx(cell, 'text-right')}>
                      {!isBuiltin.client(c.id) && (
                        <Btn disabled={!k.canWrite} onClick={() => k.saveClient(c, true)} title="Takes it out of lists. Existing shipments keep the name.">
                          Remove
                        </Btn>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'parties' && (
        <div>
          <form
            className="flex flex-wrap items-end gap-2 border-b border-line px-4 py-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const n = p.name.trim();
              if (n.length < 2) return;
              const code = (p.code.trim() || refId(n, () => false)).toUpperCase().slice(0, 14);
              await k.saveParty({ id: refId(code, (id) => !!PARTY[id]), name: n, kind: p.kind, code, feed: 'Manual / email' });
              setP({ ...p, name: '', code: '' });
            }}
          >
            <label className="text-[12px] text-muted">
              Name
              <input className={cx(field, 'mt-0.5 block w-56')} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
            </label>
            <label className="text-[12px] text-muted">
              Type
              <select className={cx(field, 'mt-0.5 block')} value={p.kind} onChange={(e) => setP({ ...p, kind: e.target.value as Party['kind'] })}>
                {(Object.keys(KIND_LABEL) as Party['kind'][]).map((x) => (
                  <option key={x} value={x}>
                    {KIND_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-muted">
              Code (SCAC, IATA prefix or your own)
              <input className={cx(field, 'mono mt-0.5 block w-36')} value={p.code} onChange={(e) => setP({ ...p, code: e.target.value })} placeholder="Optional" />
            </label>
            <Btn kind="solid" type="submit" disabled={p.name.trim().length < 2 || !k.canWrite}>
              Add
            </Btn>
          </form>
          <table className="w-full text-[13px]">
            <thead>
              <tr>
                <th className={head}>Name</th>
                <th className={head}>Type</th>
                <th className={head}>Code</th>
                <th className={head}>Status data arrives as</th>
                <th className={head}>Source</th>
                <th className={head} />
              </tr>
            </thead>
            <tbody>
              {[...PARTIES]
                .sort((a, b) => Number(isBuiltin.party(a.id)) - Number(isBuiltin.party(b.id)) || a.name.localeCompare(b.name))
                .map((x) => (
                  <tr key={x.id}>
                    <td className={cell}>{x.name}</td>
                    <td className={cell}>{KIND_LABEL[x.kind]}</td>
                    <td className={cx(cell, 'mono text-[12px]')}>{x.code}</td>
                    <td className={cell}>{x.feed}</td>
                    <td className={cell}>
                      <Tag builtin={isBuiltin.party(x.id)} />
                    </td>
                    <td className={cx(cell, 'text-right')}>
                      {!isBuiltin.party(x.id) && (
                        <Btn disabled={!k.canWrite} onClick={() => k.saveParty(x, true)}>
                          Remove
                        </Btn>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'places' && (
        <div>
          <form
            className="flex flex-wrap items-end gap-2 border-b border-line px-4 py-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!placeOk) return;
              const n = l.name.trim();
              const code = (l.code.trim() || refId(n, () => false)).toUpperCase().slice(0, 14);
              await k.saveLocation({ id: refId(code, (id) => !!LOC[id]), name: n, code, kind: l.kind, country: l.country.trim().toUpperCase(), lat, lon, tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
              setL({ ...l, name: '', code: '', lat: '', lon: '' });
            }}
          >
            <label className="text-[12px] text-muted">
              Name
              <input className={cx(field, 'mt-0.5 block w-52')} value={l.name} onChange={(e) => setL({ ...l, name: e.target.value })} />
            </label>
            <label className="text-[12px] text-muted">
              Type
              <select className={cx(field, 'mt-0.5 block')} value={l.kind} onChange={(e) => setL({ ...l, kind: e.target.value as Location['kind'] })}>
                {(Object.keys(PLACE_LABEL) as Location['kind'][]).map((x) => (
                  <option key={x} value={x}>
                    {PLACE_LABEL[x]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-muted">
              Code
              <input className={cx(field, 'mono mt-0.5 block w-28')} value={l.code} onChange={(e) => setL({ ...l, code: e.target.value })} placeholder="UN/LOCODE, IATA" />
            </label>
            <label className="text-[12px] text-muted">
              Country
              <input className={cx(field, 'mono mt-0.5 block w-14')} value={l.country} onChange={(e) => setL({ ...l, country: e.target.value })} placeholder="IN" maxLength={2} />
            </label>
            <label className="text-[12px] text-muted">
              Latitude
              <input className={cx(field, 'tnum mt-0.5 block w-24')} value={l.lat} onChange={(e) => setL({ ...l, lat: e.target.value })} placeholder="19.08" inputMode="decimal" />
            </label>
            <label className="text-[12px] text-muted">
              Longitude
              <input className={cx(field, 'tnum mt-0.5 block w-24')} value={l.lon} onChange={(e) => setL({ ...l, lon: e.target.value })} placeholder="72.88" inputMode="decimal" />
            </label>
            <Btn kind="solid" type="submit" disabled={!placeOk || !k.canWrite}>
              Add
            </Btn>
            <span className="self-center text-[12px] text-muted">Position is used for the globe, distances and emissions. Times are shown in this browser's time zone for places you add.</span>
          </form>
          <table className="w-full text-[13px]">
            <thead>
              <tr>
                <th className={head}>Place</th>
                <th className={head}>Type</th>
                <th className={head}>Code</th>
                <th className={head}>Country</th>
                <th className={head}>Source</th>
                <th className={head} />
              </tr>
            </thead>
            <tbody>
              {[...LOCATIONS]
                .sort((a, b) => Number(isBuiltin.location(a.id)) - Number(isBuiltin.location(b.id)) || a.name.localeCompare(b.name))
                .map((x) => (
                  <tr key={x.id}>
                    <td className={cell}>{x.name}</td>
                    <td className={cell}>{PLACE_LABEL[x.kind]}</td>
                    <td className={cx(cell, 'mono text-[12px]')}>{x.code}</td>
                    <td className={cell}>{x.country}</td>
                    <td className={cell}>
                      <Tag builtin={isBuiltin.location(x.id)} />
                    </td>
                    <td className={cx(cell, 'text-right')}>
                      {!isBuiltin.location(x.id) && (
                        <Btn disabled={!k.canWrite} onClick={() => k.saveLocation(x, true)}>
                          Remove
                        </Btn>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
