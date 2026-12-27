// The control room (#835): the control tower as a wall display for a team screen. The globe with every shipment
// in motion and the radar's hot spots, large counts, the radar warnings, the decisions waiting across processes and a
// ticker of open exceptions, worst first. Everything is the kernel's live state, so it refreshes as events arrive;
// nothing here is counted a second way (kernel/controlroom.ts shapes it). Opened from the Tower
// and the command palette; Esc returns to the app. Loaded only when first opened.
// The globe is the Globe app's own WebGL scene; where WebGL does not start, a flat 2D map shows the same dots.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PROCESSES } from '@/kernel/processes';
import { processStatus } from '@/kernel/processstatus';
import { decisionsWaiting, type DecisionWaiting } from '@/kernel/exechome';
import { controlRoomModel, latLonOf, type TickerItem } from '@/kernel/controlroom';
import { route, setSeaPaths, whereIs } from '@/kernel/geo';
import { SEA_PATHS } from '@/assets/seapaths';
import { allLanes } from '@/kernel/lanes';
import { LOC, LOCATIONS } from '@/kernel/ref';
import { courseOf, riskReasons } from '@/kernel/arrivalsriver';
import { GlobeScene, type Head, type Pillar, type Ring, type Tone } from './globe/scene';
import { useUi } from './Shell';
import { useProcessFacts } from './useProcessFacts';
import { preferredDrawer, reducedMotion, tokenRgba } from './viz/particles';
import { drawLand } from './viz/coast';
import { placeBeside, type Box } from './viz3d/names';
import { markPath, traceMark, type MarkShape } from './markshape';
import { Btn, cx, useDialog } from './bits';
import { openStageWith } from './openStage';
import { sevDot } from './RadarBits';

setSeaPaths(SEA_PATHS);

const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const inH = (ms: number) => {
  const h = Math.round(ms / 3600_000);
  return h === 0 ? 'now' : h > 0 ? `in ${h} h` : `${-h} h ago`;
};

