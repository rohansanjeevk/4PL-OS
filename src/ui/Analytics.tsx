import { ChangesView } from './Changes';
import { DataQualityView } from './DataQuality';
import { ForecastsView } from './Forecasts';
import { TargetsView } from './Targets';
import { PeersView } from './Peers';
import { FreightBudgetView } from './FreightBudget';
import { ProviderCompareView } from './ProviderCompare';
import { KpiTreeView } from './KpiTree';
import { WorkbenchView } from './Workbench';
import { DigestsView } from './Digests';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
const CapaView = lazy(() => import('./Capa').then((m) => ({ default: m.CapaView })));
import { FactorsView } from './Factors';
import { useKernel } from '@/kernel/kernel';
import { shown } from '@/kernel/teamkind';
import { compute, onTime, type Analytics as A, type Filter } from '@/kernel/analytics';
import { CLIENTS, CLIENT, LOC, PARTY, MODE_LABEL, MILESTONE_LABEL } from '@/kernel/ref';
import { RULES, DERIVED_RULES } from '@/kernel/rules';
import { Btn, cx, Empty, ModeIcon, PageHead } from './bits';
import { TabNav, usePathTabs } from './paths';
import { day, dur, signedH } from './format';
import { money } from '@/kernel/audit';
import { AiError, createClaudeDoc, reportSummary } from '@/kernel/ai';
import type { Mode } from '@/kernel/types';

const IbpCycleView = lazy(() => import('./IbpCycle').then((m) => ({ default: m.IbpCycleView })));
const LongHorizonView = lazy(() => import('./LongHorizon').then((m) => ({ default: m.LongHorizon })));

const inr = (v: number) => money(Math.round(v), 'INR');
const pct = (v: number) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
const RULE_NAME = Object.fromEntries([...RULES, ...DERIVED_RULES].map((r) => [r.id, r.name]));

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

type Range = '30' | '60' | '90' | 'mtd';

import { GeneratedViews } from './Evolution';
import { useDemoCmd } from './demoBus';
import { Def, Explore } from './Explore';
import { Explain } from './Explain';
import { Value } from './Value';
import { MonthEndView } from './MonthEnd';
import { QualityView } from './Quality';
import { OpportunitiesView } from './Opportunities';
import { CarriersView } from './Carriers';
import { TendersView } from './Tenders';
import { CostServeView } from './CostServe';
import { SpendView } from './Spend';
import { OwnIndexView } from './OwnIndex';
import { BoardView } from './Board';
import { CarbonFactors } from './CarbonFactors';
import { CbamPack } from './CbamPack';
import { DemandPlanning, MlBench, SupplyPlanning, PlanMoney, Loading } from './screens';
import { ClientEmissions } from './EmissionsClient';
import { EmissionsFlow } from './EmissionsFlow';
import { ProcessMapView } from './ProcessMap';
import { ContractLife } from './ContractLife';
import { ClientLife } from './ClientLife';
import { DecarbonProgramme } from './Decarbon';
import { SoeWeekly } from './SoeWeekly'; // S&OE weekly bridge (#719); a tab, not a top-level screen, so no tour entry until #769
import { InventoryPolicy } from './InventoryPolicy'; // inventory optimisation (#714); a tab, not a top-level screen, so no tour entry until #773
import { gapText } from './Stock';
import { useTwinModel } from './twinModel';
import { runTwin } from '@/kernel/twin';
import { forecastOf, type Forecast } from '@/kernel/promise';
import { lineOtif, ordersByShipment, stockAtRisk } from '@/kernel/stock';
import { buildRows, MEASURE, OTHER_DEFINITIONS, rateText, wilson } from '@/kernel/metrics';
import { monthOf } from '@/kernel/monthend';
import { slaBudget, targetFor } from '@/kernel/slabudget';
import { chainKg, emissions, fmtKg, HUB_KG_PER_T, INTENSITY, partsText, type Co2Parts, type Emissions } from '@/kernel/carbon';
import { clientReport, modalShift, projectEmissionTargets, targetStatus, trend } from '@/kernel/carbonreport';
import { electricDefaults, electricModel, savedElectric } from '@/kernel/electric';
import { DEFAULT_TRUCK } from '@/kernel/shouldcost';
import { sources } from '@/kernel/sources';
import { DEFAULT_PATH_SETTINGS, PATH_ASSUMPTIONS, clientPathway, pathway } from '@/kernel/carbonpath';

