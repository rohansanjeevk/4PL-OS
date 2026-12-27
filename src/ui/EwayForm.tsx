// Record an e-way bill's number and validity (#1220): on the shipment's road leg, on its exception, and beside a message
// that gives it. A person enters or confirms it and says where they saw it; nothing is filled in from a guess.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { checkEway, ewayLeg, ewayOnRecord, ewayRecordedFrom, needsEway, storedEway } from '@/kernel/eway';
import { buildIndex, zonedToUtc, type RefType, type StagingItem } from '@/kernel/intake';
import { LOC } from '@/kernel/ref';
import type { LegState, ShipmentState } from '@/kernel/types';
import { useDraft } from './drafts';
import { Btn, cx } from './bits';

const TZ = 'Asia/Kolkata';
const field = 'h-7 rounded-control border border-line bg-raise px-1.5 text-[16px] sm:text-small';
const local = (t: number) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
const utc = (v: string) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v);
  return m ? zonedToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], TZ) : undefined;
};
const india = (t: number) => `${new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t)} India time`;

interface Typed {
  number: string;
  until: string;
  basis: string;
}
/** The form itself. `from` is the intake item it is confirmed from, `start` what that item says. */
export function EwayForm({ s, leg, start, from, onDone }: { s: ShipmentState; leg: LegState; start?: Partial<Typed>; from?: StagingItem; onDone?: () => void }) {
  const k = useKernel();
  const draft = useDraft<Typed>(k, { kind: 'shipment', id: s.id }, `eway-${leg.seq}${from ? `-${from.id}` : ''}`);
  // an extended bill keeps its number, so the one on record is offered; its validity never is
  const x = draft.value ?? { number: start?.number ?? String(leg.details.ewayBill ?? ''), until: start?.until ?? '', basis: start?.basis ?? '' };
  const [err, setErr] = useState<string | null>(null);
  const input = { number: x.number, validUntil: utc(x.until), basis: x.basis };
  const { errors, warnings } = checkEway(leg, input, k.now);
  const put = (p: Partial<Typed>) => {
    setErr(null);
    draft.set({ ...x, ...p });
  };
  return (
    <form
      className="mt-1.5 space-y-1.5 rounded-card border border-line bg-raise p-2 text-small"
      aria-label={`E-way bill for leg ${leg.seq}`}
      onSubmit={async (e) => {
        e.preventDefault();
        if (errors.length) return setErr(errors[0]);
        try {
          await draft.save(() => k.recordEway(s.id, leg.seq, input, from));
          onDone?.();
        } catch (bad) {
          setErr((bad as Error).message || 'Saving failed. Nothing was recorded; try again.');
        }
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-muted">
          <span className="block">E-way bill number</span>
          <input className={cx(field, 'mono w-36')} inputMode="numeric" value={x.number} onChange={(e) => put({ number: e.target.value })} />
        </label>
        <label className="text-muted">
          <span className="block">Valid until, India time</span>
          <input type="datetime-local" className={field} value={x.until} onChange={(e) => put({ until: e.target.value })} />
        </label>
        <label className="min-w-[180px] flex-1 text-muted">
          <span className="block">Where you saw it</span>
          <input className={cx(field, 'w-full')} value={x.basis} placeholder="The transporter’s message, or the bill itself" onChange={(e) => put({ basis: e.target.value })} />
        </label>
        <Btn kind="solid" type="submit" disabled={!k.canWrite || draft.saving}>
          Record the bill
        </Btn>
        {onDone && (
          <Btn
            onClick={() => {
              draft.set(null);
              onDone();
            }}
          >
            Cancel
          </Btn>
        )}
      </div>
      {x.until && warnings.map((w) => <p key={w} className="text-amber">{w}</p>)}
      {err && (
        <p className="text-red" role="alert">
          {err}
        </p>
      )}
    </form>
  );
}

/** "Record a renewal" beside a running road leg, or on its exception; opens the form. */
export function EwayRecord({ s, leg }: { s: ShipmentState; leg?: LegState }) {
  const k = useKernel();
  const [open, setOpen] = useState(false);
  if (!leg || !needsEway(leg) || leg.status === 'done' || !k.canWrite) return null;
  return open ? (
    <EwayForm s={s} leg={leg} onDone={() => setOpen(false)} />
  ) : (
    <Btn kind="line" onClick={() => setOpen(true)}>
      {leg.details.ewayBill ? 'Record a renewed e-way bill' : 'Record the e-way bill'}
    </Btn>
  );
}

/** The e-way bill a message or document gives, for a person to put on its shipment. Shown only when one was read. */
export function EwayFromItem({ item, shipmentIds }: { item: StagingItem; shipmentIds: string[] }) {
  const k = useKernel();
  const read = storedEway(item.extracted?.eway);
  const [picked, setPicked] = useState('');
  const refs = item.extracted?.references as Partial<Record<RefType, string>> | undefined;
  const matched = useMemo(() => {
    if (!read) return undefined;
    const idx = buildIndex(k.list);
    const by = (t: RefType, v?: string) => (v ? idx.get(`${t}:${v.toUpperCase().replace(/[\s-]/g, '')}`) : undefined);
    return by('eway', read.number) ?? shipmentIds[0] ?? (Object.entries(refs ?? {}) as [RefType, string][]).map(([t, v]) => by(t, v)).find(Boolean);
  }, [read, k.list, shipmentIds, refs]);
  if (!read) return null;
  const s = k.shipments.get(picked || matched || '');
  const leg = s && ewayLeg(s, read.number);
  const did = [...k.shipments.values()].find((x) => ewayRecordedFrom(x, item.id));
  return (
    <section className="mt-2 rounded-card border border-line bg-bg p-2 text-small" aria-label="E-way bill in this message">
      <p>
        <b className="font-semibold">E-way bill</b> {read.number ?? 'with no number given'}
        {read.validUntil != null ? `, valid until ${india(read.validUntil)}` : ''} <span className="italic text-muted">“{read.evidence}”</span>
      </p>
      {read.doubt && <p className="text-amber">{read.doubt[0].toUpperCase() + read.doubt.slice(1)}.</p>}
      {did ? (
        <p className="text-ok">Recorded on {did.plan.ref}.</p>
      ) : item.status === 'rejected' ? null : (
        <>
          {!s && (
            <label className="mt-1 flex flex-wrap items-center gap-2 text-muted">
              No shipment matches it.
              <select className={cx(field, 'max-w-[260px]')} value={picked} onChange={(e) => setPicked(e.target.value)} aria-label="Shipment for this e-way bill">
                <option value="">Choose the shipment…</option>
                {k.list.filter((x) => ewayLeg(x)).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.plan.ref}
                  </option>
                ))}
              </select>
            </label>
          )}
          {s && !leg && <p className="text-amber">{s.plan.ref} has no single road leg in India still running. Record the bill on the shipment itself.</p>}
          {s && leg && ewayOnRecord(leg, read) && <p className="text-ok">Already on {s.plan.ref}.</p>}
          {s && leg && !ewayOnRecord(leg, read) && (
            <>
              <p className="mt-1 text-muted">
                For {s.plan.ref}, leg {leg.seq}: {LOC[leg.from]?.name} to {LOC[leg.to]?.name}
                {typeof leg.details.ewayExpiresAt === 'number' ? `. On record: ${leg.details.ewayBill ?? 'no number'}, valid until ${india(leg.details.ewayExpiresAt)}` : '. No bill is on record'}.
              </p>
              <EwayForm key={`${s.id}:${leg.seq}`} s={s} leg={leg} from={item} start={{ ...(read.number ? { number: read.number } : {}), until: read.validUntil != null ? local(read.validUntil) : '', basis: item.label }} />
            </>
          )}
        </>
      )}
    </section>
  );
}
