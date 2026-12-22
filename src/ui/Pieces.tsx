// Pieces on a shipment (#390): a label with a QR code for every carton and pallet, printed on A4 sheets or on
// 100 x 150 mm labels, and a count at pickup and delivery. Codes come from the phone's camera, a photo, a hand
// scanner that types, or typing; the count is checked against the pieces expected, and recording it writes
// PIECES_COUNTED on the shipment. A short count raises an exception (kernel/cartons.ts).
import { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { useKernel } from '@/kernel/kernel';
import { useProductMaster } from './usePacks';
import { LOC, CLIENT } from '@/kernel/ref';
import { countScan, HANDOVER_LABEL, labelsFor, latestCounts, pieceName, projectCounts, type Handover, type PieceLabel } from '@/kernel/cartons';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Spin } from './bits';
import { abs } from './format';

/** A QR code as SVG squares, no margin. */
export function Qr({ text, size = 96 }: { text: string; size?: number }) {
  const cells = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${cells.n + 4} ${cells.n + 4}`} role="img" aria-label={`QR code ${text}`} shapeRendering="crispEdges">
      <rect x={-2} y={-2} width={cells.n + 4} height={cells.n + 4} fill="#fff" />
      <path d={cells.d} fill="#000" />
    </svg>
  );
}

export function printEl(el: HTMLElement | null, size: 'a4' | 'label') {
  if (!el) return;
  el.setAttribute('data-print-sheet', '');
  document.body.classList.add('print-sheet', size === 'label' ? 'print-label' : 'print-a4');
  const done = () => {
    document.body.classList.remove('print-sheet', 'print-label', 'print-a4');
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

function Label({ l, big, client, simulated }: { l: PieceLabel; big: boolean; client: string; simulated: boolean }) {
  return (
    <div className={cx('flex break-inside-avoid gap-2 overflow-hidden border border-black bg-white text-black', big ? 'piece-label h-[150mm] w-[100mm] flex-col p-[6mm] text-[14px]' : 'h-[64mm] p-2 text-[10.5px]')} data-testid="piece-label">
      <Qr text={l.code} size={big ? 260 : 104} />
      <div className="min-w-0 leading-tight">
        <div className={cx('font-bold', big ? 'text-[30px]' : 'text-[18px]')}>
          {l.n} of {l.of}
        </div>
        <div className="font-mono font-semibold">{l.shipmentRef}</div>
        {l.po && <div>{/^PO\b/i.test(l.po) ? l.po : `PO ${l.po}`}</div>}
        {l.description && <div className="truncate">{l.description}</div>}
        {l.kind && (
          <div>
            {l.kind}
            {l.kg != null ? `, ${l.kg} kg` : ''}
          </div>
        )}
        <div className="truncate">To {LOC[l.destination]?.name ?? l.destination}</div>
        {client && <div className="truncate text-black/70">{client}</div>}
        {simulated && <div className="mt-1 text-[9px] text-black/70">Practice data, not for real goods</div>}
      </div>
    </div>
  );
}

/** Read QR codes from an image or a video frame: the browser's detector where there is one, the bundled decoder otherwise. */
type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
let detector: Detector | null | undefined;
function getDetector(): Detector | null {
  if (detector !== undefined) return detector;
  const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
  try {
    detector = BD ? new BD({ formats: ['qr_code'] }) : null;
  } catch {
    detector = null;
  }
  return detector;
}
async function readCodes(src: HTMLVideoElement | ImageBitmap, canvas: HTMLCanvasElement): Promise<string[]> {
  const d = getDetector();
  if (d) {
    try {
      return (await d.detect(src)).map((x) => x.rawValue);
    } catch {
      /* fall through to the bundled decoder */
    }
  }
  const w = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
  const h = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
  if (!w || !h) return [];
  const scale = Math.min(1, 1280 / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  const { default: jsQR } = await import('jsqr');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const r = jsQR(img.data, img.width, img.height);
  return r ? [r.data] : [];
}

function Scanner({ s, labels, canWrite }: { s: ShipmentState; labels: PieceLabel[]; canWrite: boolean }) {
  const k = useKernel();
  const [at, setAt] = useState<Handover>(s.actualDelivery ? 'delivery' : 'pickup');
  const [scanned, setScanned] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const [camera, setCamera] = useState<'off' | 'on' | 'refused'>('off');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const count = useMemo(() => countScan(labels, scanned), [labels, scanned]);
  const add = (codes: string[]) => {
    const fresh = codes.map((c) => c.trim()).filter(Boolean);
    if (fresh.length) {
      setScanned((cur) => [...cur, ...fresh]);
      setSaved(null);
    }
  };
  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera((c) => (c === 'on' ? 'off' : c));
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (camera !== 'on') return;
    let live = true;
    const seen = new Set<string>();
    const tick = async () => {
      if (!live || !video.current || !canvas.current) return;
      const codes = await readCodes(video.current, canvas.current).catch(() => []);
      const fresh = codes.filter((c) => !seen.has(c));
      fresh.forEach((c) => seen.add(c));
      if (fresh.length) add(fresh);
      if (live) setTimeout(tick, 300);
    };
    void tick();
    return () => {
      live = false;
    };
  }, [camera]);
  const startCamera = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      stream.current = st;
      setCamera('on');
      requestAnimationFrame(() => {
        if (video.current) {
          video.current.srcObject = st;
          void video.current.play();
        }
      });
    } catch {
      setCamera('refused');
    }
  };
  const fromPhotos = async (files: FileList | null) => {
    if (!files || !canvas.current) return;
    setBusy(true);
    const codes: string[] = [];
    for (const f of [...files].slice(0, 50)) {
      try {
        const bmp = await createImageBitmap(f);
        codes.push(...(await readCodes(bmp, canvas.current)));
        bmp.close();
      } catch {
        /* an unreadable image adds nothing */
      }
    }
    add(codes);
    setBusy(false);
  };
  const record = async () => {
    await k.record({ type: 'PIECES_COUNTED', forShipment: s.id, at, expected: count.expected, counted: count.counted, missing: count.missing.map((m) => m.code), extra: count.extra.map((x) => x.code), note: note.trim() || undefined }, 'pieces', `${s.id}:${at}:${Date.now()}`);
    setSaved(`${HANDOVER_LABEL[at]} count recorded: ${count.counted} of ${count.expected}${count.missing.length ? `, ${count.missing.length} missing` : ''}.`);
    setScanned([]);
    setNote('');
    stop();
  };
  return (
    <section aria-label="Count the pieces" className="rounded-[4px] border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[12.5px] font-semibold">Count the pieces</h3>
        <select aria-label="Hand-over" className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={at} onChange={(e) => setAt(e.target.value as Handover)}>
          <option value="pickup">At pickup</option>
          <option value="delivery">At delivery</option>
        </select>
        {camera === 'on' ? <Btn onClick={stop}>Stop the camera</Btn> : <Btn onClick={startCamera}>Scan with the camera</Btn>}
        <label className="cursor-pointer rounded-[4px] border border-line px-2 py-1 text-[12.5px] hover:bg-hover">
          {busy && <Spin className="mr-1.5" />}
          {busy ? 'Reading…' : 'Read from photos'}
          <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void fromPhotos(e.target.files)} aria-label="Photos of labels" />
        </label>
        {k.canSimulate && labels.length > 1 && (
          <Btn onClick={() => add(labels.slice(0, -1).map((l) => l.code))} title="Practice data only">
            Practice: scan all but one
          </Btn>
        )}
      </div>
      {camera === 'refused' && <p className="mt-1 text-[12px] text-amber">The camera is not available here. Read the labels from photos, or type or scan the codes below.</p>}
      {camera === 'on' && <video ref={video} className="mt-2 max-h-[240px] w-full rounded-[4px] bg-black object-contain" muted playsInline />}
      <canvas ref={canvas} className="hidden" />
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add(typed.split(/[\s,;]+/));
          setTyped('');
        }}
      >
        <input aria-label="Scanned code" className="h-7 flex-1 rounded-[4px] border border-line bg-raise px-2 font-mono text-[12px]" placeholder="A hand scanner types here, or paste codes" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Btn kind="line" type="submit">
          Add
        </Btn>
      </form>
      {scanned.length > 0 || saved ? (
        <div className="mt-2 space-y-1 text-[12.5px]">
          {scanned.length > 0 && (
            <>
              <div className={cx('font-medium', count.missing.length ? 'text-amber' : 'text-ok')} data-testid="piece-count">
                {count.counted} of {count.expected} pieces scanned{count.missing.length ? `, ${count.missing.length} missing` : ', none missing'}
                {count.repeats ? ` (${count.repeats} repeat${count.repeats === 1 ? '' : 's'} counted once)` : ''}
              </div>
              {count.missing.length > 0 && count.missing.length <= 30 && <div className="text-muted">Missing: {count.missing.map((m) => `${m.n} of ${m.of}${m.po ? ` (PO ${m.po})` : ''}`).join(', ')}</div>}
              {count.extra.length > 0 && (
                <div className="text-red">
                  Not this shipment's: {count.extra.slice(0, 8).map((x) => `${x.code.slice(0, 40)} (${x.why})`).join('; ')}
                  {count.extra.length > 8 ? ` and ${count.extra.length - 8} more` : ''}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input aria-label="Note on the count" className="h-7 flex-1 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" placeholder="Note, such as seal number or what the driver said" value={note} onChange={(e) => setNote(e.target.value)} />
                <Btn kind="solid" disabled={!canWrite} onClick={record}>
                  Record the {at} count
                </Btn>
                <Btn onClick={() => setScanned([])}>Start again</Btn>
              </div>
            </>
          )}
          {saved && <div className="text-ok">{saved}</div>}
        </div>
      ) : (
        <p className="mt-2 text-[12px] text-muted">Scan each label once. The count is checked against the {labels.length} pieces expected; a short count raises an exception.</p>
      )}
    </section>
  );
}

export default function Pieces({ s, canWrite }: { s: ShipmentState; canWrite: boolean }) {
  const k = useKernel();
  const [size, setSize] = useState<'a4' | 'label'>('a4');
  const [show, setShow] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  const orders = useMemo(() => {
    const load = [...k.loads.values()].find((l) => l.shipmentId === s.id);
    return (load?.orderIds ?? []).map((id) => k.orders.get(id)).filter((o): o is NonNullable<typeof o> => !!o);
  }, [k.loads, k.orders, s.id]);
  const master = useProductMaster();
  const { labels, source, capped } = useMemo(() => labelsFor(s, orders, master), [s, orders, master]);
  const counts = useMemo(() => projectCounts(k.events).get(s.id) ?? [], [k.events, s.id]);
  const last = latestCounts(counts);
  const client = CLIENT[s.plan.clientId]?.name ?? '';
  const simulated = k.workspace === 'sandbox';
  if (!labels.length)
    return <p className="text-[12.5px] text-muted">The booking gives no number of pieces and the shipment carries no orders, so there is nothing to label or count yet.</p>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3 text-[12.5px]">
        <span>
          <b>{labels.length}</b> piece{labels.length === 1 ? '' : 's'} {source === 'orders' ? `from ${orders.length} order${orders.length === 1 ? '' : 's'}` : 'on the booking'}
        </span>
        {(['pickup', 'delivery'] as const).map((h) => (
          <span key={h} className={cx(last[h] ? (last[h]!.missing.length ? 'text-amber' : 'text-ok') : 'text-muted')}>
            {HANDOVER_LABEL[h]}: {last[h] ? `${last[h]!.counted} of ${last[h]!.expected}` : 'not counted'}
          </span>
        ))}
      </div>
      {capped && <p className="text-[12px] text-amber">Only the first {labels.length} labels are shown.</p>}
      <section aria-label="Labels" className="rounded-[4px] border border-line p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[12.5px] font-semibold">Labels</h3>
          <select aria-label="Label size" className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]" value={size} onChange={(e) => setSize(e.target.value as 'a4' | 'label')}>
            <option value="a4">A4 sheets, 8 to a page</option>
            <option value="label">100 x 150 mm label printer</option>
          </select>
          <Btn onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'} labels</Btn>
          <Btn kind="solid" onClick={() => { setShow(true); requestAnimationFrame(() => printEl(sheet.current, size)); }}>
            Print {labels.length} label{labels.length === 1 ? '' : 's'}
          </Btn>
        </div>
        {show && (
          <div ref={sheet} className="mt-2 max-h-[420px] overflow-auto rounded-[4px] bg-hover p-2 print:max-h-none print:overflow-visible print:bg-transparent print:p-0">
            <div className={cx(size === 'a4' ? 'grid grid-cols-2 gap-1 print:gap-[3mm]' : 'flex flex-wrap gap-2 print:block')}>
              {labels.map((l) => (
                <Label key={l.code} l={l} big={size === 'label'} client={client} simulated={simulated} />
              ))}
            </div>
          </div>
        )}
      </section>
      <Scanner s={s} labels={labels} canWrite={canWrite} />
      {counts.length > 0 && (
        <table className="w-full text-[12.5px]" aria-label="Counts recorded">
          <tbody>
            {[...counts].reverse().map((c) => (
              <tr key={c.id} className="border-t border-line2 align-top">
                <td className="py-1">{HANDOVER_LABEL[c.at]}</td>
                <td className={c.missing.length ? 'text-amber' : 'text-ok'}>
                  {c.counted} of {c.expected}
                  {c.missing.length ? `, ${c.missing.length} missing` : ''}
                  {c.extra.length ? `, ${c.extra.length} not this shipment's` : ''}
                </td>
                <td className="text-muted">
                  {k.nameOf(c.by)} {abs(c.when)}
                  {c.note ? `. ${c.note}` : ''}
                  {c.missing.length > 0 && c.missing.length <= 6 ? `. Missing ${c.missing.map((m) => { const l = labels.find((x) => x.code === m); return l ? `${l.n} of ${l.of}${l.po ? ` (PO ${l.po})` : ''}` : pieceName(m); }).join(', ')}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
