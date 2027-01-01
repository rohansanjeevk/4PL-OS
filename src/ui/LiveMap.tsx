// Network → Map (#845): the live map. Where every shipment in flight is, on the basemap the lanes map uses
// (ui/mapkit.ts, bundled files, no outside request). Moving shipments are dots, waiting ones are counted at their
// site, and the figures above add up to every open shipment. What is counted and placed is kernel/livemap.ts; this
// file only draws it. No text or icon layers: site counts are page elements, so no font file is needed. When map
// graphics cannot start, the caller's sketch is shown instead.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { runTask } from '@/kernel/workers';
import { routeLonLat, type LabelCandidate } from '@/kernel/maplabels';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import { laneKey } from '@/kernel/netmap';
import type { Mode, ShipmentState } from '@/kernel/types';
import { sources } from '@/kernel/sources';
import { weatherView } from '@/kernel/weather';
import { fromFeed } from '@/kernel/openmeteo';
import { MEASURE, buildRows } from '@/kernel/metrics';
import { HEAT_MEASURES, laneHeat } from '@/kernel/laneheat';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { alertBounds, alertsAt, alertsGeoJSON, boundsOf, byAttention, groupSites, heatLanes, journeyLines, linesGeoJSON, liveAlerts, liveCounts, liveLanes, liveShips, matches, shipsGeoJSON, siteCounts, type LiveAlert, type LiveShip, type LiveTone, type RoadPaths, type SiteGroup } from '@/kernel/livemap';
import { AlertList, AlertMark, AlertPanel } from './LiveAlerts';
import { DOT_SHAPE, triangleSdf } from './markshape';
import { AheadControl, LANE_DAYS, LANE_RAMP, LaneList, LaneScale } from './LiveLanes';
import { LiveSite } from './LiveSite';
import { Btn, cx } from './bits';
import { useUi } from './Shell';
import { abs, day, rel, signedH } from './format';
import { baseStyle, mapMaxZoom, useMapExtras, useMapTheme, type TilesStatus } from './mapkit';
import { cssColour } from './pagecolour';

