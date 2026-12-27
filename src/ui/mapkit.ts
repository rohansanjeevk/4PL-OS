// What every flat map shares (#705): the basemap at three scales (Natural Earth 1:110m bundled, 1:50m and 1:10m
// fetched from the app's folder as the view needs them), the main roads of the markets in view from the bundled
// road networks, and place labels as page elements that never overlap. With no tile address configured the style
// has no glyphs, no sprite and no text layers, and nothing is fetched from outside the app's folder. When the
// standalone build carries MAP_TILES_URL (#706, kernel/maptiles.ts), street-level OpenStreetMap tiles for the
// market in view draw over the bundled basemap from the owner's Cloudflare R2 bucket, with label fonts and icons
// from the same bucket; the pmtiles and basemaps code is fetched only then. Used by the lanes map, the place
// finder's map and the trip map; imported only by those lazily loaded screens.
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import { BASEMAP } from '@/assets/basemap';
import { FETCH_10M_AT, loadBasemap, loadNePlaces, scaleAt, scaleRanges, type BasemapScale } from '@/kernel/basemapdata';
import { AIRPORT_MIN_ZOOM, PORT_MIN_ZOOM, ROAD_CLASS_MIN_ZOOM, ROAD_COLOURS, cityCandidates, layoutLabels, pinBox, regionsInView, roadLinesGeoJSON, type LabelCandidate } from '@/kernel/maplabels';
import { loadRoads } from '@/kernel/roads';
import { loadGazetteer } from '@/kernel/places';
import './mapkit.css';
import { TILES_ATTRIBUTION, TILES_MIN_ZOOM, lookFor, marketAt, tilesBaseUrl, tilesGlyphsUrl, tilesSourceUrl, tilesSpriteUrl, type TileMarket } from '@/kernel/maptiles';

// MapLibre would look for its worker beside its own file, which bundling moves; point it at the copy the build
// emits into the folder (both Parcel and Vite turn this into a relative file of their own).
maplibregl.setWorkerUrl(new URL('../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).href);

/** A theme colour from the page's CSS variables, resolved to rgb() for the map. */
export function cssColour(name: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c || fallback;
}

/**
 * The page background as the browser resolves it now, kept current while the screen is open (#1161): the app's own
 * light, dark and look switches and the device's are followed. The map cannot read CSS variables, so whatever takes its colours
 * from cssColour() works them out again when this changes.
 */
export function usePageColour(): string {
  const [bg, setBg] = useState(() => cssColour('--bg', '#f2f1ec'));
  useEffect(() => {
    const read = () => setBg(cssColour('--bg', '#f2f1ec'));
    read();
    const seen = new MutationObserver(read);
    seen.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'class', 'style'] });
    const device = matchMedia('(prefers-color-scheme: dark)');
    device.addEventListener('change', read);
    return () => {
      seen.disconnect();
      device.removeEventListener('change', read);
    };
  }, []);
  return bg;
}

/**
 * Repaints an open map when the theme changes (#1161). `build` is the function that made the map's style: only its
 * colours are applied again, so the view, the data and what is picked stay as they are. Returns the page background;
 * an effect that sets a colour of its own lists it as a dependency, and comes after this hook.
 */
export function useMapTheme(map: maplibregl.Map | null, styled: boolean, build: () => StyleSpecification): string {
  const bg = usePageColour();
  const make = useRef(build);
  make.current = build;
  useEffect(() => {
    if (!map || !styled) return;
    const next = make.current();
    for (const layer of next.layers) {
      if (!map.getLayer(layer.id)) continue;
      for (const [prop, value] of Object.entries(layer.paint ?? {})) if (prop.endsWith('-color')) map.setPaintProperty(layer.id, prop as never, value as never);
    }
    if (typeof next.sprite === 'string' && map.getSprite()[0]?.url !== next.sprite) map.setSprite(next.sprite);
  }, [map, styled, bg]);
  return bg;
}

/** Who made what is drawn. MapLibre shows a source's credit only while one of its layers is drawn at that zoom, so each scale
 *  of the basemap and each source of roads carries its own (#1439). The roads' licence asks for theirs wherever they show,
 *  with a link to it (osmfoundation.org/wiki/Attribution, read 27 December 2026). */
