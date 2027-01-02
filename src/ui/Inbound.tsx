import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { parseCsv } from '@/kernel/intake';
import {
  TRANSIT_DAYS,
  filterInboundPos,
  guessPoMapping,
  lineStatus,
  linkState,
  practiceUpdates,
  projectInbound,
  readInboundPos,
  samplePoRows,
  updateErrors,
  type InboundPo,
  type InboundQueue,
  type LineUpdate,
  type PoState,
  type SupplierLinkRow,
} from '@/kernel/inbound';
import { Btn, cx, Intro } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { readFileRows } from './xlsx';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const date = (t?: number) => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–');
const STATUS_CLASS = { shipped: 'text-ok', 'on track': 'text-ok', late: 'text-red', 'no word': 'text-muted' } as const;
type Rec = { type: string } & Record<string, unknown>;

/** Inbound purchase orders (#497): the shipper's orders with its suppliers, line by line, and what each supplier says
 *  through a link with no account. Late lines also show under stock at risk. */
export function Inbound() {
  const k = useKernel();
  const pos = useMemo(() => projectInbound(k.events), [k.events]);
  const list = useMemo(() => [...pos.values()].sort((a, b) => Math.min(...a.lines.map((l) => l.dueAt)) - Math.min(...b.lines.map((l) => l.dueAt))), [pos]);
  const [queue, setQueue] = useState<InboundQueue>('all');
  const queueOptions: readonly QueueOption<InboundQueue>[] = (
    [
      ['attention', 'Needs attention', 'Queue: purchase orders needing attention'],
      ['late', 'Late line', 'Queue: purchase orders with a late line'],
      ['silent', 'No word yet', 'Queue: purchase orders with no word yet'],
      ['moving', 'On track or shipped', 'Queue: purchase orders on track or shipped'],
      ['all', 'All purchase orders', 'Queue: every purchase order'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterInboundPos(list, v, k.now).length]);
  const shown = queueShown(list, filterInboundPos(list, queue, k.now), queueOptions.map((o) => o[3]));
  const [paste, setPaste] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const live = k.workspace === 'live';
  const api = live ? k.supplierLinks : undefined;
  const [links, setLinks] = useState<SupplierLinkRow[]>([]);
  const [made, setMade] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    api?.list().then((x) => alive && setLinks(x), () => undefined);
    return () => {
      alive = false;
    };
  }, [api, tick]);

  const importRows = async (rows: string[][], sample = false) => {
    const r = readInboundPos(rows, guessPoMapping(rows[0] ?? []));
    if (!r.pos.length) return setMsg({ ok: false, t: `Nothing imported. ${r.errors.slice(0, 5).map((e) => `Row ${e.row}: ${e.msg}.`).join(' ')}` });
    await k.record({ type: 'INBOUND_PO_IMPORTED', pos: r.pos, ...(sample ? { sample: true } : {}) } as Rec, 'inbound', `import:${Date.now()}`);
    setPaste(null);
    const bad = r.errors.length ? ` ${r.errors.length} row${r.errors.length === 1 ? '' : 's'} refused: ${r.errors.slice(0, 3).map((e) => `row ${e.row}: ${e.msg}`).join('; ')}${r.errors.length > 3 ? '; and more' : ''}.` : '';
    setMsg({ ok: true, t: `${r.pos.length} purchase order${r.pos.length === 1 ? '' : 's'} imported, ${r.pos.reduce((n, p) => n + p.lines.length, 0)} lines.${bad}` });
  };
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      await importRows(await readFileRows(f));
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  const practice = async () => {
    const all = practiceUpdates(list, k.now);
    for (const u of all) await k.record({ type: 'SUPPLIER_UPDATE', poId: u.poId, updates: u.updates, via: 'sample' } as Rec, 'inbound', `${u.poId}:practice:${Date.now()}`);
    setMsg({ ok: true, t: `Practice answers added for ${all.length} sample purchase orders; one is left without an answer.` });
  };
  const make = async (p: PoState) => {
    if (!api) return;
    try {
      const url = api.url(await api.create(p.id));
      setMade((m) => ({ ...m, [p.id]: url }));
      setTick((t) => t + 1);
      navigator.clipboard?.writeText(url).then(() => setMsg({ ok: true, t: `Link for ${p.supplier} copied. Send it yourself; it is shown once.` }), () => setMsg({ ok: true, t: 'Copy the link below and send it yourself; it is shown once.' }));
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  const revoke = async (p: PoState) => {
    if (!api) return;
    try {
      await api.revoke(p.id);
      setMade(({ [p.id]: _, ...m }) => m);
      setTick((t) => t + 1);
      setMsg({ ok: true, t: `The link for ${p.ref} no longer opens.` });
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  const linkOf = (id: string) => links.filter((l) => l.poId === id).sort((a, b) => b.createdAt - a.createdAt)[0];
  const sampleShown = list.some((p) => p.sample);

  return (
    <section className="mt-6" aria-label="Inbound purchase orders" data-testid="inbound">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-section font-semibold">Inbound purchase orders</h2>
        {sampleShown && <span className="text-[12px] text-amber">The sample purchase orders and their answers are made up.</span>}
      </div>
      <Intro className="mt-1 max-w-[980px] text-muted" more={<>Each supplier gets a link to its own order, with no account and no prices, to say when each line will be ready and what has shipped. Late lines also show under stock at risk.</>}>
        Import a client’s purchase orders with its suppliers. A line is late when its ready date plus {TRANSIT_DAYS} days in transit (an assumption, not a measured time) is after its due date, or the due date has passed without it shipping in full.
      </Intro>
      {msg && (
        <div className={cx('mt-1', msg.ok ? 'text-ok' : 'text-red')} role="status">
          {msg.t}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Btn kind="line" disabled={!k.canWrite} onClick={() => setPaste(paste == null ? '' : null)}>
          Paste purchase order lines
        </Btn>
        <label className={cx('cursor-pointer rounded-[4px] border border-line px-2 py-1', !k.canWrite && 'pointer-events-none opacity-50')}>
          Import a sheet
          <input type="file" accept=".csv,.xlsx,.xls" className="hidden" aria-label="Purchase order sheet" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
        </label>
        {k.canSimulate && !sampleShown && (
          <Btn kind="line" disabled={!k.canWrite} onClick={() => importRows(samplePoRows(k.now), true)}>
            Use sample purchase orders
          </Btn>
        )}
        {k.canSimulate && sampleShown && !list.some((p) => p.sample && p.lines.some((l) => l.heardAt)) && (
          <Btn kind="line" disabled={!k.canWrite} onClick={practice}>
            Add practice supplier answers
          </Btn>
        )}
      </div>
      {paste != null && (
        <div className="mt-2">
          <textarea className="h-28 w-full max-w-[980px] rounded-[4px] border border-line bg-raise p-2 font-mono text-[12px]" aria-label="Purchase order lines" placeholder="PO number, Buyer, Vendor, Line, Material, Description, Order quantity, Delivery date, Plant" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <Btn kind="line" disabled={!paste.trim()} onClick={() => importRows(parseCsv(paste))}>
            Import
          </Btn>
        </div>
      )}
      {!live && list.length > 0 && <p className="mt-1 text-muted">Links to suppliers are made in the live workspace, with a team database.</p>}
      {live && !k.supplierLinks && list.length > 0 && <p className="mt-1 text-muted">Links need the team database (standalone, signed in).</p>}
      {list.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={list.length} shown={shown.length} groupLabel="Filter purchase orders by queue" countTestId="inbound-queue-count" />
      )}
      {list.length === 0 ? (
        <p className="mt-2 text-muted" data-testid="inbound-none">
          No purchase order imported yet.
        </p>
      ) : !shown.length ? (
        <p className="mt-2 text-muted">No purchase order in this queue.</p>
      ) : (
        shown.map((p) => <Po key={p.id} p={p} link={linkOf(p.id)} made={made[p.id]} canLink={!!api && k.canWrite} onMake={() => make(p)} onRevoke={() => revoke(p)} />)
      )}
    </section>
  );
}

function Po({ p, link, made, canLink, onMake, onRevoke }: { p: PoState; link?: SupplierLinkRow; made?: string; canLink: boolean; onMake: () => void; onRevoke: () => void }) {
  const k = useKernel();
  const [edit, setEdit] = useState(false);
  const state = link ? linkState(link, k.now) : undefined;
  return (
    <div className="mt-2 rounded-[4px] border border-line" data-testid="inbound-po">
      <div className="flex flex-wrap items-baseline gap-x-3 border-b border-line bg-raise px-3 py-1.5">
        <b>{p.ref}</b>
        <span>{p.supplier}</span>
        <span className="text-muted">for {CLIENT[p.clientId]?.name ?? p.clientId}</span>
        <span className="text-muted">
          {state === 'answered' ? `Link answered ${link!.answers} time${link!.answers === 1 ? '' : 's'}, open until ${date(link!.expiresAt)}` : state === 'open' ? `Link open until ${date(link!.expiresAt)}, no answer yet` : state === 'expired' ? 'Link closed' : state === 'revoked' ? 'Link withdrawn' : ''}
        </span>
        <span className="ml-auto flex gap-2">
          {canLink && (
            <Btn kind="line" onClick={onMake}>
              {link ? 'Make a new link' : 'Make supplier link'}
            </Btn>
          )}
          {canLink && (state === 'open' || state === 'answered') && (
            <Btn kind="line" onClick={onRevoke}>
              Withdraw link
            </Btn>
          )}
          {k.canWrite && (
            <Btn kind="line" onClick={() => setEdit(!edit)}>
              Record what the supplier said
            </Btn>
          )}
        </span>
      </div>
      {made && <div className="break-all px-3 py-1 text-[11.5px] text-muted">{made}</div>}
      <table className="w-full" aria-label={`Lines of ${p.ref}`}>
        <thead className="text-left text-muted">
          <tr>
            <th className="px-3 py-1 font-normal">Line</th>
            <th className="px-2 font-normal">Item</th>
            <th className="px-2 text-right font-normal">Qty</th>
            <th className="px-2 font-normal">Plant</th>
            <th className="px-2 font-normal">Due</th>
            <th className="px-2 font-normal">Ready</th>
            <th className="px-2 text-right font-normal">Shipped</th>
            <th className="px-2 font-normal">Carrier</th>
            <th className="px-2 font-normal">Status</th>
          </tr>
        </thead>
        <tbody>
          {p.lines.map((l) => {
            const s = lineStatus(l, k.now);
            return (
              <tr key={l.line} className="border-t border-line" data-testid="inbound-line">
                <td className="px-3 py-1">{l.line}</td>
                <td className="px-2">
                  <span className="mono">{l.sku}</span> <span className="text-muted">{l.description}</span>
                </td>
                <td className="px-2 text-right">{l.qty.toLocaleString('en-IN')}</td>
                <td className="px-2">{LOC[l.site]?.name ?? l.site}</td>
                <td className="px-2">{date(l.dueAt)}</td>
                <td className="px-2">{date(l.readyAt)}</td>
                <td className="px-2 text-right">{l.qtyShipped != null ? l.qtyShipped.toLocaleString('en-IN') : '–'}</td>
                <td className="px-2">{[l.carrier, l.reference].filter(Boolean).join(' · ') || '–'}</td>
                <td className={cx('px-2', STATUS_CLASS[s.status])}>
                  {s.status}
                  {s.status === 'late' && s.gapD ? `, ${s.gapD} d` : ''}
                  {l.via && <span className="text-[11px] text-muted"> · {l.via === 'link' ? 'from the supplier' : l.via === 'sample' ? 'practice' : 'typed in'}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {edit && <ManualUpdate p={p} onDone={() => setEdit(false)} />}
    </div>
  );
}

/** The team types in what a supplier said on a call or by email (via 'manual'). */
function ManualUpdate({ p, onDone }: { p: InboundPo; onDone: () => void }) {
  const k = useKernel();
  const [line, setLine] = useState(String(p.lines[0]?.line ?? 1));
  const [ready, setReady] = useState('');
  const [shipped, setShipped] = useState('');
  const [err, setErr] = useState('');
  const save = async () => {
    const u: LineUpdate = { line: Number(line), ...(ready ? { readyAt: Date.parse(`${ready}T12:00:00Z`) } : {}), ...(shipped.trim() ? { qtyShipped: Number(shipped.replace(/[,\s]/g, '')) } : {}) };
    if (u.readyAt == null && u.qtyShipped == null) return setErr('Give a ready date or a quantity shipped.');
    const e = updateErrors([u], p);
    if (e.length) return setErr(e.join(' '));
    await k.record({ type: 'SUPPLIER_UPDATE', poId: p.id, updates: [u], via: 'manual' } as Rec, 'inbound', `${p.id}:manual:${Date.now()}`);
    onDone();
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2" aria-label="Record what the supplier said">
      <select className={input} aria-label="Line" value={line} onChange={(e) => setLine(e.target.value)}>
        {p.lines.map((l) => (
          <option key={l.line} value={l.line}>
            Line {l.line} · {l.sku}
          </option>
        ))}
      </select>
      <input type="date" className={input} aria-label="Ready on" value={ready} onChange={(e) => setReady(e.target.value)} />
      <input className={cx(input, 'w-28')} aria-label="Quantity shipped" placeholder="Shipped" value={shipped} onChange={(e) => setShipped(e.target.value)} />
      <Btn kind="line" onClick={save}>
        Save
      </Btn>
      {err && <span className="text-red">{err}</span>}
    </div>
  );
}
