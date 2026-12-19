// GST details on a client or carrier record (#384): GSTIN, state and reverse charge, checked offline before
// they are saved. Saving writes the record again (REF_CLIENT_SET or REF_PARTY_SET) with the details added.
import { useState } from 'react';
import { GST_STATES, cleanGstin, gstPartyErrors, partyState, stateName, type GstParty } from '@/kernel/gst';
import { Btn, cx } from './bits';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';

/** A short summary for a table cell: the GSTIN, or the state, and reverse charge. */
export function gstSummary(p: GstParty): string {
  const st = partyState(p);
  if (!p.gstin && !st) return '';
  return [p.gstin ? cleanGstin(p.gstin) : '', st ? stateName(st) : '', p.reverseCharge ? 'reverse charge' : ''].filter(Boolean).join(' · ');
}

/** The form. `rcLabel` says what reverse charge means for this kind of record; leave it out where it does not apply. */
export function GstEdit({ value, rcLabel, disabled, onSave, onClose }: { value: GstParty; rcLabel?: string; disabled?: boolean; onSave: (p: GstParty) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState({ gstin: value.gstin ?? '', state: value.state ?? '', rc: !!value.reverseCharge });
  const next: GstParty = { gstin: cleanGstin(f.gstin) || undefined, state: f.state || undefined, reverseCharge: rcLabel && f.rc ? true : undefined };
  const err = gstPartyErrors(next);
  const fromGstin = f.gstin.length >= 2 && GST_STATES[f.gstin.slice(0, 2)] ? stateName(f.gstin.slice(0, 2)) : '';
  return (
    <form
      className="flex flex-wrap items-end gap-2 bg-raise px-3 py-2"
      aria-label="GST details"
      onSubmit={async (e) => {
        e.preventDefault();
        if (err.length) return;
        await onSave(next);
        onClose();
      }}
    >
      <label className="text-[12px] text-muted">
        GSTIN
        <input className={cx(field, 'mono mt-0.5 block w-44')} value={f.gstin} onChange={(e) => setF({ ...f, gstin: e.target.value.toUpperCase() })} placeholder="Optional" aria-label="GSTIN" />
      </label>
      <label className="text-[12px] text-muted">
        State
        <select className={cx(field, 'mt-0.5 block max-w-[220px]')} value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })} aria-label="State">
          <option value="">{fromGstin ? `From the GSTIN: ${fromGstin}` : 'Not set'}</option>
          {Object.entries(GST_STATES).map(([c, n]) => (
            <option key={c} value={c}>
              {c} {n}
            </option>
          ))}
        </select>
      </label>
      {rcLabel && (
        <label className="flex h-7 items-center gap-1.5 text-[12.5px]">
          <input type="checkbox" checked={f.rc} onChange={(e) => setF({ ...f, rc: e.target.checked })} />
          {rcLabel}
        </label>
      )}
      <Btn kind="solid" type="submit" disabled={disabled || !!err.length}>
        Save GST details
      </Btn>
      <Btn onClick={onClose}>Cancel</Btn>
      {err.length > 0 && (f.gstin || f.rc) && <span className="w-full text-[12px] text-red">{err.join(' ')}</span>}
      <span className="w-full text-[11.5px] text-muted">The GSTIN is checked here, offline: its shape, state code and last character. It is not looked up on the GST portal.</span>
    </form>
  );
}
