// Documents the OS makes from a shipment (#389), in the shipment's Documents tab: a lorry receipt, a delivery
// challan, shipping instructions and a packing list, previewed as an A4 page and printed. Fields the OS does not hold
// are blank and listed. Printing records DOCUMENT_GENERATED (kind and version) on the shipment. The team's own name,
// address and GSTIN come from settings that an admin keeps here.
import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import { EMPTY_TEAM, MADE_LABEL, filterMadeDocs, makeDocument, projectDocMake, type MadeDocument, type MadeKind, type MadeQueue, type TeamDetails } from '@/kernel/docmake';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';

const KINDS: MadeKind[] = ['LR', 'CHALLAN', 'SI', 'PACKING'];
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';

function printEl(el: HTMLElement | null) {
  if (!el) return;
  el.setAttribute('data-print-sheet', '');
  document.body.classList.add('print-sheet');
  const done = () => {
    document.body.classList.remove('print-sheet');
    el.removeAttribute('data-print-sheet');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  try {
    window.print();
  } catch {
    done();
  }
}

const Val = ({ v, short }: { v: string | null; short?: boolean }) => (v == null ? <span className={cx('inline-block border-b border-dotted border-muted', short ? 'min-w-[40px]' : 'min-w-[120px]')}>&nbsp;</span> : <>{v}</>);

/** The A4 page: header, the two parties, the fields, the goods and the totals. */
function Page({ d }: { d: MadeDocument }) {
  return (
    <div className="mx-auto w-full max-w-[794px] bg-white p-8 text-[12px] leading-snug text-black shadow-sm print:max-w-none print:p-0 print:shadow-none" data-testid="made-page">
      <div className="flex items-baseline justify-between border-b-2 border-black pb-2">
        <h3 className="text-[18px] font-bold">{d.title}</h3>
        <div className="text-right">
          <div className="font-mono font-semibold">{d.number}</div>
          <div>Date {d.date}</div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4">
        {[d.from, d.to].map((side, i) => (
          <div key={i} className="rounded border border-black/40 p-2">
            {side.map((r) => (
              <div key={r.label}>
                <span className="text-black/60">{r.label}: </span>
                <Val v={r.value} />
              </div>
            ))}
          </div>
        ))}
      </div>
      <table className="mt-3 w-full">
        <tbody>
          {d.rows.map((r) => (
            <tr key={r.label} className="border-b border-black/15">
              <td className="w-[40%] py-0.5 text-black/60">{r.label}</td>
              <td className="py-0.5">
                <Val v={r.value} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {d.table && (
        <table className="mt-3 w-full border border-black/40 text-[11.5px]">
          <thead>
            <tr className="bg-black/5 text-left">
              {d.table.columns.map((c) => (
                <th key={c} className="border-b border-black/40 px-1.5 py-1 font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.table.rows.map((r, i) => (
              <tr key={i} className="border-b border-black/15">
                {r.map((c, j) => (
                  <td key={j} className={cx('px-1.5 py-0.5', j !== 1 && 'whitespace-nowrap')}>
                    <Val v={c} short />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-6">
        {d.totals.map((r) => (
          <div key={r.label}>
            <span className="text-black/60">{r.label}: </span>
            <span className="font-semibold">
              <Val v={r.value} />
            </span>
          </div>
        ))}
      </div>
      <div className="mt-10 grid grid-cols-2 gap-8">
        <div className="border-t border-black pt-1 text-black/60">Signature and stamp, issued by</div>
        <div className="border-t border-black pt-1 text-black/60">Received by, with date</div>
      </div>
      <p className="mt-4 text-[10.5px] text-black/60">{d.foot}</p>
    </div>
  );
}

function TeamEditor({ team, onDone }: { team: TeamDetails; onDone: () => void }) {
  const k = useKernel();
  const [t, setT] = useState<TeamDetails>(team);
  const fields: [keyof TeamDetails, string, string][] = [
    ['name', 'Registered name', 'w-64'],
    ['address', 'Address', 'w-96'],
    ['gstin', 'GSTIN', 'w-44 font-mono'],
    ['pan', 'PAN', 'w-32 font-mono'],
    ['phone', 'Phone', 'w-36'],
    ['email', 'Email', 'w-56'],
  ];
  const gstOk = t.gstin === '' || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(t.gstin.toUpperCase());
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-[4px] border border-line p-2" aria-label="Your company on documents">
      {fields.map(([key, label, w]) => (
        <label key={key} className="text-[12px] text-muted">
          {label}
          <input className={cx(input, 'mt-0.5 block', w, key === 'gstin' && !gstOk && 'border-red')} value={t[key]} onChange={(e) => setT({ ...t, [key]: e.target.value })} />
        </label>
      ))}
      <Btn
        kind="solid"
        disabled={!gstOk}
        onClick={async () => {
          await k.record({ type: 'TEAM_DETAILS_SET', details: t }, 'settings', `team:${Date.now()}`);
          onDone();
        }}
      >
        Save
      </Btn>
      {!gstOk && <span className="self-center text-[12px] text-red">A GSTIN is 15 characters, such as 27AAACB1234C1Z5.</span>}
    </div>
  );
}

export function MadeDocs({ s, canWrite }: { s: ShipmentState; canWrite: boolean }) {
  const k = useKernel();
  const dm = useMemo(() => projectDocMake(k.events), [k.events]);
  const made = dm.made.get(s.id) ?? [];
  const [kind, setKind] = useState<MadeKind | null>(null);
  const [queue, setQueue] = useState<MadeQueue>('all');
  const queueOptions: readonly QueueOption<MadeQueue>[] = [
    ['blank', 'Fields left blank', 'Show documents with fields left blank', filterMadeDocs(made, 'blank').length],
    ['complete', 'Complete', 'Show complete documents', filterMadeDocs(made, 'complete').length],
    ['LR', 'Lorry receipts', 'Show lorry-receipt documents', filterMadeDocs(made, 'LR').length],
    ['CHALLAN', 'Delivery challans', 'Show delivery-challan documents', filterMadeDocs(made, 'CHALLAN').length],
    ['SI', 'Shipping instructions', 'Show shipping-instruction documents', filterMadeDocs(made, 'SI').length],
    ['PACKING', 'Packing lists', 'Show packing-list documents', filterMadeDocs(made, 'PACKING').length],
    ['all', 'All documents', 'Show all documents', filterMadeDocs(made, 'all').length],
  ];
  const shownMade = queueShown([...made].reverse(), filterMadeDocs([...made].reverse(), queue), queueOptions.map(([, , , count]) => count));
  const [editTeam, setEditTeam] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const admin = k.can('TEAM_DETAILS_SET');
  // the order lines the shipment carries, from the load it was booked from
  const orderLines = useMemo(() => {
    const load = [...k.loads.values()].find((l) => l.shipmentId === s.id);
    return (load?.orderIds ?? []).flatMap((id) => {
      const o = k.orders.get(id);
      return o ? o.lines.map((l) => ({ ...l, po: o.ref })) : [];
    });
  }, [k.loads, k.orders, s.id]);
  const version = (x: MadeKind) => made.filter((d) => d.kind === x).length + 1;
  const doc = kind
    ? makeDocument(kind, s, { team: dm.team, clientName: (id) => CLIENT[id]?.name, partyName: (id) => PARTY[id]?.name, place: (id) => (LOC[id] ? { name: LOC[id].name, code: LOC[id].code, country: LOC[id].country } : undefined), orderLines, now: Date.now(), version: version(kind) }, k.workspace === 'sandbox')
    : null;
  const road = s.plan.legs.some((l) => l.mode === 'road');
  const sea = s.plan.legs.some((l) => l.mode === 'ocean' || l.mode === 'air');
  return (
    <section aria-label="Make a document" className="rounded-[4px] border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[12.5px] font-semibold">Make a document</h3>
        {KINDS.map((x) => (
          <Btn key={x} kind={kind === x ? 'solid' : 'line'} onClick={() => setKind(kind === x ? null : x)} title={(x === 'LR' || x === 'CHALLAN') && !road ? 'This shipment has no road leg' : x === 'SI' && !sea ? 'This shipment has no sea or air leg' : undefined}>
            {MADE_LABEL[x]}
          </Btn>
        ))}
        <span className="ml-auto text-[12px] text-muted">
          {dm.team.name ? `As ${dm.team.name}.` : 'Your company details are not set yet.'}{' '}
          {admin && (
            <button className="underline" onClick={() => setEditTeam(!editTeam)}>
              {editTeam ? 'Close' : dm.team.name ? 'Change' : 'Set them'}
            </button>
          )}
        </span>
      </div>
      {editTeam && <div className="mt-2"><TeamEditor team={dm.team ?? EMPTY_TEAM} onDone={() => setEditTeam(false)} /></div>}
      <p className="mt-1 text-[12px] text-muted">Every field comes from this shipment, its order lines and master data. What the OS does not hold is left blank to fill by hand, never guessed.</p>
      {doc && (
        <div className="mt-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {doc.missing.length > 0 ? (
              <span className="text-[12.5px] text-amber" data-testid="made-missing">
                Not held, left blank: {doc.missing.join(', ')}.
              </span>
            ) : (
              <span className="text-[12.5px] text-ok">Every field is filled from what the OS holds.</span>
            )}
            <Btn
              kind="solid"
              className="ml-auto"
              disabled={!canWrite}
              onClick={async () => {
                await k.record({ type: 'DOCUMENT_GENERATED', forShipment: s.id, kind: doc.kind, version: doc.version, number: doc.number, missing: doc.missing }, 'docs', `made:${s.id}:${doc.kind}:${doc.version}`);
                printEl(page.current);
              }}
            >
              Print {MADE_LABEL[doc.kind].toLowerCase()}
            </Btn>
          </div>
          <div ref={page} className="overflow-x-auto rounded-[4px] bg-hover p-3 print:bg-transparent print:p-0">
            <Page d={doc} />
          </div>
        </div>
      )}
      {made.length > 0 && (
        <>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={made.length} shown={shownMade.length} groupLabel="Documents made queue" countTestId="made-queue-count" />
          {!shownMade.length && <p className="mt-1 text-[12px] text-muted">No documents in this queue.</p>}
          <div className="overflow-x-auto">
        <table className="mt-1 w-full min-w-[560px] text-[12.5px]" aria-label="Documents made">
          <tbody>
            {shownMade.map((d) => (
              <tr key={`${d.kind}${d.version}`} className="border-t border-line2">
                <td className="py-1 font-mono">{d.number}</td>
                <td>{MADE_LABEL[d.kind]}</td>
                <td className="text-muted">
                  made by {k.nameOf(d.by)} {abs(d.at)}
                </td>
                <td className="text-muted">{d.missing.length ? `${d.missing.length} field${d.missing.length === 1 ? '' : 's'} left blank` : 'complete'}</td>
              </tr>
            ))}
          </tbody>
        </table>
          </div>
        </>
      )}
    </section>
  );
}
