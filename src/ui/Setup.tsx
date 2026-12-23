import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { blocksRecorded, panOf, protectEvent, protectedClients } from '@/kernel/marketwall';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, LOCATIONS, PARTIES, PARTY, isBuiltin, type Client, type Location, type Party } from '@/kernel/ref';
import { refId } from '@/kernel/work';
import { useUi } from './Shell';
import { Btn, cx, PageHead, Waiting } from './bits';
import { allLanes } from '@/kernel/lanes';
import { LaneBook } from './LaneSetup';
import { GstEdit, gstSummary } from './GstEdit';
import { Loading, SheetImport } from './screens';
import { openTab } from './paths';
import { describePlace, kindFor, loadGazetteer, nearestPlace, searchPlaces, type Gazetteer, type Place } from '@/kernel/places';

// the map under the place form: MapLibre loads only when the Places tab is opened (#375)
const PlaceMap = lazy(() => import('./PlaceMap'));
// the product master (#462), loaded with the Items tab
const ProductMasterView = lazy(() => import('./ProductMaster'));
// the customs tariff and exemptions (#460), loaded with its tab
const TariffMasterView = lazy(() => import('./TariffMaster'));
// master data governance (#727), loaded with its tab
const MasterGovernanceView = lazy(() => import('./MasterGovernance').then((m) => ({ default: m.MasterGovernance })));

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
      <Btn busy={!!busy} kind="solid" type="submit" disabled={!ok || busy || !k.canWrite}>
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
      <div className="flex max-w-[900px] flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold">Quickest: one spreadsheet of your shipments</div>
          <p className="mt-0.5 text-[12.5px] text-muted">It adds the clients, carriers and places it names, and puts your freight on the map. Or go step by step below.</p>
        </div>
        <Btn kind="solid" onClick={() => (openTab('intake', 'connect'), ui.go('intake'))}>Connect your data</Btn>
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
  const [tab, setTab] = useState<'clients' | 'parties' | 'places' | 'lanes' | 'items' | 'tariff' | 'governance'>(() => {
    // the processes-hub card (#728) lands here: it leaves this flag before navigating
    try {
      if (sessionStorage.getItem('fourpl-master-tab') === 'governance') { sessionStorage.removeItem('fourpl-master-tab'); return 'governance'; }
    } catch { /* storage unavailable */ }
    return 'clients';
  });
  const [importing, setImporting] = useState(false);
  const [gstFor, setGstFor] = useState<string | null>(null); // the client or carrier whose GST details are open (#384)
  const live = k.workspace === 'live';
  const prot = useMemo(() => protectedClients(k.events), [k.events]);
  const blocks = useMemo(() => blocksRecorded(k.events), [k.events]);
  const [p, setP] = useState({ name: '', kind: 'road' as Party['kind'], code: '' });
  const [l, setL] = useState({ name: '', code: '', kind: 'dc' as Location['kind'], country: '', lat: '', lon: '', tz: '' });
  const lat = Number(l.lat),
    lon = Number(l.lon);
  // the place finder (#375): an offline list of towns, airports and seaports, loaded with the Places tab
  const [gaz, setGaz] = useState<Gazetteer | null>(null);
  const [gazError, setGazError] = useState('');
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState('');
  useEffect(() => {
    if (tab !== 'places' || gaz) return;
    loadGazetteer().then(setGaz, (e) => setGazError(String(e?.message ?? e)));
  }, [tab, gaz]);
  const matches = useMemo(() => (gaz && open ? searchPlaces(gaz, l.name, { prefer: kindFor(l.kind), country: l.country }) : []), [gaz, open, l.name, l.kind, l.country]);
  const pickPlace = (x: Place) => {
    setL({ ...l, lat: String(x.lat), lon: String(x.lon), country: x.country, code: l.code || x.code, tz: x.tz });
    setFound(`Position from the place list: ${x.name}, ${x.country} (${describePlace(x)}). Time zone ${x.tz}. Check the pin on the map.`);
    setOpen(false);
  };
  const pickPoint = (a: number, b: number) => {
    const near = gaz ? nearestPlace(gaz, a, b) : null;
    const nearOk = near && near.km <= 150;
    setL((s) => ({ ...s, lat: String(a), lon: String(b), country: s.country || (nearOk ? near.p.country : ''), tz: nearOk ? near.p.tz : s.tz }));
    setFound(nearOk ? `Position set on the map, ${Math.round(near.km)} km from ${near.p.name}, ${near.p.country}. Time zone ${near.p.tz}, from that place.` : 'Position set on the map. No listed place is within 150 km, so the time zone is this browser\'s.');
  };
  const placeOk = l.name.trim().length >= 2 && /^[A-Za-z]{2}$/.test(l.country.trim()) && l.lat !== '' && l.lon !== '' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const head = 'border-b border-line px-3 py-1.5 first:pl-5 last:pr-5 text-left text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line2 px-3 py-1.5 first:pl-5 last:pr-5';
  const Tag = ({ builtin }: { builtin: boolean }) => <span className={cx('rounded-[3px] px-1.5 py-0.5 text-[11px]', builtin ? 'bg-hover text-muted' : 'bg-okbg text-ok')}>{builtin ? (live ? 'Built in' : 'Sample') : 'Added by the team'}</span>;
  return (
    <div className="h-full overflow-y-auto">
      <PageHead title={`Master data · ${live ? 'Live' : 'Sandbox'}`} sub={<div className="max-w-[90ch]">The clients, carriers and places every list and filter uses. {live ? 'The sample shippers are not offered in Live.' : 'The sample shippers and carriers stay available in the sandbox.'}</div>}>
          <Btn kind={importing ? 'solid' : 'line'} disabled={!k.can('REF_CLIENT_SET')} title={k.can('REF_CLIENT_SET') ? 'Clients, carriers, sites and lanes from Excel or CSV, checked row by row first' : 'Needs an admin'} onClick={() => setImporting(!importing)}>
            {importing ? 'Close the import' : 'Import from Excel'}
          </Btn>
      </PageHead>
      <div className="border-b border-line px-5 py-2">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line text-[12.5px]" style={{ width: 'fit-content' }}>
          {(
            [
              ['clients', `Clients (${CLIENTS.length})`],
              ['parties', `Carriers and partners (${PARTIES.length})`],
              ['places', `Places (${LOCATIONS.length})`],
              ['lanes', `Lanes (${allLanes().length})`],
              ['items', 'Items'],
              ['tariff', 'Customs tariff'],
              ['governance', 'Governance'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} onClick={() => setTab(id)} className={cx('h-[26px] px-2.5', tab === id ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {importing && (
        <div className="border-b border-line" aria-label="Import from Excel" role="region">
          <Loading>
            <SheetImport kinds={['clients', 'parties', 'sites', 'lanes']} workbook initial={tab === 'places' ? 'sites' : tab === 'items' || tab === 'tariff' || tab === 'governance' ? 'clients' : tab} />
          </Loading>
        </div>
      )}

      {tab === 'lanes' && <LaneBook />}
      {tab === 'governance' && (
        <Suspense fallback={<p className="px-5 py-3 text-[12.5px] text-muted">Loading governance…</p>}>
          <MasterGovernanceView />
        </Suspense>
      )}
      {tab === 'tariff' && (
        <Suspense fallback={<p className="px-5 py-3 text-[12.5px] text-muted">Loading the tariff…</p>}>
          <TariffMasterView />
        </Suspense>
      )}
      {tab === 'items' && (
        <Suspense fallback={<p className="px-5 py-3 text-[12.5px] text-muted">Loading items…</p>}>
          <ProductMasterView />
        </Suspense>
      )}

      {tab === 'clients' && (
        <div>
          <div className="border-b border-line px-5 py-3">
            <AddClient compact />
          </div>
          {CLIENTS.length === 0 ? (
            <p className="px-5 py-4 text-[12.5px] text-muted">No clients yet. Add the first one above.</p>
          ) : (
            <table className="w-full text-[13px]">
              <thead>
                <tr>
                  <th className={head}>Client</th>
                  <th className={head}>Short name</th>
                  <th className={head}>Service level</th>
                  <th className={head}>GST</th>
                  <th className={head} title="A protected client's requests on the marketplace go only to you">Marketplace</th>
                  <th className={head}>Source</th>
                  <th className={head} />
                </tr>
              </thead>
              <tbody>
                {CLIENTS.map((c: Client) => [
                  <tr key={c.id}>
                    <td className={cell}>
                      {c.name} <span className="mono text-[11.5px] text-faint">{c.id}</span>
                    </td>
                    <td className={cell}>{c.short}</td>
                    <td className={cell}>{c.sla === 'premium' ? 'Premium' : 'Standard'}</td>
                    <td className={cx(cell, 'text-[12px]')}>{gstSummary(c) || <span className="text-faint">Not set</span>}</td>
                    <td className={cx(cell, 'text-[12px]')}>
                      <label className="flex items-center gap-1.5" title={k.role === 'admin' ? 'Keep this client from other providers on the marketplace, matched by PAN or by name' : 'Needs an admin'}>
                        <input
                          type="checkbox"
                          aria-label={`Protect ${c.name} from the marketplace`}
                          checked={!!prot.get(c.id)?.protected}
                          disabled={k.role !== 'admin' || !k.canWrite}
                          onChange={(e) => void k.record(protectEvent(c.id, e.target.checked, panOf(c.gstin) ?? '', k.role === 'admin'), 'market', `protect:${c.id}:${Date.now()}`)}
                          className="h-3.5 w-3.5 accent-[var(--ink)]"
                        />
                        Protected
                      </label>
                    </td>
                    <td className={cell}>
                      <Tag builtin={isBuiltin.client(c.id)} />
                    </td>
                    <td className={cx(cell, 'whitespace-nowrap text-right')}>
                      <Btn disabled={!k.can('REF_CLIENT_SET')} onClick={() => setGstFor(gstFor === `c:${c.id}` ? null : `c:${c.id}`)} title={k.can('REF_CLIENT_SET') ? 'GSTIN, state and reverse charge for its invoices' : 'Needs an admin'}>
                        GST details
                      </Btn>{' '}
                      {!isBuiltin.client(c.id) && (
                        <Btn disabled={!k.canWrite} onClick={() => k.saveClient(c, true)} title="Takes it out of lists. Existing shipments keep the name.">
                          Remove
                        </Btn>
                      )}
                    </td>
                  </tr>,
                  gstFor === `c:${c.id}` && (
                    <tr key={`${c.id}:gst`}>
                      <td colSpan={7} className="border-b border-line p-0">
                        <GstEdit value={c} rcLabel="Pays the GST on road freight itself (reverse charge)" disabled={!k.can('REF_CLIENT_SET')} onSave={(g) => k.saveClient({ ...c, ...g })} onClose={() => setGstFor(null)} />
                      </td>
                    </tr>
                  ),
                ])}
              </tbody>
            </table>
          )}
          <p className="max-w-[90ch] px-5 py-2 text-[12px] text-muted" data-testid="market-walls">
            In the live workspace, a client with a GSTIN, or one marked protected, is never offered to other providers on the marketplace: its requests are pointed to your client portal. The check runs on the server and never tells anyone which provider manages a client.
            {blocks.length > 0 && ` It has held ${blocks.length} time${blocks.length === 1 ? '' : 's'}, most recently for ${CLIENTS.find((x) => x.id === blocks[0].clientId)?.name ?? blocks[0].clientId} on ${new Date(blocks[0].recordedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.`}
          </p>
        </div>
      )}

      {tab === 'parties' && (
        <div>
          <form
            className="flex flex-wrap items-end gap-2 border-b border-line px-5 py-3"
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
                <th className={head}>GST</th>
                <th className={head}>Source</th>
                <th className={head} />
              </tr>
            </thead>
            <tbody>
              {[...PARTIES]
                .sort((a, b) => Number(isBuiltin.party(a.id)) - Number(isBuiltin.party(b.id)) || a.name.localeCompare(b.name))
                .map((x) => [
                  <tr key={x.id}>
                    <td className={cell}>{x.name}</td>
                    <td className={cell}>{KIND_LABEL[x.kind]}</td>
                    <td className={cx(cell, 'mono text-[12px]')}>{x.code}</td>
                    <td className={cell}>{x.feed}</td>
                    <td className={cx(cell, 'text-[12px]')}>{gstSummary(x) || <span className="text-faint">Not set</span>}</td>
                    <td className={cell}>
                      <Tag builtin={isBuiltin.party(x.id)} />
                    </td>
                    <td className={cx(cell, 'whitespace-nowrap text-right')}>
                      <Btn disabled={!k.can('REF_PARTY_SET')} onClick={() => setGstFor(gstFor === `p:${x.id}` ? null : `p:${x.id}`)} title={k.can('REF_PARTY_SET') ? 'GSTIN and state, for input tax on its invoices' : 'Needs an admin'}>
                        GST details
                      </Btn>{' '}
                      {!isBuiltin.party(x.id) && (
                        <Btn disabled={!k.canWrite} onClick={() => k.saveParty(x, true)}>
                          Remove
                        </Btn>
                      )}
                    </td>
                  </tr>,
                  gstFor === `p:${x.id}` && (
                    <tr key={`${x.id}:gst`}>
                      <td colSpan={7} className="border-b border-line p-0">
                        <GstEdit value={x} rcLabel={x.kind === 'road' ? 'Bills no GST: we pay it under reverse charge' : undefined} disabled={!k.can('REF_PARTY_SET')} onSave={(g) => k.saveParty({ ...x, ...g })} onClose={() => setGstFor(null)} />
                      </td>
                    </tr>
                  ),
                ])}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'places' && (
        <div>
          <form
            className="flex flex-wrap items-end gap-2 border-b border-line px-5 py-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!placeOk) return;
              const n = l.name.trim();
              const code = (l.code.trim() || refId(n, () => false)).toUpperCase().slice(0, 14);
              await k.saveLocation({ id: refId(code, (id) => !!LOC[id]), name: n, code, kind: l.kind, country: l.country.trim().toUpperCase(), lat, lon, tz: l.tz || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
              setL({ ...l, name: '', code: '', lat: '', lon: '', tz: '' });
              setFound('');
            }}
          >
            <label className="relative text-[12px] text-muted">
              Name
              <input
                className={cx(field, 'mt-0.5 block w-52')}
                value={l.name}
                onChange={(e) => {
                  setL({ ...l, name: e.target.value });
                  setOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setOpen(false);
                  if (e.key === 'Enter' && open && matches[0]) {
                    e.preventDefault();
                    pickPlace(matches[0]);
                  }
                }}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                placeholder={gaz ? 'Type to find the place' : 'Name'}
                aria-autocomplete="list"
                aria-controls="place-matches"
                autoComplete="off"
              />
              {open && matches.length > 0 && (
                <ul id="place-matches" role="listbox" aria-label="Matching places" className="absolute left-0 top-full z-20 mt-1 max-h-72 w-[380px] overflow-y-auto rounded-[4px] border border-line bg-raise py-1 text-[12.5px] text-ink shadow-md">
                  {matches.map((x, i) => (
                    <li key={`${x.kind}${x.code}${x.name}${x.lat}${i}`} role="option" aria-selected={i === 0}>
                      <button type="button" className="block w-full px-2.5 py-1 text-left hover:bg-hover" onMouseDown={(e) => e.preventDefault()} onClick={() => pickPlace(x)}>
                        <span className="font-medium">{x.name}</span>
                        <span className="ml-1.5 text-muted">{describePlace(x)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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
              <input className={cx(field, 'tnum mt-0.5 block w-24')} value={l.lat} onChange={(e) => setL({ ...l, lat: e.target.value, tz: '' })} placeholder="19.08" inputMode="decimal" />
            </label>
            <label className="text-[12px] text-muted">
              Longitude
              <input className={cx(field, 'tnum mt-0.5 block w-24')} value={l.lon} onChange={(e) => setL({ ...l, lon: e.target.value, tz: '' })} placeholder="72.88" inputMode="decimal" />
            </label>
            <Btn kind="solid" type="submit" disabled={!placeOk || !k.canWrite}>
              Add
            </Btn>
            <span className="self-center text-[12px] text-muted">Position is used for the globe, distances and emissions.</span>
            <div className="grid w-full gap-1.5 pt-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
              <div className="text-[12px] text-muted" data-testid="place-found" aria-live="polite">
                {gazError ? (
                  <p className="text-amber">The place list did not load ({gazError}). Type the position, or click the map.</p>
                ) : !gaz ? (
                  <Waiting inline>Loading the place list…</Waiting>
                ) : (
                  <p>Type a name to find its position in a list of {gaz.places.length.toLocaleString('en-IN')} towns, airports and seaports kept in the app, or click the map. Nothing is looked up online.</p>
                )}
                {found && <p className="mt-1 text-ink">{found}</p>}
                {!found && !l.tz && <p className="mt-1">Without a match, times for a new place are shown in this browser's time zone.</p>}
                {gaz && <p className="mt-1 text-[11px]">Sources: towns from GeoNames (CC BY 4.0), airports from OpenFlights (ODbL), seaports from the NGA World Port Index; time zones from timezone-boundary-builder (ODbL).</p>}
              </div>
              <Suspense fallback={<div className="grid h-[220px] place-items-center rounded-[4px] border border-line bg-panel"><Waiting className="text-[12px]">Loading the map…</Waiting></div>}>
                <PlaceMap lat={l.lat === '' ? null : lat} lon={l.lon === '' ? null : lon} label={l.name.trim() || undefined} onPick={pickPoint} />
              </Suspense>
            </div>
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
