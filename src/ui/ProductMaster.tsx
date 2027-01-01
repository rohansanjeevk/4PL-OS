// Master data → Items (#462): the product master. Each item's real package (size, gross weight, units per package,
// stacking, this side up, fragile), typed in or imported from a spreadsheet, every write an event; and the guesses by
// type of goods the planners use where an item has no size, which only an admin changes. Load plans, the 3D view,
// carton labels and network design read the master through `packOf` / `densityOf`.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PACK_KINDS, categoryErrors, filterProducts, hasSize, mergedSkuNote, productErrors, type Category, type Product, type ProductQueue } from '@/kernel/product';
import { PACKAGING, type Pack } from '@/kernel/loading';
import { Btn, cx } from './bits';
import { Loading, SheetImport } from './screens';
import { useProductMaster } from './usePacks';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const head = 'border-b border-line px-3 py-1.5 text-left text-[11.5px] font-medium text-muted';
const cell = 'border-b border-line px-3 py-1.5';
type Draft = Record<'sku' | 'clientId' | 'description' | 'category' | 'pack' | 'l' | 'w' | 'h' | 'grossKg' | 'unitsPer' | 'maxStack', string> & { thisSideUp: boolean; fragile: boolean };
const EMPTY: Draft = { sku: '', clientId: '', description: '', category: '', pack: 'carton', l: '', w: '', h: '', grossKg: '', unitsPer: '', maxStack: '1', thisSideUp: false, fragile: false };
const toDraft = (p: Product): Draft => ({ sku: p.sku, clientId: p.clientId ?? '', description: p.description ?? '', category: p.category ?? '', pack: p.pack ?? 'carton', l: String(p.l ?? ''), w: String(p.w ?? ''), h: String(p.h ?? ''), grossKg: String(p.grossKg ?? ''), unitsPer: String(p.unitsPer ?? ''), maxStack: String(p.maxStack ?? ''), thisSideUp: !!p.thisSideUp, fragile: !!p.fragile });
const n = (s: string) => (s.trim() === '' ? undefined : Number(s));
function fromDraft(d: Draft): Product {
  const p: Product = { sku: d.sku.trim() };
  if (d.clientId.trim()) p.clientId = d.clientId.trim().toUpperCase();
  if (d.description.trim()) p.description = d.description.trim();
  if (d.category) p.category = d.category;
  const size = [n(d.l), n(d.w), n(d.h)];
  if (size.some((x) => x != null)) [p.l, p.w, p.h] = size;
  if (size.some((x) => x != null)) p.pack = d.pack as Pack['kind'];
  for (const k of ['grossKg', 'unitsPer', 'maxStack'] as const) if (n(d[k]) != null) p[k] = n(d[k]);
  if (d.thisSideUp) p.thisSideUp = true;
  if (d.fragile) p.fragile = true;
  return p;
}
const size = (p: { l?: number; w?: number; h?: number }) => `${p.l} × ${p.w} × ${p.h} m`;

