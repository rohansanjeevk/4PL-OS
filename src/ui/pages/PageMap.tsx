// The map on a page somebody asked for (#1411): where the matching shipments are now, over the coastlines the app already
// carries (viz/coast.ts), with no map library. The places are kernel/livemap.ts's, the same as Network → Map, which the
// button beside it opens. Each shipment is also in the list under it, so nothing is told by the picture alone.
import { useEffect, useMemo, useState } from 'react';
import { liveCounts, liveShips, type LiveTone } from '@/kernel/livemap';
import { LOC } from '@/kernel/ref';
import type { ShipmentState } from '@/kernel/types';
import { useWidth } from '../charts/parts';
import { drawLand } from '../viz/coast';
import { tokenRgba } from '../viz/particles';

const TONE: Record<LiveTone, { token: string; label: string; r: number }> = {
  exception: { token: '--red', label: 'open exception', r: 5 },
  late: { token: '--amber', label: 'late', r: 4.5 },
  ok: { token: '--ink', label: 'on plan', r: 3.5 },
};

export function PageMap({ ships, openExc, now }: { ships: ShipmentState[]; openExc: ReadonlySet<string>; now: number }) {
  const [box, w] = useWidth<HTMLDivElement>();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [scheme, setScheme] = useState(0);
  const live = useMemo(() => liveShips(ships, now, openExc), [ships, now, openExc]);
  const pts = useMemo(
    () =>
      live.flatMap((x) => {
        const l = x.site ? LOC[x.site] : x.place === 'notStarted' ? LOC[x.from] : undefined;
        const at = x.at ?? (l ? ([l.lon, l.lat] as [number, number]) : undefined);
        return at ? [{ x, at }] : [];
      }),
    [live],
  );
  const c = liveCounts(live);
  const h = Math.round(Math.min(340, Math.max(200, w * 0.5)));

  // the colours are read from the page, so they follow a change of light and dark
  useEffect(() => {
    const again = () => setScheme((n) => n + 1);
    const m = matchMedia('(prefers-color-scheme: dark)');
    m.addEventListener('change', again);
    const o = new MutationObserver(again);
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    return () => {
      m.removeEventListener('change', again);
      o.disconnect();
    };
  }, []);

  useEffect(() => {
    const g = canvas?.getContext('2d');
    if (!canvas || !g || !w || !pts.length) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = (name: string, a = 1) => {
      const [R, G, B, A] = tokenRgba(canvas, name, a);
      return `rgba(${Math.round(R * 255)},${Math.round(G * 255)},${Math.round(B * 255)},${A})`;
    };
    // frame the shipments, never closer than a region, keeping the map's proportions
    const lons = pts.map((p) => p.at[0]);
    const lats = pts.map((p) => p.at[1]);
    const cx = (Math.min(...lons) + Math.max(...lons)) / 2;
    const cy = (Math.min(...lats) + Math.max(...lats)) / 2;
    const k = Math.min(w / Math.max(28, (Math.max(...lons) - Math.min(...lons)) * 1.2), h / Math.max(18, (Math.max(...lats) - Math.min(...lats)) * 1.35));
    const xy = (lon: number, lat: number) => [w / 2 + (lon - cx) * k, h / 2 - (lat - cy) * k] as const;
    g.fillStyle = css('--panel');
    g.fillRect(0, 0, w, h);
    g.fillStyle = css('--sel');
    g.strokeStyle = css('--axis');
    g.lineWidth = 0.7;
    drawLand(g, xy);
    // the most pressing on top
    const rank: LiveTone[] = ['ok', 'late', 'exception'];
    for (const t of rank)
      for (const p of pts) {
        if (p.x.tone !== t) continue;
        const [x, y] = xy(...p.at);
        g.beginPath();
        g.arc(x, y, TONE[t].r, 0, 7);
        g.fillStyle = css(TONE[t].token);
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = css('--bg');
        g.stroke();
      }
  }, [canvas, w, h, pts, scheme]);

  const unplaced = live.length - pts.length;
  return (
    <div>
      <div ref={box} className="overflow-hidden rounded-card border border-line">
        {pts.length > 0 ? (
          <canvas ref={setCanvas} role="img" aria-label={`Map: ${c.total} shipments, ${c.state.exception} with an open exception, ${c.state.late} late, ${c.state.ok} on plan`} className="block w-full" style={{ height: h }} />
        ) : (
          <p className="px-3 py-6 text-body text-muted">None of these shipments can be placed on a map now.</p>
        )}
      </div>
      {pts.length > 0 && (
        <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
          {(['exception', 'late', 'ok'] as const).map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="inline-block rounded-full" style={{ width: TONE[t].r * 2, height: TONE[t].r * 2, background: `var(${TONE[t].token})` }} />
              <span className="tnum">{c.state[t]}</span> {TONE[t].label}
            </span>
          ))}
          <span>Positions between reports are estimated.{unplaced > 0 ? ` ${unplaced} with no known place ${unplaced === 1 ? 'is' : 'are'} not drawn.` : ''}</span>
        </p>
      )}
    </div>
  );
}
