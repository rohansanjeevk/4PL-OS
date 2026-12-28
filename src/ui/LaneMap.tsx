// Network → Lanes map (#316): a flat MapLibre map of the network's sites and lanes, beside the globe. The basemap
// is Natural Earth at three scales (1:110m in this file's bundle, 1:50m and 1:10m files fetched from the app's folder
// as the view comes closer, #705), with the main roads of the markets in view and city labels (ui/mapkit.ts), so the
// map draws with no tile server and no outside request: the style has no glyphs, no sprite and no text layers, and
// labels are ordinary page elements. MapLibre's worker is a file in the same folder. This screen loads on demand.
// Road lanes are drawn along the road network where one is built (#705), with their km by class of road.
// Picking a site (on the map or in the list) shows it close up (#333): its lanes in and out, framed with its road
// legs, and the tracked shipments there now. A site is a point: no berth, terminal or yard is drawn.
// The hexagon layer (#445) counts shipments or open exceptions per H3 hexagon; H3 and Turf (kernel/spatial.ts) are
// fetched only when the layer is switched on, so opening the map costs no more than before.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { runTask } from '@/kernel/workers';
import type { RoadRoute } from '@/kernel/roads';
import { ROADS_NOTE, ROAD_COLOURS, byClassText, routeLonLat, type LabelCandidate } from '@/kernel/maplabels';
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { lanesGeoJSON, mapBounds, networkMap, siteCloseUp, sitesGeoJSON, type MapLane, type MapSite } from '@/kernel/netmap';
import type { HexMeasure } from '@/kernel/spatial';
import { HEAT_RAMP } from '@/kernel/laneheat';
import { cx, rowOpen, Waiting } from './bits';
import { useUi } from './Shell';
import { AHEAD_DAYS, REPLAY_DAYS, windowTracks } from '@/kernel/flows';
import type { FlowPulse } from './FlowLayer';
import { baseStyle, mapMaxZoom, roadsLine, useMapExtras, useMapTheme } from './mapkit';
import { cssColour } from './pagecolour';

// live flows (#833): deck.gl and the trails load only when switched on
const FlowLayer = lazy(() => import('./FlowLayer'));
const DAY = 864e5;

const SERIES = { ocean: '#257de0', air: '#f47230' } as const;
const KIND_LABEL: Record<MapSite['kind'], string> = { port: 'Port', airport: 'Airport', dc: 'Distribution centre', plant: 'Plant', customer: 'Customer site' };

function style(): StyleSpecification {
  const ink = cssColour('--ink', '#17191c');
  // no glyphs and no sprite: nothing on the map needs a font or an icon file
  return baseStyle({
    sources: {
      lanes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'key' },
      sites: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' },
      hex: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'cell' },
    },
    // the hexagon heatmap sits under the roads, lanes and sites, so all stay readable over it
    under: [{ id: 'hex', type: 'fill', source: 'hex', paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': 0.6, 'fill-outline-color': cssColour('--panel', '#fbfaf6') } }],
    layers: [
      {
        id: 'lanes',
        type: 'line',
        source: 'lanes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['match', ['get', 'mode'], 'ocean', SERIES.ocean, 'air', SERIES.air, cssColour('--muted', '#60646b')],
          'line-width': ['interpolate', ['linear'], ['ln', ['+', 1, ['get', 'weight']]], 0, 1, 3, 2.5, 7, 6],
          'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0.75],
        },
      },
      {
        id: 'sites',
        type: 'circle',
        source: 'sites',
        paint: {
          'circle-radius': ['case', ['boolean', ['feature-state', 'pick'], false], 7, ['==', ['get', 'used'], 1], ['match', ['get', 'kind'], 'port', 5, 'airport', 5, 4], 2.5],
          'circle-color': ['case', ['==', ['get', 'used'], 1], ink, cssColour('--muted', '#60646b')],
          'circle-opacity': ['case', ['==', ['get', 'used'], 1], 1, 0.5],
          'circle-stroke-color': cssColour('--panel', '#fbfaf6'),
          'circle-stroke-width': ['case', ['boolean', ['feature-state', 'pick'], false], 2.5, 1.2],
        },
      },
    ],
  });
}

