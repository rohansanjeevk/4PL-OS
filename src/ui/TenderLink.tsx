// Carrier tender links (#381) on a sent tender, in the standalone app's live workspace: make a link for the carrier,
// copy it to send by any channel, and see each link's state. The carrier answers on tender.html without an account.
import { useCallback, useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { LoadState, OrderState, TenderState } from '@/kernel/orders';
import { carrierView, linkState, LINK_STATE_WORDS, type TenderLinkRow } from '@/kernel/tenderlink';
import { abs } from './format';
import { Spin } from './bits';

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function TenderLink({ load, tender, orders }: { load: LoadState; tender: TenderState; orders: OrderState[] }) {
  const k = useKernel();
  const tl = k.tenderLinks;
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<TenderLinkRow[]>([]);
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load_ = useCallback(async () => {
    if (!tl) return;
    try {
      setRows(await tl.list([tender.id]));
    } catch (e) {
      setNote(msg(e));
    }
  }, [tl, tender.id]);
  useEffect(() => {
    if (open) void load_();
  }, [open, load_]);
  if (!tl || k.workspace !== 'live') return null;
  const make = async () => {
    setBusy(true);
    setNote(null);
    try {
      const pieces = orders.reduce((a, o) => a + o.lines.reduce((b, l) => b + (l.qty ?? 0), 0), 0);
      const token = await tl.create(tender.id, carrierView(load, tender, pieces || undefined));
      setUrl(tl.url(token));
      await load_();
    } catch (e) {
      setNote(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-block">
      <button className="rounded-[3px] px-1 text-[11.5px] text-ai hover:bg-aibg" onClick={() => setOpen(!open)} aria-expanded={open}>
        Carrier link
      </button>
      {open && (
        <div className="mt-1 w-[320px] space-y-1 rounded-[4px] border border-line bg-raise p-2 text-[12px]" role="group" aria-label="Carrier link">
          <p className="text-muted">The carrier opens the link without an account, sees this load and your offered rate (nothing else), and accepts with a vehicle and driver phone or declines with a reason. Send it yourself by message or email.</p>
          {url ? (
            <div className="space-y-1">
              <input aria-label="Tender link" readOnly className="mono h-7 w-full rounded-[4px] border border-line bg-bg px-1 text-[11.5px]" value={url} onFocus={(e) => e.currentTarget.select()} />
              <button className="rounded-[3px] border border-line px-1.5 py-0.5" onClick={() => navigator.clipboard?.writeText(url).then(() => setNote('Copied. The link is shown only now.')).catch(() => setNote('Select the link and copy it.'))}>
                Copy link
              </button>
            </div>
          ) : (
            <button className="rounded-[3px] border border-line px-1.5 py-0.5" disabled={busy} onClick={() => void make()}>
              {busy && <Spin className="mr-1.5" />}{busy ? 'Making…' : 'Make a link'}
            </button>
          )}
          {note && <p role="status">{note}</p>}
          {rows.length > 0 && (
            <ul aria-label="Links for this tender" className="text-muted">
              {rows.map((r) => (
                <li key={r.createdAt}>
                  Made {abs(r.createdAt)} · {LINK_STATE_WORDS[linkState(r, k.now)]}
                  {r.timesSent ? ` · times sent ${r.timesSent}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </span>
  );
}
