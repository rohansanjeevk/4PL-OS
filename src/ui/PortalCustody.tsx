// The item custody record in the client portal (#427): pick one of the shipment's order lines and download its
// record, built and checked on the server from the sealed history (server/custody). The file is the client-safe copy
// of #422: no prices, notes, people or file paths; its digest is shown so it can be compared later.
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { portalCustody } from '@/kernel/providers/supabase';
import { Btn } from './bits';

type Line = { line: number; sku: string; po?: string };

function save(file: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function PortalCustody({ sb, teamId, shipmentId, shipmentRef }: { sb: SupabaseClient; teamId: string; shipmentId: string; shipmentRef: string }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [pick, setPick] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : 'Something went wrong.', bad: true });
    } finally {
      setBusy(false);
    }
  };
  if (!lines)
    return (
      <button className="mt-0.5 block text-[11.5px] text-ai underline disabled:opacity-60" disabled={busy} onClick={() => run(async () => setLines((await portalCustody(sb, teamId, shipmentId)).lines ?? []))}>
        {busy ? 'Looking up order lines…' : 'Custody record'}
      </button>
    );
  return (
    <div className="mt-1 space-y-1 text-[11.5px]" aria-label={`Custody record for ${shipmentRef}`}>
      {!lines.length ? (
        <p className="text-muted">No order lines are recorded on this shipment, so there is no item record.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <select className="max-w-[16rem] rounded border border-line bg-raise" aria-label="Order line" value={pick} disabled={busy} onChange={(e) => setPick(Number(e.target.value))}>
            {lines.map((l) => (
              <option key={l.line} value={l.line}>
                {l.line} · {l.sku}
                {l.po ? ` · ${l.po}` : ''}
              </option>
            ))}
          </select>
          <Btn
            kind="line"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const r = await portalCustody(sb, teamId, shipmentId, pick);
                if (!r.record || !r.digest) throw new Error('No record came back.');
                save(`custody-${shipmentRef.replace(/[^a-z0-9_-]/gi, '_')}-${pick}.json`, { record: r.record, digest: r.digest });
                setMsg({ text: `Downloaded. Digest ${r.digest}: keep it to check the file later.` });
              })
            }
          >
            {busy ? 'Checking the history…' : 'Download the record'}
          </Btn>
        </div>
      )}
      <p className="text-muted">Each leg, handover and sensor reading, with emissions estimates, checked against the shipment’s sealed history. Gaps are shown as gaps.</p>
      {msg && (
        <p className={msg.bad ? 'text-red' : 'break-all'} role={msg.bad ? 'alert' : 'status'}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
