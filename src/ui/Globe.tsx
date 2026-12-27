import { useEffect, useMemo, useRef, useState } from 'react';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import { useUi } from './Shell';
import { GlobeScene, type Head, type LabelOut, type Pillar, type Ring, type Tone } from './globe/scene';
import { route, setSeaPaths, whereIs, type Route } from '@/kernel/geo';
import { SEA_PATHS } from '@/assets/seapaths';
import { project } from '@/kernel/projector';
import { computeRadar, type Incident, type RadarState } from '@/kernel/radar';
import { allLanes } from '@/kernel/lanes';
import { CLIENT, LOC, LOCATIONS } from '@/kernel/ref';
import { shipSla } from '@/kernel/sla';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Waiting } from './bits';
import { abs, signedH } from './format';
import { openTab } from './paths';
import { SimTrigger, Spark, sevDot } from './RadarBits';
import { useDemoCmd } from './demoBus';
import { MEASURE, buildRows } from '@/kernel/metrics';
import { HEAT_MEASURES, HEAT_NONE, HEAT_RAMP, MIN_LANE_N, laneHeat } from '@/kernel/laneheat';
import { GlobeNews, NEWS_NAME, useWorldNews } from './GlobeNews';

// sea lanes follow the route table's paths (#446), loaded with this screen
setSeaPaths(SEA_PATHS);

const H = 3600_000;
const SPAN_H = 14 * 24;
const STEP_H = 6;
const glass = { background: 'color-mix(in srgb, var(--panel) 80%, transparent)', backdropFilter: 'blur(10px)' } as const;

