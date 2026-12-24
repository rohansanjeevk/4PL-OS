// The warehouse's handheld scanner (#516, slice 6): one job at a time on a phone or a rugged handheld. A hand scanner
// types into the box, the camera reads a label, or a person types the code. What a scan means is decided in
// kernel/wmsscan.ts; every write goes through the screen's own `write`, which asks the warehouse rules first.
import { useEffect, useRef, useState } from 'react';
import type { WmsEvent, WmsState } from '@/kernel/wms';
import { nextPick } from '@/kernel/wms';
import { dockAt, expectedAt, newReceive, receiptLines, scanPick, scanPutaway, scanReceive, toPickAt, uncount, unitsPerPallet, type PutawayJob, type ReceiveJob } from '@/kernel/wmsscan';
import { useCodeCamera } from './codecamera';
import { Btn, cx } from './bits';

type Job = 'receive' | 'putaway' | 'pick';
const JOBS: [Job, string][] = [['receive', 'Receive'], ['putaway', 'Put away'], ['pick', 'Pick']];
const ASK: Record<Job, string> = { receive: 'Scan the notice, then every pallet', putaway: 'Scan the pallet, then its location', pick: 'Go to the location and scan its label' };
const big = 'min-h-12 rounded-control border border-line bg-raise px-3 text-[16px]';
const row = 'flex min-h-12 w-full items-center justify-between gap-3 border-b border-line2 px-1 text-left text-[15px]';

