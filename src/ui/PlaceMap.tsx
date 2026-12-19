// The small map under the Master data place form (#375): a pin at the position typed or found from the name, to
// confirm it by eye. Drag the pin or click the map to set the position of a site the place list does not hold.
// Same offline basemap as the Lanes map (Natural Earth 1:110m, shipped in the bundle): no request leaves the page,
// and at that scale it confirms the country and the coast, not the street. Loaded on demand with the Places tab.
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { BASEMAP } from '@/assets/basemap';

maplibregl.setWorkerUrl(new URL('../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);

function cssColour(name: string, fallback: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c || fallback;
}

function style(): StyleSpecification {
  return {
    version: 8,
    sources: {
      land: { type: 'geojson', data: BASEMAP.land as never, attribution: 'Natural Earth (public domain)' },
      borders: { type: 'geojson', data: BASEMAP.borders as never },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': cssColour('--bg', '#f2f1ec') } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': cssColour('--line2', '#ebe8e1') } },
      { id: 'coast', type: 'line', source: 'land', paint: { 'line-color': cssColour('--line', '#dedbd3'), 'line-width': 0.8 } },
      { id: 'borders', type: 'line', source: 'borders', paint: { 'line-color': cssColour('--line', '#dedbd3'), 'line-width': 0.6, 'line-dasharray': [2, 2] } },
    ],
  };
}

const valid = (lat: number | null, lon: number | null): lat is number => lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

export default function PlaceMap({ lat, lon, label, onPick }: { lat: number | null; lon: number | null; label?: string; onPick: (lat: number, lon: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const pin = useRef<maplibregl.Marker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: host.current, style: style(), center: [60, 20], zoom: 1, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxZoom: 9 });
    } catch {
      setFailed(true);
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const round = (x: number) => Math.round(x * 1e4) / 1e4;
    m.on('click', (e) => pick.current(round(e.lngLat.lat), round(((e.lngLat.lng + 540) % 360) - 180)));
    m.on('error', (e) => {
      if (/webgl/i.test(String(e.error?.message ?? ''))) setFailed(true);
    });
    return () => {
      pin.current = null;
      map.current = null;
      m.remove();
    };
  }, []);

  // the pin follows the position; a new position from outside (a match picked, numbers typed) re-centres the map
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!valid(lat, lon)) {
      pin.current?.remove();
      pin.current = null;
      return;
    }
    const at: [number, number] = [lon!, lat];
    if (!pin.current) {
      const el = document.createElement('div');
      el.setAttribute('data-testid', 'place-pin');
      el.style.cssText = 'width:16px;height:16px;border-radius:50%;background:#257de0;border:2px solid white;box-shadow:0 0 0 1px rgba(0,0,0,.35);cursor:grab;position:relative';
      const tag = document.createElement('span');
      tag.setAttribute('data-role', 'pin-label');
      tag.style.cssText = 'position:absolute;left:20px;top:-3px;white-space:nowrap;font:600 12px/1.3 system-ui,sans-serif;padding:1px 5px;border-radius:3px;background:var(--raise,#fff);color:var(--ink,#17191c);box-shadow:0 0 0 1px var(--line,#dedbd3);pointer-events:none';
      el.appendChild(tag);
      pin.current = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(at).addTo(m);
      pin.current.on('dragend', () => {
        const p = pin.current?.getLngLat();
        if (p) pick.current(Math.round(p.lat * 1e4) / 1e4, Math.round((((p.lng + 540) % 360) - 180) * 1e4) / 1e4);
      });
    } else pin.current.setLngLat(at);
    const tag = pin.current.getElement().querySelector<HTMLElement>('[data-role="pin-label"]');
    if (tag) {
      tag.textContent = label ?? '';
      tag.style.display = label ? '' : 'none';
    }
    // country scale: the 1:110m basemap shows coasts and borders, not streets, so a closer view shows nothing more
    const c = m.getCenter();
    if (Math.abs(c.lat - lat) > 0.5 || Math.abs(c.lng - lon!) > 0.5 || m.getZoom() < 3) m.easeTo({ center: at, zoom: Math.min(Math.max(m.getZoom(), 3.5), 4.5), duration: 400 });
  }, [lat, lon, label]);

  return (
    <div className="relative h-[220px] w-full overflow-hidden rounded-[4px] border border-line" data-testid="place-map">
      {/* inline: MapLibre's stylesheet sets .maplibregl-map to position: relative (#366) */}
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {failed && <div className="absolute inset-0 grid place-items-center bg-panel p-4 text-center text-[12px] text-muted">This browser cannot draw the map (WebGL is off). Type the position instead.</div>}
    </div>
  );
}