const HEX_LABEL: Record<HexMeasure, { label: string; unit: string }> = {
  ships: { label: 'Shipments now', unit: 'shipment' },
  exceptions: { label: 'Open exceptions', unit: 'open exception' },
};
interface HexLayer {
  measure: HexMeasure;
  gj: { type: 'FeatureCollection'; features: unknown[] } | null;
  cells: number;
  points: number;
  lo: number;
  hi: number;
  acrossKm: number;
  failed?: boolean;
}

/** The width under which the map stands over its key and lists instead of beside them (Tailwind's `md`). */
const narrow = () => matchMedia('(max-width: 767px)').matches;
const plural = (n: number, w: string) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`;
const laneName = (l: MapLane) => `${LOC[l.from]?.name ?? l.from} → ${LOC[l.to]?.name ?? l.to}`;
/** Close-ups stop at this zoom: close enough for the main roads around the site, far enough to show its road legs. */
const CLOSE_MAX_ZOOM = 8;
/** Shipment ids listed per group in a close-up before "and n more". */
const SHOW_IDS = 24;

/** Lanes chosen elsewhere (the origin to destination matrix, #1150), keyed as `laneKey` keys them. */
export interface LaneSelection {
  label: string;
  keys: string[];
}

export function LaneMap({ selection = null, onClear }: { selection?: LaneSelection | null; onClear?: () => void }) {
  const k = useKernel();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [styled, setStyled] = useState(false);
  const [wide, setWide] = useState(true);
  const [hover, setHover] = useState<{ kind: 'lane' | 'site'; id: string; x: number; y: number } | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [site, setSite] = useState<string | null>(null);
  const [hex, setHex] = useState<HexMeasure | 'off'>('off');
  const [hexLayer, setHexLayer] = useState<HexLayer | null>(null);
  const [flows, setFlows] = useState(false);
  const [raised, setRaised] = useState(false);
  const [overFlow, setOverFlow] = useState(false);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [flowSlot, setFlowSlot] = useState<HTMLDivElement | null>(null);
  const ui = useUi();
  const screen = useRef<HTMLDivElement>(null);

  const panelShips = k.panel?.ships ?? null;
  const useWider = wide && !!panelShips;
  const tracked = useMemo(() => [...k.shipments.values(), ...k.archived.values()], [k.shipments, k.archived]);
  const net = useMemo(() => networkMap(tracked, useWider ? panelShips : null), [tracked, useWider, panelShips]);
  const simulated = k.canSimulate || (net.widerIncluded && sources.network.simulated);
  const close = useMemo(() => (site ? siteCloseUp(net, tracked, site, k.now) : null), [net, tracked, site, k.now]);

  // --- the hexagon layer: H3 and Turf arrive with kernel/spatial.ts, fetched the first time the layer is switched on
  const minute = Math.floor(k.now / 6e4);
  useEffect(() => {
    if (hex === 'off') {
      setHexLayer(null);
      return;
    }
    let live = true;
    import('@/kernel/spatial')
      .then((sp) => {
        if (!live) return;
        const pts = sp.hexPoints(hex, tracked, k.exceptions, minute * 6e4);
        const h = sp.hexHeat(pts);
        setHexLayer({ measure: hex, gj: sp.hexGeoJSON(h.cells), cells: h.cells.length, points: pts.length, lo: h.lo, hi: h.hi, acrossKm: Math.round(sp.cellEdgeKm(sp.HEAT_RES) * 2) });
      })
      .catch(() => live && setHexLayer({ measure: hex, gj: null, cells: 0, points: 0, lo: 0, hi: 0, acrossKm: 0, failed: true }));
    return () => {
      live = false;
    };
  }, [hex, tracked, k.exceptions, minute]);

  // --- map lifecycle
  useEffect(() => {
    if (!host.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: host.current,
        style: style(),
        bounds: [[-30, -10], [140, 60]],
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: true,
        maxZoom: mapMaxZoom(),
        // the phone's screen scrolls, so one finger scrolls it and two move the map; else a thumb on the map is stuck there
        cooperativeGestures: narrow(),
      });
    } catch {
      setState('failed');
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => setStyled(true));
    m.on('idle', () => setState((s) => (s === 'failed' ? s : 'ready')));
    // the credit opens over a third of a phone's map: fold it to its button after five seconds, the soonest OpenStreetMap's
    // guidelines allow without a touch (osmfoundation.org/wiki/Attribution, read 27 December 2026)
    let fold: ReturnType<typeof setTimeout> | undefined;
    if (narrow())
      m.once('idle', () => {
        fold = setTimeout(() => {
          const credit = m.getContainer().querySelector('.maplibregl-ctrl-attrib');
          credit?.classList.remove('maplibregl-compact-show');
          credit?.removeAttribute('open');
        }, 5_000);
      });
    m.on('error', (e) => {
      // a WebGL failure cannot recover; other errors (a bad feature) leave the map usable
      if (/webgl/i.test(String(e.error?.message ?? ''))) setState('failed');
    });
    const onLane = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f) return;
      m.getCanvas().style.cursor = 'pointer';
      setHover({ kind: 'lane', id: String(f.properties?.key), x: e.point.x, y: e.point.y });
    };
    const onSite = (e: maplibregl.MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f) return;
      m.getCanvas().style.cursor = 'pointer';
      setHover({ kind: 'site', id: String(f.properties?.id), x: e.point.x, y: e.point.y });
    };
    const off = () => {
      m.getCanvas().style.cursor = '';
      setHover(null);
    };
    m.on('mousemove', 'lanes', onLane);
    m.on('mousemove', 'sites', onSite);
    m.on('mouseleave', 'lanes', off);
    m.on('mouseleave', 'sites', off);
    m.on('click', 'lanes', (e) => {
      const key = e.features?.[0]?.properties?.key;
      if (key) setPick(String(key));
    });
    m.on('click', 'sites', (e) => {
      const id = e.features?.[0]?.properties?.id;
      if (id) setSite(String(id));
    });
    return () => {
      clearTimeout(fold);
      m.remove();
      map.current = null;
    };
  }, []);

  // --- road lanes along the roads (#705): routed in a background worker on the network that covers the start
  const [routes, setRoutes] = useState<Record<string, RoadRoute>>({});
  const roadLanes = useMemo(() => net.lanes.filter((l) => l.mode === 'road').slice(0, 300), [net]);
  const roadKey = roadLanes.map((l) => l.key).join(',');
  useEffect(() => {
    const want = roadLanes.filter((l) => !routes[l.key]);
    if (!want.length) return;
    let live = true;
    const at = (id: string) => ({ lat: LOC[id].lat, lon: LOC[id].lon, country: LOC[id].country });
    runTask('roadPaths', want.map((l) => ({ a: at(l.from), b: at(l.to) })))
      .then((rs) => live && setRoutes((old) => ({ ...old, ...Object.fromEntries(want.map((l, i) => [l.key, rs[i]])) })))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadKey]);
  // --- live flows (#833): tracks over the last week and the coming days, road legs on the roads where routed
  const flowNow = Math.floor(k.now / 36e5) * 36e5;
  const pulses = useMemo<FlowPulse[]>(
    () => (k.radar?.incidents ?? []).map((i) => ({ id: i.id, spots: i.locs.filter((l) => LOC[l]).map((l) => [LOC[l].lon, LOC[l].lat] as [number, number]), title: i.title, sids: i.affected.map((a) => a.sid) })),
    [k.radar],
  );
  const flowData = useMemo(() => {
    if (!flows) return null;
    const roadPaths: Record<string, [number, number][]> = {};
    for (const [key, r] of Object.entries(routes)) if (r.routed) roadPaths[key] = routeLonLat(r);
    const touched = new Set(pulses.flatMap((p) => p.sids));
    const range: [number, number] = [flowNow - REPLAY_DAYS * DAY, flowNow + AHEAD_DAYS * DAY];
    return { range, ...windowTracks(k.shipments.values(), range[0], range[1], touched, roadPaths) };
  }, [flows, k.shipments, routes, pulses, flowNow]);
  const chosen = useMemo(() => {
    const want = new Set(selection?.keys);
    return net.lanes.filter((l) => want.has(l.key));
  }, [net, selection]);
  const listed = selection ? chosen : net.lanes;
  const drawnNet = useMemo(() => ({ ...net, lanes: net.lanes.map((l) => (l.mode === 'road' && routes[l.key]?.routed ? { ...l, path: routeLonLat(routes[l.key]) } : l)) }), [net, routes]);

  // --- labels: the sites in use, always; cities, ports and airports by zoom (mapkit)
  const siteLabels = useMemo<LabelCandidate[]>(
    () => net.sites.filter((s) => s.tracked + s.wider > 0).map((s, i) => ({ id: `site:${s.id}`, text: s.name, lon: s.lon, lat: s.lat, kind: 'site', priority: i, minZoom: 0 })),
    [net],
  );
  useMapTheme(map.current, styled, style);
  const extras = useMapExtras(styled ? map.current : null, styled, siteLabels);

  // --- data: lanes and sites
  const fitted = useRef(false);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    (m.getSource('lanes') as GeoJSONSource | undefined)?.setData(lanesGeoJSON(drawnNet));
    (m.getSource('sites') as GeoJSONSource | undefined)?.setData(sitesGeoJSON(net));
    if (!fitted.current && net.lanes.length) {
      fitted.current = true;
      if (selection) return; // framed below
      m.fitBounds(mapBounds(net), { padding: 30, duration: 0 });
    }
  }, [net, drawnNet, styled]);

  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    (m.getSource('hex') as GeoJSONSource | undefined)?.setData(((raised ? null : hexLayer?.gj) ?? { type: 'FeatureCollection', features: [] }) as never);
  }, [hexLayer, styled, raised]);

  // --- highlight the lane picked in the list or hovered on the map
  const lit = useRef<string | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    const want = hover?.kind === 'lane' ? hover.id : pick;
    if (lit.current && lit.current !== want) m.setFeatureState({ source: 'lanes', id: lit.current }, { hover: false });
    if (want) m.setFeatureState({ source: 'lanes', id: want }, { hover: true });
    lit.current = want;
  }, [hover, pick, styled, net]);

  // --- a site close up: frame it with its road legs, mark it, and dim the lanes that do not touch it
  const marked = useRef<string | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    if (marked.current && marked.current !== site) m.setFeatureState({ source: 'sites', id: marked.current }, { pick: false });
    if (site) m.setFeatureState({ source: 'sites', id: site }, { pick: true });
    marked.current = site;
    // with live flows on, the lanes step back so the moving trails read over them
    const lit: unknown = ['case', ['boolean', ['feature-state', 'hover'], false], 1, flows ? 0.22 : 0.75];
    m.setPaintProperty(
      'lanes',
      'line-opacity',
      !site && selection
        ? (['case', ['boolean', ['feature-state', 'hover'], false], 1, ['in', ['get', 'key'], ['literal', chosen.map((l) => l.key)]], flows ? 0.4 : 1, 0.1] as never)
        : site ? ['case', ['boolean', ['feature-state', 'hover'], false], 1, ['any', ['==', ['get', 'from'], site], ['==', ['get', 'to'], site]], flows ? 0.3 : 0.9, 0.12] : (lit as never),
    );
  }, [site, styled, net, flows, selection, chosen]);
  const framed = useRef<string | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled || !close || framed.current === close.site.id) return;
    framed.current = close.site.id;
    m.fitBounds(close.bounds, { padding: 40, maxZoom: CLOSE_MAX_ZOOM, duration: 600 });
  }, [close, styled]);
  // on a phone the lists are under the map: a row picked there moves the map, so bring the map back into view
  const toMap = () => {
    if (narrow()) screen.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const openSite = (id: string) => {
    setSite(id);
    toMap();
  };
  const backToAll = () => {
    setSite(null);
    framed.current = null;
    map.current?.fitBounds(mapBounds(net), { padding: 30, duration: 600 });
  };

  const focusLane = (l: MapLane) => {
    setPick(l.key);
    toMap();
    const m = map.current;
    if (!m) return;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const [x, y] of l.path) {
      w = Math.min(w, x);
      e = Math.max(e, x);
      s = Math.min(s, y);
      n = Math.max(n, y);
    }
    m.fitBounds([[w, s], [e, n]], { padding: 60, maxZoom: 6, duration: 600 });
  };

  // --- lanes chosen in the matrix: frame them together; the opacity above steps the others back
  const chosenKey = chosen.map((l) => l.key).join(',');
  useEffect(() => {
    const m = map.current;
    if (!m || !styled || !chosen.length) return;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const l of chosen)
      for (const [x, y] of l.path) {
        w = Math.min(w, x);
        e = Math.max(e, x);
        s = Math.min(s, y);
        n = Math.max(n, y);
      }
    m.fitBounds([[w, s], [e, n]], { padding: 60, maxZoom: 6, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosenKey, styled]);

  const hl = hover?.kind === 'lane' ? net.lanes.find((l) => l.key === hover.id) : null;
  const hr = hl && hl.mode === 'road' ? routes[hl.key] : null;
  const hs = hover?.kind === 'site' ? net.sites.find((s) => s.id === hover.id) : null;
  const used = net.sites.filter((s) => s.tracked + s.wider > 0).length;

  return (
    // on a phone (#1429) the whole screen scrolls: the map first, at a height of its own, then its key, then the lists
    <div className="flex h-full flex-col max-md:overflow-y-auto" aria-label="Lanes map" ref={screen}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-3 py-2 text-[12px] max-md:order-2 max-md:shrink-0">
        <span className="flex items-center gap-1.5 text-muted">
          <i className="inline-block h-[3px] w-4 rounded" style={{ background: SERIES.ocean }} /> Ocean
        </span>
        <span className="flex items-center gap-1.5 text-muted">
          <i className="inline-block h-[3px] w-4 rounded" style={{ background: SERIES.air }} /> Air
        </span>
        <span className="flex items-center gap-1.5 text-muted">
          <i className="inline-block h-[3px] w-4 rounded" style={{ background: 'var(--muted)' }} /> Road
        </span>
        <span className="text-muted">Line width: shipments on the lane</span>
        <label className="flex items-center gap-1.5">
          Hexagons
          <select className="rounded-[3px] border border-line bg-panel px-1 py-0.5" value={hex} onChange={(e) => setHex(e.target.value as HexMeasure | 'off')} data-testid="lanemap-hex">
            <option value="off">Off</option>
            <option value="ships">{HEX_LABEL.ships.label}</option>
            <option value="exceptions">{HEX_LABEL.exceptions.label}</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5" title="Shipments as moving trails along their routes, with a time slider">
          <input type="checkbox" checked={flows} onChange={(e) => setFlows(e.target.checked)} data-testid="lanemap-flows" />
          Live flows
        </label>
        {panelShips && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={wide} onChange={(e) => setWide(e.target.checked)} />
            Include the wider network ({sources.network.label.toLowerCase()})
          </label>
        )}
        <span className="flex items-center gap-1.5 text-muted" title={ROADS_NOTE}>
          {ROAD_COLOURS.slice(0, 3).map((c) => (
            <i key={c} className="inline-block h-[3px] w-2.5 rounded" style={{ background: c }} />
          ))}
          Main roads (motorway, trunk, primary)
        </span>
        <span className="ml-auto text-muted" data-testid="lanemap-note">
          {simulated ? 'Simulated: practice shipments' + (net.widerIncluded && sources.network.simulated ? ' and a simulated network panel' : '') + '. ' : ''}
          {extras.tiles.configured
            ? extras.tiles.state === 'drawn'
              ? `Basemap: street-level OpenStreetMap tiles for ${extras.tiles.market} from the team's tile bucket, over Natural Earth 1:${extras.scale.replace('m', '')} million.`
              : extras.tiles.state === 'failed'
                ? 'Basemap: Natural Earth, drawn from files in the app; the tile bucket could not be read, so no street detail.'
                : `Basemap: Natural Earth 1:${extras.scale.replace('m', '')} million, drawn from files in the app; zoom in for street-level OpenStreetMap tiles.`
            : `Basemap: Natural Earth 1:${extras.scale.replace('m', '')} million, drawn from files in the app; no map service is contacted.`}
        </span>
        <span className="basis-full text-[11.5px] text-muted" data-testid="lanemap-roads">
          {roadsLine(extras.roads)} {extras.roads.state === 'drawn' ? ROADS_NOTE : ''}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 max-md:contents">
        <div className="relative min-w-0 flex-1 max-md:order-1 max-md:h-[320px] max-md:flex-none max-md:border-b max-md:border-line" ref={setBox}>
          {/* inline, because MapLibre's stylesheet sets .maplibregl-map to position: relative, which left the box 0 px tall (#366) */}
          <div ref={host} style={{ position: 'absolute', inset: 0 }} data-testid="lane-map" data-state={state} data-selected={selection ? chosenKey : undefined} data-zoom={extras.zoom} data-scale={extras.scale} data-roads={extras.roads.state} data-tiles={extras.tiles.state} data-labels={extras.labelCount} />
          {state === 'failed' && (
            <div className="absolute inset-0 grid place-items-center bg-panel p-8 text-center text-muted">
              This browser could not start map graphics (WebGL). The lanes and sites are listed on the right; the Map tab shows a schematic.
            </div>
          )}
          {state === 'loading' && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <Waiting className="rounded-[4px] border border-line bg-raise px-3 py-2 text-[12.5px] shadow-sm" slow="The basemap and the lanes are still arriving.">
                Drawing the map…
              </Waiting>
            </div>
          )}
          {hex !== 'off' && state !== 'failed' && !raised && <HexLegend layer={hexLayer} measure={hex} top={flows} />}
          {flows && flowData && (styled || state === 'failed') && (
            <Suspense fallback={<Waiting className="absolute bottom-3 left-3 z-20 rounded-[4px] border border-line bg-raise px-3 py-2 text-[12px]">Loading the flows…</Waiting>}>
              <FlowLayer
                map={state === 'failed' ? null : map.current}
                host={box}
                tracks={flowData.tracks}
                qualified={flowData.qualified}
                range={flowData.range}
                now={k.now}
                start={k.now - DAY}
                trailMs={18 * 36e5}
                playSeconds={45}
                simulated={simulated}
                pulses={pulses}
                hex={hex === 'off' ? null : { measure: hex, ships: tracked, exceptions: k.exceptions }}
                onOpen={(id) => ui.select(id)}
                onHovering={setOverFlow}
                onRaised={setRaised}
                tableSlot={flowSlot}
                testid="lanemap-flowlayer"
              />
            </Suspense>
          )}
          {(hl || hs) && hover && !overFlow && (
            <div className="pointer-events-none absolute z-10 rounded-[4px] border border-line bg-raise px-3 py-2 text-[12.5px] shadow-md" style={{ left: hover.x + 12, top: hover.y + 12 }} data-testid="lanemap-hover">
              {hl && (
                <>
                  <div className="font-semibold">{laneName(hl)}</div>
                  <div className="text-muted">{MODE_LABEL[hl.mode]}</div>
                  {hr && (
                    <div className="max-w-[340px]" data-testid="lanemap-hover-road">
                      {hr.routed ? `Along roads ${Math.round(hr.km).toLocaleString('en')} km: ${byClassText(hr.byClass)}` : hr.note}
                    </div>
                  )}
                  <div>
                    {plural(hl.tracked, 'tracked shipment')}, {hl.inFlight.toLocaleString('en')} not yet delivered
                  </div>
                  {net.widerIncluded && <div className="text-muted">{plural(hl.wider, 'journey')} in the wider network</div>}
                </>
              )}
              {hs && (
                <>
                  <div className="font-semibold">{hs.name}</div>
                  <div className="text-muted">
                    {KIND_LABEL[hs.kind]} · <span className="mono">{hs.code}</span> · {hs.country}
                  </div>
                  <div>
                    {plural(hs.tracked, 'tracked shipment')}, {hs.inFlight.toLocaleString('en')} not yet delivered
                  </div>
                  {net.widerIncluded && <div className="text-muted">{plural(hs.wider, 'journey')} in the wider network</div>}
                </>
              )}
            </div>
          )}
        </div>
        <aside className="scroll-y shrink-0 border-line max-md:order-3 max-md:overflow-visible md:w-[300px] md:border-l bg-panel p-3 text-[12.5px]">
          {flows && <div ref={setFlowSlot} className="mb-4 border-b border-line2 pb-3" data-testid="lanemap-flow-slot" />}
          {close ? (
            <SiteClose close={close} onBack={backToAll} onLane={focusLane} onShipment={(id) => ui.select(id)} pick={pick} />
          ) : (
          <>
          {selection && (
            <div className="mb-3 border-b border-line2 pb-3" data-testid="lanemap-selection">
              <h3 className="text-section font-semibold">{selection.label}</h3>
              <p className="text-small text-muted">{chosen.length ? `${plural(chosen.length, 'lane')} on the way, highlighted on the map.` : 'None of its lanes can be drawn.'}</p>
              {onClear && (
                <button type="button" onClick={onClear} className="mt-1 min-h-7 text-small font-medium text-ai hover:underline">
                  Show every lane
                </button>
              )}
            </div>
          )}
          <div className="mb-2 text-muted" data-testid="lanemap-summary">
            {plural(net.lanes.length, 'lane')} · {plural(used, 'site')} in use of {net.sites.length.toLocaleString('en')} in the catalogue
          </div>
          {net.lanes.length === 0 ? (
            <div className="text-muted">No shipments yet, so no lanes. Sites from Master data are shown on the map.</div>
          ) : (
            <table className="w-full" aria-label="Lanes">
              <thead>
                <tr className="text-left text-[11.5px] text-muted">
                  <th className="pb-1 font-normal">Lane</th>
                  <th className="pb-1 text-right font-normal">Tracked</th>
                  {net.widerIncluded && <th className="pb-1 text-right font-normal">Wider</th>}
                </tr>
              </thead>
              <tbody>
                {listed.map((l) => (
                  <tr key={l.key} className={cx('cursor-pointer border-t border-line2 hover:bg-hover', pick === l.key && 'bg-hover')} {...rowOpen(() => focusLane(l))}>
                    <td className="py-1 pr-2">
                      <div>{laneName(l)}</div>
                      <div className="text-[11.5px] text-muted">{MODE_LABEL[l.mode]}</div>
                    </td>
                    <td className="tnum py-1 text-right">{l.tracked.toLocaleString('en')}</td>
                    {net.widerIncluded && <td className="tnum py-1 text-right text-muted">{l.wider.toLocaleString('en')}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {used > 0 && (
            <>
              <div className="mb-1 mt-4 text-muted">Sites in use: pick one to see it close up</div>
              <table className="w-full" aria-label="Sites">
                <thead>
                  <tr className="text-left text-[11.5px] text-muted">
                    <th className="pb-1 font-normal">Site</th>
                    <th className="pb-1 text-right font-normal">Tracked</th>
                  </tr>
                </thead>
                <tbody>
                  {net.sites
                    .filter((x) => x.tracked + x.wider > 0)
                    .map((x) => (
                      <tr key={x.id} className="border-t border-line2 hover:bg-hover">
                        <td className="py-1 pr-2">
                          <button type="button" className="text-left hover:underline" onClick={() => openSite(x.id)}>
                            {x.name}
                          </button>
                          <div className="text-[11.5px] text-muted">{KIND_LABEL[x.kind]}</div>
                        </td>
                        <td className="tnum py-1 text-right">{x.tracked.toLocaleString('en')}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </>
          )}
          </>
          )}
        </aside>
      </div>
    </div>
  );
}

/** What the hexagon layer shows: its measure, the size of a hexagon and the five colour steps from fewest to most. */
function HexLegend({ layer, measure, top }: { layer: HexLayer | null; measure: HexMeasure; top?: boolean }) {
  const { label, unit } = HEX_LABEL[measure];
  const ready = layer && layer.measure === measure;
  return (
    <div className={cx('absolute left-3 z-10 max-w-[320px] rounded-[4px] border border-line bg-raise px-3 py-2 text-[12px] shadow-md', top ? 'top-3' : 'bottom-3')} data-testid="lanemap-hex-legend">
      <div className="font-semibold">{label} per hexagon</div>
      {!ready ? (
        <div className="text-muted">Counting…</div>
      ) : layer.failed ? (
        <div className="text-muted">The hexagon layer could not load. The lanes and sites are unaffected.</div>
      ) : layer.cells === 0 ? (
        <div className="text-muted">No {unit}s to place right now.</div>
      ) : (
        <>
          <div className="mt-1 flex items-center gap-1">
            <span className="tnum text-muted">{layer.lo.toLocaleString('en')}</span>
            {HEAT_RAMP.map((c) => (
              <i key={c} className="inline-block h-[10px] w-5 rounded-[2px]" style={{ background: c }} />
            ))}
            <span className="tnum text-muted">{layer.hi.toLocaleString('en')}</span>
          </div>
          <div className="mt-1 text-muted">
            {plural(layer.points, unit)} in {plural(layer.cells, 'hexagon')}, each about {layer.acrossKm.toLocaleString('en')} km across. Placed where each shipment is now; road legs are straight lines here.
          </div>
        </>
      )}
    </div>
  );
}

/** The side panel for one site close up: the shipments there now and on the way in, and its lanes in and out. */
function SiteClose({ close, onBack, onLane, onShipment, pick }: { close: NonNullable<ReturnType<typeof siteCloseUp>>; onBack: () => void; onLane: (l: MapLane) => void; onShipment: (id: string) => void; pick: string | null }) {
  const { site, arriving, leaving, here, coming } = close;
  const ids = (list: string[], label: string) => (
    <div className="mb-3" aria-label={label}>
      <div className="mb-1 font-semibold">
        {label}: {plural(list.length, 'shipment')}
      </div>
      {list.length === 0 ? (
        <div className="text-muted">None at this time.</div>
      ) : (
        <div className="flex flex-wrap gap-1">
          {list.slice(0, SHOW_IDS).map((id) => (
            <button key={id} type="button" className="mono rounded-[3px] border border-line px-1.5 py-0.5 text-[11.5px] hover:bg-hover" onClick={() => onShipment(id)}>
              {id}
            </button>
          ))}
          {list.length > SHOW_IDS && <span className="text-muted">and {(list.length - SHOW_IDS).toLocaleString('en')} more</span>}
        </div>
      )}
    </div>
  );
  const lanes = (list: MapLane[], label: string, end: (l: MapLane) => string) => (
    <div className="mb-3">
      <div className="mb-1 font-semibold">{label}</div>
      {list.length === 0 ? (
        <div className="text-muted">No tracked lane.</div>
      ) : (
        <table className="w-full" aria-label={label}>
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              <th className="pb-1 font-normal">{label === 'Arriving' ? 'From' : 'To'}</th>
              <th className="pb-1 text-right font-normal">Tracked</th>
              <th className="pb-1 text-right font-normal">Not yet delivered</th>
            </tr>
          </thead>
          <tbody>
            {list.map((l) => (
              <tr key={l.key} className={cx('cursor-pointer border-t border-line2 hover:bg-hover', pick === l.key && 'bg-hover')} {...rowOpen(() => onLane(l))}>
                <td className="py-1 pr-2">
                  <div>{LOC[end(l)]?.name ?? end(l)}</div>
                  <div className="text-[11.5px] text-muted">{MODE_LABEL[l.mode]}</div>
                </td>
                <td className="tnum py-1 text-right">{l.tracked.toLocaleString('en')}</td>
                <td className="tnum py-1 text-right">{l.inFlight.toLocaleString('en')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
  return (
    <div data-testid="site-closeup">
      <button type="button" className="mb-2 text-[12px] text-muted hover:text-ink" onClick={onBack}>
        ← Back to all lanes
      </button>
      <div className="text-[14px] font-semibold">{site.name}</div>
      <div className="mb-3 text-muted">
        {KIND_LABEL[site.kind]} · <span className="mono">{site.code}</span> · {site.country}
      </div>
      {ids(here, 'Here now')}
      {ids(coming, 'On the way in')}
      {lanes(arriving, 'Arriving', (l) => l.from)}
      {lanes(leaving, 'Leaving', (l) => l.to)}
      <p className="mt-2 text-[11.5px] text-muted">
        Where a shipment is comes from its milestone times (actual, else the carrier’s estimate, else the plan), as on the globe. Road legs in and out are the first and last mile; the frame takes them in. At this map’s scale the site is a point: berths, terminals and the yard are not drawn.
      </p>
    </div>
  );
}