export function WarehouseScan({ st, site, siteName, canWrite, write, onClose }: { st: WmsState; site: string; siteName: string; canWrite: boolean; write: (e: WmsEvent) => Promise<void>; onClose: () => void }) {
  const [job, setJob] = useState<Job>('receive');
  const [rec, setRec] = useState<ReceiveJob>(newReceive);
  const [units, setUnits] = useState<Record<string, string>>({});
  const [put, setPut] = useState<PutawayJob>({});
  const [pickId, setPickId] = useState('');
  const [typed, setTyped] = useState('');
  const [said, setSaid] = useState<{ ok: boolean; say: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // a hand scanner is faster than a write: scans wait their turn, and the next is read against the warehouse the last one left
  const now = useRef({ st, job, rec, put, pickId, write });
  now.current = { st, job, rec, put, pickId, write };
  const line = useRef<Promise<void>>(Promise.resolve());

  const save = async (event: WmsEvent, say: string) => {
    const before = now.current.st;
    setBusy(true);
    try {
      await now.current.write(event);
      for (let i = 0; i < 40 && now.current.st === before; i++) await new Promise((r) => setTimeout(r, 50));
      setSaid({ ok: true, say });
      return true;
    } catch (x) {
      setSaid({ ok: false, say: (x as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const scanOne = async (code: string) => {
    const c = now.current;
    if (c.job === 'receive') {
      const r = scanReceive(c.st, site, c.rec, code);
      now.current.rec = r.state;
      setRec(r.state);
      setSaid(r);
    } else if (c.job === 'putaway') {
      const r = scanPutaway(c.st, site, c.put, code, Date.now());
      if (r.event && !(await save(r.event, r.say))) return;
      now.current.put = r.state;
      setPut(r.state);
      setSaid(r);
    } else {
      if (!c.pickId) return setSaid({ ok: false, say: 'Choose a pick list first.' });
      const r = scanPick(c.st, c.pickId, code, Date.now());
      if (r.event) await save(r.event, r.say);
      else setSaid(r);
    }
  };
  const scan = (codes: string[]) => {
    for (const c of codes) line.current = line.current.then(() => scanOne(c)).catch(() => {});
  };
  const { video, canvas, camera, start, stop } = useCodeCamera((codes) => scan(codes.slice(0, 1)), 1500);
  useEffect(() => input.current?.focus(), [job, pickId]);

  const asn = rec.asnId ? st.asns.get(rec.asnId) : undefined;
  const typedUnits = Object.fromEntries(Object.entries(units).filter(([, v]) => v.trim() !== '').map(([k, v]) => [k, Number(v)]));
  const receipt = asn ? receiptLines(asn, rec, typedUnits) : null;
  const picks = toPickAt(st, site);
  const next = pickId ? nextPick(st, pickId) : null;
  const pk = pickId ? st.picks.get(pickId) : undefined;
  const saveReceipt = async () => {
    if (!asn || !receipt) return;
    if (await save({ type: 'WMS_RECEIVED', asnId: asn.asnId, at: Date.now(), lines: receipt.lines }, `${asn.ref} received. Put the pallets away next.`)) {
      setRec(newReceive());
      setUnits({});
    }
  };

  return (
    <section className="mt-3 max-w-[560px]" aria-label="Handheld scanner">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-section font-semibold">Scanner, {siteName}</h2>
        <Btn onClick={() => { stop(); onClose(); }}>Close the scanner</Btn>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Job">
        {JOBS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={job === id} className={cx(big, 'font-medium', job === id && '!bg-ink !text-bg')} onClick={() => { setJob(id); setSaid(null); }}>
            {label}
          </button>
        ))}
      </div>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!typed.trim()) return;
          scan([typed]);
          setTyped('');
        }}
      >
        <input ref={input} className={cx(big, 'min-w-0 flex-1 font-mono')} aria-label="Scan or type a code" placeholder={ASK[job]} autoComplete="off" autoCapitalize="none" value={typed} disabled={!canWrite} onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className={cx(big, 'font-medium')} disabled={!canWrite}>
          Enter
        </button>
      </form>
      <div className="mt-2">
        {camera === 'on' ? <Btn onClick={stop}>Stop the camera</Btn> : <Btn onClick={start} disabled={!canWrite}>Scan with the camera</Btn>}
        {camera === 'refused' && <p className="mt-1 text-body text-amber">The camera is not available here. Use a hand scanner or type the code.</p>}
        {camera === 'on' && <video ref={video} className="mt-2 max-h-[240px] w-full rounded-control bg-black object-contain" muted playsInline />}
        <canvas ref={canvas} className="hidden" />
      </div>
      <p role="status" data-testid="wms-scan-said" className={cx('mt-2 min-h-12 rounded-control px-3 py-2.5 text-[16px]', said ? (said.ok ? 'bg-okbg text-ok' : 'bg-amberbg text-amber') : 'text-muted')}>
        {busy ? 'Saving…' : (said?.say ?? `${ASK[job]}.`)}
      </p>

      {job === 'receive' && !asn && (
        <div className="mt-2" aria-label="Notices expected">
          {expectedAt(st, site).map((a) => (
            <button key={a.asnId} type="button" className={cx(row, 'hover:bg-hover')} disabled={!canWrite} onClick={() => { setRec({ asnId: a.asnId, counted: {} }); setSaid({ ok: true, say: `${a.ref}. Scan each pallet's item once.` }); input.current?.focus(); }}>
              <span>{a.ref}</span>
              <span className="text-muted">{st.customers.get(a.customerId)?.name}</span>
            </button>
          ))}
          {!expectedAt(st, site).length && <p className="text-muted">No notice is expected at this site.</p>}
        </div>
      )}
      {job === 'receive' && asn && receipt && (
        <div className="mt-2" aria-label="Pallets counted">
          {[...new Set([...asn.lines.map((l) => l.sku), ...Object.keys(rec.counted)])].map((sku) => {
            const asked = asn.lines.filter((l) => l.sku === sku).reduce((a, l) => a + l.pallets, 0);
            const n = rec.counted[sku] ?? 0;
            const per = unitsPerPallet(asn, sku);
            return (
              <div key={sku} className={row} data-testid="wms-scan-count">
                <span className={cx('min-w-0 flex-1 truncate', n !== asked && 'text-amber')}>
                  {sku}: {n} of {asked} pallets
                </span>
                {n > 0 && (
                  <>
                    <input className={cx(big, 'w-[92px]')} inputMode="numeric" aria-label={`Units of ${sku}`} placeholder={per == null ? 'units' : String(Math.round(per * n))} value={units[sku] ?? ''} onChange={(e) => setUnits({ ...units, [sku]: e.target.value })} />
                    <button type="button" className={big} aria-label={`Take one ${sku} back`} onClick={() => setRec(uncount(rec, sku))}>
                      −1
                    </button>
                  </>
                )}
              </div>
            );
          })}
          {receipt.missing.length > 0 && <p className="mt-2 text-amber">Count the units of {receipt.missing.join(', ')}: the notice does not say.</p>}
          <div className="mt-3 flex gap-2">
            <button type="button" className={cx(big, 'flex-1 !bg-ink font-medium !text-bg disabled:opacity-50')} disabled={busy || !canWrite || !receipt.lines.length || receipt.missing.length > 0} onClick={() => void saveReceipt()}>
              Save what was counted
            </button>
            <button type="button" className={big} onClick={() => { setRec(newReceive()); setUnits({}); setSaid(null); }}>
              Start again
            </button>
          </div>
        </div>
      )}
      {job === 'putaway' && (
        <div className="mt-2" aria-label="Pallets at the dock">
          {dockAt(st, site).map((d) => (
            <button key={`${d.asnId}:${d.sku}`} type="button" aria-pressed={put.asnId === d.asnId && put.sku === d.sku} className={cx(row, put.asnId === d.asnId && put.sku === d.sku ? 'bg-sel font-medium' : 'hover:bg-hover')} disabled={!canWrite} onClick={() => { setPut({ asnId: d.asnId, sku: d.sku }); setSaid({ ok: true, say: `${d.sku}. Now scan its location.` }); input.current?.focus(); }}>
              <span>
                {d.sku}, {d.pallets} {d.pallets === 1 ? 'pallet' : 'pallets'}
              </span>
              <span className="text-muted">{st.customers.get(d.customerId)?.name}</span>
            </button>
          ))}
          {!dockAt(st, site).length && <p className="text-muted">Nothing is waiting at the dock.</p>}
        </div>
      )}
      {job === 'pick' && (
        <div className="mt-2" aria-label="Pick lists to pick">
          {next && pk && (
            <div className="mb-2 rounded-control border border-line px-3 py-2" data-testid="wms-scan-next">
              <div className="text-muted">Go to</div>
              <div className="text-[30px] font-semibold leading-tight">{next.location}</div>
              <div className="text-[16px]">
                Take one pallet of {next.sku}. {pk.picked.length} of {pk.lines.reduce((a, l) => a + l.pallets, 0)} picked for {pk.orderRef}.
              </div>
            </div>
          )}
          {pk?.status === 'picked' && <p className="mb-2 text-ok">{pk.orderRef} is fully picked and ready to dispatch.</p>}
          {pk && pk.status !== 'picked' && !next && <p className="mb-2 text-amber">Nothing stored is left to pick for {pk.orderRef}.</p>}
          {picks.map((p) => (
            <button key={p.pickId} type="button" aria-pressed={pickId === p.pickId} className={cx(row, pickId === p.pickId ? 'bg-sel font-medium' : 'hover:bg-hover')} disabled={!canWrite} onClick={() => { setPickId(p.pickId); setSaid(null); }}>
              <span>{p.orderRef}</span>
              <span className="text-muted">{st.customers.get(p.customerId)?.name}</span>
            </button>
          ))}
          {!picks.length && <p className="text-muted">No pick list is waiting at this site.</p>}
        </div>
      )}
    </section>
  );
}