export function ControlRoom({ onClose }: { onClose: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const host = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const sc = useRef<GlobeScene | null>(null);
  const [mode, setMode] = useState<'3d' | '2d' | null>(null);
  const [wall, setWall] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);
  const still = useMemo(reducedMotion, []);
  const sim = k.workspace === 'sandbox';

  // the shared dialog behaviour: focus stays in the room, Esc returns to the app and to where the person was
  const root = useDialog<HTMLDivElement>(onClose);

  // the wall clock; the figures themselves follow the kernel as events arrive
  useEffect(() => {
    const id = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // --- figures
  const facts = useProcessFacts();
  const status = useMemo(() => new Map(PROCESSES.filter((d) => d.status === 'live').map((d) => [d.id, processStatus(d, facts)])), [facts]);
  const incidents = useMemo(() => k.radar?.incidents ?? [], [k.radar]);
  const model = useMemo(
    () => controlRoomModel({ exceptions: k.exceptions, incidents, decisions: decisionsWaiting(PROCESSES, status), now: k.now, refOf: (id) => k.shipments.get(id)?.plan.ref }),
    [k.exceptions, incidents, status, k.now, k.shipments],
  );

  // --- the globe: the Globe app's scene, or a flat map where WebGL does not start
  useEffect(() => {
    if (!host.current) return;
    if (preferredDrawer() === '2d') return setMode('2d');
    try {
      sc.current = new GlobeScene(host.current);
      setMode('3d');
    } catch {
      setMode('2d');
    }
    return () => {
      sc.current?.dispose();
      sc.current = null;
    };
  }, []);
  const reasons = useMemo(() => riskReasons(k.exceptions, incidents), [k.exceptions, incidents]);
  const heads = useMemo(() => {
    const out: Head[] = [];
    for (const s of k.shipments.values()) {
      if (s.actualDelivery && s.actualDelivery <= k.now) continue;
      const w = whereIs(s, k.now);
      if (!w) continue;
      const tone: Tone = courseOf(s, reasons);
      out.push({ id: s.id, pos: w.pos, tone, route: w.moving ? w.route : undefined, u: w.u });
    }
    return out;
  }, [k.shipments, k.now, reasons]);
  const tones = useMemo(() => ({ ok: heads.filter((h) => h.tone === 'ok').length, risk: heads.filter((h) => h.tone === 'risk').length, late: heads.filter((h) => h.tone === 'late').length }), [heads]);
  const pillars = useMemo(() => {
    const by = new Map<string, Pillar>();
    for (const l of k.radar?.levels ?? []) {
      if (l.kind === 'roll') continue;
      const tone: Pillar['tone'] = l.flagged ? 'incident' : l.excessH >= 8 ? 'raised' : 'calm';
      const rank = { calm: 0, raised: 1, incident: 2 };
      const cur = by.get(l.loc);
      if (!cur || rank[tone] > rank[cur.tone]) by.set(l.loc, { loc: l.loc, hours: Math.max(0, l.nowH), tone });
    }
    return [...by.values()];
  }, [k.radar]);
  const rings = useMemo(() => incidents.flatMap((i) => i.locs.map((loc): Ring => ({ loc, tone: i.severity === 'critical' ? 'critical' : 'high' }))), [incidents]);
  useEffect(() => {
    const s = sc.current;
    if (!s || mode !== '3d') return;
    s.clearLanes();
    for (const p of allLanes()) for (const l of p.legs) if (l.from !== l.to && LOC[l.from] && LOC[l.to]) s.addLane(route(l.from, l.to, l.mode));
  }, [mode]);
  useEffect(() => {
    if (mode !== '3d' || !sc.current) return;
    sc.current.setHeads(heads);
    sc.current.setPillars(pillars);
    sc.current.setRings(rings);
    sc.current.setSun(k.now);
    if (sc.current.static) sc.current.renderOnce();
  }, [mode, heads, pillars, rings, k.now]);

  // the flat map: the same dots over the coastlines on an equirectangular grid, in the design tokens
  useEffect(() => {
    const c = flat.current;
    if (mode !== '2d' || !c) return;
    const paint = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = Math.max(1, r.width * dpr);
      c.height = Math.max(1, r.height * dpr);
      const g = c.getContext('2d');
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, r.width, r.height);
      const css = (name: string, a = 1) => {
        const [R, G, B, A] = tokenRgba(c, name, a);
        return `rgba(${Math.round(R * 255)},${Math.round(G * 255)},${Math.round(B * 255)},${A})`;
      };
      // fit the places and the shipments, with a margin, keeping the map's proportions
      const pts = [...LOCATIONS.map((l) => ({ lat: l.lat, lon: l.lon })), ...heads.map((h) => latLonOf(h.pos))];
      const lat0 = Math.max(-80, Math.min(...pts.map((q) => q.lat)) - 8),
        lat1 = Math.min(80, Math.max(...pts.map((q) => q.lat)) + 8);
      const lon0 = Math.max(-180, Math.min(...pts.map((q) => q.lon)) - 10),
        lon1 = Math.min(180, Math.max(...pts.map((q) => q.lon)) + 10);
      const k = Math.min(r.width / (lon1 - lon0), r.height / (lat1 - lat0));
      const ox = (r.width - (lon1 - lon0) * k) / 2,
        oy = (r.height - (lat1 - lat0) * k) / 2;
      const xy = (lat: number, lon: number) => [ox + (lon - lon0) * k, oy + (lat1 - lat) * k] as const;
      // the land, kept inside the part of the canvas the map covers
      g.save();
      g.beginPath();
      g.rect(ox, oy, r.width - 2 * ox, r.height - 2 * oy);
      g.clip();
      g.fillStyle = css('--raise');
      g.strokeStyle = css('--faint', 0.6);
      g.lineWidth = 0.8;
      drawLand(g, (lon, lat) => xy(lat, lon));
      g.restore();
      g.strokeStyle = css('--line');
      g.lineWidth = 1;
      for (let lon = Math.ceil(lon0 / 10) * 10; lon <= lon1; lon += 10) {
        const [x] = xy(0, lon);
        g.beginPath();
        g.moveTo(x, oy);
        g.lineTo(x, r.height - oy);
        g.stroke();
      }
      for (let lat = Math.ceil(lat0 / 10) * 10; lat <= lat1; lat += 10) {
        const [, y] = xy(lat, 0);
        g.beginPath();
        g.moveTo(ox, y);
        g.lineTo(r.width - ox, y);
        g.stroke();
      }
      // the lane book, as straight joins between its places
      g.strokeStyle = css('--ai', 0.35);
      for (const p of allLanes())
        for (const l of p.legs) {
          const a = LOC[l.from],
            z = LOC[l.to];
          if (!a || !z || a === z) continue;
          const [x0, y0] = xy(a.lat, a.lon);
          const [x1, y1] = xy(z.lat, z.lon);
          g.beginPath();
          g.moveTo(x0, y0);
          g.lineTo(x1, y1);
          g.stroke();
        }
      g.font = '11px system-ui, sans-serif';
      for (const l of LOCATIONS) {
        const [x, y] = xy(l.lat, l.lon);
        g.fillStyle = css('--muted');
        g.fillRect(x - 2, y - 2, 4, 4);
      }
      // port names where they fit: those with a warning first, and none over another (#1153)
      const ports = LOCATIONS.filter((l) => l.kind === 'port');
      const warned = new Set(rings.map((q) => q.loc));
      const taken: Box[] = [];
      const placed: { text: string; at: [number, number] }[] = [];
      for (const l of [...ports.filter((q) => warned.has(q.id)), ...ports.filter((q) => !warned.has(q.id))]) {
        const [x, y] = xy(l.lat, l.lon);
        const text = l.name.replace(' (JNPT)', '');
        const at = placeBeside(taken, x, y, g.measureText(text).width + 2, 13, [0, 0, r.width, r.height]);
        if (!at) continue;
        placed.push({ text, at });
      }
      c.dataset.names = String(placed.length);
      for (const ring of rings) {
        const l = LOC[ring.loc];
        if (!l) continue;
        const [x, y] = xy(l.lat, l.lon);
        g.strokeStyle = css(ring.tone === 'critical' ? '--red' : '--amber');
        g.lineWidth = 2;
        traceMark(g, ring.tone === 'critical' ? 'diamond' : 'circle', x, y, 12);
        g.stroke();
      }
      const col = { ok: css('--ok'), risk: css('--amber'), late: css('--red') };
      // late last, so no other mark at the same place hides one
      for (const h of [...heads].sort((a, b) => Number(a.tone === 'late') - Number(b.tone === 'late'))) {
        const { lat, lon } = latLonOf(h.pos);
        const [x, y] = xy(lat, lon);
        g.fillStyle = col[h.tone];
        // late is a triangle, a little larger, so it is not told from at risk by its colour alone (#1537)
        traceMark(g, h.tone === 'late' ? 'triangle' : 'circle', x, y, h.tone === 'late' ? 3.6 : 3);
        g.fill();
      }
      // the names last, with a halo, so the shipments do not hide them
      g.lineJoin = 'round';
      g.lineWidth = 3;
      g.strokeStyle = css('--bg', 0.85);
      g.fillStyle = css('--ink', 0.85);
      for (const { text, at } of placed) {
        g.strokeText(text, at[0], at[1]);
        g.fillText(text, at[0], at[1]);
      }
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(c);
    return () => ro.disconnect();
  }, [mode, heads, rings]);

  const openTicker = (t: TickerItem) => {
    onClose();
    if (t.kind === 'radar') {
      ui.setRadarSel(t.id);
      ui.go('radar');
    } else {
      ui.setExcSel(t.id);
      ui.go('exceptions');
    }
  };
  const openDecision = (d: DecisionWaiting) => {
    onClose();
    void openStageWith(ui.go, d.route, d.click);
  };
  const fullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void root.current?.requestFullscreen?.().catch(() => {});
  };
  const moving = !still && model.ticker.length > 3;

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Control room"
      data-testid="control-room"
      className="scheme-dark fixed inset-0 z-[80] flex flex-col outline-none"
      style={{ background: '#03050a', color: 'var(--ink)' }}
    >
      <style>{`@keyframes cr-ticker { from { transform: translateX(0) } to { transform: translateX(-50%) } }`}</style>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-5 py-2.5">
        <span className="inline-block h-2.5 w-2.5 rounded-full bg-ok" style={still ? undefined : { animation: 'pulse-dot 2s infinite' }} aria-hidden />
        <h1 className="text-page font-semibold tracking-tight text-ink">Control room</h1>
        <span className="tnum text-section text-muted" data-testid="cr-clock">
          {clock(wall)} · live, refreshes as events arrive
        </span>
        {sim && (
          <span className="rounded-label bg-amberbg px-2 py-0.5 text-small text-amber" data-testid="cr-simulated">
            Sandbox: simulated shipments, not real results
          </span>
        )}
        <span className="ml-auto flex gap-2">
          <Btn kind="line" onClick={fullScreen}>
            Full screen
          </Btn>
          <Btn kind="line" onClick={onClose}>
            Exit (Esc)
          </Btn>
        </span>
      </header>
      <p className="sr-only">
        {model.summary}
      </p>

      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:overflow-hidden gap-0 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section aria-label="Network" className="relative min-h-[480px] overflow-hidden lg:min-h-0">
          <div ref={host} className="absolute inset-x-0 bottom-0 top-[150px] lg:top-0" aria-hidden />
          {mode === '2d' && <canvas ref={flat} className="absolute inset-x-0 bottom-0 top-[150px] h-[calc(100%-150px)] w-full lg:top-0 lg:h-full" aria-hidden data-testid="cr-flat-map" />}
          <div className="pointer-events-none absolute left-5 top-4">
            <dl className="flex flex-wrap gap-x-8 gap-y-2" data-testid="cr-counts">
              <Count label="Open exceptions" value={model.counts.open} />
              <Count label="Past the clock" value={model.counts.pastClock} tone={model.counts.pastClock ? 'text-red' : 'text-ok'} />
              <Count label="High or critical" value={model.counts.highOrCritical} tone={model.counts.highOrCritical ? 'text-amber' : undefined} />
              <Count label="Radar warnings" value={model.counts.radar} tone={model.counts.radar ? 'text-amber' : undefined} />
              <Count label="Decisions waiting" value={model.counts.decisions} />
            </dl>
          </div>
          <div className="pointer-events-none absolute bottom-3 left-5 flex flex-wrap items-center gap-x-4 text-small text-muted" data-testid="cr-legend">
            <Dot color={mode === '3d' ? '#3fe0c5' : 'var(--ok)'} label={`${tones.ok} on plan`} />
            <Dot color={mode === '3d' ? '#ffb648' : 'var(--amber)'} label={`${tones.risk} at risk or with an exception`} />
            <Dot color={mode === '3d' ? '#ff5b4a' : 'var(--red)'} label={`${tones.late} running late`} shape={mode === '3d' ? 'circle' : 'triangle'} />
            {mode === '2d' && rings.some((q) => q.tone === 'critical') && <Dot color="var(--red)" label="critical warning" shape="diamond" ring />}
            {mode === '2d' && rings.some((q) => q.tone !== 'critical') && <Dot color="var(--amber)" label="other warning" ring />}
            <span>{mode === '3d' ? 'Globe in WebGL' : mode === '2d' ? 'Flat map (2D)' : 'Starting the map…'}</span>
          </div>
        </section>

        <aside className="flex min-h-0 flex-col gap-3 border-line p-4 lg:overflow-y-auto lg:border-l" aria-label="Warnings and decisions">
          <section aria-label="Radar warnings">
            <h2 className="text-section font-semibold text-ink">Radar warnings</h2>
            {incidents.length ? (
              <ul className="mt-1 space-y-1">
                {incidents.slice(0, 6).map((i) => (
                  <li key={i.id}>
                    <button type="button" onClick={() => openTicker({ id: i.id, kind: 'radar', severity: i.severity, title: i.title, where: i.place, pastClock: false, at: i.startedAt })} className="flex w-full items-start gap-2 rounded-control border border-line px-2.5 py-1.5 text-left text-body hover:bg-hover">
                      <span className={cx('mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full', sevDot(i.severity))} aria-hidden />
                      <span>
                        {i.title}
                        <span className="tnum block text-small text-muted">
                          {i.severity} · +{Math.round(i.excessH)} h over normal · {i.affected.length} shipments
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-body text-ok">No radar warning now.</p>
            )}
          </section>
          <section aria-label="Decisions waiting">
            <h2 className="text-section font-semibold text-ink">Decisions waiting</h2>
            {model.decisions.length ? (
              <ul className="mt-1 space-y-1" data-testid="cr-decisions">
                {model.decisions.slice(0, 8).map((d) => (
                  <li key={`${d.processId}:${d.stageId}`}>
                    <button type="button" onClick={() => openDecision(d)} className="flex w-full items-center gap-3 rounded-control border border-line px-2.5 py-1.5 text-left text-body hover:bg-hover">
                      <span className={cx('tnum min-w-[2.5ch] text-page font-semibold', d.waiting ? 'text-ink' : 'text-red')}>{d.waiting || d.overdue}</span>
                      <span>
                        {d.stage}
                        <span className="block text-small text-muted">
                          {d.process}
                          {d.waiting ? ` · ${d.waiting} waiting` : ''}
                          {d.overdue ? ` · ${d.overdue} overdue` : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-body text-ok">No process has a decision waiting.</p>
            )}
          </section>
        </aside>
      </div>

      <section aria-label="Exceptions ticker" className="flex items-center gap-3 border-t border-line px-4 py-2" data-testid="cr-ticker">
        <h2 className="shrink-0 text-small font-semibold text-muted">Worst first</h2>
        <div className={cx('min-w-0 flex-1', moving ? 'overflow-hidden' : 'overflow-x-auto')}>
          {model.ticker.length ? (
            <ul className="flex w-max gap-2 hover:[animation-play-state:paused] focus-within:[animation-play-state:paused]" style={moving ? { animationName: 'cr-ticker', animationDuration: `${Math.max(30, model.ticker.length * 5)}s`, animationTimingFunction: 'linear', animationIterationCount: 'infinite', animationPlayState: paused ? 'paused' : undefined } : undefined}>
              {(moving ? [...model.ticker, ...model.ticker] : model.ticker).map((t, i) => (
                <li key={`${t.id}:${i}`} aria-hidden={i >= model.ticker.length || undefined}>
                  <button type="button" tabIndex={i >= model.ticker.length ? -1 : undefined} onClick={() => openTicker(t)} className="flex items-center gap-2 whitespace-nowrap rounded-control border border-line px-2.5 py-1 text-body hover:bg-hover">
                    <span className={cx('inline-block h-2 w-2 rounded-full', sevDot(t.severity))} aria-hidden />
                    <span className="font-medium">{t.kind === 'radar' ? 'Radar' : t.where}</span>
                    <span>{t.title}</span>
                    <span className={cx('tnum text-small', t.pastClock ? 'text-red' : 'text-muted')}>{t.kind === 'radar' ? t.where : t.pastClock ? 'past the clock' : `clock ${inH(t.at - k.now)}`}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body text-ok">No open exception.</p>
          )}
        </div>
        {!still && model.ticker.length > 3 && (
          <button type="button" aria-pressed={paused} onClick={() => setPaused(!paused)} className="h-7 shrink-0 rounded-control border border-line px-2.5 text-small hover:bg-hover">
            {paused ? 'Move the ticker' : 'Pause the ticker'}
          </button>
        )}
      </section>
    </div>
  );
}

/** Larger than the type scale on purpose: read from across a room, on a wall screen. */
function Count({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="mt-1 text-body text-muted">{label}</dt>
      <dd className={cx('tnum text-[40px] font-semibold leading-none', tone ?? 'text-ink')}>
        {value.toLocaleString('en-IN')}
      </dd>
    </div>
  );
}

/** The swatch matches the drawing: the globe's own colours in 3D, the tokens on the flat map. */
function Dot({ color, label, shape = 'circle', ring }: { color: string; label: string; shape?: MarkShape; ring?: boolean }) {
  const p = { fill: ring ? 'none' : color, stroke: ring ? color : 'none', strokeWidth: 1.75 };
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg width={14} height={14} viewBox="-7 -7 14 14" data-shape={shape} aria-hidden>
        {shape === 'circle' ? <circle r={4.6} {...p} /> : <path d={markPath(shape, 4)} strokeLinejoin="round" {...p} />}
      </svg>
      {label}
    </span>
  );
}
