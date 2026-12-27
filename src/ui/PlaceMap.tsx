// The small map under the Master data place form (#375): a pin at the position typed or found from the name, to
// confirm it by eye. Drag the pin or click the map to set the position of a site the place list does not hold.
// Same offline basemap as the Lanes map (Natural Earth down to 1:10m, main roads and city labels, ui/mapkit.ts, #705):
// no request leaves the page, and at that scale it confirms the town, the coast and the main roads, not the street.
// Once a position is set, the road leg to the nearest of our sites is drawn along the roads with its km by class.
// Loaded on demand with the Places tab.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { LOCATIONS } from '@/kernel/ref';
import { straightKm, type RoadRoute } from '@/kernel/roads';
import { byClassText, routeLonLat, type LabelCandidate } from '@/kernel/maplabels';
import { runTask } from '@/kernel/workers';
import { baseStyle, mapMaxZoom, useMapExtras, useMapTheme } from './mapkit';

/** The road leg to the nearest site is shown when a site is within this straight distance. */
const NEAR_SITE_KM = 400;

const valid = (lat: number | null, lon: number | null): lat is number => lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

export default function PlaceMap({ lat, lon, label, onPick }: { lat: number | null; lon: number | null; label?: string; onPick: (lat: number, lon: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const pin = useRef<maplibregl.Marker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [failed, setFailed] = useState(false);
  const [styled, setStyled] = useState(false);
  const [leg, setLeg] = useState<{ to: string; route: RoadRoute } | null>(null);

  useEffect(() => {
    if (!host.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: host.current, style: baseStyle(), center: [60, 20], zoom: 1, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxZoom: mapMaxZoom() });
    } catch {
      setFailed(true);
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.on('load', () => setStyled(true));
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
    // region scale: close enough for the town and the main roads around it
    const c = m.getCenter();
    if (Math.abs(c.lat - lat) > 0.5 || Math.abs(c.lng - lon!) > 0.5 || m.getZoom() < 3) m.easeTo({ center: at, zoom: Math.min(Math.max(m.getZoom(), 5.5), 7), duration: 400 });
  }, [lat, lon, label]);

  // the nearest of our sites (other than this place) and the road leg to it, routed in a background worker
  const near = useMemo(() => {
    if (!valid(lat, lon)) return null;
    let best: (typeof LOCATIONS)[number] | null = null,
      bestKm = Infinity;
    for (const l of LOCATIONS) {
      const d = straightKm({ lat, lon: lon! }, l);
      if (d > 1 && d < bestKm) {
        best = l;
        bestKm = d;
      }
    }
    return best && bestKm <= NEAR_SITE_KM ? best : null;
  }, [lat, lon]);
  useEffect(() => {
    setLeg(null);
    if (!near || !valid(lat, lon)) return;
    let live = true;
    runTask('roadPaths', [{ a: { lat, lon: lon! }, b: { lat: near.lat, lon: near.lon, country: near.country } }])
      .then(([r]) => live && setLeg({ to: near.name, route: r }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [near, lat, lon]);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    (m.getSource('route') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: leg ? [{ type: 'Feature', properties: { routed: leg.route.routed ? 1 : 0 }, geometry: { type: 'LineString', coordinates: routeLonLat(leg.route) } }] : [],
    });
  }, [leg, styled]);

  const siteLabels = useMemo<LabelCandidate[]>(() => LOCATIONS.map((l, i) => ({ id: `site:${l.id}`, text: l.name, lon: l.lon, lat: l.lat, kind: 'site', priority: i, minZoom: 5 })), []);
  useMapTheme(map.current, styled, baseStyle);
  const extras = useMapExtras(styled ? map.current : null, styled, siteLabels, { pin: valid(lat, lon) ? { lon: lon!, lat, text: label ?? '' } : null });

  return (
    <div>
      <div className="relative h-[220px] w-full overflow-hidden rounded-[4px] border border-line" data-testid="place-map" data-roads={extras.roads.state} data-labels={extras.labelCount}>
        {/* inline: MapLibre's stylesheet sets .maplibregl-map to position: relative (#366) */}
        <div ref={host} style={{ position: 'absolute', inset: 0 }} />
        {failed && <div className="absolute inset-0 grid place-items-center bg-panel p-4 text-center text-[12px] text-muted">This browser cannot draw the map (WebGL is off). Type the position instead.</div>}
      </div>
      {leg && (
        <div className="mt-1 text-[11.5px] text-muted" data-testid="place-road">
          {leg.route.routed
            ? `By road to ${leg.to}, the nearest site: ${Math.round(leg.route.km).toLocaleString('en')} km (${byClassText(leg.route.byClass)}). Main roads from OpenStreetMap, simplified.`
            : `To ${leg.to}, the nearest site: ${Math.round(leg.route.km).toLocaleString('en')} km. ${leg.route.note}.`}
        </div>
      )}
    </div>
  );
}