function EmissionsView({ em, flow, extra }: { em: Emissions; flow: React.ReactNode; extra?: React.ReactNode }) {
  const k = useKernel();
  if (!em.shipments) return <div className="scroll-y h-full"><CarbonFactors /><Empty title="No deliveries in this period">Emissions are counted for shipments delivered in the selected range. Widen the range, or backfill history in Sim &amp; data.</Empty></div>;
  const air = em.byMode.find((m) => m.mode === 'air');
  const both = em.measuredKg > 0;
  /** Estimated and measured as two bars on one scale, never stacked and never added. */
  const Bars = ({ rows }: { rows: ({ label: string; note?: string } & Co2Parts)[] }) => {
    const max = Math.max(1, ...rows.flatMap((r) => [r.estimatedKg, r.measuredKg]));
    const width = (kg: number) => `${Math.max(0.5, (kg / max) * 100)}%`;
    return (
      <div className="space-y-2.5">
        {rows.map((r) => (
          <div key={r.label} className="text-body" title={`${r.label}: ${partsText(r)} CO2e${r.note ? ` · ${r.note}` : ''}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="truncate">{r.label}</span>
              <span className="tnum">
                {both ? partsText(r) : fmtKg(r.estimatedKg)}
                {r.note ? <span className="text-muted"> · {r.note}</span> : null}
              </span>
            </div>
            {(r.estimatedKg > 0 || !(r.measuredKg > 0)) && <div className="mt-1 h-[4px] rounded-full" style={{ width: width(r.estimatedKg), background: 'var(--s1)' }} />}
            {r.measuredKg > 0 && <div className="mt-1 h-[4px] rounded-full" style={{ width: width(r.measuredKg), background: 'var(--s2)' }} />}
          </div>
        ))}
      </div>
    );
  };
  return (
    <div className="scroll-y h-full">
      <PageHead title={both ? `About ${fmtKg(em.estimatedKg)} estimated and ${fmtKg(em.measuredKg)} measured CO2e from delivered freight` : `About ${fmtKg(em.estimatedKg)} CO2e from delivered freight`} sub={<>{both ? 'Well-to-wheel, for shipments delivered in the dates above. The two rest on different evidence, so they are never added.' : 'An estimate, well-to-wheel, for shipments delivered in the dates above.'}{k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}</>} />
      <div className="stat-row border-b border-line bg-panel">
        <Tile label="Estimated emissions, delivered freight" value={`${fmtKg(em.estimatedKg)} CO2e`} sub={`${em.shipments} shipments, well-to-wheel`} />
        {both && <Tile label="Measured emissions, delivered freight" value={`${fmtKg(em.measuredKg)} CO2e`} sub={`${Math.round((em.measuredTkm / em.tkm) * 100)}% of the tonne-km, on a carrier figure or entered default`} />}
        <Tile label="Intensity" value={`${em.intensity} g`} sub="CO2e per tonne-km, whole chain" />
        <Tile label={both ? 'Estimated, per shipment' : 'Per shipment'} value={fmtKg(em.estimatedKg / em.shipments)} sub={`${both ? `and ${fmtKg(em.measuredKg / em.shipments)} measured · ` : ''}${Math.round(em.tkm / 1000).toLocaleString('en-IN')} thousand tonne-km moved`} />
        <Tile label="Air freight share" value={air ? `${Math.round((chainKg(air) / chainKg(em)) * 100)}%` : '0%'} sub={air ? `from ${Math.round((air.tkm / em.tkm) * 100)}% of the tonne-km` : 'no air legs in this period'} />
      </div>
      {flow}
      <div className="grid gap-px bg-line lg:grid-cols-3">
        <div className="bg-bg">
          <Section title="By mode" note="kg CO2e, with each mode’s own intensity">
            <Bars rows={em.byMode.filter((m) => chainKg(m) > 0).map((m) => ({ ...m, label: MODE_LABEL[m.mode], note: m.tkm ? `${Math.round(m.intensity)} g/tkm` : 'handling' }))} />
          </Section>
        </div>
        <div className="bg-bg">
          <Section title="By route type" note={both ? 'estimated and measured apart' : 'estimated, and per shipment'}>
            <Bars rows={em.byLane.slice(0, 9).map((l) => ({ ...l, label: l.lane, note: both ? `${l.shipments} shipment${l.shipments === 1 ? '' : 's'}` : `${fmtKg(l.estimatedKg / l.shipments)} each` }))} />
          </Section>
        </div>
        <div className="bg-bg">
          <Section title="By carrier" note={both ? 'estimated and measured apart, and intensity' : 'estimated, and intensity per tonne-km'}>
            <Bars rows={em.byCarrier.slice(0, 9).map((c) => ({ ...c, label: c.name, note: `${c.intensity} g/tkm` }))} />
          </Section>
        </div>
      </div>
      {extra}
      <CarbonFactors />
      <div className="border-t border-line bg-panel px-4 py-3 text-[12.5px] text-muted">
        <span className="font-medium text-ink">Method. </span>
        Estimated from tonne-km and well-to-wheel factors, plus {HUB_KG_PER_T} kg per tonne at each port or airport handling. Where no row matches, the simulated carrier index adjusts a placeholder of {INTENSITY.ocean} g ocean, {INTENSITY.air} g air or {INTENSITY.road} g road per tonne-km.
        Sea legs use the sailing route, air legs the great-circle distance plus 95 km, road legs the routed road distance where available, otherwise the straight line × 1.3.
        <p>{em.methods.join(' · ')}</p>
      </div>
    </div>
  );
}

/** The Analytics tabs, in order (#729: a path keeps some in front and the rest behind "More"). */
const ANALYTICS_VIEWS = [
  ['dash', 'Dashboard'],
  ['tree', 'KPI tree'],
  ['digest', 'Digests'],
  ['changes', 'What changed'],
  ['dq', 'Data quality'],
  ['fc', 'Forecasts'],
  ['targets', 'Targets'],
  ['peers', 'Peers'],
  ['providers', 'Compare providers'],
  ['explore', 'Explore'],
  ['sql', 'Workbench'],
  ['explain', 'Explain'],
  ['factors', 'What explains it'],
  ['month', 'Month end'],
  ['demand', 'Demand planning'],
  ['supply', 'Supply planning'],
  ['money', 'Plan in money'],
  ['ibp', 'IBP monthly cycle'],
  ['horizon', 'Long horizon'],
  ['quality', 'Prediction quality'],
  ['capa', 'Quality improvement'],
  ['opps', 'Opportunities'],
  ['carriers', 'Carriers'],
  ['tenders', 'Tenders'],
  ['serve', 'Cost to serve'],
  ['spend', 'Freight spend'],
  ['budget', 'Freight budget'],
  ['ownindex', 'Own index'],
  ['board', 'My board'],
  ['process', 'Process map'],
  ['value', 'Value delivered'],
  ['co2', 'Emissions'],
  ['cbam', 'CBAM pack'],
  ['contracts', 'Contracts'],
  ['soe', 'S&OE weekly'],
  ['stockpolicy', 'Inventory policy'],
  ['lifecycle', 'Client lifecycle'],
  ['report', 'Client report pack'],
  ['gen', 'Generated views'],
  ['ml', 'ML bench'],
] as const;

export function Analytics() {
  const k = useKernel();
  const [range, setRange] = useState<Range>('30');
  const [client, setClient] = useState('');
  const [mode, setMode] = useState('');
  const f: Filter = useMemo(() => {
    const now = k.now;
    const from = range === 'mtd' ? new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime() : now - Number(range) * 864e5;
    return { from, to: now, client: client || undefined, mode: (mode || undefined) as Mode | undefined };
  }, [range, client, mode, k.now]);
  const allShips = useMemo(() => (k.archived.size ? new Map([...k.archived, ...k.shipments]) : k.shipments), [k.archived, k.shipments]);
  const a = useMemo(() => compute(f, allShips, k.exceptions, k.invoices, k.contractFor, k.orders, k.loads), [f, allShips, k.exceptions, k.invoices, k.contractFor, k.orders, k.loads]);
  const [tab, setTab] = useState<'dash' | 'changes' | 'dq' | 'fc' | 'targets' | 'peers' | 'providers' | 'tree' | 'digest' | 'sql' | 'explore' | 'explain' | 'factors' | 'process' | 'value' | 'report' | 'gen' | 'co2' | 'month' | 'quality' | 'opps' | 'carriers' | 'tenders' | 'serve' | 'spend' | 'budget' | 'ownindex' | 'board' | 'cbam' | 'demand' | 'supply' | 'contracts' | 'soe' | 'stockpolicy' | 'lifecycle' | 'ibp' | 'horizon' | 'capa' | 'money' | 'ml'>(() => {
    // a processes-hub card (#728) lands on its tab: it leaves this flag before navigating
    try {
      const want = sessionStorage.getItem('fourpl-analytics-tab');
      if (want === 'contracts' || want === 'supply' || want === 'co2' || want === 'soe' || want === 'stockpolicy' || want === 'lifecycle' || want === 'money' || want === 'horizon') { sessionStorage.removeItem('fourpl-analytics-tab'); return want; }
    } catch { /* storage unavailable */ }
    return 'dash';
  });
  // a tab this kind of team does not have (#494) falls back to the dashboard
  useEffect(() => {
    if (!shown(k.teamKind, 'analytics', tab)) setTab('dash');
  }, [k.teamKind, tab]);
  const [explainM, setExplainM] = useState('onTime');
  const openExplain = (id: string) => {
    setExplainM(id);
    setTab('explain');
  };
  const em = useMemo(() => emissions(allShips.values(), f), [allShips, f, k.events]);

  // the path in view keeps its tabs in front and the rest behind "More" (#729)
  const split = usePathTabs('analytics', ANALYTICS_VIEWS.filter(([v]) => shown(k.teamKind, 'analytics', v)).map(([v]) => v), tab, setTab);
  useDemoCmd<'co2' | 'dash' | 'report' | 'gen'>('analytics-tab', (t) => {
    setTab(t);
    setRange('60');
    setClient('');
    setMode('');
  });
  const sel = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-5 py-2">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Date range">
          {(
            [
              ['30', 'Last 30 days'],
              ['60', '60 days'],
              ['90', '90 days'],
              ['mtd', 'Month to date'],
            ] as [Range, string][]
          ).map(([v, l]) => (
            <button key={v} onClick={() => setRange(v)} className={cx('h-[26px] px-1.5 text-[12px] sm:px-2.5', range === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
        <select className={sel} value={client} onChange={(e) => setClient(e.target.value)} aria-label="Client">
          <option value="">All clients</option>
          {CLIENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.short}
            </option>
          ))}
        </select>
        <select className={sel} value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Mode">
          <option value="">All modes</option>
          {(['ocean', 'air', 'road', 'warehouse'] as Mode[]).map((m) => (
            <option key={m} value={m}>
              {MODE_LABEL[m]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        <TabNav app="analytics" name="Analytics views" front={split.front} more={split.more} open={tab} label={(t) => ANALYTICS_VIEWS.find((x) => x[0] === t)?.[1] ?? t} onTab={setTab} />
        <div className="scroll-y min-h-0 min-w-0 flex-1">
        {tab === 'dash' ? <Dashboard a={a} f={f} onExplain={openExplain} /> : tab === 'changes' ? <ChangesView f={f} ships={allShips} onExplain={openExplain} /> : tab === 'dq' ? <DataQualityView ships={allShips} /> : tab === 'fc' ? <ForecastsView f={f} ships={allShips} /> : tab === 'targets' ? <TargetsView f={f} ships={allShips} /> : tab === 'sql' ? <WorkbenchView /> : tab === 'digest' ? <DigestsView ships={allShips} onOpen={(t) => setTab(t === 'dq' ? 'dq' : t === 'tree' ? 'tree' : t === 'targets' ? 'targets' : 'changes')} /> : tab === 'tree' ? <KpiTreeView f={f} ships={allShips} /> : tab === 'peers' ? <PeersView f={f} ships={allShips} /> : tab === 'providers' ? <ProviderCompareView f={f} ships={allShips} /> : tab === 'value' ? <Value f={f} /> : tab === 'process' ? <ProcessMapView f={f} ships={allShips} /> : tab === 'explain' ? <Explain f={f} ships={allShips} measureId={explainM} setMeasureId={setExplainM} /> : tab === 'explore' ? <Explore f={f} ships={allShips} /> : tab === 'factors' ? <FactorsView f={f} ships={allShips} /> : tab === 'month' ? <MonthEndView f={f} /> : tab === 'quality' ? <QualityView f={f} /> : tab === 'capa' ? <Suspense fallback={<p>Loading quality improvement…</p>}><CapaView /></Suspense> : tab === 'opps' ? <OpportunitiesView f={f} /> : tab === 'carriers' ? <CarriersView f={f} /> : tab === 'tenders' ? <TendersView /> : tab === 'serve' ? <CostServeView f={f} /> : tab === 'spend' ? <SpendView /> : tab === 'budget' ? <FreightBudgetView /> : tab === 'ownindex' ? <OwnIndexView /> : tab === 'board' ? <BoardView /> : tab === 'gen' ? <GeneratedViews /> : tab === 'cbam' ? <CbamPack /> : tab === 'demand' ? <Loading><DemandPlanning /></Loading> : tab === 'supply' ? <Loading><SupplyPlanning /></Loading> : tab === 'money' ? <Loading><PlanMoney /></Loading> : tab === 'ibp' ? <Suspense fallback={<p>Loading IBP cycle…</p>}><IbpCycleView /></Suspense> : tab === 'horizon' ? <Suspense fallback={<p>Loading long horizon…</p>}><LongHorizonView /></Suspense> : tab === 'ml' ? <Loading><MlBench ships={allShips} /></Loading> : tab === 'contracts' ? <ContractLife /> : tab === 'soe' ? <SoeWeekly /> : tab === 'stockpolicy' ? <InventoryPolicy /> : tab === 'lifecycle' ? <ClientLife /> : tab === 'co2' ? <EmissionsView em={em} flow={<EmissionsFlow f={f} ships={allShips} simulated={k.workspace === 'sandbox'} />} extra={<><ClientEmissions f={f} ships={allShips} /><DecarbonProgramme ships={allShips} /></>} /> : <Report a={a} f={f} />}
        </div>
      </div>
    </div>
  );
}

function Dashboard({ a, f, onExplain }: { a: A; f: Filter; onExplain: (measureId: string) => void }) {
  const k = useKernel();
  const [otLo, otHi] = wilson(a.onTimeN, a.delivered.length);
  const lo = useMemo(() => lineOtif(f, k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : k.shipments.values(), ordersByShipment(k.orders)), [f, k.archived, k.shipments, k.orders]);
  if (!a.delivered.length)
    return (
      <Empty title="Nothing delivered in this range yet">
        <p className="mb-3">Analytics measure finished work. Widen the date range, or let the simulator run. To see the dashboard populated now, backfill history: about 150 simulated shipments that delivered over the past 60 days, with their full event trail.</p>
        <BackfillButton />
      </Empty>
    );
  const worstLane = a.lanes[0];
  const headline =
    a.otif >= 0.9
      ? `${pct(a.otif)} delivered on time across ${a.delivered.length} shipments`
      : `On-time delivery at ${pct(a.otif)}${worstLane && worstLane.p50 > 6 ? `, dragged down by ${worstLane.lane} (median ${signedH(worstLane.p50)})` : ''}`;
  return (
    <div className="scroll-y h-full">
      <PageHead
        title={headline}
        sub={
          <div className="max-w-[90ch]">
            {day(f.from)} – {day(f.to)} · {f.client ? CLIENT[f.client]?.name : 'all clients'} · {f.mode ? MODE_LABEL[f.mode] : 'all modes'}. On time means within the mode’s grace of plan (ocean 24 h, air 6 h, road 4 h), or by the order’s required date when the shipment came from an order. In full is measured per order line, where the count received was recorded.
          </div>
        }
      />
      <div className="stat-row border-b border-line bg-panel max-xl:[--stat:240px]">
        <Tile label="On time" value={pct(a.otif)} sub={`${a.onTimeN} of ${a.delivered.length} delivered · likely range ${Math.round(otLo * 100)} to ${Math.round(otHi * 100)}%`} def={MEASURE.onTime} onExplain={() => onExplain('onTime')} />
        <Tile label="Median delivery vs plan" value={Number.isFinite(a.medianDelayH) ? signedH(a.medianDelayH) : '—'} sub="positive = late" def={MEASURE.delay} onExplain={() => onExplain('delay')} />
        <Tile def={MEASURE.cost} label="Freight cost" value={inr(a.costTotalInr)} sub={Number.isFinite(a.costPerKg) ? `${inr(a.costPerKg)} per kg shipped` : 'at contract rates'} />
        <Tile def={OTHER_DEFINITIONS.excOpened} label="Exceptions opened" value={String(a.excOpened)} sub={a.resolveMedianH != null ? `median ${dur(a.resolveMedianH * 3600_000)} to resolve` : a.ackMedianH != null ? `median ${dur(a.ackMedianH * 3600_000)} to acknowledge` : 'none worked yet'} />
        <Tile def={OTHER_DEFINITIONS.overbilled} label="Overbilling caught" value={inr(a.overbilledInr)} sub={a.recoveredInr ? `${inr(a.recoveredInr)} recovered` : `${a.invoicesN} invoices audited`} />
        <Tile
          def={OTHER_DEFINITIONS.lineOtif}
          label="Order lines on time and in full"
          value={lo.recorded ? pct(lo.otif.rate) : '—'}
          sub={lo.recorded ? `${lo.otif.k} of ${lo.recorded} counted · likely range ${Math.round(lo.otif.lo * 100)} to ${Math.round(lo.otif.hi * 100)}%${lo.recorded < lo.lines ? ` · ${lo.lines - lo.recorded} not counted yet` : ''}` : lo.lines ? `${lo.lines} lines delivered, none counted yet` : 'no order lines delivered'}
        />
      </div>

      <div className="grid gap-px bg-line xl:grid-cols-2">
        <Section title="On-time rate by week" note="Hover for the week's numbers.">
          <WeeklyLine data={a.weekly} />
          <WeeklyBars data={a.weekly} />
        </Section>
        <Section title="Delivery vs plan by lane" note="Dot is the median; the bar spans the middle half of shipments (25th to 75th percentile).">
          <LaneChart lanes={a.lanes} />
        </Section>
      </div>
      <div className="grid gap-px bg-line xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Section title="Carrier on-time trend" note="Share of each carrier's legs finishing within grace, by week. Grey gaps are weeks with no legs.">
          <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3">
            {a.carriers.map((c) => (
              <CarrierSpark key={c.partyId} c={c} />
            ))}
          </div>
        </Section>
        <div className="grid gap-px bg-line">
          <Section title="Unit cost by mode" note="Contract cost (tender or rate card, plus event-derived demurrage and storage) for delivered legs.">
            <div className="grid grid-cols-2 gap-px bg-line">
              {a.cost.map((c) => (
                <div key={c.mode} className="bg-bg p-3">
                  <div className="flex items-center gap-1.5 text-[12px] text-muted">
                    <ModeIcon m={c.mode} /> {MODE_LABEL[c.mode]} · {c.n} legs
                  </div>
                  <div className="mt-1 text-[20px] font-semibold">{c.mode === 'air' ? money(c.value, 'INR').replace(/\.\d+$/, '') : inr(c.value)}</div>
                  <div className="text-[12px] text-muted">{c.unit}</div>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Exceptions by rule" note={a.exc.length ? undefined : 'No exceptions in range.'}>
            <RuleBars data={a.exc} />
          </Section>
        </div>
      </div>
      <TableView a={a} />
    </div>
  );
}

function BackfillButton() {
  const k = useKernel();
  const [n, setN] = useState<number | null>(null);
  if (!k.canSimulate) return <span className="text-[12.5px] text-muted">These fill in as your live shipments deliver.</span>;
  return (
    <Btn kind="solid" disabled={n !== null || !k.canWrite} onClick={async () => { setN(0); try { await k.simGenerate(150, (d) => setN(d), 60); } finally { setN(null); } }}>
      {n !== null ? `Backfilling… ${n}/150` : 'Backfill 60 days of history'}
    </Btn>
  );
}

function Tile({ label, value, sub, def, onExplain }: { label: string; value: string; sub?: string; def?: { name: string; definition: string }; onExplain?: () => void }) {
  return (
    <div className="border-r border-line px-4 py-3 last:border-r-0">
      <div className="text-[11.5px] text-muted">
        {label}
        {def && <Def name={def.name} text={def.definition} />}
      </div>
      <div className="mt-0.5 whitespace-nowrap text-[20px] font-semibold leading-none sm:text-[24px]">{value}</div>
      {sub && <div className="mt-1 text-[11.5px] text-muted">{sub}</div>}
      {onExplain && (
        <button className="mt-1 text-[11.5px] text-ai hover:underline" onClick={onExplain}>
          Why did it move?
        </button>
      )}
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="bg-bg p-5">
      <h2 className="text-[14px] font-semibold">{title}</h2>
      {note && <p className="mb-3 mt-0.5 text-[12px] text-muted">{note}</p>}
      {children}
    </section>
  );
}

function Tip({ x, y, w, children }: { x: number; y: number; w: number; children: React.ReactNode }) {
  const left = Math.min(Math.max(0, x + 12), w - 180);
  return (
    <div className="pointer-events-none absolute z-10 w-[170px] rounded-[4px] border border-line bg-raise px-2.5 py-1.5 text-[12px] shadow-md" style={{ left, top: Math.max(0, y - 8) }}>
      {children}
    </div>
  );
}

function WeeklyLine({ data }: { data: A['weekly'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const h = 170,
    padL = 38,
    padR = 26,
    padT = 10,
    padB = 22;
  const n = data.length;
  const X = (i: number) => padL + (n <= 1 ? (w - padL - padR) / 2 : (i * (w - padL - padR)) / (n - 1));
  const vals = data.map((d) => d.pct).filter((v): v is number => v != null);
  const lo = Math.max(0, Math.floor((Math.min(...vals, 0.8) - 0.05) * 10) / 10);
  const Y = (v: number) => padT + (1 - (v - lo) / (1 - lo)) * (h - padT - padB);
  const ticks = [lo, (lo + 1) / 2, 1];
  let d = '';
  data.forEach((p, i) => {
    if (p.pct == null) return;
    d += `${d && data[i - 1]?.pct != null ? 'L' : 'M'}${X(i)} ${Y(p.pct)}`;
  });
  const hp = hov != null ? data[hov] : null;
  return (
    <div ref={ref} className="relative">
      <svg
        width={w}
        height={h}
        role="img"
        aria-label="On-time rate by week"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = e.clientX - r.left;
          let best = 0;
          data.forEach((_, i) => Math.abs(X(i) - x) < Math.abs(X(best) - x) && (best = i));
          setHov(best);
        }}
        onPointerLeave={() => setHov(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={w - padR} y1={Y(t)} y2={Y(t)} stroke="var(--grid)" />
            <text x={padL - 6} y={Y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tnum">
              {Math.round(t * 100)}%
            </text>
          </g>
        ))}
        {data.map((p, i) => (
          <text key={p.start} x={X(i)} y={h - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
            {day(p.start)}
          </text>
        ))}
        {hov != null && <line x1={X(hov)} x2={X(hov)} y1={padT} y2={h - padB} stroke="var(--axis)" />}
        <path d={d} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {data.map((p, i) =>
          p.pct == null ? null : <circle key={p.start} cx={X(i)} cy={Y(p.pct)} r={hov === i ? 5 : 4} fill="var(--s1)" stroke="var(--bg)" strokeWidth="2" />,
        )}
        {(() => {
          const last = [...data].reverse().find((p) => p.pct != null);
          if (!last) return null;
          const i = data.indexOf(last);
          return (
            <text x={X(i) - 8} y={Y(last.pct!) < 24 ? Y(last.pct!) + 18 : Y(last.pct!) - 10} textAnchor="end" fontSize="12" fontWeight="600" fill="var(--ink)">
              {pct(last.pct!)}
            </text>
          );
        })()}
      </svg>
      {hp && (
        <Tip x={X(hov!)} y={20} w={w}>
          <div className="text-[13px] font-semibold">{hp.pct == null ? 'No deliveries' : pct(hp.pct)}</div>
          <div className="text-muted">Week of {day(hp.start)}</div>
          <div className="tnum">
            {hp.onTime} on time · {hp.delivered - hp.onTime} late
          </div>
        </Tip>
      )}
    </div>
  );
}

function WeeklyBars({ data }: { data: A['weekly'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const h = 96,
    padL = 38,
    padR = 26,
    padT = 18,
    padB = 6;
  const n = data.length;
  const max = Math.max(1, ...data.map((d) => d.delivered));
  const slot = (w - padL - padR) / Math.max(1, n);
  const bw = Math.min(28, slot * 0.5);
  const Xc = (i: number) => padL + (n <= 1 ? (w - padL - padR) / 2 : (i * (w - padL - padR)) / (n - 1));
  const Hh = (v: number) => (v / max) * (h - padT - padB);
  return (
    <div ref={ref} className="relative mt-2">
      <div className="mb-1 flex items-center gap-3 text-[11.5px] text-muted">
        <span>Deliveries per week</span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-2 w-2.5 rounded-[1px]" style={{ background: 'var(--s1)' }} />
          on time
        </span>
        <span className="flex items-center gap-1">
          <i className="inline-block h-2 w-2.5 rounded-[1px]" style={{ background: 'var(--s2)' }} />
          late
        </span>
      </div>
      <svg width={w} height={h} role="img" aria-label="Deliveries per week, on time and late">
        <line x1={padL} x2={w - padR} y1={h - padB} y2={h - padB} stroke="var(--axis)" />
        {data.map((d, i) => {
          const x = Xc(i) - bw / 2;
          const okH = Hh(d.onTime);
          const lateH = Hh(d.delivered - d.onTime);
          const base = h - padB;
          return (
            <g key={d.start} onPointerEnter={() => setHov(i)} onPointerLeave={() => setHov(null)} tabIndex={0} onFocus={() => setHov(i)} onBlur={() => setHov(null)} style={{ outline: 'none' }}>
              <rect x={x - 6} y={padT - 12} width={bw + 12} height={h} fill="transparent" />
              {okH > 0 && <rect x={x} y={base - okH} width={bw} height={okH} rx={lateH > 0 ? 0 : 3} fill="var(--s1)" opacity={hov == null || hov === i ? 1 : 0.55} />}
              {lateH > 0 && <rect x={x} y={base - okH - lateH - (okH > 0 ? 2 : 0)} width={bw} height={lateH} rx={3} fill="var(--s2)" opacity={hov == null || hov === i ? 1 : 0.55} />}
              {d.delivered > 0 && (
                <text x={Xc(i)} y={base - okH - lateH - 6} textAnchor="middle" fontSize="11" fill="var(--muted)" className="tnum">
                  {d.delivered}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hov != null && (
        <Tip x={Xc(hov)} y={30} w={w}>
          <div className="tnum text-[13px] font-semibold">{data[hov].delivered} delivered</div>
          <div className="text-muted">Week of {day(data[hov].start)}</div>
          <div className="tnum">
            {data[hov].onTime} on time · {data[hov].delivered - data[hov].onTime} late
          </div>
        </Tip>
      )}
    </div>
  );
}

function LaneChart({ lanes }: { lanes: A['lanes'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const labelW = Math.min(170, w * 0.36);
  const row = 30;
  const h = lanes.length * row + 26;
  const vals = lanes.flatMap((l) => [l.p25, l.p75, 0]);
  const lo = Math.min(...vals),
    hi = Math.max(...vals, 1);
  const pad = (hi - lo) * 0.08 || 4;
  const X = (v: number) => labelW + ((v - (lo - pad)) / (hi + pad - (lo - pad))) * (w - labelW - 16);
  return (
    <div ref={ref} className="relative">
      <svg width={w} height={h} role="img" aria-label="Delivery versus plan by lane">
        <line x1={X(0)} x2={X(0)} y1={0} y2={h - 20} stroke="var(--axis)" />
        <text x={X(0)} y={h - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
          on plan
        </text>
        <text x={w - 16} y={h - 6} textAnchor="end" fontSize="11" fill="var(--muted)">
          later →
        </text>
        {lanes.map((l, i) => {
          const y = i * row + 14;
          return (
            <g key={l.lane} onPointerEnter={() => setHov(i)} onPointerLeave={() => setHov(null)} tabIndex={0} onFocus={() => setHov(i)} onBlur={() => setHov(null)} style={{ outline: 'none' }}>
              <rect x={0} y={y - row / 2} width={w} height={row} fill={hov === i ? 'var(--hover)' : 'transparent'} />
              <text x={0} y={y + 4} fontSize="12" fill="var(--ink)">
                {l.lane.length > 26 ? `${l.lane.slice(0, 25)}…` : l.lane}
              </text>
              <line x1={X(l.p25)} x2={X(l.p75)} y1={y} y2={y} stroke="var(--s1)" strokeWidth="6" strokeLinecap="round" opacity="0.35" />
              <circle cx={X(l.p50)} cy={y} r="5" fill="var(--s1)" stroke="var(--bg)" strokeWidth="2" />
            </g>
          );
        })}
      </svg>
      {hov != null && (
        <Tip x={X(lanes[hov].p50)} y={hov * row + 24} w={w}>
          <div className="text-[13px] font-semibold">{signedH(lanes[hov].p50)} median</div>
          <div className="text-muted">{lanes[hov].lane}</div>
          <div className="tnum">
            middle half {signedH(lanes[hov].p25)} to {signedH(lanes[hov].p75)} · {lanes[hov].n} shipments
          </div>
        </Tip>
      )}
    </div>
  );
}

function CarrierSpark({ c }: { c: A['carriers'][number] }) {
  const w = 160,
    h = 36;
  const n = c.weeks.length;
  const X = (i: number) => 4 + (n <= 1 ? (w - 8) / 2 : (i * (w - 8)) / (n - 1));
  const Y = (v: number) => 4 + (1 - v) * (h - 8);
  let d = '';
  c.weeks.forEach((v, i) => {
    if (v == null) return;
    d += `${d && c.weeks[i - 1] != null ? 'L' : 'M'}${X(i)} ${Y(v)}`;
  });
  return (
    <div className="bg-bg p-3" title={c.weeks.map((v, i) => `wk ${i + 1}: ${v == null ? '—' : pct(v)}`).join(' · ')}>
      <div className="flex items-center gap-1.5 text-[12px]">
        <ModeIcon m={c.mode} className="text-muted" />
        <span className="truncate font-medium">{PARTY[c.partyId]?.name}</span>
      </div>
      <div className="mt-1 flex items-end justify-between gap-2">
        <div className="shrink-0">
          <div className={cx('text-[18px] font-semibold leading-none', c.onTime < 0.7 && 'text-red')}>{pct(c.onTime)}</div>
          <div className="text-[11px] text-muted">{c.legs} legs</div>
        </div>
        <svg className="min-w-0" width={w * 0.55} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
          <line x1={0} x2={w} y1={Y(0.85)} y2={Y(0.85)} stroke="var(--grid)" />
          <path d={d} fill="none" stroke="var(--s1)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {c.weeks.map((v, i) => (v == null ? null : <circle key={i} cx={X(i)} cy={Y(v)} r="2.5" fill="var(--s1)" vectorEffect="non-scaling-stroke" />))}
        </svg>
      </div>
    </div>
  );
}

function RuleBars({ data }: { data: A['exc'] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  return (
    <div className="space-y-1.5">
      {data.map((d) => (
        <div key={d.rule} className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_36px] items-center gap-3 text-[12.5px]" title={`${RULE_NAME[d.rule] ?? d.rule}: ${d.n}`}>
          <span className="truncate">{RULE_NAME[d.rule] ?? d.rule}</span>
          <div className="h-3">
            <div className="h-full rounded-r-[3px]" style={{ width: `${(d.n / max) * 100}%`, background: 'var(--s1)' }} />
          </div>
          <span className="tnum text-right">{d.n}</span>
        </div>
      ))}
    </div>
  );
}

function TableView({ a }: { a: A }) {
  return (
    <details className="border-t border-line px-5 py-3">
      <summary className="cursor-pointer text-[12.5px] font-medium">Show the numbers as tables</summary>
      <div className="mt-3 grid gap-6 lg:grid-cols-2">
        <table className="text-[12.5px]">
          <caption className="pb-1 text-left text-muted">Weekly delivery performance</caption>
          <thead>
            <tr className="text-left text-muted">
              <th className="pr-4 font-medium">Week of</th>
              <th className="pr-4 text-right font-medium">Delivered</th>
              <th className="pr-4 text-right font-medium">On time</th>
              <th className="text-right font-medium">Rate</th>
            </tr>
          </thead>
          <tbody>
            {a.weekly.map((w) => (
              <tr key={w.start} className="tnum border-t border-line2">
                <td className="pr-4">{day(w.start)}</td>
                <td className="pr-4 text-right">{w.delivered}</td>
                <td className="pr-4 text-right">{w.onTime}</td>
                <td className="text-right">{w.pct == null ? '—' : pct(w.pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="text-[12.5px]">
          <caption className="pb-1 text-left text-muted">Delivery vs plan by lane (hours)</caption>
          <thead>
            <tr className="text-left text-muted">
              <th className="pr-4 font-medium">Lane</th>
              <th className="pr-4 text-right font-medium">n</th>
              <th className="pr-4 text-right font-medium">25th</th>
              <th className="pr-4 text-right font-medium">Median</th>
              <th className="text-right font-medium">75th</th>
            </tr>
          </thead>
          <tbody>
            {a.lanes.map((l) => (
              <tr key={l.lane} className="tnum border-t border-line2">
                <td className="pr-4">{l.lane}</td>
                <td className="pr-4 text-right">{l.n}</td>
                <td className="pr-4 text-right">{signedH(l.p25)}</td>
                <td className="pr-4 text-right">{signedH(l.p50)}</td>
                <td className="text-right">{signedH(l.p75)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

// ---------------- client report pack ----------------
function buildReport(clientId: string, a: A, f: Filter, k: ReturnType<typeof useKernel>, summary?: string, fc?: Map<string, Forecast>) {
  const c = CLIENT[clientId];
  const late = [...a.delivered].filter((s) => !onTime(s)).sort((x, y) => y.actualDelivery! - y.plannedEta - (x.actualDelivery! - x.plannedEta)).slice(0, 8);
  const live = k.list.filter((s) => s.plan.clientId === clientId && !s.actualDelivery);
  const lines: string[] = [];
  lines.push(`# ${c.name}: logistics performance, ${day(f.from)} to ${day(f.to)}`);
  lines.push('');
  if (k.workspace === 'sandbox') {
    lines.push('_Practice data: every shipment and figure in this pack is simulated._');
    lines.push('');
  }
  if (summary) {
    lines.push(summary);
    lines.push('');
  }
  lines.push('## Headline numbers');
  lines.push('');
  lines.push('| Measure | Result |');
  lines.push('| --- | --- |');
  lines.push(`| Shipments delivered | ${a.delivered.length} |`);
  lines.push(`| Delivered on time | ${rateText(a.onTimeN, a.delivered.length)} |`);
  lines.push(`| Median delivery vs plan | ${Number.isFinite(a.medianDelayH) ? signedH(a.medianDelayH) : '—'} |`);
  // carrier cost and audit recoveries are internal (rule 11), so they stay out of a client's pack
  lines.push(`| Exceptions raised | ${a.excOpened} |`);
  lines.push(`| Shipments still in transit | ${live.length} |`);
  {
    const { from, to } = monthOf(Date.now());
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const ot = new Map(buildRows({ from, to, client: clientId }, all, k.exceptions, k.contractFor, k.orders, k.loads).map((r) => [r.id, r.onTime]));
    const b = slaBudget({ ships: all, clientId, target: targetFor(clientId, k.targets), now: Date.now(), onTimeOf: (s) => ot.get(s.id) ?? true });
    lines.push(`| On-time target this month | ${pct(b.target.value)}${b.target.source === 'default' ? ' (standard, to be agreed)' : ''}: ${b.delivered ? `${pct(b.onTimeSoFar)} so far over ${b.delivered} deliveries` : 'no deliveries yet'}; ${b.left >= 0 ? `${b.left} more late deliver${b.left === 1 ? 'y' : 'ies'} would still meet it` : 'out of reach this month'} |`);
  }
  lines.push('');
  lines.push('## Delivery performance by lane');
  lines.push('');
  lines.push('| Lane | Shipments | Median vs plan | Middle half |');
  lines.push('| --- | --- | --- | --- |');
  for (const l of a.lanes) lines.push(`| ${l.lane} | ${l.n} | ${signedH(l.p50)} | ${signedH(l.p25)} to ${signedH(l.p75)} |`);
  lines.push('');
  lines.push('## Weekly on-time rate');
  lines.push('');
  lines.push('| Week of | Delivered | On time | Rate and likely range |');
  lines.push('| --- | --- | --- | --- |');
  for (const w of a.weekly) lines.push(`| ${day(w.start)} | ${w.delivered} | ${w.onTime} | ${w.delivered ? rateText(w.onTime, w.delivered) : '—'} |`);
  if (late.length) {
    lines.push('');
    lines.push('## Late deliveries');
    lines.push('');
    lines.push('| Shipment | Route | Planned | Delivered | Late by | Cause on record |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const s of late) {
      const est = s.events.find((e) => e.type === 'MILESTONE' && e.classifier === 'EST' && e.note) as { note?: string } | undefined;
      const cause = s.disruptions[0]?.note ?? est?.note ?? '—';
      lines.push(`| ${s.plan.ref} | ${LOC[s.plan.origin]?.name} → ${LOC[s.plan.destination]?.name} | ${day(s.plannedEta)} | ${day(s.actualDelivery!)} | ${signedH((s.actualDelivery! - s.plannedEta) / 3600_000)} | ${String(cause).replace(/\|/g, '/')} |`);
    }
  }
  if (a.carriers.length) {
    lines.push('');
    lines.push('## Carrier performance on your freight');
    lines.push('');
    lines.push('| Carrier | Mode | Legs | On time |');
    lines.push('| --- | --- | --- | --- |');
    for (const cr of a.carriers) lines.push(`| ${PARTY[cr.partyId]?.name} | ${MODE_LABEL[cr.mode]} | ${cr.legs} | ${rateText(Math.round(cr.onTime * cr.legs), cr.legs)} |`);
  }
  if (live.length) {
    lines.push('');
    lines.push('## In transit now');
    lines.push('');
    lines.push(fc ? '| Shipment | Route | Status | Forecast delivery |' : '| Shipment | Route | Status | Predicted delivery |');
    lines.push('| --- | --- | --- | --- |');
    for (const s of live.slice(0, 25)) {
      const leg = s.legs.find((l) => l.seq === s.currentLeg);
      const next = leg?.milestones.find((m) => m.act == null);
      const g = fc?.get(s.id);
      const when = g ? `90% likely by ${day(g.by[0.9])} (80% likely ${day(g.range80[0])} to ${day(g.range80[1])})` : `${day(s.predictedEta)} (${signedH(s.driftH)})`;
      lines.push(`| ${s.plan.ref} | ${LOC[s.plan.origin]?.name} → ${LOC[s.plan.destination]?.name} | ${s.status}${next ? ` (next: ${MILESTONE_LABEL[next.code]})` : ''} | ${when} |`);
    }
    if (fc) {
      lines.push('');
      lines.push('Forecast dates are likelihoods from simulating the rest of each journey many times, not commitments.');
    }
  }
  const byShip = ordersByShipment(k.orders);
  const risk = stockAtRisk(k.shipments.values(), k.now, undefined, byShip, clientId);
  if (risk.lines.length) {
    lines.push('');
    lines.push('## Items that will arrive after you need them');
    lines.push('');
    lines.push(`From each shipment's predicted arrival, ${risk.lines.filter((l) => l.state === 'short').length} order line${risk.lines.length === 1 ? '' : 's'} will reach the site after the date needed, and ${risk.lines.filter((l) => l.state === 'at risk').length} more ${risk.lines.filter((l) => l.state === 'at risk').length === 1 ? 'is' : 'are'} close to it.`);
    lines.push('');
    lines.push('| Site | Item | PO | Quantity | Needed by | Predicted arrival | Without it for | Shipment |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const l of risk.lines.slice(0, 30)) lines.push(`| ${LOC[l.site]?.name ?? l.site} | ${l.description} (${l.sku}) | ${l.po ?? '—'} | ${l.qty.toLocaleString('en-IN')} | ${day(l.needBy)} | ${day(l.arrival.at)} | ${l.gapH > 0 ? gapText(l.gapH) : `due ${gapText(-l.gapH)} ahead`} | ${l.ref} |`);
  }
  const lo = lineOtif({ from: f.from, to: f.to, client: clientId }, k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : k.shipments.values(), byShip);
  if (lo.lines) {
    lines.push('');
    lines.push('## Order lines on time and in full');
    lines.push('');
    lines.push('| Measure | Result |');
    lines.push('| --- | --- |');
    lines.push(`| Order lines delivered | ${lo.lines} on ${lo.shipments} shipments |`);
    lines.push(`| Arrived by the date needed | ${pct(lo.onTime.rate)} (${lo.onTime.k} of ${lo.lines}; likely range ${Math.round(lo.onTime.lo * 100)} to ${Math.round(lo.onTime.hi * 100)}%) |`);
    if (lo.recorded) {
      lines.push(`| Received in full | ${pct(lo.inFull.rate)} (${lo.inFull.k} of ${lo.recorded} counted) |`);
      lines.push(`| On time and in full | ${pct(lo.otif.rate)} (${lo.otif.k} of ${lo.recorded} counted; likely range ${Math.round(lo.otif.lo * 100)} to ${Math.round(lo.otif.hi * 100)}%) |`);
      if (lo.shortUnits) lines.push(`| Units short on arrival | ${lo.shortUnits.toLocaleString('en-IN')} |`);
    }
    if (lo.recorded < lo.lines) {
      lines.push('');
      lines.push(`${lo.lines - lo.recorded} delivered line${lo.lines - lo.recorded === 1 ? ' has' : 's have'} no count recorded yet and ${lo.lines - lo.recorded === 1 ? 'is' : 'are'} left out of the in-full figures.`);
    }
  }
  const em = emissions(k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : k.shipments.values(), { from: f.from, to: f.to, client: clientId });
  if (em.shipments) {
    lines.push('');
    lines.push('## Emissions from your freight');
    const both = em.measuredKg > 0;
    lines.push(`Your ${em.shipments} delivered shipments emitted ${both ? `${partsText(em).replace(', ', ' and ')} CO2e` : `an estimated ${fmtKg(em.estimatedKg)} CO2e`} well-to-wheel, at ${em.intensity} g per tonne-km across ${em.tkm.toLocaleString('en-IN')} tonne-km. This is the transport part of your Scope 3 emissions for the period.`);
    if (both) lines.push('Measured is freight moved on a carrier figure or an entered GLEC default. Estimated is the rest, and all hub handling. They rest on different evidence, so they are shown apart and not added.');
    lines.push('');
    lines.push(both ? '| Mode | Estimated CO2e | Measured CO2e | Tonne-km |' : '| Mode | Estimated CO2e | Tonne-km |');
    lines.push(both ? '| --- | --- | --- | --- |' : '| --- | --- | --- |');
    for (const m of em.byMode.filter((x) => chainKg(x) > 0)) lines.push(`| ${MODE_LABEL[m.mode]} | ${fmtKg(m.estimatedKg)} | ${both ? `${m.measuredKg ? fmtKg(m.measuredKg) : 'none'} | ` : ''}${m.tkm.toLocaleString('en-IN')} |`);
    lines.push('');
    lines.push('Worked out from tonne-km and well-to-wheel factors, plus hub handling. ' + em.methods.join(' · '));
    const shipsAll = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const cr = clientReport(shipsAll, clientId, f.from, f.to);
    lines.push('');
    lines.push(`With an assumed range for transport factors, the estimated part is between ${fmtKg(cr.estimated.lo)} and ${fmtKg(cr.estimated.hi)} CO2e${both ? `, the measured part between ${fmtKg(cr.measured.lo)} and ${fmtKg(cr.measured.hi)}` : ''}, and the intensity between ${cr.intensity.lo} and ${cr.intensity.hi} g per tonne-km.`);
    const tgt = projectEmissionTargets(k.events).get(clientId);
    if (tgt) {
      const st = targetStatus(trend(shipsAll, clientId, k.now, tgt), tgt);
      lines.push('');
      lines.push('### Your reduction target');
      lines.push(`Cut emissions intensity by ${tgt.cutPct}% by ${day(tgt.byDate)} ${new Date(tgt.byDate).getUTCFullYear()}, from ${tgt.baseIntensity} g per tonne-km (delivered ${day(tgt.baseFrom)} to ${day(tgt.baseTo)}) to ${st.goal} g.`);
      if (st.month) lines.push(`In the latest complete month your freight ran at ${st.month.intensity.kg} g per tonne-km, ${st.onPath ? 'at or under' : 'above'} the straight path to the target (${st.month.path} g).`);
    }
    const shift = modalShift(shipsAll, clientId, f.from, f.to, 0.5, k.now - 180 * 864e5, k.rateCards, k.loads)
      .flatMap((s) => s.options.slice(0, 1).map((o) => ({ s, o })))
      .filter(({ o }) => o.savedKgMonth.kg > 0)
      .slice(0, 3);
    if (shift.length) {
      lines.push('');
      lines.push('### Moving half of a lane to another mode');
      lines.push('| Now | Instead | Saved a month | Likely range | Transit change |');
      lines.push('| --- | --- | --- | --- | --- |');
      for (const { s, o } of shift) lines.push(`| ${MODE_LABEL[s.base.option.mode]}, ${LOC[s.base.option.from]?.name ?? s.base.option.from} to ${LOC[s.base.option.to]?.name ?? s.base.option.to} | ${MODE_LABEL[o.alt.option.mode]}, ${LOC[o.alt.option.from]?.name ?? o.alt.option.from} to ${LOC[o.alt.option.to]?.name ?? o.alt.option.to} | ${fmtKg(o.savedKgMonth.kg)} CO2e | ${fmtKg(o.savedKgMonth.lo)} to ${fmtKg(o.savedKgMonth.hi)} | ${o.transitDelta == null ? 'no history' : `${o.transitDelta > 0 ? '+' : ''}${o.transitDelta} days`} |`);
      lines.push('');
      lines.push('Estimates at your volume and typical weight in this period. Legs before and after are assumed unchanged.');
    }
    if (tgt) {
      // client-safe: clientPathway drops every cost field (#183)
      const electric = electricModel(savedElectric(k.events, clientId) ?? electricDefaults(DEFAULT_TRUCK), sources.costInputs.read(k.events), k.now, sources.lanes.all(), clientId, shipsAll, k.now - PATH_ASSUMPTIONS.windowDays * 864e5);
      const pw = clientPathway(pathway(shipsAll, clientId, k.now, tgt, DEFAULT_PATH_SETTINGS, k.rateCards, k.loads, electric));
      const lastM = pw.months[pw.months.length - 1];
      if (pw.shipments && lastM && pw.goal != null) {
        lines.push('');
        lines.push('### A pathway to your target');
        lines.push(`With all four levers below, your intensity would go from ${pw.current.kg} g per tonne-km now to ${lastM.projected.kg} g (likely ${lastM.projected.lo} to ${lastM.projected.hi} g) by ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(lastM.month)}, against a goal of ${pw.goal} g: ${pw.meets ? 'enough to meet the target' : `${+(lastM.projected.kg - pw.goal).toFixed(1)} g short of it`}.`);
        lines.push('');
        lines.push('| Lever | Saved a month | Likely range | Full effect after | Transit change |');
        lines.push('| --- | --- | --- | --- | --- |');
        for (const l of pw.levers) lines.push(`| ${l.label} (${l.scope}) | ${fmtKg(l.savedKgMonth.kg)} CO2e | ${fmtKg(l.savedKgMonth.lo)} to ${fmtKg(l.savedKgMonth.hi)} | ${l.rampMonths} ${l.rampMonths === 1 ? 'month' : 'months'} | ${l.transitDays == null ? 'not measured' : `${l.transitDays > 0 ? '+' : ''}${l.transitDays} days`} |`);
        lines.push('');
        for (const l of pw.levers) lines.push(`- **${l.label}.** ${l.assumption}`);
        lines.push('');
        lines.push(`Estimates from your last ${PATH_ASSUMPTIONS.windowDays} days of deliveries, with volume and the mix of lanes held at that level. Each lever works on what the ones before it leave, so no tonne is counted twice.`);
      }
    }
  }
  lines.push('');
  lines.push('## How these figures are calculated');
  for (const id of ['onTime', 'delay', 'co2', ...(em.measuredKg > 0 ? ['co2Measured'] : [])]) lines.push(`- **${MEASURE[id].name}.** ${MEASURE[id].definition}`);
  if (risk.lines.length) lines.push(`- **${OTHER_DEFINITIONS.stockAtRisk.name}.** ${OTHER_DEFINITIONS.stockAtRisk.definition}`);
  if (lo.lines) lines.push(`- **${OTHER_DEFINITIONS.lineOtif.name}.** ${OTHER_DEFINITIONS.lineOtif.definition}`);
  if (em.shipments) for (const id of ['emissionsReport', 'emissionsTarget', 'modalShift', ...(clientId && projectEmissionTargets(k.events).has(clientId) ? ['carbonPathway'] : [])]) lines.push(`- **${OTHER_DEFINITIONS[id].name}.** ${OTHER_DEFINITIONS[id].definition}`);
  return lines.join('\n');
}

function Report({ a, f }: { a: A; f: Filter }) {
  const k = useKernel();
  const clientId = f.client ?? '';
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string; url?: string } | null>(null);
  const model = useTwinModel();
  const fc = useMemo(() => {
    if (!model || !clientId) return undefined;
    const live = k.list.filter((s) => s.plan.clientId === clientId && !s.actualDelivery);
    if (!live.length) return undefined;
    return new Map(runTwin(model, live, Date.now(), null, k.radar?.incidents ?? [], 300).ships.map((t) => [t.sid, forecastOf(t)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, clientId, k.list.length]);
  const md = useMemo(() => (clientId ? buildReport(clientId, a, f, k, summary || undefined, fc) : ''), [clientId, a, f, k, summary, fc]);
  useEffect(() => {
    setSummary('');
    setMsg(null);
  }, [clientId, f.from]);
  if (!clientId) return <Empty title="Pick a client">Choose a client in the filter row above. The pack covers the selected date range, and can be created as an editable Claude Doc to share, or copied.</Empty>;
  const facts = md.split('## Late deliveries')[0].slice(0, 6000);
  return (
    <div className="grid h-full min-h-0 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="scroll-y min-h-0 bg-raise">
        <article className="mx-auto max-w-[760px] px-6 py-6">
          <ReportPreview md={md} />
        </article>
      </div>
      <aside className="space-y-3 border-l border-line bg-panel p-4">
        <h2 className="text-[14px] font-semibold">Report pack for {CLIENT[clientId].short}</h2>
        <p className="text-[12.5px] text-muted">Built from the same numbers as the dashboard, for {day(f.from)} to {day(f.to)}. This is how clients get reporting until the client portal arrives with a real backend.</p>
        <Btn
          kind="ai"
          disabled={!!busy}
          onClick={async () => {
            setBusy('Claude is writing the summary…');
            setMsg(null);
            try {
              setSummary(await reportSummary(facts));
            } catch (e) {
              setMsg({ ok: false, t: e instanceof AiError ? e.message : 'The summary failed.' });
            } finally {
              setBusy(null);
            }
          }}
        >
          {summary ? 'Rewrite the summary' : 'Add an executive summary with Claude'}
        </Btn>
        {summary && (
          <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={6} className="w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[12.5px]" aria-label="Summary" />
        )}
        <div className="flex flex-wrap gap-2">
          <Btn
            kind="solid"
            disabled={!!busy || md.length > 30000}
            onClick={async () => {
              setBusy('Creating the doc…');
              setMsg(null);
              try {
                const r = await createClaudeDoc(`${CLIENT[clientId].short} logistics report ${day(f.from)} to ${day(f.to)}`, md);
                setMsg({ ok: true, t: 'Created in Claude Docs.', url: r.url });
              } catch (e) {
                setMsg({ ok: false, t: e instanceof AiError ? e.message : 'Creating the doc failed.' });
              } finally {
                setBusy(null);
              }
            }}
          >
            Create as a Claude Doc
          </Btn>
          <Btn kind="line" onClick={() => navigator.clipboard?.writeText(md).then(() => setMsg({ ok: true, t: 'Copied as Markdown.' })).catch(() => setMsg({ ok: false, t: 'Copy was blocked here.' }))}>
            Copy Markdown
          </Btn>
        </div>
        {busy && <div className="text-[12.5px] text-muted">{busy}</div>}
        {msg && (
          <div className={cx('text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>
            {msg.t}{' '}
            {msg.url && (
              <a href={msg.url} target="_blank" rel="noreferrer" className="underline">
                Open it
              </a>
            )}
          </div>
        )}
        <p className="text-[12px] text-muted">The doc is created in your own Claude Docs, private to you until you share it.</p>
      </aside>
    </div>
  );
}

// tiny markdown renderer for our own generated report (headings, tables, paragraphs) — text only, no HTML
export function ReportPreview({ md }: { md: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = md.split('\n');
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith('# ')) blocks.push(<h1 key={i} className="mb-3 text-[24px] font-semibold leading-tight">{l.slice(2)}</h1>);
    else if (l.startsWith('## ')) blocks.push(<h2 key={i} className="mb-2 mt-6 text-[16px] font-semibold">{l.slice(3)}</h2>);
    else if (l.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!/^\|\s*-/.test(lines[i])) rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
        i++;
      }
      blocks.push(
        <table key={i} className="mb-2 w-full text-[13px]">
          <thead>
            <tr className="text-left text-muted">
              {rows[0].map((h, j) => (
                <th key={j} className="border-b border-line py-1 pr-3 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(1).map((r, j) => (
              <tr key={j} className="border-b border-line2">
                {r.map((c, m) => (
                  <td key={m} className="tnum py-1 pr-3">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    } else if (/^_.+_$/.test(l.trim())) blocks.push(<p key={i} className="mb-2 text-[13.5px] italic leading-relaxed text-muted">{l.trim().slice(1, -1)}</p>);
    else if (l.trim()) blocks.push(<p key={i} className="mb-2 text-[13.5px] leading-relaxed">{l}</p>);
    i++;
  }
  return <>{blocks}</>;
}
