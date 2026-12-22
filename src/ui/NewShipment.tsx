import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, LOC, LOCATIONS, MODE_LABEL, PARTIES } from '@/kernel/ref';
import { REF_NAMES, checkNewShipment, legEnd, stepsInPast, type NewLeg, type NewShipment as Input } from '@/kernel/work';
import type { Mode } from '@/kernel/types';
import { Btn, cx, useDialog } from './bits';
import { LinesEditor, toPlanLines, type LineForm } from './Stock';

const H = 36e5;
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const MODES: Mode[] = ['ocean', 'air', 'road', 'warehouse'];
const pad = (n: number) => String(n).padStart(2, '0');
const toLocal = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).getTime() : NaN);
const TYPICAL_H: Record<Mode, number> = { ocean: 18 * 24, air: 14, road: 36, warehouse: 72 };
// how far ahead a first leg usually starts, so a blank form does not begin with steps already overdue
const LEAD_H: Record<Mode, number> = { ocean: 72, air: 24, road: 0, warehouse: 0 };

interface LegForm {
  mode: Mode;
  partyId: string;
  from: string;
  to: string;
  depart: string;
  arrive: string;
  customs: boolean;
  carrierRef: string;
}
const crossBorder = (a: string, b: string) => !!LOC[a] && !!LOC[b] && LOC[a].country !== LOC[b].country;

