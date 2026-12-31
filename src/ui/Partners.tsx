import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, MODE_LABEL, PARTIES } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { ordersByShipment } from '@/kernel/stock';
import { DOC_KIND_LABEL, MAX_LIFT_D, WARN_D, carrierBlock, carrierSubject, checklist, filterPartners, progress, sampleDocs, supplierPerf, supplierSubject, type DocKind, type DocView, type PartnerQueue, type Share } from '@/kernel/onboarding';
import { Btn, cx, Intro, PageHead } from './bits';
import { Def } from './Explore';

const D = 864e5;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const pct = (v: number) => `${Math.round(v * 100)}%`;
const share = (s: Share) => (s.value == null ? '—' : `${pct(s.value)} (${pct(s.lo)} to ${pct(s.hi)}), ${s.k} of ${s.n}`);
const docText = (d: DocView) => (d.state === 'expired' ? `expired ${date(d.expiresAt)}` : d.state === 'expiring' ? `expires in ${d.days} day${d.days === 1 ? '' : 's'}` : `to ${date(d.expiresAt)}`);

/** Network → Partners (#130): carrier documents and blocks, onboarding checklists, and supplier performance. */
export function PartnersView() {
  const k = useKernel();
  const now = k.now;
  const o = k.onboarding;
  const sim = k.workspace === 'sandbox';
  const [open, setOpen] = useState<string | null>(null);
  const [queue, setQueue] = useState<PartnerQueue>('all');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [doc, setDoc] = useState({ kind: 'insurance' as DocKind, name: '', expires: '' });
  const [lift, setLift] = useState<Record<string, string>>({});
  const [name, setName] = useState<Record<string, string>>({});
  const admin = k.can('CARRIER_BLOCK_LIFTED');
  const carded = useMemo(() => new Set([...k.rateCards.values()].map((c) => c.partyId)), [k.rateCards]);
  const byShip = useMemo(() => ordersByShipment(k.orders), [k.orders]);
  const suppliers = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    return supplierPerf(all, now - 90 * D, now + D, byShip);
  }, [k.archived, k.shipments, byShip, now]);
  const rows = PARTIES.map((p) => {
    const subject = carrierSubject(p.id);
    const partner = o.partners.get(subject);
    const items = checklist(o, subject, carded.has(p.id));
    return { p, subject, partner, items, prog: progress(items), block: carrierBlock(o, p.id, now) };
  });
  const blocked = filterPartners(rows, 'blocked').length;
  const expiring = filterPartners(rows, 'expiring').length;
  const shown = filterPartners(rows, queue);
  const useSample = async () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    // the lapsed and expiring documents go on the made-up carriers, never on a real company's name
    for (const [i, e] of sampleDocs(PARTIES.map((p) => p.id), t, ['USR'], ['EUR']).entries()) await k.record(e, 'partner', `sample:${t}:${i}`);
  };
  const addDoc = async (subject: string) => {
    const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(doc.expires) ? Date.parse(`${doc.expires}T23:59:59Z`) : NaN;
    if (!doc.name.trim() || !Number.isFinite(expiresAt)) return setMsg({ ok: false, t: 'Give the document a name and an expiry date.' });
    const t = Date.now();
    await k.record({ type: 'PARTNER_DOC_SET', subject, doc: { id: `d${t.toString(36)}`, kind: doc.kind, name: doc.name.trim(), expiresAt } }, 'partner', `doc:${subject}:${t}`);
    setDoc({ ...doc, name: '', expires: '' });
    setMsg({ ok: true, t: 'Document recorded.' });
  };
  // a function, not a component: a component declared here would be remounted on every keystroke
  const detail = (subject: string, items: ReturnType<typeof checklist>, docs: DocView[], kinds: DocKind[]) => (
    <div className="grid gap-4 bg-raise px-3 py-3 md:grid-cols-2" data-testid="partner-detail">
      <div>
        <div className="font-medium">Documents</div>
        {docs.length === 0 ? (
          <p className="text-muted">None on file.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-2">
                <span className="w-[86px] text-muted">{DOC_KIND_LABEL[d.kind]}</span>
                <span>{d.name}</span>
                <span className={cx(d.state === 'expired' ? 'text-red' : d.state === 'expiring' ? 'text-amber' : 'text-muted')}>{docText(d)}</span>
                <button className="ml-auto text-muted hover:text-ink" disabled={!k.canWrite} onClick={() => k.record({ type: 'PARTNER_DOC_REMOVED', subject, docId: d.id }, 'partner', `rm:${subject}:${d.id}:${Date.now()}`)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <select className={input} value={kinds.includes(doc.kind) ? doc.kind : kinds[0]} onChange={(e) => setDoc({ ...doc, kind: e.target.value as DocKind })} aria-label="Document kind">
            {kinds.map((x) => (
              <option key={x} value={x}>
                {DOC_KIND_LABEL[x]}
              </option>
            ))}
          </select>
          <input className={cx(input, 'w-[200px]')} placeholder="Name of the document" value={doc.name} onChange={(e) => setDoc({ ...doc, name: e.target.value })} aria-label="Document name" />
          <input className={input} type="date" value={doc.expires} onChange={(e) => setDoc({ ...doc, expires: e.target.value })} aria-label="Expires on" />
          <Btn kind="line" disabled={!k.canWrite} onClick={() => addDoc(subject)}>
            Add
          </Btn>
        </div>
      </div>
      <div>
        <div className="font-medium">Onboarding checklist</div>
        <ul className="mt-1 space-y-1">
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-2">
              {i.auto ? (
                <span className={cx('w-4 text-center', i.done ? 'text-ok' : 'text-amber')}>{i.done ? '✓' : '•'}</span>
              ) : (
                <input type="checkbox" className="w-4" checked={i.done} disabled={!k.canWrite} onChange={() => k.record({ type: 'PARTNER_STEP_SET', subject, step: i.id, done: !i.done }, 'partner', `step:${subject}:${i.id}:${Date.now()}`)} aria-label={i.label} />
              )}
              <span>{i.label}</span>
              {i.note && <span className="text-muted">{i.note}</span>}
              {i.auto && <span className="text-[11.5px] text-faint">from the records</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
  return (
    <div className="scroll-y h-full text-body" aria-label="Partners">
      <PageHead
        title={blocked ? `${blocked} carrier${blocked === 1 ? '' : 's'} blocked from new bookings` : 'No carrier is blocked from new bookings'}
        sub={
          <>
            <Intro className="" more={<>A document within {WARN_D} days of expiry is a warning; once one has expired the carrier cannot be sent a tender or awarded a lane until it is renewed, or an admin lifts the block with a reason for up to {MAX_LIFT_D} days. A document never entered blocks nothing: it shows as missing on the checklist.</>}>
              Insurance, licences and certificates with their expiry dates.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: shipments are simulated{o.hasSample ? ', and the documents are sample records' : ''}. Carrier names are labels only.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2" data-testid="partner-summary">
        <span>
          <b>{rows.length}</b> carriers
        </span>
        <span className={cx(blocked > 0 && 'text-red')}>
          <b>{blocked}</b> blocked from new bookings
        </span>
        <span className={cx(expiring > 0 && 'text-amber')}>
          <b>{expiring}</b> with a document expiring within {WARN_D} days
        </span>
        {k.canSimulate && !o.hasSample && (
          <Btn kind="line" disabled={!k.canWrite} title={k.canWrite ? undefined : 'Your role can read this, not change it'} onClick={useSample}>
            Use sample documents
          </Btn>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {(
          [
            ['blocked', 'Blocked'],
            ['expiring', 'Document expiring'],
            ['incomplete', 'Checklist incomplete'],
            ['all', 'All'],
          ] as const
        ).map(([v, label]) => (
          <button key={v} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[12px] text-muted" data-testid="partner-queue-count">
          {shown.length} of {rows.length} shown
        </span>
      </div>
      {!shown.length && <p className="mt-1 text-muted">No carriers in this queue.</p>}
      <table className="mt-2 w-full" aria-label="Carriers">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1 font-medium">Carrier</th>
            <th className="font-medium">Documents</th>
            <th className="font-medium">Checklist</th>
            <th className="font-medium">Booking</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ p, subject, partner, items, prog, block }) => (
            <Fragment key={p.id}>
              <tr className="border-b border-line2 align-top">
                <td className="py-1.5">
                  <button className="font-medium hover:underline" onClick={() => setOpen(open === subject ? null : subject)} aria-expanded={open === subject}>
                    {p.name}
                  </button>
                  <div className="text-[11.5px] text-muted">{MODE_LABEL[p.kind]}</div>
                </td>
                <td className="py-1.5 max-sm:min-w-[190px]">
                  {partner?.docs.length ? (
                    partner.docs.map((d) => (
                      <div key={d.id} className={cx(d.state === 'expired' ? 'text-red' : d.state === 'expiring' ? 'text-amber' : '')}>
                        {d.name}: {docText(d)}
                      </div>
                    ))
                  ) : (
                    <span className="text-muted">none on file</span>
                  )}
                </td>
                <td className={cx('tnum py-1.5', prog.complete ? 'text-ok' : 'text-muted')}>
                  {prog.done} of {prog.of}
                  {prog.complete ? ' · complete' : ''}
                </td>
                <td className="py-1.5">
                  {!block ? (
                    <span className="text-ok">Can be booked</span>
                  ) : block.lifted ? (
                    <span className="text-amber">
                      Block lifted until {date(block.lifted.until)} by {k.nameOf(block.lifted.by)}: {block.lifted.reason}
                    </span>
                  ) : (
                    <>
                      <span className="font-medium text-red">Blocked</span> <span className="text-muted">{block.why}</span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <input className={cx(input, 'w-[220px]')} placeholder="Reason to lift the block" value={lift[p.id] ?? ''} onChange={(e) => setLift({ ...lift, [p.id]: e.target.value })} aria-label={`Reason to lift the block on ${p.name}`} />
                        <Btn
                          kind="line"
                          disabled={!admin || !(lift[p.id] ?? '').trim()}
                          title={admin ? undefined : 'Only an admin can lift a block'}
                          onClick={async () => {
                            await k.record({ type: 'CARRIER_BLOCK_LIFTED', partyId: p.id, reason: lift[p.id].trim(), until: Date.now() + 14 * D }, 'partner', `lift:${p.id}:${Date.now()}`);
                            setMsg({ ok: true, t: `Block on ${p.name} lifted for 14 days.` });
                          }}
                        >
                          Lift for 14 days
                        </Btn>
                      </div>
                    </>
                  )}
                </td>
              </tr>
              {open === subject && (
                <tr>
                  <td colSpan={4} className="border-b border-line2 p-0">
                    {detail(subject, items, partner?.docs ?? [], ['insurance', 'licence', 'certificate'])}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>

      <h2 className="mt-6 text-section font-semibold">
        Suppliers, last 90 days
        <Def name={OTHER_DEFINITIONS.supplierPerformance.name} text={OTHER_DEFINITIONS.supplierPerformance.definition} />
      </h2>
      <p className="mt-1 max-w-[980px] text-muted">Orders carry no supplier name yet, so a supplier is the place a client’s orders ship from. Name it to keep its checklist and certificates under that name.</p>
      {suppliers.length === 0 ? (
        <p className="mt-1 text-muted">No delivered shipment in the period carries order lines.</p>
      ) : (
        <table className="mt-1 w-full" aria-label="Suppliers">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">Supplier</th>
              <th className="text-right font-medium">Shipments</th>
              <th className="text-right font-medium">Handed over on time</th>
              <th className="text-right font-medium">Lines in full</th>
              <th className="text-right font-medium">Units short</th>
              <th className="pl-4 font-medium">Checklist</th>
            </tr>
          </thead>
          <tbody>
            {suppliers.map((s) => {
              const subject = supplierSubject(s.key);
              const items = checklist(o, subject);
              const prog = progress(items);
              const named = o.names.get(s.key);
              return (
                <Fragment key={s.key}>
                  <tr className="tnum border-b border-line2 align-top">
                    <td className="py-1.5">
                      <button className="font-medium hover:underline" onClick={() => setOpen(open === subject ? null : subject)} aria-expanded={open === subject}>
                        {named ?? `Ships from ${LOC[s.origin]?.name ?? s.origin}`}
                      </button>
                      <div className="text-[11.5px] text-muted">
                        for {CLIENT[s.clientId]?.short ?? s.clientId}
                        {named ? `, from ${LOC[s.origin]?.name ?? s.origin}` : ''}
                      </div>
                    </td>
                    <td className="text-right">{s.shipments}</td>
                    <td className="text-right">{share(s.handedOver)}</td>
                    <td className="text-right">{share(s.inFull)}</td>
                    <td className="text-right">{s.shortUnits.toLocaleString('en-IN')}</td>
                    <td className={cx('pl-4', prog.complete ? 'text-ok' : 'text-muted')}>
                      {prog.done} of {prog.of}
                    </td>
                  </tr>
                  {open === subject && (
                    <tr>
                      <td colSpan={6} className="border-b border-line2 p-0">
                        <div className="flex flex-wrap items-center gap-1.5 bg-raise px-3 pt-3">
                          <input className={cx(input, 'w-[240px]')} placeholder="Supplier’s name" value={name[s.key] ?? named ?? ''} onChange={(e) => setName({ ...name, [s.key]: e.target.value })} aria-label="Supplier name" />
                          <Btn kind="line" disabled={!k.canWrite || !(name[s.key] ?? '').trim()} onClick={() => k.record({ type: 'SUPPLIER_NAMED', key: s.key, name: name[s.key].trim() }, 'partner', `name:${s.key}:${Date.now()}`)}>
                            Save the name
                          </Btn>
                        </div>
                        {detail(subject, items, o.partners.get(subject)?.docs ?? [], ['certificate', 'insurance', 'licence'])}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="mt-1 text-[12px] text-muted">Measured from recorded steps and receipts{sim ? ' (simulated here)' : ''}. A share is shown with its 95% range: with few shipments it is wide.</p>
      </div>
    </div>
  );
}
