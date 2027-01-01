// Tax by country (#559): billing entities outside India, VAT and sales tax rates with their source and date, US
// states set to tax freight, and each client's and carrier's country. Admins change them; a change applies to
// invoices drafted after it. India's GST and TDS are untouched by anything here.
import { useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, PARTIES } from '@/kernel/ref';
import { draftInvoice } from '@/kernel/billing';
import { hash } from '@/kernel/ids';
import {
  COUNTRY_NAME,
  ENTITY_COUNTRIES,
  US_STATES,
  cleanMarkets,
  countryName,
  entityErrors,
  entityForClient,
  filterTaxRates,
  practiceMarkets,
  projectTaxMarkets,
  rateErrors,
  regimeOf,
  TAX_LABEL,
  type BillingEntity,
  type TaxMarketSettings,
  type TaxRate,
  type TaxRateQueue,
} from '@/kernel/taxmarkets';
import { Btn, cx, Intro } from './bits';
import { day } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const head = 'border-b border-line px-3 py-1.5 text-left text-[11.5px] font-medium text-muted';
const cell = 'border-b border-line px-3 py-1';
const COUNTRIES = ['IN', ...ENTITY_COUNTRIES, 'CN', 'SG', 'AE'];

export function TaxMarkets() {
  const k = useKernel();
  const st = projectTaxMarkets(k.events);
  const admin = k.can('TAX_MARKETS_SET');
  const [d, setD] = useState<TaxMarketSettings>(st);
  const key = JSON.stringify(cleanMarkets(st));
  useEffect(() => setD(cleanMarkets(st)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<TaxRateQueue>('all');
  const [open, setOpen] = useState(st.entities.length > 0);
  const [ne, setNe] = useState<BillingEntity>({ id: '', name: '', country: 'DE' });
  const [nr, setNr] = useState<{ country: string; region: string; pct: string; source: string; asOf: string }>({ country: 'DE', region: '', pct: '', source: '', asOf: new Date().toISOString().slice(0, 10) });
  const save = async (next: TaxMarketSettings) => {
    await k.record({ type: 'TAX_MARKETS_SET', settings: cleanMarkets(next) }, 'taxmarkets', `settings:${Date.now()}`);
    setMsg('Saved. New invoices use it; approved ones keep their tax.');
  };
  const entityDraft: BillingEntity = { ...ne, id: ne.id || `${ne.country.toLowerCase()}-${ne.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20)}`.replace(/-+$/, '') };
  const eErr = ne.name ? entityErrors(entityDraft) : [];
  const rateDraft: Partial<TaxRate> = { country: nr.country, ...(nr.country === 'US' ? { region: nr.region } : {}), pct: Number(nr.pct), source: nr.source, asOf: nr.asOf };
  const rErr = nr.pct || nr.source ? rateErrors(rateDraft) : [];
  const shownRates = filterTaxRates(d.rates, queue);

  const practice = async () => {
    if (!k.canSimulate) return;
    const p = practiceMarkets();
    await k.record({ type: 'TAX_MARKETS_SET', settings: p.settings }, 'taxmarkets', 'practice');
    for (const c of p.clients) await k.saveClient(c);
    // one practice invoice per client: a domestic and an international transport line, and a warehousing line
    const now = Date.now();
    const from = now - 30 * 864e5;
    for (const c of p.clients) {
      const entity = entityForClient(p.settings, c.id, c)!;
      const lines = [
        { shipmentId: `taxpractice:${c.id}:1`, ref: 'Practice line 1', deliveredAt: now - 20 * 864e5, amountInr: 100000, how: 'Practice: domestic road freight (sample)', sac: '9965', intl: false },
        { shipmentId: `taxpractice:${c.id}:2`, ref: 'Practice line 2', deliveredAt: now - 15 * 864e5, amountInr: 250000, how: 'Practice: ocean freight from India (sample)', sac: '9965', intl: true },
        { shipmentId: `taxpractice:${c.id}:3`, ref: 'Practice line 3', deliveredAt: now - 10 * 864e5, amountInr: 40000, how: 'Practice: warehousing (sample)', sac: '9967', intl: false },
      ];
      const id = `CI${hash(`taxpractice:${c.id}`).slice(0, 9).toUpperCase()}`;
      if (k.clientInvoices.some((i) => i.id === id)) continue;
      const inv = draftInvoice([], c.id, from, now + 1, 0, k.clientInvoices.filter((i) => i.clientId === c.id).length + 1, id, lines, undefined, { entity, recipient: c, settings: p.settings, sampleOk: true });
      if (inv) await k.record({ type: 'CLIENT_INVOICE_DRAFTED', invoice: inv }, 'billing', `taxpractice:${c.id}`);
    }
    setMsg('Practice markets added: a German and a US entity with sample rates, two practice clients and a draft invoice each (Client invoices above).');
    setOpen(true);
  };

  return (
    <section className="border-b border-line px-5 pb-3" aria-label="Tax by country">
      <h2 className="flex items-center gap-2 pb-1 pt-3 text-section font-semibold">
        Tax by country
        <button className="text-[12px] font-normal text-ai hover:underline" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </button>
      </h2>
      <Intro className="max-w-[960px] text-[12.5px] text-muted" more={<>Clients billed by an entity outside India get VAT (EU and UK) or US sales tax in place of GST: domestic VAT at the entity’s rate, reverse charge for a business client in another country, zero rating for international transport, and freight recorded as not taxed in US states unless you set a state to tax it. Carriers paid by such an entity have no withholding. With no entity here, billing is India only, as before.</>}>
        Clients billed by an entity outside India get VAT or US sales tax in place of GST. {admin ? 'Only admins change these.' : 'Only an admin can change these.'}{' '} {st.setBy ? `Last set by ${k.nameOf(st.setBy)}, ${day(st.setAt ?? 0)}.` : ''} Rates are not tax advice: record the source your adviser confirms.
      </Intro>
      {k.canSimulate && (
        <div className="mt-1 flex items-center gap-2 text-[12.5px]">
          <Btn kind="line" disabled={!admin} title={admin ? undefined : 'Needs admin access'} onClick={practice}>
            Add practice markets
          </Btn>
          <span className="text-amber">Practice only: sample entities, sample rates and practice clients, labelled as such.</span>
        </div>
      )}
      {msg && (
        <p className="mt-1 text-[12.5px] text-ok" data-testid="tax-msg">
          {msg}
        </p>
      )}
      {open && (
        <fieldset disabled={!admin} className="mt-2 space-y-3 text-[12.5px]">
          <div>
            <h3 className="text-[13px] font-semibold">Billing entities</h3>
            <div className="max-lg:overflow-x-auto">
            <table className="mt-1 w-full max-w-[960px] border-collapse" aria-label="Billing entities">
              <thead>
                <tr>
                  <th className={head}>Entity</th>
                  <th className={head}>Country</th>
                  <th className={head}>Tax</th>
                  <th className={head}>VAT number or EIN</th>
                  <th className={head} />
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={cell}>Home entity (GST settings above)</td>
                  <td className={cell}>India</td>
                  <td className={cell}>GST, TDS on carriers</td>
                  <td className={cx(cell, 'mono')}>{k.gst.gstin ?? 'not set'}</td>
                  <td className={cell} />
                </tr>
                {d.entities.map((e) => (
                  <tr key={e.id}>
                    <td className={cell}>{e.name}</td>
                    <td className={cell}>
                      {countryName(e.country)}
                      {e.region ? ` (${e.region})` : ''}
                    </td>
                    <td className={cell}>{TAX_LABEL[regimeOf(e.country)]}, no withholding</td>
                    <td className={cx(cell, 'mono')}>{e.taxId ?? 'not set'}</td>
                    <td className={cx(cell, 'text-right')}>
                      <button className="text-[12px] text-muted hover:underline" onClick={() => save({ ...d, entities: d.entities.filter((x) => x.id !== e.id) })}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <input aria-label="Entity name" placeholder="Name, e.g. Example Logistics GmbH" className={cx(field, 'w-[240px]')} value={ne.name} onChange={(e) => setNe({ ...ne, name: e.target.value })} />
              <select aria-label="Entity country" className={field} value={ne.country} onChange={(e) => setNe({ ...ne, country: e.target.value, region: undefined })}>
                {ENTITY_COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {COUNTRY_NAME[c] ?? c}
                  </option>
                ))}
              </select>
              {ne.country === 'US' && (
                <select aria-label="Entity state" className={field} value={ne.region ?? ''} onChange={(e) => setNe({ ...ne, region: e.target.value || undefined })}>
                  <option value="">State</option>
                  {US_STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
              <input aria-label="Entity tax number" placeholder="VAT number or EIN" className={cx(field, 'w-[150px]')} value={ne.taxId ?? ''} onChange={(e) => setNe({ ...ne, taxId: e.target.value })} />
              <Btn
                kind="line"
                disabled={!ne.name || eErr.length > 0}
                onClick={async () => {
                  await save({ ...d, entities: [...d.entities, entityDraft] });
                  setNe({ id: '', name: '', country: ne.country });
                }}
              >
                Add entity
              </Btn>
              {eErr.length > 0 && <span className="text-red">{eErr.join(' ')}</span>}
            </div>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold">Rates on record</h3>
            <p className="text-muted">VAT standard rate per country, sales tax per US state. Each with where it comes from and when it was checked.{k.canSimulate ? ' The sandbox falls back to sample rates, shown as samples.' : ' A live invoice needing a rate not listed here cannot be approved.'}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1" role="group" aria-label="Filter rates by queue">
              {(
                [
                  ['attention', 'Needs attention', 'Queue: sample tax rates that are not current law'],
                  ['vat', 'VAT', 'Queue: VAT rates by country'],
                  ['sales', 'US sales tax', 'Queue: sales-tax rates by US state'],
                  ['recorded', 'Recorded', 'Queue: tax rates recorded from a source'],
                  ['all', 'All rates', 'Queue: every tax rate on record'],
                ] as [TaxRateQueue, string, string][]
              ).map(([v, label, aria]) => (
                <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === v ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="text-muted">{shownRates.length} of {d.rates.length} shown</span>
            </div>
            <div className="max-lg:overflow-x-auto">
            <table className="mt-1 w-full max-w-[960px] border-collapse" aria-label="Tax rates">
              <thead>
                <tr>
                  <th className={head}>Where</th>
                  <th className={cx(head, 'text-right')}>Rate</th>
                  <th className={head}>Source</th>
                  <th className={head}>Checked</th>
                  <th className={head} />
                </tr>
              </thead>
              <tbody>
                {shownRates.map((r) => (
                  <tr key={r.country + (r.region ?? '')}>
                    <td className={cell}>
                      {countryName(r.country)}
                      {r.region ? `, ${r.region}` : ''} · {r.country === 'US' ? 'sales tax' : 'VAT'}
                    </td>
                    <td className={cx(cell, 'tnum text-right')}>{r.pct}%</td>
                    <td className={cx(cell, r.sample && 'text-amber')}>{r.sample ? 'Sample for practice, not current law' : r.source}</td>
                    <td className={cell}>{r.asOf}</td>
                    <td className={cx(cell, 'text-right')}>
                      <button className="text-[12px] text-muted hover:underline" onClick={() => save({ ...d, rates: d.rates.filter((x) => x !== r) })}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
                {!shownRates.length && (
                  <tr>
                    <td className={cx(cell, 'text-muted')} colSpan={5}>
                      {d.rates.length ? 'No rates in this queue.' : 'No rates recorded yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <select aria-label="Rate country" className={field} value={nr.country} onChange={(e) => setNr({ ...nr, country: e.target.value })}>
                {ENTITY_COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {COUNTRY_NAME[c] ?? c}
                  </option>
                ))}
              </select>
              {nr.country === 'US' && (
                <select aria-label="Rate state" className={field} value={nr.region} onChange={(e) => setNr({ ...nr, region: e.target.value })}>
                  <option value="">State</option>
                  {US_STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
              <input aria-label="Rate percent" placeholder="Rate %" inputMode="decimal" className={cx(field, 'tnum w-20')} value={nr.pct} onChange={(e) => setNr({ ...nr, pct: e.target.value })} />
              <input aria-label="Rate source" placeholder="Source, e.g. the tax authority's rate page" className={cx(field, 'w-[260px]')} value={nr.source} onChange={(e) => setNr({ ...nr, source: e.target.value })} />
              <input aria-label="Rate checked on" type="date" className={field} value={nr.asOf} onChange={(e) => setNr({ ...nr, asOf: e.target.value })} />
              <Btn
                kind="line"
                disabled={!nr.pct || !nr.source || rErr.length > 0}
                onClick={async () => {
                  await save({ ...d, rates: [...d.rates.filter((x) => !(x.country === rateDraft.country && (x.region ?? '') === (rateDraft.region ?? ''))), rateDraft as TaxRate] });
                  setNr({ ...nr, pct: '', source: '' });
                }}
              >
                Record rate
              </Btn>
              {rErr.length > 0 && <span className="text-red">{rErr.join(' ')}</span>}
            </div>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold">US states that tax freight</h3>
            <p className="text-muted">Freight is not taxed in most states, so none is set. Tick a state only when your adviser confirms it taxes your freight charges.</p>
            <div className="mt-1 flex max-w-[960px] flex-wrap gap-x-3 gap-y-0.5" aria-label="States that tax freight">
              {US_STATES.map((s) => (
                <label key={s} className="flex items-center gap-1">
                  <input type="checkbox" checked={d.freightTaxedStates.includes(s)} onChange={(e) => save({ ...d, freightTaxedStates: e.target.checked ? [...d.freightTaxedStates, s] : d.freightTaxedStates.filter((x) => x !== s) })} />
                  {s}
                </label>
              ))}
            </div>
          </div>

          <PartyCountries settings={d} onEntity={(clientId, entityId) => save({ ...d, clientEntity: { ...Object.fromEntries(Object.entries(d.clientEntity).filter(([c]) => c !== clientId)), ...(entityId ? { [clientId]: entityId } : {}) } })} />
        </fieldset>
      )}
    </section>
  );
}

/** Each client's and carrier's country, tax number and US state; and which entity bills a client. */
function PartyCountries({ settings, onEntity }: { settings: TaxMarketSettings; onEntity: (clientId: string, entityId: string) => Promise<void> }) {
  const k = useKernel();
  const canRef = k.can('REF_CLIENT_SET');
  return (
    <div>
      <h3 className="text-[13px] font-semibold">Clients and carriers by country</h3>
      <p className="text-muted">A client is billed by the entity you pick, else by the entity in its country, else by the home entity under GST. A carrier is paid by the entity in its country, else by the home entity.</p>
      <div className="max-lg:overflow-x-auto">
      <table className="mt-1 w-full max-w-[1100px] border-collapse" aria-label="Clients by country">
        <thead>
          <tr>
            <th className={head}>Client</th>
            <th className={head}>Country</th>
            <th className={head}>VAT number or EIN</th>
            <th className={head}>US state</th>
            <th className={head}>Billed by</th>
          </tr>
        </thead>
        <tbody>
          {CLIENTS.map((c) => {
            const e = entityForClient(settings, c.id, c);
            return (
              <tr key={c.id}>
                <td className={cell}>{c.name}</td>
                <td className={cell}>
                  <select aria-label={`Country of ${c.name}`} disabled={!canRef} className={field} value={c.country ?? 'IN'} onChange={(ev) => k.saveClient({ ...c, country: ev.target.value === 'IN' ? undefined : ev.target.value })}>
                    {COUNTRIES.map((x) => (
                      <option key={x} value={x}>
                        {COUNTRY_NAME[x] ?? x}
                      </option>
                    ))}
                  </select>
                </td>
                <td className={cell}>
                  <TextCell label={`Tax number of ${c.name}`} value={c.taxId ?? ''} disabled={!canRef || !c.country} onSave={(v) => k.saveClient({ ...c, taxId: v || undefined })} />
                </td>
                <td className={cell}>
                  {c.country === 'US' ? (
                    <select aria-label={`State of ${c.name}`} disabled={!canRef} className={field} value={c.region ?? ''} onChange={(ev) => k.saveClient({ ...c, region: ev.target.value || undefined })}>
                      <option value="">not set</option>
                      {US_STATES.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  ) : (
                    ''
                  )}
                </td>
                <td className={cell}>
                  <select aria-label={`Entity billing ${c.name}`} className={field} value={settings.clientEntity[c.id] ?? ''} onChange={(ev) => onEntity(c.id, ev.target.value)}>
                    <option value="">By country: {e ? e.name : 'home entity (GST)'}</option>
                    <option value="home">Home entity (GST)</option>
                    {settings.entities.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <div className="max-lg:overflow-x-auto">
      <table className="mt-2 w-full max-w-[760px] border-collapse" aria-label="Carriers by country">
        <thead>
          <tr>
            <th className={head}>Carrier</th>
            <th className={head}>Country</th>
            <th className={head}>Paid by</th>
          </tr>
        </thead>
        <tbody>
          {PARTIES.map((p) => {
            const e = p.country && p.country !== 'IN' ? settings.entities.find((x) => x.country === p.country) : undefined;
            return (
              <tr key={p.id}>
                <td className={cell}>{p.name}</td>
                <td className={cell}>
                  <select aria-label={`Country of ${p.name}`} disabled={!k.can('REF_PARTY_SET')} className={field} value={p.country ?? 'IN'} onChange={(ev) => k.saveParty({ ...p, country: ev.target.value === 'IN' ? undefined : ev.target.value })}>
                    {COUNTRIES.map((x) => (
                      <option key={x} value={x}>
                        {COUNTRY_NAME[x] ?? x}
                      </option>
                    ))}
                  </select>
                </td>
                <td className={cell}>{e ? `${e.name}: no withholding` : 'Home entity: TDS rules apply'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function TextCell({ label, value, disabled, onSave }: { label: string; value: string; disabled?: boolean; onSave: (v: string) => Promise<void> }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <input aria-label={label} disabled={disabled} className={cx(field, 'w-[150px]')} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() !== value && onSave(v.trim().toUpperCase())} />;
}
