// Live network flows on a map (#833): shipments as moving trails along their real routes, a time scrubber that replays
// the last days or plays forward the expected positions (labelled as estimates), extruded hexagons that tilt into 3D,
// and radar incidents pulsing where they sit with the shipments they touch ringed. Drawn on the GPU with deck.gl over
// the MapLibre map: WebGPU where the browser offers it, else WebGL2; with neither (or if the GPU drawing fails) the same
// trails, positions and incidents are drawn in 2D on a canvas. Reduced motion: no animation, one still frame that the
// slider moves. The summary line and the table say the same as the picture, for the keyboard and screen readers.
// Everything here, deck.gl included, is in this file's chunk, fetched only when flows are switched on.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type * as maplibregl from 'maplibre-gl';
import { MapboxOverlay } from '@deck.gl/mapbox';
import { IconLayer, PathLayer, ScatterplotLayer, SolidPolygonLayer } from '@deck.gl/layers';
import type { Layer, PickingInfo } from '@deck.gl/core';
import { webgpuAdapter } from '@luma.gl/webgpu';
import { drawLand } from './viz/coast';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { FLOW_STATUS_LABEL, flowCount, headAt, trailAt, type FlowHead, type FlowMode, type FlowStatus, type FlowTrack } from '@/kernel/flows';
import type { ExceptionState, ShipmentState } from '@/kernel/types';
import type { HexMeasure } from '@/kernel/spatial';
import { abs } from './format';
import { cx } from './bits';
import { markPath, traceMark, triangleIcon } from './markshape';
import { cssColour, usePageColour } from './mapkit';

export type GpuTier = 'webgpu' | 'webgl2' | 'none';
/** A radar incident, every place it sits (none for a carrier's), and the shipments it touches. */
export interface FlowPulse {
  id: string;
  spots: [number, number][];
  title: string;
  sids: string[];
}

/** Which GPU the browser offers. `fourpl.flowsGpu` in local storage can force a lower tier (for checking the fallbacks). */
export async function detectGpu(): Promise<GpuTier> {
  let forced: string | null = null;
  try {
    forced = localStorage.getItem('fourpl.flowsGpu');
  } catch {
    /* storage blocked: detect */
  }
  if (forced === 'none') return 'none';
  if (forced !== 'webgl2') {
    try {
      const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
      if (gpu && (await gpu.requestAdapter())) return 'webgpu';
    } catch {
      /* no WebGPU: try WebGL2 */
    }
  }
  try {
    const c = document.createElement('canvas');
    if (c.getContext('webgl2')) return 'webgl2';
  } catch {
    /* none */
  }
  return 'none';
}

