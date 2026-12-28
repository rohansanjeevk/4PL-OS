// A planned trip on a map (#705): the leaving site and each stop in order, joined along the main roads (the same
// road network and routing as the trip's km, kernel/roads.ts, run in a background worker), with the km on each class
// of road. A leg that cannot be routed is drawn dashed and says why. Same offline basemap, roads and labels as the
// lanes map (ui/mapkit.ts): nothing is fetched from outside the app. Loaded only when a trip's map is opened.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { LOC } from '@/kernel/ref';
import { CLASS_NAMES, type RoadRoute } from '@/kernel/roads';
import { byClassText, routeLonLat, type LabelCandidate } from '@/kernel/maplabels';
import { runTask } from '@/kernel/workers';
import { baseStyle, mapMaxZoom, roadsLine, useMapExtras, useMapTheme } from './mapkit';
import { cssColour } from './pagecolour';
import { tripTrack } from '@/kernel/flows';

// the trip played along its route (#833): deck.gl loads only when asked for
const FlowLayer = lazy(() => import('./FlowLayer'));
/** While the trip plays, the route stays clear of the controls over the foot of the map. */
const PLAY_PAD = { top: 30, left: 40, right: 40, bottom: 150 };

function style(): StyleSpecification {
  return baseStyle({
    sources: { stops: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
    layers: [{ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': ['case', ['==', ['get', 'first'], 1], 6, 5], 'circle-color': ['case', ['==', ['get', 'first'], 1], cssColour('--ink', '#17191c'), '#257de0'], 'circle-stroke-color': cssColour('--panel', '#fbfaf6'), 'circle-stroke-width': 1.5 } }],
  });
}

/** `leaveAt`, `arrive` (per stop) and `serviceMin` are the trip plan's times; with them the trip can be played. */
export default function TripMap({ stops, leaveAt, arrive, serviceMin = 0 }: { stops: string[]; leaveAt?: number; arrive?: number[]; serviceMin?: number }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [styled, setStyled] = useState(false);
  const [failed, setFailed] = useState(false);
  const [legs, setLegs] = useState<RoadRoute[] | null>(null);
  const [play, setPlay] = useState(false);
  const playRef = useRef(play);
  playRef.current = play;
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const places = useMemo(() => stops.filter((id) => LOC[id]).map((id) => LOC[id]), [stops]);

  useEffect(() => {
    if (!host.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: host.current,
        style: style(),
        center: [78, 20],
        zoom: 4,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        maxZoom: mapMaxZoom(),
      });
    } catch {
      setFailed(true);
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => setStyled(true));
    m.on('error', (e) => {
      if (/webgl/i.test(String(e.error?.message ?? ''))) setFailed(true);
    });
    return () => {
      map.current = null;
      m.remove();
    };
  }, []);

  // each leg routed in a background worker: leaving site → stop 1 → stop 2 …
  const key = places.map((p) => p.id).join('>');
  useEffect(() => {
    setLegs(null);
    if (places.length < 2) return;
    let live = true;
    const at = (p: (typeof places)[number]) => ({ lat: p.lat, lon: p.lon, country: p.country });
    runTask('roadPaths', places.slice(1).map((p, i) => ({ a: at(places[i]), b: at(p) })))
      .then((rs) => live && setLegs(rs))
      .catch(() => live && setLegs([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    (m.getSource('stops') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: places.map((p, i) => ({ type: 'Feature', properties: { first: i === 0 ? 1 : 0 }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } })) });
    (m.getSource('route') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: (legs ?? []).map((r) => ({ type: 'Feature', properties: { routed: r.routed ? 1 : 0 }, geometry: { type: 'LineString', coordinates: routeLonLat(r) } })),
    });
    const pts = (legs?.length ? legs.flatMap(routeLonLat) : places.map((p) => [p.lon, p.lat] as [number, number])) as [number, number][];
    if (pts.length) {
      const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
      for (const p of pts) b.extend(p);
      m.fitBounds(b, { padding: playRef.current ? PLAY_PAD : 40, maxZoom: 9, duration: 0 });
    }
  }, [legs, styled, places]);

  // the map's box grows while the trip plays: draw at the new size and keep the route clear of the controls
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    const pts = (legs?.length ? legs.flatMap(routeLonLat) : places.map((p) => [p.lon, p.lat] as [number, number])) as [number, number][];
    if (!pts.length) return;
    const b = new maplibregl.LngLatBounds(pts[0], pts[0]);
    for (const p of pts) b.extend(p);
    // after the box has its new height
    const id = setTimeout(() => {
      m.resize();
      m.fitBounds(b, { padding: play ? PLAY_PAD : 40, maxZoom: 9, duration: 0 });
    }, 50);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play]);

  const labels = useMemo<LabelCandidate[]>(() => places.map((p, i) => ({ id: `site:${i}`, text: i === 0 ? `${p.name} (leaves)` : `${i} · ${p.name}`, lon: p.lon, lat: p.lat, kind: 'site', priority: i, minZoom: 0 })), [places]);
  useMapTheme(map.current, styled, style);
  const extras = useMapExtras(styled ? map.current : null, styled, labels);

  // km by class across the legs routed; the estimated ends and unrouted legs stay apart (rule 10)
  const total = useMemo(() => {
    if (!legs) return null;
    const byClass: RoadRoute['byClass'] = {};
    let unrouted = 0;
    for (const r of legs) {
      if (!r.routed) {
        unrouted++;
        continue;
      }
      for (const c of [...CLASS_NAMES, 'estimated'] as const) if (r.byClass[c]) byClass[c] = (byClass[c] ?? 0) + r.byClass[c]!;
    }
    return { byClass, unrouted, points: legs.reduce((a, r) => a + r.path.length, 0) };
  }, [legs]);

  // the planned trip as a track: along the roads where routed, else the straight leg
  const track = useMemo(() => {
    if (!legs || leaveAt == null || !arrive || places.length < 2) return null;
    const tr = tripTrack(
      'trip',
      legs.map((r, i) => ({ path: r.routed ? routeLonLat(r) : [[places[i].lon, places[i].lat], [places[i + 1].lon, places[i + 1].lat]], from: places[i].id, to: places[i + 1].id, onRoads: r.routed })),
      leaveAt,
      arrive,
      serviceMin,
    );
    return tr ? { tr, range: [tr.start - 15 * 6e4, tr.end + 15 * 6e4] as [number, number] } : null;
  }, [legs, leaveAt, arrive, serviceMin, places]);

  return (
    <div>
      {track && (
        <label className="mb-1 flex items-center gap-1.5 text-[12px]">
          <input type="checkbox" checked={play} onChange={(e) => setPlay(e.target.checked)} data-testid="trip-play" />
          Play the trip on the map (planned times, an estimate)
        </label>
      )}
      <div ref={setBox} className={`relative ${play ? 'h-[440px]' : 'h-[300px]'} w-full overflow-hidden rounded-[4px] border border-line`} data-testid="trip-map" data-roads={extras.roads.state} data-labels={extras.labelCount}>
        {/* inline: MapLibre's stylesheet sets .maplibregl-map to position: relative (#366) */}
        <div ref={host} style={{ position: 'absolute', inset: 0 }} />
        {failed && <div className="absolute inset-0 grid place-items-center bg-panel p-4 text-center text-[12px] text-muted">This browser cannot draw the map (WebGL is off). The stops and km are in the table.</div>}
        {play && track && (styled || failed) && (
          <Suspense fallback={<div className="absolute bottom-3 left-3 z-20 text-[12px] text-muted">Loading…</div>}>
            <FlowLayer map={failed ? null : map.current} host={box} tracks={[track.tr]} qualified={1} range={track.range} now={Date.now()} start={track.range[0]} trailMs={(track.range[1] - track.range[0]) / 8} playSeconds={14} simulated={false} tableSlot={slot} kind="trip" testid="trip-flowlayer" />
          </Suspense>
        )}
      </div>
      {play && <div ref={setSlot} className="mt-2" />}
      <div className="mt-1 text-[11.5px] text-muted" data-testid="trip-route" data-points={total?.points ?? 0} data-routed={legs ? legs.filter((r) => r.routed).length : 0}>
        {!legs
          ? 'Routing the trip along the roads…'
          : `Along the roads: ${byClassText(total!.byClass)}${total!.unrouted ? `; ${total!.unrouted} leg${total!.unrouted === 1 ? '' : 's'} not on the road network, drawn dashed (${legs.find((r) => !r.routed)!.note})` : ''}. The trip's km above come from the same network. ${roadsLine(extras.roads)} Simplified: junctions snapped about 220 m apart, drawn as straight links.`}
      </div>
    </div>
  );
}
