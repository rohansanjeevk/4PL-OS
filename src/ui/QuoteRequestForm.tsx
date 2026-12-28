// The form for asking for a quote (#188): in the client portal for a client user, and in Quotes for a team
// member recording a request that came by email or phone. The same checks as the database function.
import { useState } from 'react';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { INCOTERMS, newRequestId, requestErrors, requestRoutes, type QuoteRequest } from '@/kernel/portalquote';
import { Btn, cx } from './bits';
import { noRoutesNote } from './quoteRequestText';

const D = 864e5;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[12.5px]';
const dateStr = (t: number) => new Date(t).toISOString().slice(0, 10);
const fromDate = (s: string) => (s ? Date.parse(`${s}T09:00:00`) : NaN);

export function QuoteRequestForm({ clientId, submitLabel, onSubmit, onCancel, disabled, audience = 'team' }: { clientId: string; submitLabel: string; onSubmit: (r: QuoteRequest) => Promise<void>; onCancel?: () => void; disabled?: boolean; audience?: 'team' | 'client' }) {
  const now = Date.now();
  const routes = requestRoutes(clientId); // the lanes in the lane book open to this client (#370)
  const routeKey = (x: { mode: string; from: string; to: string }) => `${x.mode}|${x.from}|${x.to}`;
  const [f, setF] = useState({ route: routes[0] ? routeKey(routes[0]) : '', ready: dateStr(now + 3 * D), required: dateStr(now + 30 * D), description: '', pieces: '', weight: '', volume: '', incoterm: 'FCA', po: '', note: '' });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const current = routes.find((x) => routeKey(x) === f.route) ?? routes[0];
  const submit = async () => {
    const route = current;
    const r: QuoteRequest = {
      id: newRequestId(),
      clientId,
      mode: route?.mode ?? 'road',
      from: route?.from ?? '',
      to: route?.to ?? '',
      readyAt: fromDate(f.ready),
      requiredAt: fromDate(f.required),
      description: f.description.trim(),
      pieces: Number(f.pieces),
      weightKg: Number(f.weight),
      volumeCbm: Number(f.volume),
      incoterm: f.incoterm,
      ...(f.po.trim() ? { po: f.po.trim() } : {}),
      ...(f.note.trim() ? { note: f.note.trim() } : {}),
    };
    const errs = requestErrors(r, Date.now());
    setErrors(errs);
    if (errs.length) return;
    setBusy(true);
    try {
      await onSubmit(r);
    } catch (e) {
      setErrors([(e as Error)?.message ?? String(e)]);
    } finally {
      setBusy(false);
    }
  };
  const label = 'flex flex-col gap-0.5 text-[11.5px] text-muted';
  return (
    <form
      className="space-y-2 text-[12.5px]"
      aria-label="Ask for a quote"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className={label}>
          Route
          <select className={input} value={current ? routeKey(current) : ''} onChange={set('route')}>
            {routes.map((x) => (
              <option key={routeKey(x)} value={routeKey(x)}>
                {LOC[x.from]?.name ?? x.from} → {LOC[x.to]?.name ?? x.to}, by {MODE_LABEL[x.mode].toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Ready to collect
          <input type="date" className={input} value={f.ready} onChange={set('ready')} />
        </label>
        <label className={label}>
          Needed by
          <input type="date" className={input} value={f.required} onChange={set('required')} />
        </label>
        <label className={label}>
          Delivery terms
          <select className={input} value={f.incoterm} onChange={set('incoterm')}>
            {INCOTERMS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className={label}>
          What the goods are
          <input className={cx(input, 'w-[min(260px,80vw)]')} value={f.description} onChange={set('description')} placeholder="For example, cotton shirts in cartons" />
        </label>
        <label className={label}>
          Pieces
          <input inputMode="numeric" className={cx(input, 'w-[90px]')} value={f.pieces} onChange={set('pieces')} />
        </label>
        <label className={label}>
          Weight, kg
          <input inputMode="decimal" className={cx(input, 'w-[100px]')} value={f.weight} onChange={set('weight')} />
        </label>
        <label className={label}>
          Volume, cubic metres
          <input inputMode="decimal" className={cx(input, 'w-[110px]')} value={f.volume} onChange={set('volume')} />
        </label>
        <label className={label}>
          Your order reference (optional)
          <input className={cx(input, 'w-[160px]')} value={f.po} onChange={set('po')} maxLength={40} />
        </label>
      </div>
      <label className={label}>
        Anything else we should know (optional)
        <textarea className="min-h-[52px] w-[min(640px,100%)] rounded-[4px] border border-line bg-raise px-2 py-1 text-[16px] text-ink sm:text-[12.5px]" value={f.note} onChange={set('note')} maxLength={1000} />
      </label>
      {!routes.length && (
        <p className="text-[12px] text-amber" role="note">
          {noRoutesNote(audience)}
        </p>
      )}
      {errors.length > 0 && (
        <ul className="text-[12px] text-red" role="alert">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Btn busy={!!busy} kind="solid" type="submit" disabled={busy || disabled}>
          {busy ? 'Sending…' : submitLabel}
        </Btn>
        {onCancel && (
          <Btn kind="ghost" type="button" onClick={onCancel}>
            Cancel
          </Btn>
        )}
      </div>
    </form>
  );
}