const SERIES = { ocean: '#257de0', air: '#f47230' } as const;
const TONES: { id: LiveTone; label: string; dot: string; text: string }[] = [
  { id: 'exception', label: 'Open exception', dot: `h-2.5 w-2.5 bg-red ${DOT_SHAPE.triangle}`, text: 'text-red' },
  { id: 'late', label: 'Late', dot: 'h-2 w-2 bg-amber', text: 'text-amber' },
  { id: 'ok', label: 'On plan', dot: 'h-1.5 w-1.5 bg-ink', text: 'text-muted' },
];
const TONE = Object.fromEntries(TONES.map((t) => [t.id, t])) as Record<LiveTone, (typeof TONES)[number]>;
const EMPTY = { type: 'FeatureCollection' as const, features: [] };
/** Rows listed beside the map before "and n more". */
const SHOW = 60;
const stateText = (x: LiveShip) => `${x.exc && x.late ? 'Open exception, late' : TONE[x.tone].label} · ${signedH(x.driftH)}`;
const name = (id: string) => LOC[id]?.name ?? id;
const plural = (n: number, w: string) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`;

const modeColour = (road: string) => ['match', ['get', 'mode'], 'ocean', SERIES.ocean, 'air', SERIES.air, road] as never;

/** An open exception's triangle: its corners in the picture, and the size it is drawn at, larger for the shipment picked. */
const TRI = 18;
const markSize = (pick: string | null) => ['case', ['==', ['get', 'id'], pick ?? ''], (9.5 * 1.42) / TRI, (6.5 * 1.42) / TRI] as never;
/** The radar's ring is a triangle inside a weather warning's circle, so a place with both shows both. */
const RING = 24;
const CLEAR = 'rgba(0,0,0,0)';

function style(): StyleSpecification {
  const panel = cssColour('--panel', '#fbfaf6');
  const ink = cssColour('--ink', '#17191c');
  const muted = cssColour('--muted', '#60646b');
  const amber = cssColour('--amber', '#a05f00');
  const red = cssColour('--red', '#c22f1f');
  const byMode = modeColour(muted);
  const src = { type: 'geojson' as const, data: EMPTY };
  return baseStyle({
    sources: { 'live-alerts': src, 'live-lanes': src, 'live-journey': src, 'live-ships': { ...src, promoteId: 'id' } },
    layers: [
      // disruptions and weather under everything else: rings and outlines, so they never read as a shipment's dot
      { id: 'live-areas', type: 'fill', source: 'live-alerts', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': amber, 'fill-opacity': 0.12 } },
      { id: 'live-area-edges', type: 'line', source: 'live-alerts', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': amber, 'line-width': 1.5, 'line-dasharray': [3, 2] } },
      {
        id: 'live-rings',
        type: 'circle',
        source: 'live-alerts',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          // the radar's is drawn as a triangle in the next layer; this circle is what a press meets
          'circle-radius': ['match', ['get', 'kind'], 'radar', 20, 26],
          'circle-color': ['match', ['get', 'kind'], 'radar', CLEAR, amber],
          'circle-opacity': 0.12,
          'circle-stroke-color': ['match', ['get', 'kind'], 'radar', CLEAR, amber],
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'live-ring-marks',
        type: 'symbol',
        source: 'live-alerts',
        filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'kind'], 'radar']],
        layout: { 'icon-image': 'mark-ring', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
        paint: { 'icon-color': red },
      },
      { id: 'live-lanes', type: 'line', source: 'live-lanes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': byMode, 'line-width': ['interpolate', ['linear'], ['get', 'n'], 1, 1.5, 20, 5], 'line-opacity': 0.45 } },
      { id: 'live-journey', type: 'line', source: 'live-journey', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': byMode, 'line-width': 4, 'line-opacity': 0.95 } },
      {
        id: 'live-ships',
        type: 'circle',
        source: 'live-ships',
        paint: {
          'circle-radius': ['+', ['match', ['get', 'tone'], 'exception', 6.5, 'late', 5.5, 4], ['case', ['boolean', ['feature-state', 'pick'], false], 3, 0]],
          // an open exception is drawn as a triangle in the next layer; its circle is what the pointer meets
          'circle-color': ['match', ['get', 'tone'], 'exception', CLEAR, 'late', amber, ink],
          'circle-stroke-color': ['match', ['get', 'tone'], 'exception', CLEAR, panel],
          'circle-stroke-width': 1.5,
        },
      },
      {
        id: 'live-marks',
        type: 'symbol',
        source: 'live-ships',
        filter: ['==', ['get', 'tone'], 'exception'],
        layout: { 'icon-image': 'mark-triangle', 'icon-size': markSize(null), 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-z-order': 'source' },
        paint: { 'icon-color': red, 'icon-halo-color': panel, 'icon-halo-width': 1.5 },
      },
    ],
  });
}

export function LiveMap({ sketch }: { sketch: ReactNode }) {
  const k = useKernel();
  const ui = useUi();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [styled, setStyled] = useState(false);
  const [client, setClient] = useState('');
  const [mode, setMode] = useState<Mode | ''>('');
  const [tone, setTone] = useState<LiveTone | ''>('');
  const [site, setSite] = useState<string[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [lane, setLane] = useState<string | null>(null);
  const [ahead, setAhead] = useState(0);
  const [by, setBy] = useState('');
  const openAlertRef = useRef<(id: string) => void>(() => {});
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [roads, setRoads] = useState<RoadPaths>({});

  // --- where everything is: once a minute, or when a shipment or an exception changes
  // (the end of the minute, so a ping that arrived within it counts)
  const minute = Math.floor(k.now / 6e4);
  const openExc = useMemo(() => new Set(k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged').map((x) => x.shipmentId)), [k.exceptions]);
  // looking ahead moves the clock, not the facts: exceptions and delays stay as known now
  const at = minute * 6e4 + 6e4 - 1 + ahead * 864e5;
  const all = useMemo(() => liveShips(k.list, at, openExc, roads), [k.list, at, openExc, roads]);
  const clients = useMemo(() => [...new Set(all.map((x) => x.clientId))].sort((a, b) => (CLIENT[a]?.short ?? a).localeCompare(CLIENT[b]?.short ?? b)), [all]);
  const modes = useMemo(() => [...new Set(all.map((x) => x.mode))].sort(), [all]);
  // the state buttons count what the client and mode filters leave, so each says what pressing it would show
  const scoped = useMemo(() => all.filter((x) => matches(x, { clientId: client || undefined, mode: mode || undefined })), [all, client, mode]);
  const shown = useMemo(() => (tone ? scoped.filter((x) => matches(x, { tone })) : scoped), [scoped, tone]);
  const counts = useMemo(() => liveCounts(scoped), [scoped]);
  const seen = useMemo(() => liveCounts(shown), [shown]);
  const lanes = useMemo(() => liveLanes(shown, roads), [shown, roads]);
  const sites = useMemo(() => siteCounts(shown, lanes.flatMap((l) => [l.from, l.to])), [shown, lanes]);
  const waitingAt = sites.filter((s) => s.n > 0).length;
  const list = useMemo(() => shown.filter((x) => (site ? x.site && site.includes(x.site) : lane ? x.lane === lane : true)).sort(byAttention), [shown, site, lane]);
  const picked = pick ? (all.find((x) => x.id === pick) ?? null) : null;
  const filtered = !!(client || mode || tone || site || lane);

  // --- the lanes by a measure, as the globe works it out and for whoever may see it there
  const measures = HEAT_MEASURES.filter((id) => (k.role !== 'viewer' || !MEASURE[id].internal) && measureShown(k.teamKind, id));
  const measure = measures.find((id) => id === by) ?? null;
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const heat = useMemo(() => {
    if (!measure) return null;
    const to = minute * 6e4;
    return laneHeat(buildRows({ from: to - LANE_DAYS * 864e5, to, client: client || undefined }, k.shipments.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), measure);
  }, [measure, minute, client, k.shipments, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const heated = useMemo(() => (heat ? heatLanes(lanes, heat.lanes, heat.scale?.worseHigh) : null), [heat, lanes]);

  // --- what the radar measures and what the weather warnings forecast, kept apart
  const views = useMemo(() => weatherView(k.weatherWarnings, sources.lanes.all(), k.shipments.values(), minute * 6e4), [k.weatherWarnings, k.shipments, minute]);
  const { alerts, idle } = useMemo(() => liveAlerts(k.radar?.incidents ?? [], views, fromFeed), [k.radar, views]);
  // looking ahead, a warning is on the map only on the days it holds; the list keeps them all, with their dates
  const drawn = useMemo(() => (ahead ? alertsAt(alerts, at) : alerts), [alerts, ahead, at]);
  const byId = useMemo(() => new Map(shown.map((x) => [x.id, x])), [shown]);
  const heading = (a: LiveAlert) => a.due.flatMap((d) => (byId.has(d.sid) ? [{ x: byId.get(d.sid)!, at: d.at }] : []));
  const alerted = alert ? (alerts.find((a) => a.id === alert) ?? null) : null;

  // --- road legs along the roads: routed in a background worker, as the lanes map does
  const roadKeys = useMemo(() => {
    const m = new Map<string, [string, string]>();
    const add = (from: string, to: string) => LOC[from] && LOC[to] && from !== to && m.set(laneKey(from, to, 'road'), [from, to]);
    for (const x of all) if (x.lane && x.mode === 'road') add(x.from, x.to);
    for (const l of (pick && k.shipments.get(pick)?.legs) || []) if (l.mode === 'road') add(l.from, l.to);
    return [...m].slice(0, 300);
  }, [all, pick, k.shipments]);
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const want = roadKeys.filter(([key]) => !asked.current.has(key));
    if (!want.length) return;
    for (const [key] of want) asked.current.add(key);
    const at = (id: string) => ({ lat: LOC[id].lat, lon: LOC[id].lon, country: LOC[id].country });
    runTask('roadPaths', want.map(([, [a, b]]) => ({ a: at(a), b: at(b) })))
      .then((rs) => setRoads((old) => ({ ...old, ...Object.fromEntries(want.flatMap(([key], i) => (rs[i].routed ? [[key, routeLonLat(rs[i])]] : []))) })))
      .catch(() => {
        /* straight lines stay */
      });
  }, [roadKeys]);

  // --- map lifecycle
  useEffect(() => {
    if (!host.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({ container: host.current, style: style(), bounds: [[-30, -10], [140, 60]], attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxZoom: mapMaxZoom() });
    } catch {
      setState('failed');
      return;
    }
    map.current = m;
    m.touchZoomRotate.disableRotation();
    m.getCanvas().setAttribute('aria-label', 'Map of active shipments on their current legs');
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    m.on('load', () => {
      m.addImage('mark-triangle', triangleSdf(TRI), { sdf: true });
      m.addImage('mark-ring', triangleSdf(RING, 2), { sdf: true });
      setStyled(true);
      // on a phone the credits start folded behind their button, or they cover the map
      if (m.getContainer().clientWidth < 500) m.getContainer().querySelector('.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
    });
    m.on('idle', () => setState((s) => (s === 'failed' ? s : 'ready')));
    m.on('error', (e) => {
      if (/webgl/i.test(String(e.error?.message ?? ''))) setState('failed');
    });
    m.on('mousemove', 'live-ships', (e) => {
      const f = e.features?.at(-1);
      if (!f) return;
      m.getCanvas().style.cursor = 'pointer';
      setHover({ id: String(f.properties?.id), x: e.point.x, y: e.point.y });
    });
    m.on('mouseleave', 'live-ships', () => {
      m.getCanvas().style.cursor = '';
      setHover(null);
    });
    m.on('click', 'live-ships', (e) => {
      const id = e.features?.at(-1)?.properties?.id;
      if (id) setPick(String(id));
    });
    m.on('click', (e) => {
      if (m.queryRenderedFeatures(e.point, { layers: ['live-ships'] }).length) return;
      const id = m.queryRenderedFeatures(e.point, { layers: ['live-rings', 'live-areas'] })[0]?.properties?.id;
      if (id) openAlertRef.current(String(id));
    });
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // site names: the marker sits on the point, so the name starts clear of it
  const labels = useMemo<LabelCandidate[]>(() => {
    const used = new Set([...sites.map((s) => s.id)]);
    return [...used].flatMap((id, i) => (LOC[id] ? [{ id: `site:${id}`, text: `\u00a0\u00a0\u00a0${LOC[id].name}`, lon: LOC[id].lon, lat: LOC[id].lat, kind: 'site' as const, priority: i, minZoom: 0 }] : []));
  }, [sites, lanes]);
  const page = useMapTheme(map.current, styled, style);
  const extras = useMapExtras(styled ? map.current : null, styled, labels);

  // --- data
  const set = (id: string, data: unknown) => (map.current?.getSource(id) as GeoJSONSource | undefined)?.setData(data as never);
  const fitAll = (duration = 500) => {
    const b = boundsOf([...lanes.flatMap((l) => l.path), ...sites.map((s) => [s.lon, s.lat] as [number, number])]);
    if (b) map.current?.fitBounds(b, { padding: 36, maxZoom: 7, duration });
  };
  const fitted = useRef(false);
  // a window that changes size keeps everything in view, until someone moves the map themselves
  const fitNow = useRef(fitAll);
  fitNow.current = fitAll;
  const own = useRef(true);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    const moved = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) own.current = false;
    };
    const sized = () => own.current && fitted.current && fitNow.current(0);
    m.on('movestart', moved);
    m.on('resize', sized);
    return () => {
      m.off('movestart', moved);
      m.off('resize', sized);
    };
  }, [styled]);
  useEffect(() => {
    if (!styled) return;
    // the worst drawn last, so it is on top
    set('live-lanes', linesGeoJSON(heated ? [...heated].reverse() : lanes));
    set('live-ships', shipsGeoJSON(shown));
    if (!fitted.current && shown.length) {
      fitted.current = true;
      fitAll(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lanes, heated, shown, styled]);

  useEffect(() => {
    if (styled) set('live-alerts', alertsGeoJSON(drawn));
  }, [drawn, styled]);

  // --- waiting shipments: one button per site, joined where they would overlap
  const [groups, setGroups] = useState<(SiteGroup & { x: number; y: number })[]>([]);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    // only the markers in view: a button outside it could still be reached by keyboard, with nothing to see
    const place = () => {
      const { clientWidth: w, clientHeight: h } = m.getContainer();
      const at = groupSites(sites, (lon, lat) => m.project([lon, lat])).map((g) => ({ ...g, ...m.project([g.lon, g.lat]) }));
      setGroups(at.filter((g) => g.x >= 0 && g.x <= w && g.y >= 0 && g.y <= h));
    };
    place();
    m.on('move', place);
    m.on('resize', place);
    return () => {
      m.off('move', place);
      m.off('resize', place);
    };
  }, [sites, styled]);

  // --- the shipment picked: its whole journey, the lanes behind it dimmed
  const marked = useRef<string | null>(null);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    if (marked.current) m.setFeatureState({ source: 'live-ships', id: marked.current }, { pick: false });
    marked.current = pick;
    if (pick) m.setFeatureState({ source: 'live-ships', id: pick }, { pick: true });
    m.setLayoutProperty('live-marks', 'icon-size', markSize(pick));
    const s = pick ? k.shipments.get(pick) : null;
    set('live-journey', s ? linesGeoJSON(journeyLines(s, roads)) : EMPTY);
  }, [pick, styled, roads, k.shipments]);
  useEffect(() => {
    const m = map.current;
    if (!m || !styled) return;
    const muted = cssColour('--muted', '#60646b');
    m.setPaintProperty('live-lanes', 'line-color', measure ? (['match', ['get', 'step'], ...LANE_RAMP.flatMap((c, i) => [i, cssColour(c, '#257de0')]), muted] as never) : modeColour(muted));
    const full = pick ? 0.15 : measure ? 0.9 : 0.45;
    m.setPaintProperty('live-lanes', 'line-opacity', lane && !pick ? (['case', ['==', ['get', 'key'], lane], 1, 0.15] as never) : full);
  }, [measure, lane, pick, styled, page]);
  const open = (x: LiveShip) => {
    own.current = false;
    setPick(x.id);
    const l = x.site ? LOC[x.site] : null;
    const at = x.at ?? (l ? ([l.lon, l.lat] as [number, number]) : null);
    if (at) map.current?.easeTo({ center: at, zoom: Math.max(map.current.getZoom(), 4), duration: 500 });
  };
  const openSite = (ids: string[]) => {
    own.current = false;
    setPick(null);
    setAlert(null);
    setLane(null);
    setSite(ids);
    // with street tiles (#706) one site opens at its streets; without them there is nothing to see closer in
    const streets = extras.tiles.configured && ids.length === 1;
    fitTo(boundsOf(ids.map((id) => [LOC[id].lon, LOC[id].lat]), streets ? 0.02 : 0.3), streets ? 13 : 6);
  };
  const openLane = (key: string) => {
    own.current = false;
    setPick(null);
    setSite(null);
    setAlert(null);
    setLane(key);
    fitTo(boundsOf(lanes.find((l) => l.key === key)?.path ?? [], 1));
  };
  const openAlert = (id: string) => {
    const a = alerts.find((x) => x.id === id);
    if (!a) return;
    own.current = false;
    setPick(null);
    setSite(null);
    setLane(null);
    setAlert(id);
    fitTo(alertBounds(a));
  };
  openAlertRef.current = openAlert;
  const fitTo = (b: ReturnType<typeof boundsOf>, closest = 6) => {
    const m = map.current;
    if (!b || !m) return;
    // a phone's map is shorter than two wide margins, and MapLibre ignores a fit that leaves no room
    const { clientWidth: w, clientHeight: h } = m.getContainer();
    m.fitBounds(b, { padding: Math.min(80, Math.min(w, h) / 5), maxZoom: Math.max(closest, m.getZoom()), duration: 500 });
  };
  const clear = () => {
    setClient('');
    setMode('');
    setTone('');
    setLane(null);
    setSite(null);
  };

  if (state === 'failed')
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-line bg-panel px-3 py-1.5 text-small text-muted">This browser could not start map graphics (WebGL), so this is a sketch without a basemap.</div>
        <div className="min-h-0 flex-1">{sketch}</div>
      </div>
    );

  const hs = hover ? shown.find((x) => x.id === hover.id) : null;
  const rest = [
    seen.place.notStarted && `${seen.place.notStarted} not started${ahead ? ' by then' : ''}`,
    seen.place.unconfirmed && `${seen.place.unconfirmed} ${ahead ? 'due for delivery by then' : 'due, delivery not reported'}`,
    seen.place.unplaced && `${seen.place.unplaced} at a place not in the catalogue`,
  ].filter(Boolean);
  const row = (x: LiveShip, right?: string) => (
    <li key={x.id} className="border-b border-line2">
      <button className="flex w-full items-start gap-2 px-4 py-2 text-left hover:bg-hover" onClick={() => open(x)}>
        <span className="mt-[5px] grid w-2.5 shrink-0 place-items-center">
          <i className={cx('inline-block rounded-full', TONE[x.tone].dot)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2 text-body">
            <span className="mono font-medium">{x.ref}</span>
            <span className="min-w-0 truncate text-muted">{CLIENT[x.clientId]?.short}</span>
            <span className={cx('tnum ml-auto shrink-0', right ? 'text-ink' : TONE[x.tone].text)}>{right ?? signedH(x.driftH)}</span>
          </span>
          <span className="block text-small text-muted">{whereText(x, ahead)}</span>
        </span>
      </button>
    </li>
  );
  const select = 'h-7 max-w-full rounded-control border border-line bg-raise px-1.5 text-[16px] sm:text-body';

  return (
    // on a phone the whole screen scrolls and the map keeps a useful height; otherwise only the list scrolls
    <div className="flex h-full flex-col max-md:block max-md:overflow-y-auto" aria-label="Live map">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-panel px-5 py-2.5">
        <div className="min-w-0" data-testid="livemap-summary">
          <h1 className="text-page font-semibold leading-tight">
            {seen.total ? `${ahead ? `${day(at)}: ` : ''}${plural(seen.place.moving, 'shipment')} ${ahead ? 'expected to be ' : ''}moving, ${seen.place.waiting.toLocaleString('en')} waiting at ${plural(waitingAt, 'site')}` : 'No shipments to show'}
          </h1>
          <div className="mt-0.5 text-small text-muted">
            {seen.total.toLocaleString('en')} open{ahead ? ' now' : ''}{filtered && !site && !lane ? ' in this filter' : ''}
            {rest.length ? `, of which ${rest.join(', ')}` : ''}
            {ahead ? ' · delays, exceptions and disruptions as known now' : ''}
            {k.canSimulate ? ' · simulated practice shipments' : ''}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <div className="flex max-w-full flex-wrap overflow-hidden rounded-control border border-line" role="group" aria-label="State">
            <button aria-pressed={!tone} onClick={() => setTone('')} className={cx('h-7 px-2.5 text-body', !tone ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              All <span className="tnum">{counts.total.toLocaleString('en')}</span>
            </button>
            {TONES.map((t) => (
              <button key={t.id} aria-pressed={tone === t.id} onClick={() => setTone(tone === t.id ? '' : t.id)} className={cx('flex h-7 items-center gap-1.5 border-l border-line px-2.5 text-body', tone === t.id ? 'bg-sel font-medium' : 'bg-raise hover:bg-hover')}>
                <i className={cx('inline-block shrink-0 rounded-full', t.dot)} />
                {t.label} <span className="tnum text-muted">{counts.state[t.id].toLocaleString('en')}</span>
              </button>
            ))}
          </div>
          <select className={select} value={client} onChange={(e) => (setClient(e.target.value), setSite(null), setLane(null))} aria-label="Client">
            <option value="">All clients</option>
            {clients.map((c) => (
              <option key={c} value={c}>
                {CLIENT[c]?.short ?? c}
              </option>
            ))}
          </select>
          <select className={select} value={mode} onChange={(e) => (setMode(e.target.value as Mode | ''), setSite(null), setLane(null))} aria-label="Mode">
            <option value="">All modes</option>
            {modes.map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
          <select className={cx(select, 'sm:max-w-[190px]')} value={measure ?? ''} onChange={(e) => setBy(e.target.value)} aria-label="Lane colours">
            <option value="">Lanes by mode</option>
            {measures.map((id) => (
              <option key={id} value={id}>
                Lanes by {MEASURE[id].name.toLowerCase()}
                {MEASURE[id].estimate ? ' (an estimate)' : ''}
              </option>
            ))}
          </select>
          {filtered && <Btn onClick={clear}>Clear filters</Btn>}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 max-md:block">
        <div className="flex min-w-0 flex-1 flex-col">
        <div className="relative min-h-0 flex-1 overflow-hidden max-md:h-[340px] max-md:flex-none">
          {/* inline, because MapLibre's stylesheet sets .maplibregl-map to position: relative (#366) */}
          <div ref={host} style={{ position: 'absolute', inset: 0 }} data-testid="live-map" data-state={state} data-zoom={extras.zoom} data-tiles={extras.tiles.state} data-ships={seen.place.moving} />
          {/* clip, not hidden: focusing a marker at the edge must not scroll the markers off their sites */}
          <div className="pointer-events-none absolute inset-0 overflow-clip" role="group" aria-label="Shipments waiting at sites">
            {groups.map((g) => (
              <button
                key={g.sites[0]}
                onClick={() => openSite(g.sites)}
                data-testid="livemap-site"
                aria-label={`${g.sites.map(name).join(', ')}: ${plural(g.n, 'shipment')} waiting${g.tone === 'ok' ? '' : g.tone === 'late' ? ', some late' : ', some with an open exception'}`}
                title={`${g.sites.map(name).join(', ')}: ${g.n || 'none'} waiting`}
                className={cx(
                  'tnum pointer-events-auto absolute left-0 top-0 grid place-items-center border bg-raise text-label font-semibold leading-none hover:bg-hover',
                  // a site with nothing waiting is a small square, still big enough to press
                  g.n ? 'z-[2] h-[22px] min-w-[22px] rounded-label px-1 shadow-rest' : 'z-[1] h-2.5 w-2.5 rounded-[2px] before:absolute before:-inset-2 before:content-[""]',
                  g.tone === 'exception' ? 'border-red text-red' : g.tone === 'late' ? 'border-amber text-amber' : 'border-muted text-ink',
                  site && g.sites.some((x) => site.includes(x)) && 'ring-2 ring-ai',
                )}
                style={{ transform: `translate(${Math.round(g.x)}px, ${Math.round(g.y)}px) translate(-50%, -50%)` }}
              >
                {g.n || ''}
                {/* the colour of the border, as a shape too; on the left, clear of the site's name */}
                {g.tone === 'exception' && <i aria-hidden className={cx('pointer-events-none absolute -left-1 -top-1 h-2 w-2 bg-red', DOT_SHAPE.triangle)} />}
              </button>
            ))}
          </div>
          {state === 'loading' && <div className="pointer-events-none absolute left-3 top-3 text-small text-muted">Drawing the map…</div>}
          <div className="absolute left-3 top-3 z-[3]">
            {state === 'ready' && seen.total > 0 && (
              <Btn kind="line" onClick={() => ((own.current = true), fitAll())}>
                Fit all
              </Btn>
            )}
          </div>
          {hs && hover && (
            <div className="pointer-events-none absolute z-10 w-[230px] rounded-card border border-line bg-raise px-3 py-2 text-body shadow-float" style={{ left: Math.min(hover.x + 12, (host.current?.clientWidth ?? 800) - 240), top: Math.min(hover.y + 12, (host.current?.clientHeight ?? 500) - 90) }}>
              <div className="flex items-baseline gap-2">
                <span className="mono font-semibold">{hs.ref}</span>
                <span className="text-muted">{CLIENT[hs.clientId]?.short}</span>
              </div>
              <div className="text-muted">
                {name(hs.from)} → {name(hs.to)}
              </div>
              <div className={TONE[hs.tone].text}>{stateText(hs)}</div>
            </div>
          )}
        </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line bg-panel px-3 py-1 text-small text-muted" data-testid="livemap-legend">
            {measure && <LaneScale measure={measure} scale={heat?.scale ?? null} />}
            {!measure && (['ocean', 'air', 'road'] as const).map((m) => (
              <span key={m} className="flex items-center gap-1">
                <i className="inline-block h-[3px] w-3.5 rounded" style={{ background: m === 'road' ? 'var(--muted)' : SERIES[m] }} />
                {MODE_LABEL[m]}
              </span>
            ))}
            <span className="flex items-center gap-1">
              <i className="grid h-3.5 min-w-3.5 place-items-center rounded-[3px] border border-muted bg-raise px-0.5 text-[9px] not-italic leading-none text-ink">4</i>
              {ahead ? 'expected to wait at a site' : 'waiting at a site'}
            </span>
            {(['radar', 'weather'] as const).map(
              (x) =>
                drawn.some((a) => a.kind === x && (a.area || a.sites.length > 0)) && (
                  <span key={x} className="flex items-center gap-1">
                    <AlertMark kind={x} />
                    {x === 'radar' ? 'delay flagged by the radar' : 'weather warning'}
                  </span>
                ),
            )}
            <span>{ahead ? 'Marks: where milestones and today’s delay expect each shipment' : 'Marks: estimated from milestones, or a GPS ping on road legs'}</span>
            {extras.tiles.configured && <span data-testid="livemap-tiles">{tilesText(extras.tiles)}</span>}
          </div>
          <AheadControl days={ahead} label={ahead ? `${day(at)}, in ${ahead} day${ahead === 1 ? '' : 's'}: expected, not actual` : 'Now'} onChange={setAhead} />
        </div>

        <aside className="scroll-y w-[340px] shrink-0 border-l border-line bg-raise max-lg:w-[280px] max-md:w-full max-md:overflow-visible max-md:border-l-0 max-md:border-t" aria-label="Shipments on the map">
          {picked ? (
            <Card x={picked} ahead={ahead} onBack={() => setPick(null)} />
          ) : site?.length === 1 ? (
            <LiveSite id={site[0]} ships={shown} at={ahead ? at : null} onBack={() => setSite(null)} row={row} />
          ) : alerted ? (
            <AlertPanel a={alerted} due={heading(alerted)} onBack={() => setAlert(null)} row={row} />
          ) : (
            <>
              {!site && !lane && heated && measure && <LaneList measure={measure} lanes={heated} simulated={k.canSimulate} onPick={openLane} />}
              {!site && !lane && <AlertList alerts={alerts} idle={idle} ready={!!k.radar} countOf={(a) => heading(a).length} onPick={openAlert} />}
              <div className="flex items-start gap-2 border-b border-line px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <h2 className="text-section font-semibold leading-snug">{site ? `Waiting at ${site.length} sites close together` : lane ? laneName(lane) : 'What needs attention first'}</h2>
                  <div className="text-small text-muted">{plural(list.length, 'shipment')}, exceptions then the longest delays</div>
                </div>
                {(site || lane) && <Btn onClick={() => (setSite(null), setLane(null))}>Show all</Btn>}
              </div>
              {site && (
                <div className="flex flex-wrap gap-1.5 border-b border-line px-4 py-2" role="group" aria-label="Sites">
                  {site.map((id) => (
                    <Btn key={id} kind="line" onClick={() => openSite([id])}>
                      {name(id)}
                    </Btn>
                  ))}
                </div>
              )}
              {!list.length && (
                <div className="px-4 py-4 text-body text-muted">
                  {all.length ? 'No shipment matches these filters.' : 'Shipments in flight appear here and on the map.'}
                  <div className="mt-2">
                    {all.length ? (
                      <Btn kind="line" onClick={clear}>
                        Clear filters
                      </Btn>
                    ) : (
                      <Btn kind="line" onClick={() => (k.canSimulate ? ui.go('data') : ui.newShipment())}>
                        {k.canSimulate ? 'Generate practice shipments' : 'Add a shipment'}
                      </Btn>
                    )}
                  </div>
                </div>
              )}
              <ul aria-label="Shipments">
                {list.slice(0, SHOW).map((x) => row(x))}
              </ul>
              {list.length > SHOW && <div className="px-4 py-2 text-small text-muted">and {(list.length - SHOW).toLocaleString('en')} more; narrow the filters to see them</div>}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Said only where a tile address is set (#706); otherwise the map is drawn from the app's own files, as before. */
function tilesText(t: TilesStatus): string {
  if (t.state === 'drawn') return `Streets: OpenStreetMap, ${t.market}`;
  if (t.state === 'loading') return 'Loading streets…';
  if (t.state === 'failed') return 'Streets could not be loaded; the built-in map is shown';
  return 'Zoom in on a market for its streets';
}
function laneName(key: string): string {
  const [ends, mode] = key.split('|');
  const [from, to] = ends.split('>');
  return `${MODE_LABEL[mode as Mode]}, ${name(from)} → ${name(to)}`;
}
/** Where it is, or with `ahead` days on the clock, where it is expected to be. */
function whereText(x: LiveShip, ahead: number): string {
  const e = ahead ? 'Expected: ' : '';
  if (x.place === 'moving') return `${e}${MODE_LABEL[x.mode]}, ${name(x.from)} → ${name(x.to)}`;
  if (x.place === 'waiting') return `${e}${ahead ? 'waiting' : 'Waiting'} at ${name(x.site!)}`;
  if (x.place === 'notStarted') return `${e}${ahead ? 'not' : 'Not'} started, from ${name(x.from)}`;
  if (x.place === 'unconfirmed') return ahead ? `Due at ${name(x.to)} by then` : `Due at ${name(x.to)}, delivery not reported`;
  return 'At a place not in the catalogue';
}

/** One shipment: where it is and how that is known, its legs, and the way into its record. */
function Card({ x, ahead, onBack }: { x: LiveShip; ahead: number; onBack: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const s = k.shipments.get(x.id);
  const exc = k.exceptions.filter((e) => e.shipmentId === x.id && (e.state === 'open' || e.state === 'acknowledged'));
  return (
    <div className="space-y-3 px-4 py-3 text-body" data-testid="livemap-card">
      <button className="text-body text-ai underline" onClick={onBack}>
        ← Back to the list
      </button>
      <div>
        <h2 className="flex flex-wrap items-baseline gap-x-2 text-section font-semibold">
          <span className="mono">{x.ref}</span>
          <span className="font-normal text-muted">{CLIENT[x.clientId]?.name ?? x.clientId}</span>
        </h2>
        <div className={cx('mt-0.5 flex items-center gap-1.5', TONE[x.tone].text)}>
          <i className={cx('inline-block shrink-0 rounded-full', TONE[x.tone].dot)} />
          {stateText(x)}
        </div>
      </div>
      <div>
        <div>{whereText(x, ahead)}</div>
        {x.place === 'moving' && <div className="text-small text-muted">{x.basis === 'gps' ? `GPS ping ${rel(x.pingAt!, k.now)}` : 'Position estimated from milestones'}</div>}
        {s && <div className="text-small text-muted">Expected to be delivered {abs(s.predictedEta)}</div>}
      </div>
      {exc.length > 0 && (
        <ul className="space-y-1" aria-label="Open exceptions">
          {exc.map((e) => (
            <li key={e.id} className="rounded-label border border-line bg-redbg px-2 py-1 text-body">
              {e.title}
            </li>
          ))}
        </ul>
      )}
      {s && (
        <ol className="border-t border-line2" aria-label="Legs">
          {s.legs.map((l) => (
            <li key={l.seq} className={cx('flex items-baseline gap-2 border-b border-line2 py-1.5 text-body', l.seq === s.currentLeg ? 'font-medium' : 'text-muted')}>
              <span className="w-[74px] shrink-0">{MODE_LABEL[l.mode]}</span>
              <span className="min-w-0 flex-1">{l.from === l.to ? name(l.from) : `${name(l.from)} → ${name(l.to)}`}</span>
              {l.seq === s.currentLeg && <span className="shrink-0 text-label text-muted">now</span>}
            </li>
          ))}
        </ol>
      )}
      <Btn kind="solid" onClick={() => ui.select(x.id)}>
        Open the shipment
      </Btn>
    </div>
  );
}