const TIER_TEXT: Record<GpuTier | 'canvas', string> = { webgpu: 'WebGPU', webgl2: 'WebGL2', none: 'no GPU', canvas: '2D canvas' };
type Rgb = [number, number, number];
function rgb(css: string, fallback: Rgb): Rgb {
  const m = css.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const h = css.match(/^#([0-9a-f]{6})$/i);
  if (h) return [parseInt(h[1].slice(0, 2), 16), parseInt(h[1].slice(2, 4), 16), parseInt(h[1].slice(4, 6), 16)];
  return fallback;
}
function palette() {
  return {
    mode: { ocean: [37, 125, 224], air: [244, 114, 48], road: rgb(cssColour('--muted', '#60646b'), [96, 100, 107]) } as Record<FlowMode, Rgb>,
    status: { late: rgb(cssColour('--red', '#bf2f1c'), [191, 47, 28]), disrupted: rgb(cssColour('--amber', '#a8660a'), [168, 102, 10]), onTime: rgb(cssColour('--ok', '#2b7a4b'), [43, 122, 75]) } as Record<FlowStatus, Rgb>,
    red: rgb(cssColour('--red', '#bf2f1c'), [191, 47, 28]),
    panel: rgb(cssColour('--panel', '#fbfaf6'), [251, 250, 246]),
    ink: rgb(cssColour('--ink', '#17191c'), [23, 25, 28]),
    land: cssColour('--line2', '#ebe8e1'),
    sea: cssColour('--bg', '#f2f1ec'),
    coast: cssColour('--line', '#dedbd3'),
  };
}
/** Coloured by status, a late shipment is a triangle: red and amber look alike to some people (#1537). */
const isTri = (d: { tr: FlowTrack }, by: 'mode' | 'status', kind: string) => kind !== 'trip' && by === 'status' && d.tr.status === 'late';
let icon: ReturnType<typeof triangleIcon> | undefined;
const css = (c: Rgb, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

interface Drawn {
  trails: { id: string; path: [number, number][]; fade: number[]; colour: Rgb }[];
  heads: { tr: FlowTrack; h: FlowHead; colour: Rgb; touched: boolean }[];
}

export interface FlowLayerProps {
  /** the MapLibre map, or null when it could not start (then the flows draw on their own 2D canvas) */
  map: maplibregl.Map | null;
  /** the box the map sits in, for the 2D canvas */
  host: HTMLElement | null;
  tracks: FlowTrack[];
  /** how many tracks qualified (more than drawn when capped) */
  qualified: number;
  range: [number, number];
  /** the workspace clock: positions after it are expected */
  now: number;
  /** where the slider starts */
  start?: number;
  /** ms of travel each trail shows */
  trailMs: number;
  /** a full play of the range takes this long, in seconds */
  playSeconds: number;
  simulated: boolean;
  pulses?: FlowPulse[];
  /** the hexagon layer, drawn extruded by deck.gl when 3D is on */
  hex?: { measure: HexMeasure; ships: ShipmentState[]; exceptions: readonly ExceptionState[] } | null;
  onOpen?: (id: string) => void;
  /** told when raised hexagons are drawn, so the map can put its flat ones away */
  onRaised?: (raised: boolean) => void;
  /** told when a trail, a dot or an incident is under the pointer, so the map can hold back its own tooltip */
  onHovering?: (over: boolean) => void;
  /** where the table goes (the map's side panel); without it the table sits under the controls */
  tableSlot?: HTMLElement | null;
  /** 'trip' for the trip map: one planned truck, the words change */
  kind?: 'network' | 'trip';
  /** test id prefix */
  testid?: string;
}

const HOUR = 36e5;
/** H3 resolution of the raised hexagons: about 300 km across. */
const HEX3D_RES = 2;

export default function FlowLayer(p: FlowLayerProps) {
  const { map, host, tracks, range, now, kind = 'network', testid = 'flows' } = p;
  const reduced = useMemo(() => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const [tier, setTier] = useState<GpuTier | null>(null);
  const [drawnWith, setDrawnWith] = useState<GpuTier | 'canvas' | null>(null);
  const [t, setT] = useState(() => Math.min(range[1], Math.max(range[0], p.start ?? now)));
  const [playing, setPlaying] = useState(!reduced);
  const [colourBy, setColourBy] = useState<'mode' | 'status'>('mode');
  const [three, setThree] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; tr?: FlowTrack; h?: FlowHead; pulse?: FlowPulse } | null>(null);
  const over = !!hover;
  const onHovering = p.onHovering;
  useEffect(() => {
    onHovering?.(over);
    return () => onHovering?.(false);
  }, [over, onHovering]);
  // on a phone the controls would cover the map: they go with the table, under it
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const q = matchMedia('(max-width: 767px)');
    const on = () => setNarrow(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  const [phase, setPhase] = useState(0);
  // worked out again when the theme changes (#1161)
  const page = usePageColour();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pal = useMemo(palette, [page]);
  const touched = useMemo(() => new Set((p.pulses ?? []).flatMap((x) => x.sids)), [p.pulses]);
  const expected = t > now;

  // --- the GPU the browser offers
  useEffect(() => {
    let live = true;
    void detectGpu().then((g) => live && setTier(map ? g : 'none'));
    return () => {
      live = false;
    };
  }, [map]);

  const spots = useMemo(() => (p.pulses ?? []).flatMap((x) => x.spots.map(([lon, lat]) => ({ pulse: x, lon, lat }))), [p.pulses]);
  const hasPulses = spots.length > 0;
  // --- the clock: play advances the slider; pulses breathe unless motion is reduced
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    let last = performance.now();
    const step = (ms: number) => {
      const dt = Math.min(100, ms - last);
      last = ms;
      if (hasPulses) setPhase((x) => (x + dt / 1400) % 1);
      if (playing) setT((x) => (x >= range[1] ? range[0] : Math.min(range[1], x + ((range[1] - range[0]) * dt) / (p.playSeconds * 1000))));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, reduced, range, p.playSeconds, hasPulses]);

  // --- what is drawn at t
  const drawn = useMemo<Drawn>(() => {
    const trails: Drawn['trails'] = [];
    const heads: Drawn['heads'] = [];
    for (const tr of tracks) {
      const h = headAt(tr, t);
      if (!h) continue;
      const colour = kind === 'trip' ? pal.ink : colourBy === 'mode' ? pal.mode[h.mode] : pal.status[tr.status];
      heads.push({ tr, h, colour, touched: touched.has(tr.id) });
      const tl = trailAt(tr, t, p.trailMs);
      if (tl) trails.push({ id: tr.id, path: tl.path, fade: tl.times.map((x) => Math.max(0, Math.min(1, 1 - (t - x) / p.trailMs))), colour });
    }
    return { trails, heads };
  }, [tracks, t, colourBy, pal, touched, p.trailMs, kind]);

  // --- hexagons at t (shipments where they are then; open exceptions as they are now)
  const [hexCells, setHexCells] = useState<{ polygon: [number, number][]; n: number; colour: Rgb }[] | null>(null);
  const [hexNote, setHexNote] = useState<{ points: number; hi: number; km: number } | null>(null);
  const hexHour = Math.floor(t / HOUR);
  useEffect(() => {
    if (!p.hex || (map && !three)) {
      setHexCells(null);
      setHexNote(null);
      return;
    }
    let live = true;
    const hx = p.hex;
    import('@/kernel/spatial')
      .then((sp) => {
        if (!live) return;
        const pts = sp.hexPoints(hx.measure, hx.ships, hx.exceptions, hx.measure === 'ships' ? hexHour * HOUR : now);
        // coarser cells than the flat layer, so a column stands out at a whole-network zoom
        const h = sp.hexHeat(pts, HEX3D_RES);
        const gj = sp.hexGeoJSON(h.cells);
        const ramp = ['--q1', '--q2', '--q3', '--q4', '--q5'].map((v, i) => rgb(cssColour(v, ['#94bbeb', '#6aa2e6', '#3f88df', '#1c62b8', '#0e3a74'][i]), [37, 125, 224]));
        setHexCells(gj.features.map((f) => ({ polygon: f.geometry.coordinates[0], n: f.properties.n / Math.max(1, h.hi), colour: ramp[f.properties.step] })));
        setHexNote({ points: pts.length, hi: h.hi, km: Math.round(sp.cellEdgeKm(HEX3D_RES) * 2) });
      })
      .catch(() => live && setHexCells(null));
    return () => {
      live = false;
    };
  }, [p.hex, three, hexHour, now, map, page]);

  const raised = !!map && three && !!hexCells;
  const onRaised = p.onRaised;
  useEffect(() => {
    onRaised?.(raised);
    return () => onRaised?.(false);
  }, [raised, onRaised]);

  // --- tilt into 3D on demand
  useEffect(() => {
    if (!map) return;
    if (three) {
      map.dragRotate.enable();
      map.easeTo({ pitch: 50, bearing: -12, duration: reduced ? 0 : 900 });
    } else {
      map.dragRotate.disable();
      map.easeTo({ pitch: 0, bearing: 0, duration: reduced ? 0 : 600 });
    }
  }, [three, map, reduced]);
  useEffect(
    () => () => {
      if (map && map.getPitch()) map.jumpTo({ pitch: 0, bearing: 0 });
    },
    [map],
  );

  // --- deck.gl over the map
  const overlay = useRef<MapboxOverlay | null>(null);
  const failed = useRef(false);
  useEffect(() => {
    if (!map || !tier || tier === 'none') {
      if (tier) setDrawnWith('canvas');
      return;
    }
    failed.current = false;
    let ready = false;
    const fallBack = (why: unknown) => {
      if (failed.current) return;
      failed.current = true;
      console.warn('flows: GPU drawing failed, falling back', why);
      setTier(tier === 'webgpu' ? 'webgl2' : 'none');
    };
    let o: MapboxOverlay;
    try {
      o = new MapboxOverlay({
        interleaved: false,
        layers: [],
        deviceProps: tier === 'webgpu' ? { type: 'webgpu', adapters: [webgpuAdapter] } : { type: 'webgl' },
        onDeviceInitialized: (d: { type: string }) => {
          ready = true;
          setDrawnWith(d.type === 'webgpu' ? 'webgpu' : 'webgl2');
        },
        onError: (e: Error) => {
          if (!ready || /shader|pipeline|wgsl|device|adapter|context/i.test(String(e?.message ?? e))) fallBack(e);
          else console.warn('flows:', e);
        },
      } as never);
      map.addControl(o as never);
    } catch (e) {
      fallBack(e);
      return;
    }
    overlay.current = o;
    // a device that never starts counts as a failure
    const timer = setTimeout(() => !ready && fallBack('no device after 8 s'), 8000);
    return () => {
      clearTimeout(timer);
      overlay.current = null;
      try {
        map.removeControl(o as never);
      } catch {
        /* the map is already gone */
      }
    };
  }, [map, tier]);

  // --- layers for this frame
  useEffect(() => {
    const o = overlay.current;
    if (!o || drawnWith === 'canvas' || !drawnWith) return;
    const pulseR = reduced ? 0.6 : phase;
    const tri = drawn.heads.filter((d) => isTri(d, colourBy, kind));
    const headR = (d: Drawn['heads'][number]) => (d.touched ? 6.5 : d.h.moving ? 4.5 : 3.5);
    const lineW = (d: Drawn['heads'][number]) => (d.touched ? 2.5 : expected ? 2 : 1);
    const layers: Layer[] = [];
    if (hexCells?.length)
      layers.push(
        new SolidPolygonLayer({
          id: 'flow-hex',
          data: hexCells,
          getPolygon: (d: (typeof hexCells)[number]) => d.polygon,
          getFillColor: (d: (typeof hexCells)[number]) => [...d.colour, 150],
          extruded: true,
          getElevation: (d: (typeof hexCells)[number]) => 20000 + d.n * 900000,
          material: false,
          updateTriggers: { getElevation: hexCells },
        }) as unknown as Layer,
      );
    layers.push(
      // a soft glow under each trail, brightest at the head
      new PathLayer({
        id: 'flow-glow',
        data: drawn.trails,
        getPath: (d: Drawn['trails'][number]) => d.path,
        getColor: (d: Drawn['trails'][number]) => d.fade.map((f) => [...d.colour, Math.round(70 * f * f)]) as never,
        widthUnits: 'pixels',
        getWidth: 10,
        capRounded: true,
        jointRounded: true,
        updateTriggers: { getColor: [t, colourBy] },
      }) as unknown as Layer,
      new PathLayer({
        id: 'flow-trails',
        data: drawn.trails,
        getPath: (d: Drawn['trails'][number]) => d.path,
        getColor: (d: Drawn['trails'][number]) => d.fade.map((f) => [...d.colour, Math.round(30 + 200 * f)]) as never,
        widthUnits: 'pixels',
        getWidth: 3,
        capRounded: true,
        jointRounded: true,
        pickable: true,
        updateTriggers: { getColor: [t, colourBy] },
      }) as unknown as Layer,
      new ScatterplotLayer({
        id: 'flow-pulses',
        data: spots,
        getPosition: (d: (typeof spots)[number]) => [d.lon, d.lat],
        radiusUnits: 'pixels',
        getRadius: 9 + 22 * pulseR,
        stroked: true,
        filled: true,
        getFillColor: [...pal.red, Math.round(70 * (1 - pulseR))],
        getLineColor: [...pal.red, Math.round(230 * (1 - pulseR * 0.8))],
        lineWidthUnits: 'pixels',
        getLineWidth: 2,
        pickable: true,
        updateTriggers: { getRadius: pulseR, getFillColor: pulseR, getLineColor: pulseR },
      }) as unknown as Layer,
      new ScatterplotLayer({
        id: 'flow-heads',
        data: drawn.heads,
        getPosition: (d: Drawn['heads'][number]) => [d.h.lon, d.h.lat],
        radiusUnits: 'pixels',
        getRadius: headR,
        // an expected position is drawn hollow
        filled: true,
        stroked: true,
        // under a triangle the circle is all but clear: it stays as what the pointer meets, so that area is the same for every mark
        getFillColor: (d: Drawn['heads'][number]) => (isTri(d, colourBy, kind) ? [...pal.panel, 1] : expected ? [...pal.panel, 230] : [...d.colour, 255]),
        getLineColor: (d: Drawn['heads'][number]) => (isTri(d, colourBy, kind) ? [...pal.panel, 1] : d.touched ? [...pal.red, 255] : expected ? [...d.colour, 255] : [...pal.panel, 255]),
        lineWidthUnits: 'pixels',
        getLineWidth: lineW,
        pickable: true,
        updateTriggers: { getFillColor: [expected, colourBy], getLineColor: [expected, colourBy], getRadius: touched, getLineWidth: [expected, touched] },
      }) as unknown as Layer,
    );
    if (tri.length) {
      icon ??= triangleIcon();
      const at = icon;
      // the edge, then the inside, as a circle has them
      const part = (id: string, size: (d: Drawn['heads'][number]) => number, colour: (d: Drawn['heads'][number]) => number[]) =>
        new IconLayer({
          id,
          data: tri,
          iconAtlas: at.atlas as never,
          iconMapping: at.mapping,
          getIcon: () => 'triangle',
          getPosition: (d: Drawn['heads'][number]) => [d.h.lon, d.h.lat],
          sizeUnits: 'pixels',
          getSize: (d: Drawn['heads'][number]) => 2 * 1.42 * size(d),
          getColor: colour as never,
          updateTriggers: { getSize: [expected, touched], getColor: [expected, pal] },
        }) as unknown as Layer;
      layers.push(
        part('flow-late-edge', (d) => headR(d) + lineW(d), (d) => (d.touched ? [...pal.red, 255] : expected ? [...d.colour, 255] : [...pal.panel, 255])),
        part('flow-late', (d) => headR(d) - (expected ? 0.5 : 0), (d) => (expected ? [...pal.panel, 255] : [...d.colour, 255])),
      );
    }
    o.setProps({
      layers,
      onHover: (info: PickingInfo) => {
        const obj = info.object as Drawn['heads'][number] | Drawn['trails'][number] | (typeof spots)[number] | undefined;
        if (!obj) return setHover(null);
        if ('pulse' in obj) return setHover({ x: info.x, y: info.y, pulse: obj.pulse });
        const tr = 'tr' in obj ? obj.tr : tracks.find((x) => x.id === obj.id);
        setHover(tr ? { x: info.x, y: info.y, tr, h: headAt(tr, t) ?? undefined } : null);
      },
      onClick: (info: PickingInfo) => {
        const obj = info.object as Drawn['heads'][number] | Drawn['trails'][number] | undefined;
        const id = obj && ('tr' in obj ? obj.tr.id : 'id' in obj ? obj.id : null);
        if (id && p.onOpen) p.onOpen(id);
      },
      getCursor: ({ isHovering }: { isHovering: boolean }) => (isHovering ? 'pointer' : ''),
    } as never);
  }, [drawn, drawnWith, hexCells, phase, reduced, expected, spots, pal, colourBy, touched, tracks, t, p.onOpen, kind]);

  // --- the 2D fallback: the same trails, positions and incidents on a canvas
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const project = useRef<(lon: number, lat: number) => [number, number]>(() => [0, 0]);
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    if (drawnWith !== 'canvas' || !host) return;
    const c = document.createElement('canvas');
    c.setAttribute('data-testid', `${testid}-canvas`);
    c.setAttribute('aria-hidden', 'true');
    Object.assign(c.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '2', cursor: 'default' });
    host.appendChild(c);
    canvas.current = c;
    const onMove = () => setMoved((x) => x + 1);
    map?.on('move', onMove);
    const ro = new ResizeObserver(onMove);
    ro.observe(host);
    const hit = (e: MouseEvent) => {
      const r = c.getBoundingClientRect();
      const x = e.clientX - r.left,
        y = e.clientY - r.top;
      let best: Drawn['heads'][number] | null = null,
        bd = 64;
      for (const d of drawnRef.current.heads) {
        const [px, py] = project.current(d.h.lon, d.h.lat);
        const dd = (px - x) ** 2 + (py - y) ** 2;
        if (dd < bd) {
          bd = dd;
          best = d;
        }
      }
      return { best, x, y };
    };
    const mm = (e: MouseEvent) => {
      const { best, x, y } = hit(e);
      c.style.cursor = best ? 'pointer' : 'default';
      setHover(best ? { x, y, tr: best.tr, h: best.h } : null);
    };
    const click = (e: MouseEvent) => {
      const { best } = hit(e);
      if (best && onOpenRef.current) onOpenRef.current(best.tr.id);
    };
    // with a working map underneath, drags and the wheel go through to it, and it passes hovers and clicks back
    const from: HTMLElement = map ? map.getCanvasContainer() : c;
    if (map) c.style.pointerEvents = 'none';
    from.addEventListener('mousemove', mm);
    from.addEventListener('click', click);
    return () => {
      map?.off('move', onMove);
      ro.disconnect();
      from.removeEventListener('mousemove', mm);
      from.removeEventListener('click', click);
      c.remove();
      canvas.current = null;
    };
  }, [drawnWith, host, map, testid]);
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  const onOpenRef = useRef(p.onOpen);
  onOpenRef.current = p.onOpen;
  useEffect(() => {
    const c = canvas.current;
    if (drawnWith !== 'canvas' || !c || !host) return;
    const w = host.clientWidth,
      h = host.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr)) c.width = Math.round(w * dpr);
    if (c.height !== Math.round(h * dpr)) c.height = Math.round(h * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (map) project.current = (lon, lat) => {
      const q = map.project([lon, lat]);
      return [q.x, q.y];
    };
    else {
      // no map: an equirectangular world framed on the tracks, with the coastline from the bundled basemap
      const pts = tracks.flatMap((tr) => tr.segs.flatMap((s) => [s.path[0], s.path[s.path.length - 1]]));
      let w0 = -20, e0 = 140, s0 = -40, n0 = 65;
      if (pts.length) {
        w0 = Math.min(...pts.map((q) => q[0])) - 8;
        e0 = Math.max(...pts.map((q) => q[0])) + 8;
        s0 = Math.min(...pts.map((q) => q[1])) - 6;
        n0 = Math.max(...pts.map((q) => q[1])) + 6;
      }
      const k = Math.min(w / (e0 - w0), h / (n0 - s0));
      const ox = (w - k * (e0 - w0)) / 2,
        oy = (h - k * (n0 - s0)) / 2;
      project.current = (lon, lat) => [ox + (lon - w0) * k, oy + (n0 - lat) * k];
      g.fillStyle = pal.sea;
      g.fillRect(0, 0, w, h);
      g.fillStyle = pal.land;
      g.strokeStyle = pal.coast;
      g.lineWidth = 0.8;
      drawLand(g, project.current);
    }
    const P = project.current;
    // with no map underneath to show them, the hexagons are drawn flat here
    for (const c of map ? [] : (hexCells ?? [])) {
      g.beginPath();
      c.polygon.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y))));
      g.closePath();
      g.fillStyle = css(c.colour, 0.6);
      g.fill();
    }
    g.lineCap = 'round';
    for (const d of drawn.trails)
      for (let i = 1; i < d.path.length; i++) {
        const [x0, y0] = P(d.path[i - 1][0], d.path[i - 1][1]);
        const [x1, y1] = P(d.path[i][0], d.path[i][1]);
        g.strokeStyle = css(d.colour, 0.12 + 0.78 * d.fade[i]);
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
      }
    const pr = reduced ? 0.6 : phase;
    for (const q of spots) {
      const [x, y] = P(q.lon, q.lat);
      g.strokeStyle = css(pal.red, 0.9 * (1 - pr * 0.8));
      g.fillStyle = css(pal.red, 0.28 * (1 - pr));
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 9 + 22 * pr, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // the triangles last, as on the GPU
    for (const d of [...drawn.heads].sort((a, b) => Number(isTri(a, colourBy, kind)) - Number(isTri(b, colourBy, kind)))) {
      const [x, y] = P(d.h.lon, d.h.lat);
      traceMark(g, isTri(d, colourBy, kind) ? 'triangle' : 'circle', x, y, d.touched ? 6 : d.h.moving ? 4 : 3);
      g.fillStyle = expected ? css(pal.panel) : css(d.colour);
      g.fill();
      g.lineWidth = d.touched ? 2.5 : expected ? 2 : 1;
      g.strokeStyle = d.touched ? css(pal.red) : expected ? css(d.colour) : css(pal.panel);
      g.stroke();
    }
  }, [drawn, drawnWith, host, map, moved, phase, reduced, expected, spots, pal, tracks, hexCells, colourBy, kind]);

  // --- words: the exact moment of the picture while it stands still; whole hours while it plays, so a screen reader
  // is not flooded (never rounded across the clock: a measured moment stays measured, an expected one expected)
  const hour = Math.round(t / HOUR) * HOUR;
  const tableT = !playing || reduced ? t : t <= now ? Math.min(now, hour) : Math.max(now + 1, hour);
  const count = useMemo(() => flowCount(tracks, tableT, now), [tracks, tableT, now]);
  const rows = useMemo(
    () =>
      tracks
        .flatMap((tr) => {
          const h = headAt(tr, tableT);
          return h ? [{ tr, h }] : [];
        })
        .sort((a, b) => Number(b.h.moving) - Number(a.h.moving) || a.tr.ref.localeCompare(b.tr.ref)),
    [tracks, tableT],
  );
  const movingAll = count.moving.ocean + count.moving.air + count.moving.road;
  const when = (x: number) => {
    const d = (x - now) / HOUR;
    if (Math.abs(d) < 0.5) return 'now';
    const span = Math.abs(d) >= 36 ? `${Math.round(Math.abs(d) / 24)} days` : `${Math.round(Math.abs(d))} h`;
    return d < 0 ? `${span} ago` : `in ${span}, expected`;
  };
  const basis =
    kind === 'trip'
      ? 'Planned positions, an estimate: the truck is drawn at an even speed along each leg, between the times in the stop table.'
      : count.expected
        ? 'After now every position is expected, an estimate: the carrier’s estimate where one is given, else the plan moved by the predicted delay, at an even pace along each leg. Hollow dots.'
        : 'Positions come from milestone times: the actual time where one is recorded, else the carrier’s estimate or the plan, at an even pace along each leg.';
  const SHOW = 40;
  const table = (
    <div data-testid={`${testid}-table`} className="text-body">
      <div className="mb-1 font-semibold">
        {kind === 'trip' ? 'The truck' : 'Shipments on the map'} at {abs(tableT)}
      </div>
      {rows.length === 0 ? (
        <div className="text-muted">{kind === 'trip' ? 'The truck has not left yet, or has finished.' : 'No shipment is under way at this time.'}</div>
      ) : (
        <table className="w-full" aria-label={kind === 'trip' ? 'The truck at the chosen time' : 'Shipments at the chosen time'}>
          <thead>
            <tr className="text-left text-small text-muted">
              <th className="pb-1 font-normal">{kind === 'trip' ? 'Leg' : 'Shipment'}</th>
              <th className="pb-1 font-normal">Where</th>
              {kind !== 'trip' && <th className="pb-1 font-normal">Status</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, SHOW).map(({ tr, h }) => (
              <tr key={tr.id} className="border-t border-line2 align-top">
                <td className="py-1 pr-2">
                  {kind === 'trip' ? (
                    `Leg ${h.legSeq}`
                  ) : p.onOpen ? (
                    <button type="button" className="mono text-left hover:underline" onClick={() => p.onOpen!(tr.id)}>
                      {tr.ref}
                    </button>
                  ) : (
                    <span className="mono">{tr.ref}</span>
                  )}
                </td>
                <td className="py-1 pr-2">
                  {h.moving
                    ? `${MODE_LABEL[h.mode]}: ${LOC[h.from]?.name ?? h.from} → ${LOC[h.to]?.name ?? h.to}, ${Math.round(h.u * 100)}% of the way`
                    : `Waiting at ${LOC[h.u === 1 ? h.to : h.from]?.name ?? (h.u === 1 ? h.to : h.from)}`}
                </td>
                {kind !== 'trip' && <td className="py-1">{FLOW_STATUS_LABEL[tr.status]}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > SHOW && <div className="mt-1 text-muted">and {(rows.length - SHOW).toLocaleString('en')} more on the map</div>}
      {!!p.pulses?.length && (
        <div className="mt-3" data-testid={`${testid}-incidents`}>
          <div className="mb-1 font-semibold">Radar incidents now</div>
          <ul>
            {p.pulses!.map((x) => (
              <li key={x.id} className="border-t border-line2 py-1">
                {x.title}: {x.sids.length.toLocaleString('en')} tracked shipment{x.sids.length === 1 ? '' : 's'} touched{x.spots.length ? '' : ' (no single place, so no pulse)'}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );

  const ht = hover?.tr;
  const hh = hover?.h;
  // the controls, over the foot of the map, or under it on a phone
  const under = narrow && !!p.tableSlot;
  const controls = (
      <div
        className={cx('rounded-card border border-line px-3 py-2 text-small', under ? 'mb-3 bg-raise' : 'absolute inset-x-3 bottom-3 z-20 bg-raise/95 shadow-float backdrop-blur')}
        data-testid={testid}
        data-tier={tier ?? ''}
        data-drawn={drawnWith ?? ''}
        data-t={t}
        data-heads={drawn.heads.length}
        data-trails={drawn.trails.length}
        data-playing={playing && !reduced ? 1 : 0}
        data-reduced={reduced ? 1 : 0}
        data-pulses={spots.length}
        data-hex={hexCells?.length ?? 0}
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="h-7 min-w-[64px] rounded-control border border-line bg-panel px-2 font-medium hover:bg-hover disabled:opacity-50"
            onClick={() => {
              if (!playing && t >= range[1]) setT(range[0]);
              setPlaying((x) => !x);
            }}
            disabled={reduced}
            aria-pressed={playing && !reduced}
            data-testid={`${testid}-play`}
            title={reduced ? 'Animation is off: your system asks for reduced motion. Move the slider to step through time.' : undefined}
          >
            {playing && !reduced ? 'Pause' : 'Play'}
          </button>
          <input
            type="range"
            className="min-w-[160px] flex-1 accent-[var(--s1)]"
            min={range[0]}
            max={range[1]}
            step={HOUR / 4}
            value={t}
            onChange={(e) => {
              setPlaying(false);
              setT(Number(e.target.value));
            }}
            aria-label={kind === 'trip' ? 'Time along the trip' : 'Time: the last days to the coming days'}
            aria-valuetext={`${abs(t)}, ${when(t)}`}
            data-testid={`${testid}-scrub`}
          />
          <span className={cx('tnum min-w-[200px]', expected && 'italic')} data-testid={`${testid}-time`}>
            {abs(t)} · {kind === 'trip' ? 'planned' : when(t)}
          </span>
          {kind !== 'trip' && (
            <button type="button" className="h-7 rounded-control border border-line bg-panel px-2 hover:bg-hover" onClick={() => (setPlaying(false), setT(Math.min(range[1], Math.max(range[0], now))))} data-testid={`${testid}-now`}>
              Back to now
            </button>
          )}
          {kind !== 'trip' && (
            <label className="flex items-center gap-1">
              Colour
              <select className="rounded-label border border-line bg-panel px-1 py-0.5" value={colourBy} onChange={(e) => setColourBy(e.target.value as 'mode' | 'status')} data-testid={`${testid}-colour`}>
                <option value="mode">by mode</option>
                <option value="status">by status</option>
              </select>
            </label>
          )}
          {map && kind !== 'trip' && (
            <label className="flex items-center gap-1" title={p.hex ? 'Tilt the map and raise the hexagons by their count' : 'Tilt the map; switch hexagons on to raise them by their count'}>
              <input type="checkbox" checked={three} onChange={(e) => setThree(e.target.checked)} data-testid={`${testid}-3d`} />
              3D
            </label>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-muted">
          {kind === 'trip' ? (
            <span className="flex items-center gap-1">
              <i className="inline-block h-[3px] w-4 rounded" style={{ background: css(pal.ink) }} /> The truck, planned
            </span>
          ) : colourBy === 'mode' ? (
            (['ocean', 'air', 'road'] as FlowMode[]).map((m) => (
              <span key={m} className="flex items-center gap-1">
                <i className="inline-block h-[3px] w-4 rounded" style={{ background: css(pal.mode[m]) }} />
                {MODE_LABEL[m]}
              </span>
            ))
          ) : (
            (['late', 'disrupted', 'onTime'] as FlowStatus[]).map((s) => (
              <span key={s} className="flex items-center gap-1">
                <svg width={12} height={12} viewBox="-6 -6 12 12" data-shape={s === 'late' ? 'triangle' : 'circle'} aria-hidden>
                  {s === 'late' ? <path d={markPath('triangle', 4)} fill={css(pal.status[s])} /> : <circle r={4} fill={css(pal.status[s])} />}
                </svg>
                {FLOW_STATUS_LABEL[s]}
              </span>
            ))
          )}
          {kind !== 'trip' && (
            <span className="flex items-center gap-1">
              <i className="inline-block h-2 w-2 rounded-full border-2" style={{ borderColor: css(pal.ink) }} /> hollow: expected
            </span>
          )}
          {hasPulses && (
            <span className="flex items-center gap-1">
              <i className="inline-block h-2.5 w-2.5 rounded-full border-2" style={{ borderColor: css(pal.red) }} /> radar incident now; ringed dots are the shipments it touches
            </span>
          )}
          {hexNote && p.hex && (
            <span data-testid={`${testid}-hexnote`}>
              {map ? 'Raised hexagons' : 'Hexagons'}: {p.hex.measure === 'ships' ? 'shipments at the chosen time' : 'open exceptions now'} per area about {hexNote.km.toLocaleString('en')} km across, the fullest {hexNote.hi.toLocaleString('en')}
            </span>
          )}
          <span className="ml-auto" data-testid={`${testid}-engine`}>
            {drawnWith ? `Drawn with ${TIER_TEXT[drawnWith]}` : 'Starting the graphics…'}
            {drawnWith === 'canvas' && (tier === 'none' ? ' (GPU drawing is not available here)' : '')}
            {reduced ? ' · reduced motion: a still frame' : ''}
          </span>
        </div>
        <div className="mt-1 text-small" aria-live="polite" data-testid={`${testid}-summary`} data-moving={movingAll} data-waiting={count.waiting}>
          {kind === 'trip'
            ? rows.length
              ? rows[0].h.moving
                ? `At ${abs(tableT)} the truck is driving ${LOC[rows[0].h.from]?.name ?? rows[0].h.from} → ${LOC[rows[0].h.to]?.name ?? rows[0].h.to} (leg ${rows[0].h.legSeq}). `
                : `At ${abs(tableT)} the truck is at a stop. `
              : `At ${abs(tableT)} the truck is not on the road. `
            : `At ${abs(tableT)}: ${movingAll.toLocaleString('en')} moving (ocean ${count.moving.ocean}, air ${count.moving.air}, road ${count.moving.road}), ${count.waiting.toLocaleString('en')} waiting between legs; ${count.status.late} late, ${count.status.disrupted} more touched by a radar incident. `}
          <span className="text-muted">
            {basis}
            {p.qualified > tracks.length ? ` Showing the ${tracks.length.toLocaleString('en')} most recent of ${p.qualified.toLocaleString('en')} shipments.` : ''}
            {p.simulated ? ' Simulated: practice data.' : ''}
          </span>
        </div>
        {!p.tableSlot && <div className="mt-2 max-h-[160px] overflow-auto border-t border-line2 pt-1">{table}</div>}
      </div>
  );
  return (
    <>
      {!under && controls}
      {p.tableSlot &&
        createPortal(
          <>
            {under && controls}
            {table}
          </>,
          p.tableSlot,
        )}
      {hover && (ht || hover.pulse) && (
        <div className="pointer-events-none absolute z-30 max-w-[320px] rounded-control border border-line bg-raise px-3 py-2 text-body shadow-float" style={{ left: hover.x + 12, top: hover.y + 12 }} data-testid={`${testid}-hover`}>
          {hover.pulse ? (
            <>
              <div className="font-semibold">{hover.pulse.title}</div>
              <div>{hover.pulse.sids.length.toLocaleString('en')} tracked shipment{hover.pulse.sids.length === 1 ? '' : 's'} touched</div>
            </>
          ) : (
            ht && (
              <>
                <div className="mono font-semibold">{ht.ref}</div>
                {hh && (
                  <div>
                    {hh.moving ? `${MODE_LABEL[hh.mode]}: ${LOC[hh.from]?.name ?? hh.from} → ${LOC[hh.to]?.name ?? hh.to}, ${Math.round(hh.u * 100)}% of the way` : `Waiting at ${LOC[hh.u === 1 ? hh.to : hh.from]?.name ?? hh.from}`}
                  </div>
                )}
                {kind !== 'trip' && <div className="text-muted">{FLOW_STATUS_LABEL[ht.status]}</div>}
                <div className="text-muted">{expected ? 'Expected position (estimate)' : kind === 'trip' ? 'Planned position (estimate)' : 'From milestone times'}</div>
                {p.onOpen && <div className="text-muted">Click to open the shipment</div>}
              </>
            )
          )}
        </div>
      )}
    </>
  );
}
