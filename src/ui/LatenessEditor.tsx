import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { FALLBACK, STOCKOUT_WINDOW_D, STOPPAGE_WINDOW_D, filterLatenessRows, type LatenessQueue, type LatenessValues, type Setting } from '@/kernel/lateness';
import { linesOf } from '@/kernel/stock';
import { CLIENTS, LOC } from '@/kernel/ref';
import { Btn, cx } from './bits';
import { QueueFilter, queueFilterVisible, type QueueOption } from './QueueFilter';
import { day } from './format';

const inr = (v?: number) => (v == null ? '—' : `₹${Math.round(v).toLocaleString('en-IN')}`);
const num = 'h-6 w-24 rounded-[4px] border border-line bg-raise px-1 text-right text-[16px] tnum sm:text-[12px]';

/** What a late delivery costs, per client and per receiving site. Each entry is an event with who set it. */
export function LatenessEditor() {
  const k = useKernel();
  const [edit, setEdit] = useState(false);
  const [queue, setQueue] = useState<LatenessQueue>('all');
  const sites = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of k.list) for (const l of linesOf(s)) m.set(l.site ?? s.plan.destination, (m.get(l.site ?? s.plan.destination) ?? 0) + 1);
    for (const key of k.lateness.sites.keys()) if (!m.has(key)) m.set(key, 0);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [k.list, k.lateness.sites]);
  const open = k.list.filter((s) => !s.actualDelivery);
  const own = open.filter((s) => !k.lateCost.of!(s).assumed).length;
  const clientRows = CLIENTS.map((c) => ({ c, cur: k.lateness.clients.get(c.id) }));
  const siteRows = sites.map(([id, n]) => ({ id, n, cur: k.lateness.sites.get(id) }));
  const queueOptions: readonly QueueOption<LatenessQueue>[] = [
    ['attention', 'Needs attention', 'Queue: clients and sites with nothing set', filterLatenessRows(clientRows, 'attention').length + filterLatenessRows(siteRows, 'attention').length],
    ['set', 'Costs set', 'Queue: clients and sites with costs held', filterLatenessRows(clientRows, 'set').length + filterLatenessRows(siteRows, 'set').length],
    ['all', 'All clients and sites', 'Queue: every client and site', filterLatenessRows(clientRows, 'all').length + filterLatenessRows(siteRows, 'all').length],
  ];
  const queueVisible = queueFilterVisible(clientRows.length + siteRows.length, queueOptions.map((o) => o[3]));
  const shownClients = queueVisible ? filterLatenessRows(clientRows, queue) : clientRows;
  const shownSites = queueVisible ? filterLatenessRows(siteRows, queue) : siteRows;
  const h2 = 'text-[13px] font-semibold';
  return (
    <div>
      <div className="mt-5 flex items-center gap-2">
        <h2 className={h2}>Cost of lateness</h2>
        {k.can('LATENESS_SET') && (
          <Btn className="ml-auto" onClick={() => setEdit((v) => !v)}>
            {edit ? 'Done' : 'Edit costs'}
          </Btn>
        )}
      </div>
      <p className="mt-0.5 text-[12px] text-muted">
        What a late delivery costs, used by the ops room, the twin and the stress test to price moves. Client penalties apply per late shipment and per day; stock-out costs apply to order lines needed within {STOCKOUT_WINDOW_D} days of the planned delivery; a line stoppage applies when lines are needed within {STOPPAGE_WINDOW_D} days. Where nothing is set, a flat {inr(FALLBACK.standard)} a day ({inr(FALLBACK.premium)} for a premium client) is used and labelled as an assumption. {open.length ? `Now ${own} of ${open.length} open shipments use their own costs.` : ''}
      </p>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={clientRows.length + siteRows.length} shown={shownClients.length + shownSites.length} groupLabel="Clients and sites queue" className="mt-2" />
      {shownClients.length + shownSites.length === 0 && <p className="mt-1 text-[12.5px] text-muted">No clients or sites in this queue.</p>}
      <div className="scroll-x mt-2">
        <table className="w-full text-[12.5px]" aria-label="Client late-delivery penalties">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 font-medium">Client</th>
              <th className="py-1 text-right font-medium">Per day late</th>
              <th className="py-1 text-right font-medium">Per late shipment</th>
              <th className="py-1 text-right font-medium">Cap per shipment</th>
              <th className="py-1 pl-3 font-medium">Source</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shownClients.map(({ c, cur }) => (
              <Row key={c.id} label={c.short} scope="client" id={c.id} cur={cur} edit={edit} fields={['perDay', 'perLate', 'cap']} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="scroll-x mt-3">
        <table className="w-full text-[12.5px]" aria-label="Site stock-out and stoppage costs">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="py-1 font-medium">Receiving site</th>
              <th className="py-1 text-right font-medium">Stock-out, per line per day</th>
              <th className="py-1 text-right font-medium">Line stoppage, per day</th>
              <th className="py-1 pl-3 font-medium">Source</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shownSites.map(({ id, n, cur }) => (
              <Row key={id} label={`${LOC[id]?.name ?? id}${n ? ` (${n} lines)` : ''}`} scope="site" id={id} cur={cur} edit={edit} fields={['stockoutPerLineDay', 'stoppagePerDay']} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ label, scope, id, cur, edit, fields }: { label: string; scope: 'client' | 'site'; id: string; cur?: Setting; edit: boolean; fields: (keyof LatenessValues)[] }) {
  const k = useKernel();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries([...fields, 'note' as const].map((f) => [f, cur?.[f] != null ? String(cur[f]) : ''])));
  const parsed: LatenessValues = { note: v.note || undefined };
  let valid = true;
  for (const f of fields) {
    if (v[f] === '') continue;
    const x = Number(v[f]);
    if (!Number.isFinite(x) || x < 0) valid = false;
    else (parsed as Record<string, unknown>)[f] = x;
  }
  const any = fields.some((f) => parsed[f] != null);
  return (
    <tr className="border-t border-line2">
      <td className="py-1">{label}</td>
      {fields.map((f) => (
        <td key={f} className="tnum py-1 text-right">
          {edit ? <input className={num} inputMode="decimal" placeholder="—" value={v[f]} onChange={(e) => setV({ ...v, [f]: e.target.value })} aria-label={`${label} ${f}`} /> : inr(cur?.[f] as number | undefined)}
        </td>
      ))}
      <td className={cx('py-1 pl-3 text-[11.5px]', cur ? 'text-muted' : 'text-faint')}>
        {edit ? <input className={cx(num, 'w-48 text-left')} placeholder="Where it comes from" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} aria-label={`${label} source`} /> : cur ? `${cur.note ? `${cur.note} · ` : ''}${k.nameOf(cur.by)}, ${day(cur.at)}` : 'nothing set'}
      </td>
      <td className="space-x-1 py-1 text-right">
        {edit && (
          <>
            <Btn kind="line" disabled={!valid || !any} onClick={() => k.setLateness(scope, id, parsed)}>
              Save
            </Btn>
            {cur && <Btn onClick={() => k.setLateness(scope, id, null)}>Clear</Btn>}
          </>
        )}
      </td>
    </tr>
  );
}