export function ProductMasterView() {
  const k = useKernel();
  const master = useProductMaster();
  const [importing, setImporting] = useState(false);
  const [d, setD] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [q, setQ] = useState('');
  const [queue, setQueue] = useState<ProductQueue>('all');
  const items = useMemo(() => [...master.items.values()].sort((a, b) => a.sku.localeCompare(b.sku)), [master]);
  // the merged SKUs each item also answers to (#744)
  const mergedInto = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [from, to] of master.merged ?? []) m.set(to, [...(m.get(to) ?? []), from]);
    return m;
  }, [master]);
  const shown = useMemo(() => filterProducts(items, queue).filter((p) => !q || `${p.sku} ${(mergedInto.get(p.sku) ?? []).join(' ')} ${p.description ?? ''} ${p.clientId ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 300), [items, q, queue, mergedInto]);
  const draft = fromDraft(d);
  const kept = master.merged?.get(d.sku.trim());
  const errs = !d.sku.trim() ? [] : kept ? [mergedSkuNote(d.sku.trim(), kept)] : productErrors(draft, master.categories);
  const canItem = k.canWrite && k.can('PRODUCT_SET');
  const save = async (p: Product, removed?: boolean) => {
    setBusy(true);
    setMsg('');
    try {
      await k.record({ type: 'PRODUCT_SET', product: p, ...(removed ? { removed: true } : {}), via: 'Typed in' }, 'products', `${p.sku}:${Date.now()}`);
      setMsg(removed ? `${p.sku} removed. Load plans pack it on a guess again.` : `${p.sku} saved.`);
      if (!removed) setD(EMPTY);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Nothing was written.');
    } finally {
      setBusy(false);
    }
  };
  const samples = master.samples ? Object.keys(PACKAGING).filter((s) => !master.items.has(s)).length : 0;
  const catName = (id?: string) => (id ? (master.categories.get(id)?.label ?? id) : '');

  return (
    <div data-testid="product-master">
      <div className="border-b border-line px-4 py-3 text-[12.5px]">
        <p className="max-w-[100ch] text-muted">
          Each item’s real package. Load plans, the 3D view, carton labels and network design use it. Where an item has no size on file the planner uses, in order: {master.samples ? 'the simulator’s sample size (sandbox only), ' : ''}the guess for its type of goods, then a standard 1.2 × 0.8 × 1.2 m pallet two high. Plans list every item packed on a guess.
        </p>
        {samples > 0 && <p className="mt-1 text-amber">Sandbox: {samples} simulator items use made-up sample sizes until entered here.</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn kind={importing ? 'solid' : 'line'} disabled={!k.can('PRODUCTS_IMPORTED')} onClick={() => setImporting(!importing)}>
            {importing ? 'Close the import' : 'Import items from Excel'}
          </Btn>
          <input className={field} placeholder="Find an item" aria-label="Find an item" value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="text-muted">{items.length} items on file</span>
        </div>
      </div>
      {importing && (
        <div className="border-b border-line" role="region" aria-label="Import items">
          <Loading>
            <SheetImport kinds={['products']} initial="products" />
          </Loading>
        </div>
      )}

      <form
        className="flex flex-wrap items-end gap-2 border-b border-line px-4 py-3 text-[12px]"
        aria-label="Item"
        onSubmit={(e) => {
          e.preventDefault();
          if (!errs.length && d.sku.trim()) void save(draft);
        }}
      >
        {(
          [
            ['sku', 'SKU', 'w-28'],
            ['clientId', 'Client', 'w-16'],
            ['description', 'Description', 'w-44'],
          ] as const
        ).map(([key, label, w]) => (
          <label key={key} className="flex flex-col">
            {label}
            <input className={cx(field, w)} aria-label={label} value={d[key]} onChange={(e) => setD({ ...d, [key]: e.target.value })} />
          </label>
        ))}
        <label className="flex flex-col">
          Type of goods
          <select className={field} aria-label="Type of goods" value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}>
            <option value="">None</option>
            {[...master.categories.values()].map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          Package
          <select className={field} aria-label="Package type" value={d.pack} onChange={(e) => setD({ ...d, pack: e.target.value })}>
            {PACK_KINDS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        {(
          [
            ['l', 'Length m'],
            ['w', 'Width m'],
            ['h', 'Height m'],
            ['grossKg', 'Gross kg'],
            ['unitsPer', 'Units a package'],
            ['maxStack', 'Stack height'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex flex-col">
            {label}
            <input className={cx(field, 'tnum w-20')} inputMode="decimal" aria-label={label} value={d[key]} onChange={(e) => setD({ ...d, [key]: e.target.value })} />
          </label>
        ))}
        <label className="flex h-7 items-center gap-1">
          <input type="checkbox" checked={d.thisSideUp} onChange={(e) => setD({ ...d, thisSideUp: e.target.checked })} /> This side up
        </label>
        <label className="flex h-7 items-center gap-1">
          <input type="checkbox" checked={d.fragile} onChange={(e) => setD({ ...d, fragile: e.target.checked })} /> Fragile
        </label>
        <Btn kind="solid" type="submit" disabled={!canItem || busy || !d.sku.trim() || errs.length > 0}>
          {master.items.has(d.sku.trim()) ? 'Save changes' : 'Add item'}
        </Btn>
        {d !== EMPTY && (
          <Btn kind="line" type="button" onClick={() => setD(EMPTY)}>
            Clear
          </Btn>
        )}
        {errs.length > 0 && <p className="w-full text-red">{errs.join('; ')}.</p>}
        {msg && (
          <p className="w-full text-ok" role="status">
            {msg}
          </p>
        )}
      </form>

      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
        {(
          [
            ['attention', 'Needs attention', 'Queue: items with no size or no weight on file'],
            ['nosize', 'No size', 'Queue: items packed on a guessed size'],
            ['noweight', 'No weight', 'Queue: items with no gross weight on file'],
            ['handling', 'Handling marked', 'Queue: items marked fragile, this side up or not for stacking'],
            ['complete', 'Size and weight on file', 'Queue: items with size and weight on file'],
            ['all', 'All items', 'Queue: every item on file'],
          ] as [ProductQueue, string, string][]
        ).map(([v, label, aria]) => (
          <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === v ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="text-[12px] text-muted">
          {shown.length} of {items.length} shown
        </span>
      </div>
      {!shown.length && items.length > 0 && <p className="px-4 py-2 text-[12.5px] text-muted">No items in this queue{q ? ' match the search' : ''}.</p>}
      <div className="scroll-x">
      <table className="w-full min-w-[720px] text-[12.5px]" aria-label="Items">
        <thead>
          <tr>
            {['SKU', 'Client', 'Description', 'Package', 'Gross weight', 'Units a package', 'Stacking', 'Handling', ''].map((h) => (
              <th key={h} className={head}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.sku}>
              <td className={cx(cell, 'mono')}>
                {p.sku}
                {mergedInto.has(p.sku) && <span className="block font-sans text-[11px] text-faint">also {mergedInto.get(p.sku)!.join(', ')}, merged</span>}
              </td>
              <td className={cell}>{p.clientId ?? ''}</td>
              <td className={cell}>{p.description ?? ''}</td>
              <td className={cx(cell, 'tnum')}>{hasSize(p) ? `${p.pack ?? 'carton'}, ${size(p)}` : <span className="text-amber">no size: guess for {catName(p.category)}</span>}</td>
              <td className={cx(cell, 'tnum')}>{p.grossKg != null ? `${p.grossKg.toLocaleString('en-IN')} kg` : ''}</td>
              <td className={cx(cell, 'tnum')}>{p.unitsPer ?? ''}</td>
              <td className={cell}>{p.maxStack == null ? '' : p.maxStack > 1 ? `${p.maxStack} high` : 'not for stacking'}</td>
              <td className={cell}>{[p.thisSideUp && 'this side up', p.fragile && 'fragile'].filter(Boolean).join(', ')}</td>
              <td className={cell}>
                <span className="flex gap-1">
                  <Btn kind="line" disabled={!canItem} onClick={() => setD(toDraft(p))}>
                    Edit
                  </Btn>
                  <Btn kind="line" disabled={!canItem || busy} onClick={() => void save(p, true)}>
                    Remove
                  </Btn>
                </span>
              </td>
            </tr>
          ))}
          {!shown.length && !items.length && (
            <tr>
              <td className={cx(cell, 'text-muted')} colSpan={9}>
                No items on file{q ? ' match' : ' yet'}.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      <Categories />
    </div>
  );
}

/** The guesses by type of goods: assumptions an admin sets. */
function Categories() {
  const k = useKernel();
  const master = useProductMaster();
  const [edit, setEdit] = useState<Category | null>(null);
  const [msg, setMsg] = useState('');
  const can = k.canWrite && k.can('PRODUCT_CATEGORY_SET');
  const errs = edit ? categoryErrors(edit) : [];
  const write = async (c: Category, removed?: boolean) => {
    try {
      await k.record({ type: 'PRODUCT_CATEGORY_SET', category: c, ...(removed ? { removed: true } : {}) }, 'products', `cat:${c.id}:${Date.now()}`);
      setMsg(removed ? `${c.label} removed; its items fall back to the standard pallet.` : `${c.label} saved.`);
      setEdit(null);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Nothing was written.');
    }
  };
  const num = (s: string) => (s.trim() === '' ? NaN : Number(s));
  return (
    <section className="border-t border-line px-4 py-3 text-[12.5px]" aria-label="Types of goods">
      <h2 className="text-[13px] font-semibold">Types of goods: the guess where an item has no size</h2>
      <p className="max-w-[100ch] text-muted">Assumptions, not measurements. Each plan that uses one says so. Network design reads the density for a shipment with a weight but no volume. Only an admin changes these.</p>
      <table className="mt-2 text-[12.5px]">
        <thead>
          <tr>
            {['Type of goods', 'Assumed density', 'Assumed package', 'Handling', ''].map((h) => (
              <th key={h} className={head}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...master.categories.values()].map((c) => (
            <tr key={c.id}>
              <td className={cell}>{c.label}</td>
              <td className={cx(cell, 'tnum')}>{c.kgPerCbm} kg per cbm</td>
              <td className={cx(cell, 'tnum')}>
                {c.pack.kind}, {size(c.pack)}, {c.pack.maxStack} high
              </td>
              <td className={cell}>{[c.thisSideUp && 'this side up', c.fragile && 'fragile'].filter(Boolean).join(', ')}</td>
              <td className={cell}>
                <span className="flex gap-1">
                  <Btn kind="line" disabled={!can} title={can ? undefined : 'Needs an admin'} onClick={() => setEdit(c)}>
                    Edit
                  </Btn>
                  <Btn kind="line" disabled={!can} onClick={() => void write(c, true)}>
                    Remove
                  </Btn>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {can && !edit && (
        <Btn kind="line" className="mt-2" onClick={() => setEdit({ id: '', label: '', kgPerCbm: 250, pack: { kind: 'pallet', l: 1.2, w: 0.8, h: 1.2, maxStack: 2 } })}>
          Add a type of goods
        </Btn>
      )}
      {edit && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2 text-[12px]"
          aria-label="Type of goods"
          onSubmit={(e) => {
            e.preventDefault();
            if (!errs.length) void write(edit);
          }}
        >
          <label className="flex flex-col">
            Name
            <input className={cx(field, 'w-44')} aria-label="Name" value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value, id: edit.id || '' })} />
          </label>
          <label className="flex flex-col">
            Id
            <input className={cx(field, 'mono w-28')} aria-label="Id" value={edit.id} onChange={(e) => setEdit({ ...edit, id: e.target.value.toLowerCase() })} />
          </label>
          <label className="flex flex-col">
            kg per cbm
            <input className={cx(field, 'tnum w-20')} aria-label="Density" value={String(edit.kgPerCbm)} onChange={(e) => setEdit({ ...edit, kgPerCbm: num(e.target.value) })} />
          </label>
          <label className="flex flex-col">
            Package
            <select className={field} aria-label="Guessed package type" value={edit.pack.kind} onChange={(e) => setEdit({ ...edit, pack: { ...edit.pack, kind: e.target.value as Pack['kind'] } })}>
              {PACK_KINDS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {(
            [
              ['l', 'Length m'],
              ['w', 'Width m'],
              ['h', 'Height m'],
              ['maxStack', 'Stack height'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col">
              {label}
              <input className={cx(field, 'tnum w-20')} aria-label={`Guessed ${label.toLowerCase()}`} value={String(edit.pack[key])} onChange={(e) => setEdit({ ...edit, pack: { ...edit.pack, [key]: num(e.target.value) } })} />
            </label>
          ))}
          <label className="flex h-7 items-center gap-1">
            <input type="checkbox" checked={!!edit.thisSideUp} onChange={(e) => setEdit({ ...edit, thisSideUp: e.target.checked })} /> This side up
          </label>
          <label className="flex h-7 items-center gap-1">
            <input type="checkbox" checked={!!edit.fragile} onChange={(e) => setEdit({ ...edit, fragile: e.target.checked })} /> Fragile
          </label>
          <Btn kind="solid" type="submit" disabled={errs.length > 0}>
            Save type of goods
          </Btn>
          <Btn kind="line" type="button" onClick={() => setEdit(null)}>
            Cancel
          </Btn>
          {errs.length > 0 && <p className="w-full text-red">{errs.join('; ')}.</p>}
        </form>
      )}
      {msg && (
        <p className="mt-1 text-ok" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}

export default ProductMasterView;