export function Globe() {
  const k = useKernel();
  const ui = useUi();
  const host = useRef<HTMLDivElement>(null);
  const sc = useRef<GlobeScene | null>(null);
  const labels = useRef(new Map<string, HTMLSpanElement>());
  const [fail, setFail] = useState(false);
  const [offH, setOffH] = useState(0); // hours back from now; 0 = live
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [incSel, setIncSel] = useState<string | null>(null);
  const [showTrigger, setShowTrigger] = useState(false);
  const live = offH === 0;
  // lane heatmap (#210): lanes coloured by a measure over a period
  const [heatM, setHeatM] = useState('');
  const [heatDays, setHeatDays] = useState(90);
  const [laneHover, setLaneHover] = useState<{ key: string; x: number; y: number } | null>(null);
  const [laneSel, setLaneSel] = useState<string | null>(null);
  const t = live ? k.now : k.now - offH * H;
  // world news from GDELT (#534), on or off
  const [newsOn, setNewsOn] = useState(true);
  const [newsSel, setNewsSel] = useState<string | null>(null);
  const news = useWorldNews();

  // --- scene lifecycle
  useEffect(() => {
    if (!host.current) return;
    let scene: GlobeScene;
    try {
      scene = new GlobeScene(host.current);
    } catch {
      setFail(true);
      return;
    }
    sc.current = scene;
    return () => {
      scene.dispose();
      sc.current = null;
    };
  }, []);
  // the lanes of this workspace's lane book: the sample lanes in the sandbox, the team's own in live
  const laneKey = allLanes()
    .map((l) => l.legs.map((x) => `${x.mode}:${x.from}:${x.to}`).join(','))
    .join('|');
  useEffect(() => {
    const scene = sc.current;
    if (!scene) return;
    scene.clearLanes();
    for (const p of allLanes()) for (const l of p.legs) if (l.from !== l.to && LOC[l.from] && LOC[l.to]) scene.addLane(route(l.from, l.to, l.mode));
  }, [laneKey, fail]);

  // --- what the world looked like at t
  const own = useMemo(() => (live ? k.shipments : project(k.events, Date.now(), t)), [live, k.shipments, k.events, t]);
  const [past, setPast] = useState<RadarState | null>(null);
  useEffect(() => {
    if (live || !k.radarIndex) return setPast(null);
    const id = setTimeout(() => setPast(computeRadar(k.radarIndex!, [...own.values()], t, true, false)), playing ? 0 : 90);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, t, k.radarIndex]);
  const radar = live ? k.radar : past;
  const incidents = radar?.incidents ?? [];
  const inc = incidents.find((i) => i.id === incSel) ?? null;

  const excOpen = useMemo(() => new Set(k.exceptions.filter((x) => x.state === 'open' || x.state === 'acknowledged').map((x) => x.shipmentId)), [k.exceptions]);
  const atRisk = useMemo(() => {
    const m = new Set<string>();
    for (const i of incidents) for (const a of i.affected) if (!a.alreadyLate) m.add(a.sid);
    return m;
  }, [incidents]);

  const heads = useMemo(() => {
    const out: (Head & { s: ShipmentState })[] = [];
    const focus = inc ? new Set(inc.affected.map((a) => a.sid)) : null;
    for (const s of own.values()) {
      if (s.actualDelivery && s.actualDelivery <= t) continue;
      const w = whereIs(s, t);
      if (!w) continue;
      const late = s.driftH > shipSla(s).etaDriftH;
      const tone: Tone = late ? 'late' : atRisk.has(s.id) || (live && excOpen.has(s.id)) ? 'risk' : 'ok';
      out.push({ id: s.id, pos: w.pos, tone, route: w.moving ? w.route : undefined, u: w.u, dim: focus ? !focus.has(s.id) : false, s });
    }
    return out;
  }, [own, t, atRisk, excOpen, live, inc]);

  const netPos = useMemo(() => {
    if (!k.panel) return [];
    const out = [];
    for (const s of k.panel.ships) {
      const w = whereIs(s, t);
      if (w?.moving) out.push(w.pos);
    }
    return out;
  }, [k.panel, t]);

  const pillars = useMemo(() => {
    const by = new Map<string, Pillar>();
    for (const l of radar?.levels ?? []) {
      if (l.kind === 'roll') continue;
      const tone: Pillar['tone'] = l.flagged ? 'incident' : l.excessH >= 8 ? 'raised' : 'calm';
      const cur = by.get(l.loc);
      const rank = { calm: 0, raised: 1, incident: 2 };
      if (!cur || rank[tone] > rank[cur.tone] || (rank[tone] === rank[cur.tone] && l.nowH > cur.hours)) by.set(l.loc, { loc: l.loc, hours: Math.max(0, l.nowH), tone });
    }
    return [...by.values()];
  }, [radar]);

  const rings = useMemo(() => {
    const out: Ring[] = [];
    for (const i of incidents) for (const l of i.locs) out.push({ loc: l, tone: i.severity === 'critical' ? 'critical' : 'high' });
    for (const o of k.overlays) if (o.start <= t && o.end > t && !out.some((r) => r.loc === o.loc)) out.push({ loc: o.loc, tone: 'sim' });
    return out;
  }, [incidents, k.overlays, t]);

  // --- push data into the scene
  useEffect(() => {
    sc.current?.setHeads(heads);
    if (sc.current?.static) sc.current.renderOnce();
  }, [heads]);
  useEffect(() => sc.current?.setNetwork(netPos), [netPos]);
  useEffect(() => sc.current?.setPillars(pillars), [pillars]);
  useEffect(() => sc.current?.setRings(rings), [rings]);
  useEffect(() => sc.current?.setNews(news.places.map((p) => ({ loc: p.placeId, n: p.n, spike: !!p.spike, sel: p.placeId === newsSel }))), [news.places, newsSel, fail]);
  useEffect(() => sc.current?.showNews(newsOn), [newsOn, fail]);
  useEffect(() => sc.current?.setSun(t), [t]);
  // places the team adds or moves appear without a reload
  const placesKey = LOCATIONS.map((l) => `${l.id}:${l.lat}:${l.lon}`).join('|');
  useEffect(() => sc.current?.setPlaces(), [placesKey]);
  useEffect(() => {
    const s = ui.selected ? own.get(ui.selected) : null;
    if (!s) return sc.current?.setSelected([]);
    const routes: Route[] = s.legs.filter((l) => l.from !== l.to).map((l) => route(l.from, l.to, l.mode));
    sc.current?.setSelected(routes, heads.find((h) => h.id === s.id)?.tone ?? 'ok');
  }, [ui.selected, own, heads]);

  // --- labels: placed by the scene every frame, decluttered by priority
  const priority = useMemo(() => {
    const hot = new Set(rings.map((r) => r.loc));
    const rank = (id: string) => (hot.has(id) ? 0 : LOC[id].kind === 'port' ? 1 : LOC[id].kind === 'airport' ? 2 : 3);
    return { order: [...LOCATIONS].sort((a, b) => rank(a.id) - rank(b.id)).map((l) => l.id), hot };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rings, placesKey]);
  useEffect(() => {
    const scene = sc.current;
    if (!scene) return;
    scene.onFrame = (out: LabelOut[], dist: number) => {
      const pos = new Map(out.map((o) => [o.id, o]));
      const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
      for (const id of priority.order) {
        const el = labels.current.get(id);
        const o = pos.get(id);
        if (!el || !o) continue;
        const hot = priority.hot.has(id);
        const wpx = (el.textContent?.length ?? 8) * 6.3 + 16;
        const box = { x0: o.x + 6, x1: o.x + 6 + wpx, y0: o.y - 9, y1: o.y + 9 };
        const clash = placed.some((p) => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0);
        const inView = o.x > 4 && o.y > 4 && o.x + wpx < (host.current?.clientWidth ?? 1e4) - 4 && o.y < (host.current?.clientHeight ?? 1e4) - 4;
        const show = o.visible && inView && !clash && (hot || dist < 4.2 || LOC[id].kind === 'port');
        el.style.opacity = show ? '1' : '0';
        if (show) {
          el.style.transform = `translate(${Math.round(o.x + 8)}px, ${Math.round(o.y - 9)}px)`;
          placed.push(box);
        }
      }
    };
    return () => {
      scene.onFrame = null;
    };
  }, [priority]);

  // --- replay
  useEffect(() => {
    if (!playing) return;
    const iv = setInterval(() => {
      setOffH((v) => {
        if (v <= STEP_H) {
          setPlaying(false);
          return 0;
        }
        return v - STEP_H;
      });
    }, 260);
    return () => clearInterval(iv);
  }, [playing]);

  const inMotion = heads.filter((h) => h.route).length;
  const nLate = heads.filter((h) => h.tone === 'late').length;
  const nRisk = heads.filter((h) => h.tone === 'risk').length;
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const heatRows = useMemo(() => (heatM ? buildRows({ from: k.now - heatDays * 864e5, to: k.now }, k.shipments.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf) : []), [heatM, heatDays, k.now, k.shipments, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const heat = useMemo(() => (heatM ? laneHeat(heatRows, heatM) : null), [heatRows, heatM]);
  const laneBy = useMemo(() => new Map((heat?.lanes ?? []).map((l) => [l.key, l])), [heat]);
  useEffect(() => {
    if (!sc.current) return;
    if (!heat) return sc.current.setHeat(null);
    sc.current.setHeat([...heat.lanes].reverse().map((l) => ({ key: l.key, route: route(l.from, l.to, l.mode), color: l.step == null ? HEAT_NONE : HEAT_RAMP[l.step], hot: l.key === laneSel || l.key === laneHover?.key })));
  }, [heat, laneSel, laneHover?.key]);
  const laneName = (l: { from: string; to: string; mode: string }) => `${LOC[l.from]?.name ?? l.from} → ${LOC[l.to]?.name ?? l.to} (${l.mode})`;
  const fmtCell = (id: string, c: { value: number | null; lo?: number; hi?: number }) => (c.value == null ? 'no value' : `${MEASURE[id].format(c.value)}${c.lo != null && c.hi != null ? ` (${MEASURE[id].format(c.lo)} to ${MEASURE[id].format(c.hi)})` : ''}`);
  const selLane = laneSel ? laneBy.get(laneSel) : undefined;
  const selRows = useMemo(() => (selLane ? heatRows.filter((r) => selLane.sids.includes(r.id)) : []), [selLane, heatRows]);
  const hs = hover ? own.get(hover.id) : null;
  const wide = typeof window !== 'undefined' && window.innerWidth >= 900;
  useEffect(() => sc.current?.setInset(wide ? 330 : 0), [wide]);

  useDemoCmd<{ loc: string }>('globe-focus', ({ loc }) => {
    const l = LOC[loc];
    if (!l) return;
    setOffH(0);
    setPlaying(false);
    const hit = incidents.find((i) => i.locs.includes(loc));
    if (hit) setIncSel(hit.id);
    setTimeout(() => sc.current?.flyTo(l.lat, l.lon, 2.6), 250);
  });
  const focusIncident = (i: Incident) => {
    setIncSel(i.id === incSel ? null : i.id);
    const l = i.locs[0] ? LOC[i.locs[0]] : null;
    if (l) sc.current?.flyTo(l.lat, l.lon, 2.6);
  };

  return (
    <div className="scheme-dark relative h-full overflow-hidden" style={{ background: '#03050a', color: 'var(--ink)' }} data-testid="globe">
      <div
        ref={host}
        className="absolute inset-0"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const id = sc.current?.pick(e.clientX - r.left, e.clientY - r.top) ?? null;
          setHover(id ? { id, x: e.clientX - r.left, y: e.clientY - r.top } : null);
          const lane = !id && heat ? (sc.current?.pickLane(e.clientX - r.left, e.clientY - r.top) ?? null) : null;
          setLaneHover(lane ? { key: lane, x: e.clientX - r.left, y: e.clientY - r.top } : null);
        }}
        onPointerLeave={() => (setHover(null), setLaneHover(null))}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const id = sc.current?.pick(e.clientX - r.left, e.clientY - r.top);
          if (id) return ui.select(id);
          const lane = heat ? sc.current?.pickLane(e.clientX - r.left, e.clientY - r.top) : null;
          if (lane) setLaneSel(lane);
        }}
        style={{ cursor: hover || laneHover ? 'pointer' : 'grab' }}
      />
      {fail && <div className="absolute inset-0 grid place-items-center p-8 text-center text-muted">This browser could not start 3D graphics. The Network app shows the same shipments on a flat map.</div>}

      {/* place labels */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {LOCATIONS.map((l) => {
          const lv = pillars.find((p) => p.loc === l.id);
          const hot = priority.hot.has(l.id);
          return (
            <span
              key={l.id}
              data-testid="globe-label"
              ref={(el) => {
                if (el) labels.current.set(l.id, el);
                else labels.current.delete(l.id);
              }}
              className={cx('absolute left-0 top-0 whitespace-nowrap rounded-[3px] px-1 text-[11px] leading-[18px] opacity-0 transition-opacity', hot ? 'font-semibold text-white' : 'text-[#b9c8e6]')}
              style={hot ? { background: 'rgba(190,40,30,.78)' } : { textShadow: '0 0 4px #03050a, 0 0 2px #03050a' }}
            >
              {l.name.replace(' consignee', '').replace(' (JNPT)', '')}
              {hot && lv ? ` +${Math.round(lv.hours)} h` : ''}
            </span>
          );
        })}
      </div>

      {/* headline */}
      <div className="pointer-events-none absolute left-0 top-0 h-[190px] w-[620px] max-w-full" style={{ background: 'radial-gradient(ellipse at 0% 0%, rgba(3,5,10,.92) 0%, rgba(3,5,10,.6) 45%, transparent 72%)' }} />
      <div className="pointer-events-none absolute left-4 top-3 max-w-[min(520px,calc(100%-32px))] md:max-w-[min(520px,calc(100%-362px))]">
        <div className="flex items-center gap-2 text-[12px] text-muted">
          <span className={cx('inline-block h-2 w-2 rounded-full', live ? 'bg-ok' : 'bg-amber')} style={live ? { animation: 'pulse-dot 2s infinite' } : undefined} />
          {live ? 'Live' : 'Replay'} · {abs(t)}
        </div>
        <h1 className="mt-0.5 text-[22px] font-semibold leading-tight text-white">{incidents.length ? `${incidents.length} ${incidents.length === 1 ? 'disruption' : 'disruptions'} on the network` : radar && !radar.journeys ? 'Nothing on the network yet' : 'The network is running normally'}</h1>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
          {(
            [
              ['Tracked in motion', inMotion, ''],
              ['Heading into trouble', nRisk, nRisk ? 'text-amber' : ''],
              ['Running late', nLate, nLate ? 'text-red' : ''],
              ['Network journeys sensed', (k.panel?.ships.length ?? 0).toLocaleString('en-IN'), ''],
            ] as const
          ).map(([l, v, c]) => (
            <div key={l}>
              <div className={cx('tnum text-[20px] font-semibold leading-none', c || 'text-white')}>{v}</div>
              <div className="mt-0.5 text-[11.5px] text-muted">{l}</div>
            </div>
          ))}
        </div>
      </div>

      {own.size === 0 && live && (
        <div className="absolute left-4 top-[150px] max-w-[330px] rounded-[5px] border border-line px-3 py-2 text-[12.5px]" style={glass}>
          {k.canSimulate ? (
            <>
              You are seeing the wider network only. To put your own freight on the globe,{' '}
              <button className="text-ai underline" onClick={() => ui.go('data')}>
                generate simulated shipments
              </button>
              .
            </>
          ) : (
            <>
              None of your freight is moving yet. To put it on the globe,{' '}
              <button className="text-ai underline" onClick={() => (openTab('intake', 'connect'), ui.go('intake'))}>
                bring in your shipments
              </button>
              .
            </>
          )}
        </div>
      )}

      {/* lane heatmap controls and legend (#210) */}
      <div className="absolute bottom-[68px] left-4 w-[350px] max-w-[calc(100%-2rem)] rounded-[5px] border border-line px-3 py-2 text-[12px]" style={glass} aria-label="Lane colours">
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap text-muted">Colour lanes by</span>
          <select className="h-6 min-w-0 flex-1 rounded-[4px] border border-line bg-transparent px-1 text-[12px]" value={heatM} onChange={(e) => (setHeatM(e.target.value), setLaneSel(null))} aria-label="Colour lanes by">
            <option value="">Nothing</option>
            {HEAT_MEASURES.filter((id) => (k.role !== 'viewer' || !MEASURE[id].internal) && measureShown(k.teamKind, id)).map((id) => (
              <option key={id} value={id}>
                {MEASURE[id].name}
                {MEASURE[id].estimate ? ' (an estimate)' : ''}
              </option>
            ))}
          </select>
          {heatM && (
            <select className="h-6 rounded-[4px] border border-line bg-transparent px-1 text-[12px]" value={heatDays} onChange={(e) => setHeatDays(Number(e.target.value))} aria-label="Lane period">
              {[30, 90, 180].map((d) => (
                <option key={d} value={d}>
                  last {d} days
                </option>
              ))}
            </select>
          )}
        </div>
        {heat && (
          <div className="mt-2" data-testid="heat-legend">
            {heat.scale ? (
              <>
                <div className="flex h-2.5 overflow-hidden rounded-[2px]">
                  {HEAT_RAMP.map((c) => (
                    <i key={c} className="flex-1" style={{ background: c }} />
                  ))}
                </div>
                <div className="tnum mt-0.5 flex justify-between text-[11px] text-muted">
                  <span>{MEASURE[heatM].format(heat.scale.worseHigh ? heat.scale.lo : heat.scale.hi)} · better</span>
                  <span>worse · {MEASURE[heatM].format(heat.scale.worseHigh ? heat.scale.hi : heat.scale.lo)}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
                  <i className="inline-block h-[3px] w-4" style={{ background: HEAT_NONE }} /> fewer than {MIN_LANE_N} shipments
                </div>
                <div className="mt-1 text-[11px] text-muted">{MEASURE[heatM].internal ? 'Internal. ' : ''}{k.workspace === 'sandbox' ? 'Simulated shipments. ' : ''}Hover a lane for its value; click it to open it.</div>
              </>
            ) : (
              <div className="text-muted">No delivered shipments with this measure in the period.</div>
            )}
          </div>
        )}
      </div>

      {/* legend */}
      <div className={cx('pointer-events-none absolute left-4 space-y-1 text-[11.5px] text-muted', heat ? 'hidden' : 'bottom-[118px]')}>
        {(
          [
            ['#3fe0c5', 'Tracked shipment, on plan'],
            ['#ffb648', 'Heading into trouble, or open exception'],
            ['#ff5b4a', 'Running late'],
            ...(k.canSimulate ? [['#7db4ff', 'Wider network traffic (simulated)'] as const] : []),
          ] as const
        ).map(([c, l]) => (
          <div key={l} className="flex items-center gap-1.5">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: c }} />
            {l}
          </div>
        ))}
        <div className="flex items-center gap-1.5">
          <i className="inline-block h-3 w-[3px] rounded-sm bg-[#ffb648]" />
          Column height: delay being added at that place now
        </div>
        {newsOn && news.places.length > 0 && (
          <div className="flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-full border border-[#c9f4ff] shadow-[0_0_6px_#c9f4ff]" />
            {NEWS_NAME}: news near the place (GDELT); taller beam, more news
          </div>
        )}
      </div>

      {/* time */}
      <div className="absolute bottom-3 left-4 right-4 flex items-center gap-2 rounded-[6px] border border-line px-3 py-2 md:right-[346px]" style={glass}>
        <Btn
          kind="line"
          onClick={() => {
            if (playing) return setPlaying(false);
            if (offH === 0) setOffH(SPAN_H);
            setPlaying(true);
          }}
          title="Replay the last 14 days"
        >
          {playing ? 'Pause' : 'Replay 14 days'}
        </Btn>
        <input
          type="range"
          min={-SPAN_H}
          max={0}
          step={STEP_H}
          value={-offH}
          onChange={(e) => {
            setPlaying(false);
            setOffH(-Number(e.target.value));
          }}
          className="min-w-0 flex-1 accent-[#7ea2f2]"
          aria-label="Time"
        />
        <span className="tnum hidden w-[92px] text-right text-[12px] text-muted sm:block">{live ? 'now' : `${Math.round(offH / 24)} d ago`}</span>
        <Btn
          kind={live ? 'ghost' : 'solid'}
          disabled={live}
          onClick={() => {
            setPlaying(false);
            setOffH(0);
          }}
        >
          Live
        </Btn>
      </div>

      {/* radar panel */}
      <aside className="scroll-y absolute bottom-3 right-3 top-3 hidden w-[322px] rounded-[6px] border border-line md:block" style={glass}>
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <span className="text-[13px] font-semibold">Disruption radar</span>
          <span className="text-[11.5px] text-muted">{radar ? `${radar.scanned} series watched` : 'sensing…'}</span>
          <button className="ml-auto text-[12px] text-ai underline" onClick={() => ui.go('radar')}>
            Open Radar
          </button>
        </div>
        {!incidents.length && <div className="px-3 py-4 text-[12.5px] text-muted">{radar && !radar.journeys ? 'Nothing to watch yet: there are no journeys here.' : radar ? 'Nothing unusual. Every place and carrier is within its own recent normal.' : <Waiting inline>Building the network picture…</Waiting>}</div>}
        {incidents.map((i) => (
          <button key={i.id} onClick={() => focusIncident(i)} className={cx('block w-full border-b border-line2 px-3 py-2.5 text-left hover:bg-hover', incSel === i.id && 'bg-sel')}>
            <div className="flex items-start gap-2">
              <i className={cx('mt-[5px] inline-block h-2 w-2 shrink-0 rounded-full', sevDot(i.severity))} />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium leading-snug">{i.title}</div>
                <div className="mt-0.5 text-[12px] text-muted">
                  +{Math.round(i.excessH)} h {i.kind === 'carrier' ? 'behind peers' : 'over normal'} · {i.affected.length} of ours {i.kind === 'carrier' ? 'on its legs' : 'heading in'}{i.unadvised ? ` · ${i.unadvised} not yet advised` : ''}
                </div>
              </div>
              <Spark inc={i} w={70} h={24} />
            </div>
          </button>
        ))}
        {inc && inc.affected.length > 0 && (
          <div className="border-b border-line px-3 py-2">
            <div className="mb-1 text-[11.5px] text-muted">Heading into it</div>
            {inc.affected.slice(0, 8).map((a) => (
              <button key={a.sid} className="flex w-full items-center gap-2 py-0.5 text-left text-[12.5px] hover:underline" onClick={() => ui.select(a.sid)}>
                <span className="mono">{a.ref}</span>
                <span className="text-muted">{CLIENT[a.clientId]?.short}</span>
                <span className={cx('tnum ml-auto', a.willGoLate ? 'text-amber' : 'text-muted')}>{a.advised ? 'advised' : `+${Math.round(a.addH)} h`}</span>
              </button>
            ))}
            {inc.affected.length > 8 && <div className="text-[12px] text-muted">and {inc.affected.length - 8} more</div>}
          </div>
        )}
        <GlobeNews
          on={newsOn}
          setOn={setNewsOn}
          sel={newsSel}
          pick={(p) => {
            setNewsSel(p?.placeId ?? null);
            const l = p && LOC[p.placeId];
            if (l) sc.current?.flyTo(l.lat, l.lon, 2.6);
          }}
        />
        {k.canSimulate && (
          <div className="px-3 py-2">
            {showTrigger ? (
              <SimTrigger compact />
            ) : (
              <button className="text-[12.5px] text-ai underline" onClick={() => setShowTrigger(true)}>
                Trigger a disruption in the simulator
              </button>
            )}
          </div>
        )}
      </aside>

      {/* lane hover card */}
      {laneHover && !hover && laneBy.get(laneHover.key) && (
        <div className="pointer-events-none absolute z-10 w-[250px] rounded-[5px] border border-line px-2.5 py-2 text-[12.5px]" style={{ ...glass, left: Math.min(laneHover.x + 14, (host.current?.clientWidth ?? 800) - 264), top: Math.max(8, laneHover.y - 70) }} data-testid="lane-hover">
          <div className="font-medium">{laneName(laneBy.get(laneHover.key)!)}</div>
          <div className="tnum mt-0.5">
            {MEASURE[heatM].name}: {fmtCell(heatM, laneBy.get(laneHover.key)!.cell)}
          </div>
          <div className="text-[11.5px] text-muted">{laneBy.get(laneHover.key)!.sids.length} shipments · click to open</div>
        </div>
      )}
      {/* the lane opened */}
      {selLane && (
        <div className="absolute left-4 top-[156px] z-10 max-h-[calc(100%-336px)] w-[380px] overflow-y-auto rounded-[5px] border border-line px-3 py-2 text-[12.5px]" style={glass} aria-label="Lane">
          <div className="flex items-start gap-2">
            <div className="font-semibold">{laneName(selLane)}</div>
            <button className="ml-auto text-muted hover:text-ink" onClick={() => setLaneSel(null)} aria-label="Close the lane">
              ✕
            </button>
          </div>
          <div className="text-[11.5px] text-muted">
            {selLane.sids.length} shipments delivered in the last {heatDays} days{k.workspace === 'sandbox' ? ' (simulated)' : ''}
          </div>
          <table className="tnum mt-2 w-full">
            <tbody>
              {HEAT_MEASURES.filter((id) => (k.role !== 'viewer' || !MEASURE[id].internal) && measureShown(k.teamKind, id)).map((id) => (
                <tr key={id} className="border-b border-line2">
                  <td className="py-1 text-muted">
                    {MEASURE[id].name}
                    {MEASURE[id].estimate ? ' (est.)' : ''}
                  </td>
                  <td className="text-right">{fmtCell(id, MEASURE[id].calc(selRows))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 flex flex-wrap gap-1">
            {selLane.sids.slice(0, 24).map((sid) => (
              <button key={sid} className="mono rounded-[4px] border border-line px-1.5 py-0.5 text-[11.5px] hover:bg-hover" onClick={() => ui.select(sid)}>
                {k.shipments.get(sid)?.plan.ref ?? sid}
              </button>
            ))}
            {selLane.sids.length > 24 && <span className="text-muted">and {selLane.sids.length - 24} more</span>}
          </div>
        </div>
      )}

      {/* hover card */}
      {hs && hover && (
        <div className="pointer-events-none absolute z-10 w-[230px] rounded-[5px] border border-line px-2.5 py-2 text-[12.5px]" style={{ ...glass, left: Math.min(hover.x + 14, (host.current?.clientWidth ?? 800) - 244), top: Math.max(8, hover.y - 70) }}>
          <div className="flex items-center gap-2">
            <span className="mono font-medium">{hs.plan.ref}</span>
            <span className="text-muted">{CLIENT[hs.plan.clientId]?.short}</span>
          </div>
          <div className="text-muted">
            {LOC[hs.plan.origin]?.name} → {LOC[hs.plan.destination]?.name}
          </div>
          <div className="mt-0.5">
            {hs.status} · <span className={hs.driftH > shipSla(hs).etaDriftH ? 'text-red' : ''}>{signedH(hs.driftH)}</span>
          </div>
          <div className="text-[11.5px] text-muted">Click to open</div>
        </div>
      )}
    </div>
  );
}
