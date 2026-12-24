// Reading QR codes with the phone's camera or from a photo: piece counts (Pieces.tsx) and the warehouse's handheld
// scanner (WarehouseScan.tsx).
import { useEffect, useRef, useState } from 'react';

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
export async function readCodes(src: HTMLVideoElement | ImageBitmap, canvas: HTMLCanvasElement): Promise<string[]> {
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

/**
 * The phone's camera as a code reader: `onCodes` gets each code once as it comes into view. With `againMs`, a code that
 * has been out of view that long counts as a new scan, for counting several things that carry the same code.
 */
export function useCodeCamera(onCodes: (codes: string[]) => void, againMs = Infinity) {
  const [camera, setCamera] = useState<'off' | 'on' | 'refused'>('off');
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const got = useRef(onCodes);
  got.current = onCodes;
  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setCamera((c) => (c === 'on' ? 'off' : c));
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (camera !== 'on') return;
    let live = true;
    const seen = new Map<string, number>();
    const tick = async () => {
      if (!live || !video.current || !canvas.current) return;
      const codes = await readCodes(video.current, canvas.current).catch(() => []);
      const t = Date.now();
      const fresh = [...new Set(codes)].filter((c) => t - (seen.get(c) ?? -Infinity) > againMs || !seen.has(c));
      codes.forEach((c) => seen.set(c, t));
      if (live && fresh.length) got.current(fresh);
      if (live) setTimeout(tick, 300);
    };
    void tick();
    return () => {
      live = false;
    };
  }, [camera, againMs]);
  const start = async () => {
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
  return { video, canvas, camera, start, stop };
}