const LAND_CREDIT = 'Natural Earth (public domain)';
const ROADS_CREDIT = 'Roads © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL)';
const EMPTY = { type: 'FeatureCollection' as const, features: [] };
/** The pmtiles protocol is registered once per page, the first time a configured map needs it (#706). */
let protocolOn = false;
const SCALES: BasemapScale[] = ['110m', '50m', '10m'];
/** The maximum zoom of every map on the bundled basemap: the 1:10m coastline and the road links hold up to about here. */
export const MAP_MAX_ZOOM = 10;
/** With street tiles configured (#706) a map may zoom to street level; detail is capped at the zoom its file was cut to. */
export function mapMaxZoom(): number {
  return tilesBaseUrl() ? 15 : MAP_MAX_ZOOM;
}

/** The basemap and road layers, then the map's own sources and layers on top. */
export function baseStyle(own: { sources?: Record<string, SourceSpecification>; layers?: LayerSpecification[]; under?: LayerSpecification[] } = {}): StyleSpecification {
  const line = cssColour('--line', '#dedbd3');
  const land = cssColour('--line2', '#ebe8e1');
  const muted = cssColour('--muted', '#60646b');
  const sources: Record<string, SourceSpecification> = {
    'land-110m': { type: 'geojson', data: BASEMAP.land as never, attribution: LAND_CREDIT },
    'borders-110m': { type: 'geojson', data: BASEMAP.borders as never },
    'land-50m': { type: 'geojson', data: EMPTY, attribution: LAND_CREDIT },
    'borders-50m': { type: 'geojson', data: EMPTY },
    'land-10m': { type: 'geojson', data: EMPTY, tolerance: 0.25, attribution: LAND_CREDIT },
    'borders-10m': { type: 'geojson', data: EMPTY },
    'states-10m': { type: 'geojson', data: EMPTY },
    roads: { type: 'geojson', data: EMPTY, tolerance: 0.3, attribution: ROADS_CREDIT },
    // routes and road lanes follow the same roads at every zoom, so this credit is always there
    route: { type: 'geojson', data: EMPTY, attribution: ROADS_CREDIT },
    ...own.sources,
  };
  const ranges = scaleRanges({ m50: false, m10: false });
  const layers: LayerSpecification[] = [{ id: 'sea', type: 'background', paint: { 'background-color': cssColour('--bg', '#f2f1ec') } }];
  for (const s of SCALES) {
    const [minzoom, maxzoom] = ranges[s];
    layers.push(
      { id: `land-${s}`, type: 'fill', source: `land-${s}`, minzoom, maxzoom, paint: { 'fill-color': land } },
      { id: `coast-${s}`, type: 'line', source: `land-${s}`, minzoom, maxzoom, paint: { 'line-color': line, 'line-width': s === '10m' ? 1 : 0.8 } },
      { id: `borders-${s}`, type: 'line', source: `borders-${s}`, minzoom, maxzoom, paint: { 'line-color': muted, 'line-opacity': 0.35, 'line-width': 0.7, 'line-dasharray': [3, 2] } },
    );
  }
  layers.push({ id: 'states-10m', type: 'line', source: 'states-10m', minzoom: 24, maxzoom: 24, paint: { 'line-color': muted, 'line-opacity': 0.25, 'line-width': 0.6, 'line-dasharray': [1, 2] } });
  layers.push(...(own.under ?? []));
  // secondary first, so the bigger roads draw over the smaller
  for (let c = ROAD_COLOURS.length - 1; c >= 0; c--)
    layers.push({
      id: `roads-${c}`,
      type: 'line',
      source: 'roads',
      minzoom: ROAD_CLASS_MIN_ZOOM[c],
      filter: ['==', ['get', 'cls'], c],
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ROAD_COLOURS[c], 'line-width': ['interpolate', ['linear'], ['zoom'], 5, [1.4, 1.1, 0.7, 0.5][c], 10, [3, 2.4, 1.6, 1.1][c]], 'line-opacity': 0.85 },
    });
  // a route along the roads, solid; a leg that could not be routed, dashed (it is an estimate)
  layers.push(
    { id: 'route-est', type: 'line', source: 'route', filter: ['!=', ['get', 'routed'], 1], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#257de0', 'line-width': 2.5, 'line-opacity': 0.6, 'line-dasharray': [2, 1.5] } },
    { id: 'route', type: 'line', source: 'route', filter: ['==', ['get', 'routed'], 1], layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#257de0', 'line-width': 3.5, 'line-opacity': 0.95 } },
  );
  layers.push(...(own.layers ?? []));
  const tiles = tilesBaseUrl();
  // label fonts and icons come from the tile bucket itself (#706); without tiles the style names neither
  return tiles ? { version: 8, glyphs: tilesGlyphsUrl(tiles), sprite: tilesSpriteUrl(tiles, lookFor(cssColour('--bg', '#f2f1ec'))), sources, layers } : { version: 8, sources, layers };
}

export interface TilesStatus {
  /** a tile address is configured in this build (#706); false in the artifact and in an unconfigured standalone */
  configured: boolean;
  /** off: not configured, zoomed out, or no market under the centre of the view */
  state: 'off' | 'loading' | 'drawn' | 'failed';
  /** the market whose tile file is open, when one is */
  market?: string;
}

export interface RoadsStatus {
  /** below the roads zoom, or no region in view */
  state: 'off' | 'loading' | 'drawn' | 'none';
  /** regions in view whose network is drawn */
  drawn: string[];
  /** regions in view with no network built yet */
  missing: string[];
}

/**
 * The shared map behaviour for a MapLibre map made with baseStyle(): detailed basemaps by zoom, roads for the
 * regions in view, and labels for the given sites plus Natural Earth cities (and close up, seaports and airports from
 * the place list). Returns what is drawn, for the screen's notes and the tests.
 */
export function useMapExtras(map: maplibregl.Map | null, styled: boolean, sites: LabelCandidate[], opts: { roads?: boolean; places?: boolean; /** a pin the screen draws itself, with its name: labels stay clear of it */ pin?: { lon: number; lat: number; text: string } | null } = {}) {
  const [scale, setScale] = useState<BasemapScale>('110m');
  const [tiles, setTiles] = useState<TilesStatus>({ configured: !!tilesBaseUrl(), state: 'off' });
  const [roads, setRoads] = useState<RoadsStatus>({ state: 'off', drawn: [], missing: [] });
  const [labelCount, setLabelCount] = useState(0);
  const [zoom, setZoom] = useState(0);
  const sitesRef = useRef(sites);
  sitesRef.current = sites;
  const pinRef = useRef(opts.pin);
  pinRef.current = opts.pin;
  const redraw = useRef<() => void>(() => {});
  const page = usePageColour();
  const retile = useRef<() => void>(() => {});

  useEffect(() => {
    if (!map || !styled) return;
    let live = true;
    const have = { m50: false, m10: false };
    const applyRanges = () => {
      const r = scaleRanges(have);
      for (const s of SCALES) for (const id of [`land-${s}`, `coast-${s}`, `borders-${s}`]) if (map.getLayer(id)) map.setLayerZoomRange(id, r[s][0], r[s][1]);
      if (map.getLayer('states-10m')) map.setLayerZoomRange('states-10m', have.m10 ? Math.max(r['10m'][0], 4.5) : 24, 24);
      setScale(scaleAt(map.getZoom(), have));
    };
    const fill = (s: '50m' | '10m') =>
      loadBasemap(s)
        .then((f) => {
          if (!live) return;
          (map.getSource(`land-${s}`) as GeoJSONSource | undefined)?.setData(f.layers.land as never);
          (map.getSource(`borders-${s}`) as GeoJSONSource | undefined)?.setData(f.layers.borders as never);
          if (s === '10m' && f.layers.states) (map.getSource('states-10m') as GeoJSONSource | undefined)?.setData(f.layers.states as never);
          have[s === '50m' ? 'm50' : 'm10'] = true;
          applyRanges();
        })
        .catch(() => {
          /* the coarser outline stays: the map still draws */
        });
    void fill('50m');
    let asked10 = false;

    // --- roads for the regions in view
    const roadData = new Map<string, ReturnType<typeof roadLinesGeoJSON> | null>();
    let roadKey = '';
    const updateRoads = async () => {
      if (opts.roads === false) return;
      const b = map.getBounds();
      const regions = regionsInView([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], map.getZoom());
      const key = regions.map((r) => r.id).join(',');
      if (key === roadKey) return;
      roadKey = key;
      if (!regions.length) {
        setRoads({ state: 'off', drawn: [], missing: [] });
        (map.getSource('roads') as GeoJSONSource | undefined)?.setData(EMPTY);
        return;
      }
      setRoads((r) => ({ ...r, state: 'loading' }));
      for (const r of regions)
        if (!roadData.has(r.id)) {
          const g = await loadRoads(r.id);
          roadData.set(r.id, g ? roadLinesGeoJSON(g) : null);
        }
      if (!live || key !== roadKey) return;
      const drawn = regions.filter((r) => roadData.get(r.id));
      const features = drawn.flatMap((r) => roadData.get(r.id)!.features);
      (map.getSource('roads') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features } as never);
      setRoads({ state: drawn.length ? 'drawn' : 'none', drawn: drawn.map((r) => r.name), missing: regions.filter((r) => !roadData.get(r.id)).map((r) => r.name) });
    };

    // --- street tiles (#706): the market holding the centre of the view, once zoomed past country level. The
    // pmtiles protocol and the Protomaps style layers arrive in their own files, only when a tile address is
    // configured; a failed bucket leaves the bundled basemap drawing underneath.
    const tileBase = tilesBaseUrl();
    // the same reading as the basemap's colours and icons in baseStyle(), so the streets never differ from them
    let look = lookFor(cssColour('--bg', '#f2f1ec'));
    let tileAsk = 0;
    let tileMarket: TileMarket | null = null;
    let tileLayerIds: string[] = [];
    let tileLibs: Promise<typeof import('@protomaps/basemaps')> | null = null;
    const dropTiles = () => {
      try {
        for (const id of tileLayerIds) if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource('tiles')) map.removeSource('tiles');
      } catch {
        /* the map itself is already gone */
      }
      tileLayerIds = [];
      tileMarket = null;
    };
    const onTileError = (e: { sourceId?: string }) => {
      if (e.sourceId === 'tiles') setTiles((t) => ({ ...t, state: 'failed' }));
    };
    if (tileBase) map.on('error', onTileError as never);
    const updateTiles = () => {
      if (!tileBase) return;
      const c = map.getCenter();
      const want = map.getZoom() >= TILES_MIN_ZOOM ? marketAt(c.lng, c.lat) : null;
      if (want?.id === tileMarket?.id) return;
      dropTiles();
      if (!want) {
        setTiles({ configured: true, state: 'off' });
        return;
      }
      tileMarket = want;
      // only the latest request draws: a theme change can ask again before the first has loaded
      const ask = ++tileAsk;
      setTiles({ configured: true, state: 'loading', market: want.name });
      tileLibs ??= (async () => {
        const [{ Protocol }, basemaps] = await Promise.all([import('pmtiles'), import('@protomaps/basemaps')]);
        if (!protocolOn) {
          maplibregl.addProtocol('pmtiles', new Protocol().tile);
          protocolOn = true;
        }
        return basemaps;
      })();
      tileLibs
        .then((basemaps) => {
          if (!live || ask !== tileAsk || tileMarket?.id !== want.id) return;
          map.addSource('tiles', { type: 'vector', url: tilesSourceUrl(tileBase, want), attribution: TILES_ATTRIBUTION });
          // under the hexagon layer and the bundled roads, so lanes and sites stay on top; no background layer,
          // so the bundled basemap still shows outside the market and if the bucket cannot be read
          const anchor = map.getLayer('hex') ? 'hex' : map.getLayer('roads-3') ? 'roads-3' : undefined;
          for (const layer of basemaps.layers('tiles', basemaps.namedFlavor(look), { lang: 'en' })) {
            if (layer.type === 'background') continue;
            const id = `tiles-${layer.id}`;
            map.addLayer({ ...layer, id } as never, anchor);
            tileLayerIds.push(id);
          }
          setTiles({ configured: true, state: 'drawn', market: want.name });
        })
        .catch(() => {
          if (live && ask === tileAsk && tileMarket?.id === want.id) setTiles({ configured: true, state: 'failed', market: want.name });
        });
    };

    // the streets have a look of their own: drop them and draw the other one
    retile.current = () => {
      const now = lookFor(cssColour('--bg', '#f2f1ec'));
      if (now === look) return;
      look = now;
      dropTiles();
      updateTiles();
    };

    // --- labels
    const overlay = document.createElement('div');
    overlay.setAttribute('data-testid', 'map-labels');
    overlay.setAttribute('aria-hidden', 'true');
    Object.assign(overlay.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden', zIndex: '1' });
    map.getContainer().appendChild(overlay);
    let cities: LabelCandidate[] = [];
    let ports: LabelCandidate[] = [];
    let askedPorts = false;
    if (opts.places !== false)
      loadNePlaces()
        .then((p) => {
          cities = cityCandidates(p);
          schedule();
        })
        .catch(() => {});
    const els = new Map<string, HTMLDivElement>();
    const draw = () => {
      frame = 0;
      if (!live) return;
      const z = map.getZoom();
      const c = map.getContainer();
      const pin = pinRef.current;
      const at = pin && map.project([pin.lon, pin.lat]);
      const taken = at ? [pinBox(pin.text, at.x, at.y)] : [];
      const placed = layoutLabels([...sitesRef.current, ...cities, ...ports], z, (lon, lat) => map.project([lon, lat]), c.clientWidth, c.clientHeight, taken);
      const keep = new Set<string>();
      for (const l of placed) {
        keep.add(l.id);
        let el = els.get(l.id);
        if (!el) {
          el = document.createElement('div');
          el.setAttribute('data-kind', l.kind);
          el.textContent = l.text;
          const big = l.kind === 'site' || l.kind === 'capital';
          Object.assign(el.style, {
            position: 'absolute',
            left: '0',
            top: '0',
            whiteSpace: 'nowrap',
            font: `${l.kind === 'site' ? 600 : big ? 500 : 400} ${l.kind === 'port' || l.kind === 'airport' ? '10.5px' : '11px'} system-ui, sans-serif`,
            fontStyle: l.kind === 'port' || l.kind === 'airport' ? 'italic' : 'normal',
            color: l.kind === 'port' || l.kind === 'airport' ? 'var(--muted)' : 'var(--ink)',
            textShadow: '0 0 3px var(--bg), 0 0 3px var(--bg), 0 0 2px var(--bg)',
            lineHeight: '16px',
          });
          if (l.kind !== 'site') {
            const dot = document.createElement('i');
            Object.assign(dot.style, { position: 'absolute', left: '-7px', top: '6px', width: '4px', height: '4px', borderRadius: '50%', background: l.kind === 'port' || l.kind === 'airport' ? 'var(--muted)' : 'var(--ink)', opacity: '0.7' });
            el.appendChild(dot);
          }
          overlay.appendChild(el);
          els.set(l.id, el);
        }
        el.style.transform = `translate(${Math.round(l.x + 6)}px, ${Math.round(l.y - 8)}px)`;
      }
      for (const [id, el] of els)
        if (!keep.has(id)) {
          el.remove();
          els.delete(id);
        }
      overlay.setAttribute('data-count', String(placed.length));
      setLabelCount(placed.length);
    };
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    redraw.current = schedule;
    const onMove = () => schedule();
    const onEnd = () => {
      const z = map.getZoom();
      setZoom(Math.round(z * 10) / 10);
      setScale(scaleAt(z, have));
      if (!asked10 && z >= FETCH_10M_AT) {
        asked10 = true;
        void fill('10m');
      }
      if (opts.places !== false && !askedPorts && z >= PORT_MIN_ZOOM - 0.5) {
        askedPorts = true;
        loadGazetteer()
          .then((g) => {
            ports = g.places
              .filter((p) => p.kind === 'port' || p.kind === 'airport')
              .map((p, i) => ({ id: `gz:${i}`, text: p.kind === 'airport' && p.code ? `${p.name} (${p.code})` : p.name, lon: p.lon, lat: p.lat, kind: p.kind as 'port' | 'airport', priority: p.kind === 'port' ? 150 : 160, minZoom: p.kind === 'port' ? PORT_MIN_ZOOM : AIRPORT_MIN_ZOOM }));
            schedule();
          })
          .catch(() => {});
      }
      void updateRoads();
      updateTiles();
      schedule();
    };
    map.on('move', onMove);
    map.on('moveend', onEnd);
    map.on('resize', onMove);
    onEnd();
    return () => {
      live = false;
      if (frame) cancelAnimationFrame(frame);
      map.off('move', onMove);
      map.off('moveend', onEnd);
      map.off('resize', onMove);
      if (tileBase) map.off('error', onTileError as never);
      dropTiles();
      overlay.remove();
    };
  }, [map, styled, opts.roads, opts.places]);

  // a new theme: the streets in its look (#1161)
  useEffect(() => retile.current(), [page]);

  // new sites: lay the labels out again
  useEffect(() => redraw.current(), [sites, opts.pin?.lon, opts.pin?.lat, opts.pin?.text]);

  return { scale, roads, tiles, labelCount, zoom };
}

/** The roads note for a map's toolbar: what is drawn, what is not built yet. */
export function roadsLine(r: RoadsStatus): string {
  if (r.state === 'off') return 'Zoom in to see main roads.';
  if (r.state === 'loading') return 'Loading main roads…';
  const parts: string[] = [];
  if (r.drawn.length) parts.push(`Main roads: ${r.drawn.join(', ')}`);
  if (r.missing.length) parts.push(`no road network for ${r.missing.join(', ')} yet`);
  return parts.join('; ') + '.';
}
