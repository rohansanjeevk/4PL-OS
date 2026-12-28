import { DocksView } from './Docks';
import { PartnersView } from './Partners';
import { WarehouseView } from './Warehouse';
import { LaneMap, LiveMap, Loading, SupplierRisk } from './screens';
import { Fragment, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { LOC, LOCATIONS, CLIENT } from '@/kernel/ref';
import type { LegState, ShipmentState } from '@/kernel/types';
import { isLate } from '@/kernel/sla';
import { predictedAt } from '@/kernel/projector';
import { cx } from './bits';
import { DOT_SHAPE, markPath } from './markshape';
import { TabRow, usePathTabs } from './paths';
import { MasterData } from './Setup';
import { signedH } from './format';
import type { OdPick } from './OdMatrix';

// Risk & resilience (#723), loaded with its tab. Local lazy, not screens.tsx: a screens.tsx entry would owe a
// Network tour step in ui/apptours.ts, which #631 is editing; the tour step follows after #631 merges (#751).
const RiskResilience = lazy(() => import('./RiskResilience').then((m) => ({ default: m.RiskResilience })));
// Origin to destination (#1079), beside the lanes map and loaded when it is opened
const OdMatrix = lazy(() => import('./OdMatrix').then((m) => ({ default: m.OdMatrix })));
const WarehouseCustomers = lazy(() => import('./WarehouseCustomers').then((m) => ({ default: m.WarehouseCustomers })));

interface Box {
  lon0: number;
  lon1: number;
  lat0: number;
  lat1: number;
}
const GLOBAL: Box = { lon0: -78, lon1: 126, lat0: -2, lat1: 58 };
const INDIA: Box = { lon0: 66, lon1: 84, lat0: 9, lat1: 31 };

function legWindow(s: ShipmentState, l: LegState): [number, number] {
  const ms = l.milestones;
  const dep = ms.find((m) => m.code === 'DEPARTED') ?? ms[0];
  const arr = ms.find((m) => m.code === 'ARRIVED') ?? ms[ms.length - 1];
  return [predictedAt(s, dep), predictedAt(s, arr)];
}

/** The map tab's sketch, shown only where map graphics cannot start; the live map is ui/LiveMap.tsx (#845). */
function NetworkMap() {
  const k = useKernel();
  const ui = useUi();
  const [focus, setFocus] = useState<'global' | 'india'>('global');
  const [hover, setHover] = useState<string | null>(null);
  const exc = useMemo(() => new Set(k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged').map((x) => x.shipmentId)), [k.exceptions]);
  const active = k.list.filter((s) => !s.actualDelivery);
  const box = focus === 'global' ? GLOBAL : INDIA;
  const hs = hover ? k.shipments.get(hover) : null;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-panel px-3 py-2">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line">
          {(['global', 'india'] as const).map((f) => (
            <button key={f} onClick={() => setFocus(f)} className={cx('h-[26px] px-2.5 text-[12px]', focus === f ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {f === 'global' ? 'Trade lanes' : 'India domestic'}
            </button>
          ))}
        </div>
        <span className="flex items-center gap-1.5 text-[12px] text-muted">
          <i className="inline-block h-2 w-2 rounded-full bg-ink/60" /> on plan
        </span>
        <span className="flex items-center gap-1.5 text-[12px] text-muted">
          <i className="inline-block h-2 w-2 rounded-full bg-amber" /> late
        </span>
        <span className="flex items-center gap-1.5 text-[12px] text-muted">
          <i className={cx('inline-block h-2 w-2 rounded-full bg-red', DOT_SHAPE.triangle)} /> open exception
        </span>
        <span className="ml-auto text-[12px] text-muted">Positions are estimated from milestones; road legs use the latest GPS ping. Schematic projection, not a basemap.</span>
      </div>
      <div className="relative min-h-0 flex-1">
        <MapSvg box={box} active={active} exc={exc} onPick={(id) => ui.select(id)} onHover={setHover} now={k.now} />
        {hs && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-[4px] border border-line bg-raise px-3 py-2 text-[12.5px] shadow-md">
            <div className="mono font-semibold">{hs.plan.ref}</div>
            <div className="text-muted">
              {CLIENT[hs.plan.clientId]?.short} · {LOC[hs.plan.origin]?.name} → {LOC[hs.plan.destination]?.name}
            </div>
            <div>
              {hs.status} · <span className={isLate(hs) ? 'text-amber' : ''}>{signedH(hs.driftH)}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function MapSvg({ box, active, exc, onPick, onHover, now }: { box: Box; active: ShipmentState[]; exc: Set<string>; onPick: (id: string) => void; onHover: (id: string | null) => void; now: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 520 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = size;
  const pad = 28;
  // keep aspect: scale to fit using cos(midLat) correction
  const midLat = ((box.lat0 + box.lat1) / 2) * (Math.PI / 180);
  const spanX = (box.lon1 - box.lon0) * Math.cos(midLat);
  const spanY = box.lat1 - box.lat0;
  const sc = Math.min((w - 2 * pad) / spanX, (h - 2 * pad) / spanY);
  const ox = (w - spanX * sc) / 2;
  const oy = (h - spanY * sc) / 2;
  const X = (lon: number) => ox + (lon - box.lon0) * Math.cos(midLat) * sc;
  const Y = (lat: number) => oy + (box.lat1 - lat) * sc;

  // a leg to a place the catalogue no longer lists (removed under Master data) cannot be placed: leave it off
  // rather than stop the screen (#452)
  const placed = active.flatMap((s) => {
    const l = s.legs.find((x) => x.seq === s.currentLeg);
    const A = l && LOC[l.from],
      B = l && LOC[l.to];
    return l && A && B ? [{ s, l, A, B }] : [];
  });
  const lanes = placed.map(({ s, l, A, B }) => {
    const ax = X(A.lon),
      ay = Y(A.lat),
      bx = X(B.lon),
      by = Y(B.lat);
    const dx = bx - ax,
      dy = by - ay;
    const curve = l.mode === 'ocean' || l.mode === 'air' ? 0.2 : 0.04;
    const cxp = (ax + bx) / 2 - dy * curve,
      cyp = (ay + by) / 2 + dx * curve;
    let p: number;
    let px: number, py: number;
    if (s.position && l.mode === 'road') {
      px = X(s.position.lon);
      py = Y(s.position.lat);
    } else {
      const [t0, t1] = legWindow(s, l);
      p = Math.max(0, Math.min(1, (now - t0) / Math.max(1, t1 - t0)));
      if (l.mode === 'warehouse') p = 0;
      px = (1 - p) ** 2 * ax + 2 * (1 - p) * p * cxp + p * p * bx;
      py = (1 - p) ** 2 * ay + 2 * (1 - p) * p * cyp + p * p * by;
    }
    const tone = exc.has(s.id) ? 'var(--red)' : isLate(s) ? 'var(--amber)' : 'var(--ink)';
    return { s, l, d: `M${ax} ${ay}Q${cxp} ${cyp} ${bx} ${by}`, px, py, tone };
  });

  const inBox = (lon: number, lat: number) => lon >= box.lon0 - 1 && lon <= box.lon1 + 1 && lat >= box.lat0 - 1 && lat <= box.lat1 + 1;
  const grid: number[] = [];
  for (let g = Math.ceil(box.lon0 / 10) * 10; g <= box.lon1; g += box === INDIA ? 5 : 20) grid.push(g);
  const gridLat: number[] = [];
  for (let g = Math.ceil(box.lat0 / 10) * 10; g <= box.lat1; g += box === INDIA ? 5 : 20) gridLat.push(g);
  const used = new Set(active.flatMap((s) => s.legs.flatMap((l) => [l.from, l.to])));

  return (
    <div ref={ref} className="absolute inset-0">
      <svg width={w} height={h} role="img" aria-label="Map of active shipments on their current legs">
        <g stroke="var(--line2)" strokeWidth="1">
          {grid.map((g) => (
            <line key={`x${g}`} x1={X(g)} x2={X(g)} y1={Y(box.lat1)} y2={Y(box.lat0)} />
          ))}
          {gridLat.map((g) => (
            <line key={`y${g}`} y1={Y(g)} y2={Y(g)} x1={X(box.lon0)} x2={X(box.lon1)} />
          ))}
        </g>
        <g fill="none" strokeWidth="1.2">
          {lanes.map((ln) => (
            <path key={ln.s.id} d={ln.d} stroke={ln.tone} strokeOpacity={ln.tone === 'var(--ink)' ? 0.18 : 0.45} />
          ))}
        </g>
        <g>
          {LOCATIONS.filter((l) => inBox(l.lon, l.lat) && used.has(l.id)).map((l) => (
            <g key={l.id}>
              <rect x={X(l.lon) - 3} y={Y(l.lat) - 3} width={6} height={6} fill="var(--panel)" stroke="var(--muted)" />
              {(box === INDIA || l.country !== 'IN') && !(box === GLOBAL && (l.kind === 'customer' || l.id === 'FRA' || l.id === 'DXB')) && (
                <text x={X(l.lon) + (X(l.lon) > w - 80 ? -6 : 6)} y={Y(l.lat) - 5} textAnchor={X(l.lon) > w - 80 ? 'end' : 'start'} fontSize="11" fill="var(--muted)">
                  {box === INDIA ? l.name : l.name.replace(' airport', '')}
                </text>
              )}
            </g>
          ))}
        </g>
        {box === GLOBAL && w >= 500 && (
          <text x={X(76) - 40} y={Y(23.5)} fontSize="12" fontWeight="600" fill="var(--muted)">
            India
          </text>
        )}
        <g>
          {lanes.map((ln) => (
            <Fragment key={ln.s.id}>
            {ln.tone === 'var(--red)' && <path d={markPath('triangle', 4.5)} transform={`translate(${ln.px} ${ln.py})`} fill={ln.tone} stroke="var(--bg)" strokeWidth="1.2" pointerEvents="none" />}
            {/* an open exception's circle is clear: the triangle is what is seen, this is what the pointer meets */}
            <circle
              cx={ln.px}
              cy={ln.py}
              r={ln.tone === 'var(--ink)' ? 3.5 : 4.5}
              fill={ln.tone}
              fillOpacity={ln.tone === 'var(--ink)' ? 0.7 : ln.tone === 'var(--red)' ? 0 : 1}
              stroke={ln.tone === 'var(--red)' ? 'transparent' : 'var(--bg)'}
              strokeWidth="1.2"
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => onHover(ln.s.id)}
              onMouseLeave={() => onHover(null)}
              onClick={() => onPick(ln.s.id)}
            >
              <title>{ln.s.plan.ref}</title>
            </circle>
            </Fragment>
          ))}
        </g>
      </svg>
    </div>
  );
}

/** The lanes two ways: drawn on the map, or counted by where freight starts and ends. */
function Lanes() {
  const [view, setView] = useState<'map' | 'od'>('map');
  const [picked, setPicked] = useState<OdPick | null>(null);
  return (
    <div className="flex h-full flex-col">
      <div role="group" aria-label="Lanes view" className="flex gap-1 border-b border-line bg-panel px-5 py-1.5">
        {([['map', 'On the map'], ['od', 'Origin to destination']] as const).map(([v, l]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={cx('min-h-7 rounded-control px-2.5 text-body', view === v ? 'bg-sel font-medium text-ink' : 'text-muted hover:bg-hover hover:text-ink')}>
            {l}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{view === 'map' ? <Loading key="map"><LaneMap selection={picked} onClear={() => setPicked(null)} /></Loading> : <Loading key="od"><OdMatrix picked={picked} onPick={setPicked} onMap={() => setView('map')} /></Loading>}</div>
    </div>
  );
}

export function Network() {
  const k = useKernel();
  const [tab, setTab] = useState<'map' | 'lanes' | 'master' | 'docks' | 'partners' | 'warehouse' | 'storage' | 'suppliers' | 'risk'>('map');
  const added = k.customRef.clients.length + k.customRef.parties.length + k.customRef.locations.length + k.customRef.lanes.length;
  const tabs = [
    ['map', 'Map'],
    ['lanes', 'Lanes map'],
    ['master', `Master data${added ? ` (${added} added)` : ''}`],
    ['docks', 'Docks'],
    ['warehouse', 'Warehouse twin'],
    ['storage', 'Warehouse for customers'],
    ['partners', `Partners${k.blockedCarriers.size ? ` (${k.blockedCarriers.size} blocked)` : ''}`],
    ['suppliers', `Supplier risk${k.supplyRisk.lines.length ? ` (${k.supplyRisk.lines.length} lines)` : ''}`],
    ['risk', 'Risk & resilience'],
  ] as const;
  // the path in view keeps its tabs in front and the rest behind "More" (#729)
  const split = usePathTabs('network', tabs.map(([id]) => id), tab, setTab);
  return (
    <div className="flex h-full flex-col">
      <TabRow name="Network views" tabs={tabs} more={split.more} open={tab} onTab={setTab} />
      {/* keyed, so a tab whose file did not load does not take the next tab down with it */}
      <div className="min-h-0 flex-1">{tab === 'map' ? <Loading key="map"><LiveMap sketch={<NetworkMap />} /></Loading> : tab === 'lanes' ? <Lanes key="lanes" /> : tab === 'docks' ? <DocksView /> : tab === 'partners' ? <PartnersView /> : tab === 'suppliers' ? <Loading key="suppliers"><SupplierRisk /></Loading> : tab === 'risk' ? <Loading key="risk"><RiskResilience /></Loading> : tab === 'warehouse' ? <WarehouseView /> : tab === 'storage' ? <Loading key="storage"><WarehouseCustomers /></Loading> : <MasterData />}</div>
    </div>
  );
}
