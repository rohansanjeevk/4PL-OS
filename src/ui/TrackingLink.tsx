// Consignee tracking links (#382) on one live shipment: make a read-only link, copy it to send by any channel, see
// each link's state and turn one off. Used in the shipment detail (team, standalone live workspace) and in the client
// portal. The consignee opens track.html without an account.
import { useCallback, useEffect, useState } from 'react';
import type { Backend } from '@/kernel/store';
import { trackLinkState, TRACK_STATE_WORDS, DAYS_AFTER_DELIVERY, type LinkBands, type TrackingLinkRow } from '@/kernel/tracklink';
import { abs, day } from './format';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
export type TrackingApi = NonNullable<Backend['trackingLinks']>;

export function TrackingLink({ api, shipmentId, bands, deliveredAt, now }: { api: TrackingApi; shipmentId: string; bands?: LinkBands; deliveredAt?: number; now: number }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<TrackingLinkRow[]>([]);
  const [until, setUntil] = useState('');
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    try {
      setRows(await api.list(shipmentId));
    } catch (e) {
      setNote(msg(e));
    }
  }, [api, shipmentId]);
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  const make = async () => {
    setBusy(true);
    setNote(null);
    try {
      // the end of the chosen day, in the maker's own time zone
      const expiresAt = until ? new Date(`${until}T23:59:59`).getTime() : undefined;
      const token = await api.create(shipmentId, { ...(expiresAt != null ? { expiresAt } : {}), ...(bands ? { bands } : {}) });
      setUrl(api.url(token));
      await refresh();
    } catch (e) {
      setNote(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const turnOff = async (id: string) => {
    setNote(null);
    try {
      await api.revoke(id);
      await refresh();
    } catch (e) {
      setNote(msg(e));
    }
  };
  return (
    <div className="text-[12px]">
      <button className="rounded-[3px] px-1 text-[11.5px] text-ai hover:bg-aibg" onClick={() => setOpen(!open)} aria-expanded={open}>
        Tracking link
      </button>
      {open && (
        <div className="mt-1 max-w-[360px] space-y-1 rounded-[4px] border border-line bg-raise p-2" role="group" aria-label="Tracking link">
          <p className="text-muted">
            Anyone with the link sees this shipment only, without signing in: its status, last step, expected arrival with its range, and whether proof of delivery came in. No prices, notes, carrier or other shipments. Send it yourself by message or email.
          </p>
          {url ? (
            <div className="space-y-1">
              <input aria-label="Tracking link address" readOnly className="mono h-7 w-full rounded-[4px] border border-line bg-bg px-1 text-[11.5px]" value={url} onFocus={(e) => e.currentTarget.select()} />
              <button className="rounded-[3px] border border-line px-1.5 py-0.5" onClick={() => navigator.clipboard?.writeText(url).then(() => setNote('Copied. The link is shown only now.')).catch(() => setNote('Select the link and copy it.'))}>
                Copy link
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="block text-muted">Works until (optional)</span>
                <input type="date" aria-label="Works until" className="h-7 rounded-[4px] border border-line bg-bg px-1" value={until} onChange={(e) => setUntil(e.target.value)} />
              </label>
              <button className="rounded-[3px] border border-line px-1.5 py-0.5" disabled={busy} onClick={() => void make()}>
                {busy ? 'Making…' : 'Make a link'}
              </button>
            </div>
          )}
          {!url && <p className="text-muted">With no date, it works until {DAYS_AFTER_DELIVERY} days after delivery.</p>}
          {note && <p role="status">{note}</p>}
          {rows.length > 0 && (
            <ul aria-label="Links for this shipment" className="text-muted">
              {rows.map((r) => {
                const st = trackLinkState(r, now, deliveredAt);
                return (
                  <li key={r.id}>
                    Made {abs(r.createdAt)} · {r.expiresAt ? `until ${day(r.expiresAt)}` : `until ${DAYS_AFTER_DELIVERY} days after delivery`} · {TRACK_STATE_WORDS[st]}
                    {st === 'on' && (
                      <button className="ml-1 rounded-[3px] px-1 text-red hover:bg-sel" onClick={() => void turnOff(r.id)}>
                        Turn off
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