/** Register a shipment that is already moving, or about to: the direct way into the live book. */
export function NewShipment({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernel();
  const start = Math.ceil((Date.now() + 4 * H) / H) * H;
  const blank = (mode: Mode, from = '', depart = start): LegForm => ({ mode, partyId: '', from, to: '', depart: toLocal(depart), arrive: toLocal(depart + TYPICAL_H[mode] * H), customs: false, carrierRef: '' });
  const [clientId, setClientId] = useState(CLIENTS[0]?.id ?? '');
  const [incoterm, setIncoterm] = useState('DAP');
  const [pieces, setPieces] = useState('1');
  const [weight, setWeight] = useState('');
  const [refs, setRefs] = useState<{ key: string; value: string }[]>([{ key: 'MBL', value: '' }]);
  const [legs, setLegs] = useState<LegForm[]>([blank('road')]);
  const [lines, setLines] = useState<LineForm[]>([]);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setLeg = (i: number, patch: Partial<LegForm>) =>
    setLegs((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const n = { ...l, ...patch };
        if (patch.mode && patch.mode !== l.mode) {
          n.partyId = '';
          if (i === 0) n.depart = toLocal(start + LEAD_H[patch.mode] * H);
          n.arrive = toLocal(fromLocal(n.depart) + TYPICAL_H[patch.mode] * H);
          if (patch.mode === 'warehouse') n.to = n.from;
        }
        if ((patch.from != null || patch.to != null || patch.mode) && (n.mode === 'ocean' || n.mode === 'air')) n.customs = crossBorder(n.from, n.to);
        if (n.mode === 'road' || n.mode === 'warehouse') n.customs = false;
        return n;
      }),
    );
  const input: Input = useMemo(
    () => ({
      clientId,
      incoterm,
      pieces: Number(pieces) || 1,
      weightKg: Number(weight),
      refs: Object.fromEntries(refs.filter((r) => r.value.trim()).map((r) => [r.key, r.value])),
      legs: legs.map<NewLeg>((l) => ({ mode: l.mode, partyId: l.partyId, from: l.from, to: l.mode === 'warehouse' ? l.from : l.to, departAt: fromLocal(l.depart), arriveAt: fromLocal(l.arrive), customs: l.customs, carrierRef: l.carrierRef })),
      lines: lines.length ? toPlanLines(lines) : undefined,
    }),
    [clientId, incoterm, pieces, weight, refs, legs, lines],
  );
  const problems = checkNewShipment(input);
  const past = stepsInPast(input.legs, Date.now());
  const places = [...LOCATIONS].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/35 p-4 md:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="New shipment" className="w-full max-w-[920px] rounded-[6px] border border-line bg-panel shadow-xl">
        <div className="flex items-start justify-between border-b border-line px-5 py-3">
          <div>
            <h2 className="text-[16px] font-semibold">New shipment</h2>
            <p className="mt-0.5 max-w-[78ch] text-[12.5px] text-muted">
              For freight that is already booked. Enter what you know; the planned steps around each departure and arrival are filled in at typical offsets, and no reference numbers are made up. {k.workspace === 'sandbox' && 'You are in the sandbox, so this stays with the practice data.'}
            </p>
          </div>
          <button onClick={onClose} className="rounded-[4px] px-2 py-1 text-muted hover:bg-hover hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          {CLIENTS.length === 0 ? (
            <p className="rounded-[4px] bg-amberbg px-3 py-2 text-[12.5px] text-amber">Add a client first: Network, then Master data.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-[12px] text-muted">
                Client
                <select className={cx(field, 'mt-0.5 block')} value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  {CLIENTS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[12px] text-muted">
                Incoterm
                <select className={cx(field, 'mt-0.5 block')} value={incoterm} onChange={(e) => setIncoterm(e.target.value)}>
                  {['EXW', 'FCA', 'FOB', 'CPT', 'CIF', 'DAP', 'DDP'].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label className="text-[12px] text-muted">
                Pieces
                <input className={cx(field, 'tnum mt-0.5 block w-20')} value={pieces} onChange={(e) => setPieces(e.target.value)} inputMode="numeric" />
              </label>
              <label className="text-[12px] text-muted">
                Gross weight (kg)
                <input className={cx(field, 'tnum mt-0.5 block w-28')} value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="decimal" />
              </label>
            </div>
          )}

          <div>
            <div className="mb-1 text-[12.5px] font-semibold">References</div>
            <p className="mb-1.5 text-[12px] text-muted">Carrier updates from documents, emails and spreadsheets are matched to the shipment on these. Add more at any time from the shipment.</p>
            <div className="space-y-1.5">
              {refs.map((r, i) => (
                <div key={i} className="flex gap-2">
                  <select className={field} value={r.key} aria-label="Reference type" onChange={(e) => setRefs(refs.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}>
                    {REF_NAMES.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                  <input className={cx(field, 'mono w-64')} value={r.value} aria-label="Reference number" onChange={(e) => setRefs(refs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} placeholder="Number" />
                  {refs.length > 1 && <Btn onClick={() => setRefs(refs.filter((_, j) => j !== i))}>Remove</Btn>}
                </div>
              ))}
              <Btn kind="line" onClick={() => setRefs([...refs, { key: REF_NAMES.find((n) => !refs.some((r) => r.key === n)) ?? 'PO', value: '' }])}>
                Add a reference
              </Btn>
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[12.5px] font-semibold">Legs</div>
            <div className="space-y-2">
              {legs.map((l, i) => {
                const carriers = PARTIES.filter((p) => p.kind === l.mode);
                return (
                  <div key={i} className="rounded-[5px] border border-line bg-raise p-3" role="group" aria-label={`Leg ${i + 1}`}>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[12.5px] font-medium">Leg {i + 1}</span>
                      {legs.length > 1 && <Btn onClick={() => setLegs(legs.filter((_, j) => j !== i))}>Remove leg</Btn>}
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="text-[12px] text-muted">
                        Mode
                        <select className={cx(field, 'mt-0.5 block')} value={l.mode} onChange={(e) => setLeg(i, { mode: e.target.value as Mode })}>
                          {MODES.map((m) => (
                            <option key={m} value={m}>
                              {MODE_LABEL[m]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[12px] text-muted">
                        {l.mode === 'warehouse' ? 'Operator' : 'Carrier'}
                        <select className={cx(field, 'mt-0.5 block max-w-[190px]')} value={l.partyId} onChange={(e) => setLeg(i, { partyId: e.target.value })}>
                          <option value="">Choose…</option>
                          {carriers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[12px] text-muted">
                        {l.mode === 'warehouse' ? 'Site' : 'From'}
                        <select className={cx(field, 'mt-0.5 block max-w-[190px]')} value={l.from} onChange={(e) => setLeg(i, l.mode === 'warehouse' ? { from: e.target.value, to: e.target.value } : { from: e.target.value })}>
                          <option value="">Choose…</option>
                          {places.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      {l.mode !== 'warehouse' && (
                        <label className="text-[12px] text-muted">
                          To
                          <select className={cx(field, 'mt-0.5 block max-w-[190px]')} value={l.to} onChange={(e) => setLeg(i, { to: e.target.value })}>
                            <option value="">Choose…</option>
                            {places.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="text-[12px] text-muted">
                        {l.mode === 'warehouse' ? 'Planned in' : l.mode === 'road' ? 'Planned pick-up' : 'Planned departure'}
                        <input type="datetime-local" className={cx(field, 'mt-0.5 block')} value={l.depart} onChange={(e) => setLeg(i, { depart: e.target.value })} />
                      </label>
                      <label className="text-[12px] text-muted">
                        {l.mode === 'warehouse' ? 'Planned out' : l.mode === 'road' && i === legs.length - 1 ? 'Planned delivery' : 'Planned arrival'}
                        <input type="datetime-local" className={cx(field, 'mt-0.5 block')} value={l.arrive} onChange={(e) => setLeg(i, { arrive: e.target.value })} />
                      </label>
                      {l.mode !== 'warehouse' && (
                        <label className="text-[12px] text-muted">
                          {l.mode === 'ocean' ? 'Vessel and voyage' : l.mode === 'air' ? 'Flight' : 'Vehicle'}
                          <input className={cx(field, 'mt-0.5 block w-36')} value={l.carrierRef} onChange={(e) => setLeg(i, { carrierRef: e.target.value })} placeholder="If known" />
                        </label>
                      )}
                      {(l.mode === 'ocean' || l.mode === 'air') && (
                        <label className="flex h-7 items-center gap-1.5 text-[12.5px]">
                          <input type="checkbox" checked={l.customs} onChange={(e) => setLeg(i, { customs: e.target.checked })} className="h-4 w-4 accent-[var(--ink)]" />
                          Customs clearance on arrival
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
              <Btn
                kind="line"
                disabled={legs.length >= 5}
                onClick={() => {
                  const prev = legs[legs.length - 1];
                  const pl = input.legs[input.legs.length - 1];
                  const t = Number.isFinite(pl.departAt) && Number.isFinite(pl.arriveAt) ? Math.ceil((legEnd(pl) + 4 * H) / H) * H : start;
                  setLegs([...legs, blank('road', prev.mode === 'warehouse' ? prev.from : prev.to, t)]);
                }}
              >
                Add a leg
              </Btn>
            </div>
          </div>

          <LinesEditor lines={lines} setLines={setLines} clientId={clientId} destination={input.legs[input.legs.length - 1]?.to ?? ''} />

          {past > 0 && (
            <p className="rounded-[4px] bg-aibg px-3 py-2 text-[12.5px]">
              {past} planned step{past === 1 ? ' is' : 's are'} already in the past. After saving, record what has actually happened from the shipment's timeline; steps left unreported will raise exceptions.
            </p>
          )}
          {tried && problems.length > 0 && (
            <ul className="rounded-[4px] bg-amberbg px-3 py-2 text-[12.5px] text-amber">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">
          <Btn kind="line" onClick={onClose}>
            Cancel
          </Btn>
          <Btn busy={!!busy}
            kind="solid"
            disabled={busy || !k.canWrite || CLIENTS.length === 0}
            onClick={async () => {
              setTried(true);
              if (problems.length) return;
              setBusy(true);
              try {
                onCreated(await k.createShipment(input));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Saving…' : 'Create shipment'}
          </Btn>
        </div>
      </div>
    </div>
  );
}
