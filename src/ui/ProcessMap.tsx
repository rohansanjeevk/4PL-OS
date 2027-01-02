import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTY, canonicalRef } from '@/kernel/ref';
import type { Filter } from '@/kernel/analytics';
import { DIMENSION, OTHER_DEFINITIONS, buildRows } from '@/kernel/metrics';
import { layout, nodeTitle, processMap, type PEdge, type PNode, type ProcessMap, type Variant } from '@/kernel/process';
import type { ShipmentState } from '@/kernel/types';
import { useUi } from './Shell';
import { openStageWith } from './openStage';
import { ibpCycleCard, projectIbpCycles } from '@/kernel/ibpcycle';
import { capaCard, projectCapa } from '@/kernel/capa';
import { Def, Drill } from './Explore';
import { Btn, Chevron, cx, Empty, PageHead, rowOpen } from './bits';
import { backhaulCard, connectionWatchCard, creditExposureCard, departureCard, oversizeCard, packagingCard, recallTraceCard, streetTurnCard, categoryCard, clientLifeCard, contractLifeCard, costServeCard, masterDataCard, riskResilienceCard, supplyPlanCard, CARD_TAB, type ProcessCard } from '@/kernel/processhub';
import { clientLifeViews, projectClientLife } from '@/kernel/clientlife';
import { bridge as soeBridge, plannedWeeks, projectSoe, soeCard } from '@/kernel/soe';
import { adoptedPolicies, projectStockPolicy, stockPolicyCard } from '@/kernel/stockpolicy';
import { projectMasterGovernance } from '@/kernel/masterdata';
import { projectSupplyPlan } from '@/kernel/supplyplan';
import { categoryRows, projectCategoryRisk, sourcingCalendar, tenderSavings } from '@/kernel/category';
import { spendLines } from '@/kernel/spend';
import { projectTdabc } from '@/kernel/costserve';
import { projectRisk, registerFlags } from '@/kernel/risk';
import { contractRegister, projectContractLife } from '@/kernel/contractlife';
import { day } from './format';
import { decarbonCard, decarbonProgramme, exampleTarget, projectDecarbon, TEAM_SCOPE } from '@/kernel/decarbon';
import { CLIENTS } from '@/kernel/ref';
import { dataIndicesCard, sampleDataIndices } from '@/kernel/dataindices';
import { projectWms, wmsCard } from '@/kernel/wms';
import { dutyFinCard, projectDutyFin } from '@/kernel/dutyfin';
import { backhaulMatches } from '@/kernel/backhaul';
import { departureAdvice } from '@/kernel/departure';
import { streetTurnMatches } from '@/kernel/streetturn';
import { oversizeChecks } from '@/kernel/oversize';
import { creditExposure } from '@/kernel/creditexposure';
import { recordedLots } from '@/kernel/recalltrace';
import { connectionWatch } from '@/kernel/connectionwatch';
import { packagingBalances } from '@/kernel/packaging';
import { projectPay } from '@/kernel/payables';
import { useProductMaster } from './usePacks';
import { roadTimeSettings } from '@/kernel/roadtime';

const hrs = (h: number) => (Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} d` : `${h.toFixed(Math.abs(h) < 10 ? 1 : 0)} h`);
const pct = (v: number) => `${Math.round(v * 100)}%`;
const rng = (lo: number, hi: number) => `${Math.round(lo * 100)} to ${Math.round(hi * 100)}%`;
const plural = (n: number, w: string) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`;

// one hue, light to dark: the hours on a connection
const RAMP = ['var(--q1)', 'var(--q2)', 'var(--q3)', 'var(--q4)', 'var(--q5)'];
const SCALE = {
  time: { name: 'Time between the two steps', cuts: [6, 24, 72, 168], labels: ['under 6 h', '6 to 24 h', '1 to 3 days', '3 to 7 days', 'over 7 days'] },
  over: { name: 'Time over plan', cuts: [0.5, 3, 6, 12], labels: ['on or under plan', 'up to 3 h over', '3 to 6 h over', '6 to 12 h over', 'more than 12 h over'] },
};
type Colour = keyof typeof SCALE;
const bucket = (v: number, cuts: number[]) => cuts.filter((c) => v >= c).length;

type Sel = { kind: 'node' | 'edge' | 'variant' | 'carrier'; key: string };
const DETAIL = [
  ['main', 'Main paths'],
  ['most', 'Most paths'],
  ['all', 'Every path'],
] as const;

/** Processes hub cards (#728), contributed by each module in its own PR; the hub screen is #728, so
 *  cards live here until it lands. Each card: what the process is, its framework, its stages, live
 *  health from the events, and the way to where it is worked and learned. */
function ProcessCards() {
  const k = useKernel();
  const ui = useUi();
  const gov = useMemo(() => projectMasterGovernance(k.events), [k.events]);
  const waiting = gov.proposals.filter((x) => x.status === 'proposed').length;
  const tdabc = useMemo(() => projectTdabc(k.events), [k.events]);
  const supply = useMemo(() => projectSupplyPlan(k.events), [k.events]);
  const proposals = [...supply.commitments.values()].filter((c) => c.reply === 'proposed').length;
  const catHealth = useMemo(() => {
    const lines = spendLines(k.invoices, k.shipments);
    const rows = categoryRows(lines, k.shipments, projectCategoryRisk(k.events));
    const cal = sourcingCalendar(k.rateCards.values(), k.rfqs.values(), lines, k.now);
    const due = cal.filter((x) => x.status === 'overdue' || x.status === 'no-contract').length;
    const savings = tenderSavings(k.rfqs.values(), k.rateCards, lines);
    return {
      text: rows.length
        ? `${rows.length} categories with approved spend · ${due} lane${due === 1 ? '' : 's'} to tender now · ${savings.length} awarded lane share${savings.length === 1 ? '' : 's'} tracked for savings`
        : 'No approved carrier invoices yet, so no category spend to position',
      attention: due > 0,
    };
  }, [k.invoices, k.shipments, k.events, k.rateCards, k.rfqs, k.now]);
  const register = useMemo(
    () => contractRegister({ clientContracts: k.clientContracts, rateCards: [...k.rateCards.values()], state: projectContractLife(k.events), now: k.now }),
    [k.clientContracts, k.rateCards, k.events, k.now],
  );
  const overdue = register.reduce((n, r) => n + r.obligations.filter((o) => o.state === 'overdue').length, 0);
  const decarbon = useMemo(() => {
    const ships = [...k.shipments.values(), ...k.archived.values()];
    const st = projectDecarbon(k.events);
    const recorded = st.targets.get(TEAM_SCOPE) ?? null;
    const target = recorded ?? (k.canSimulate ? exampleTarget(ships, TEAM_SCOPE, k.now) : null);
    return decarbonProgramme({ ships, scope: TEAM_SCOPE, clientIds: CLIENTS.map((c) => c.id), now: k.now, cards: k.rateCards, loads: k.loads, target, example: !recorded && !!target, chosen: st.chosen.get(TEAM_SCOPE) ?? new Set() });
  }, [k.shipments, k.archived, k.events, k.canSimulate, k.now, k.rateCards, k.loads]);
  const notice = register.filter((r) => r.renewal && r.renewal.state !== 'ok').length;
  const capa = useMemo(() => projectCapa(k.events), [k.events]);
  const outstanding = [...capa.values()].flatMap((c) => c.actions).filter((a) => a.closedAt == null).length;
  const riskFlags = useMemo(() => registerFlags(projectRisk(k.events), k.now), [k.events, k.now]);
  const soe = useMemo(() => projectSoe(k.events), [k.events]);
  const soeWeek = plannedWeeks(soe)[0];
  const soeGaps = soeWeek ? (soeBridge(soe, soeWeek)?.gaps.length ?? 0) : 0;
  const soeOpen = [...soe.actions.values()].filter((a) => a.status === 'open').length;
  const stockPolicy = useMemo(() => projectStockPolicy(k.events), [k.events]);
  const adoptedCount = adoptedPolicies(stockPolicy).size;
  const waitingPolicies = [...stockPolicy.proposals.values()].filter((p) => !stockPolicy.decisions.has(p.id)).length;
  const life = useMemo(
    () => clientLifeViews({ clientIds: CLIENTS.map((c) => c.id), state: projectClientLife(k.events), contracts: k.clientContracts, now: k.now }),
    [k.events, k.clientContracts, k.now],
  );
  const lifeOverdue = life.reduce((n, v) => n + v.due.filter((d) => d.overdueDays > 0).length, 0);
  const lifePending = life.reduce((n, v) => n + v.changes.filter((c) => c.status === 'proposed').length, 0);
  const cycles = useMemo(() => projectIbpCycles(k.events), [k.events]);
  const wms = useMemo(() => projectWms(k.events), [k.events]);
  const wmsOpenPicks = [...wms.picks.values()].filter((x) => x.status !== 'dispatched').length;
  const awaiting = [...cycles.values()].filter((c) => !c.decision?.signedAt).length;
  const backhaul = useMemo(() => backhaulMatches(k.shipments.values(), k.orders.values(), k.now), [k.shipments, k.orders, k.now]);
  const departure = useMemo(() => {
    const road = roadTimeSettings(k.events, k.workspace === 'live');
    const waiting = [...k.orders.values()].filter((o) => o.status === 'Open').sort((a, b) => a.requiredAt - b.requiredAt).slice(0, 50);
    return waiting.map((o) => departureAdvice(o, k.now, road.timing, road.windows)).filter((a) => a != null);
  }, [k.orders, k.events, k.workspace, k.now]);
  const streetTurn = useMemo(() => streetTurnMatches(k.shipments.values(), k.orders.values(), k.now), [k.shipments, k.orders, k.now]);
  const master = useProductMaster();
  const oversize = useMemo(() => oversizeChecks(k.orders.values(), master), [k.orders, master]);
  const oversizeFlagged = oversize.filter((c) => c.piece != null).length;
  const oversizeUnchecked = oversize.filter((c) => c.piece == null && c.uncheckedSkus.length > 0).length;
  const exposure = useMemo(() => {
    const coarseNow = Math.floor(k.now / 300_000) * 300_000;
    const rows = [...new Map([...k.archived, ...k.shipments]).values()].filter((x) => x.actualDelivery != null).map(k.billRow);
    const unbilled = new Map<string, number>();
    for (const r of rows) if (!r.invoiceId && r.revenueInr != null && r.revenueInr > 0) {
      const id = canonicalRef('client', r.s.plan.clientId);
      unbilled.set(id, (unbilled.get(id) ?? 0) + r.revenueInr);
    }
    return creditExposure(projectPay(k.events, k.invoices, k.clientInvoices, coarseNow).receivables, k.clientInvoices, k.clientContracts, unbilled, coarseNow);
  }, [k.archived, k.shipments, k.billRow, k.events, k.invoices, k.clientInvoices, k.clientContracts, k.now]);
  const exposureOver = exposure.filter((x) => x.state === 'over').length;
  const exposureNear = exposure.filter((x) => x.state === 'near').length;
  const exposureUnchecked = exposure.filter((x) => x.state === 'not checked').length;
  const lots = useMemo(() => recordedLots(k.orders.values(), k.shipments.values()), [k.orders, k.shipments]);
  const watch = useMemo(() => connectionWatch(k.shipments.values(), k.now), [k.shipments, k.now]);
  const packaging = useMemo(() => packagingBalances(k.events as unknown as Iterable<{ type: string } & Record<string, unknown>>, k.now), [k.events, k.now]);
  const cards: ProcessCard[] = [
    ibpCycleCard(`${cycles.size} cycles · ${awaiting} awaiting sign-off${k.workspace === 'sandbox' ? ' (simulated)' : ''}`, awaiting > 0),
    capaCard(`${capa.size} quality cases · ${outstanding} open actions${k.workspace === 'sandbox' ? ' (simulated workspace)' : ''}`, outstanding > 0),
    masterDataCard(
      `${waiting} change proposal${waiting === 1 ? '' : 's'} waiting · ${gov.merges.length} duplicate${gov.merges.length === 1 ? '' : 's'} merged · owners named for ${gov.owners.size} of 5 domains`,
      waiting > 0 || gov.owners.size < 5,
    ),
    costServeCard(
      tdabc.setByAdmin ? 'Activity times and rates set by an admin, with sources' : 'Activity times and rates are still stated assumptions — an admin has not set them yet',
      !tdabc.setByAdmin,
    ),
    supplyPlanCard(
      supply.sources.size
        ? `${supply.sources.size} supply source${supply.sources.size === 1 ? '' : 's'}${supply.simulated ? ' (simulated)' : ''}, ${supply.commitments.size} supplier repl${supply.commitments.size === 1 ? 'y' : 'ies'} recorded (${proposals} proposing a change), ${supply.choices.size} gap option${supply.choices.size === 1 ? '' : 's'} chosen`
        : 'No supply sources on record yet: suppliers do not limit the plan',
      !supply.sources.size || proposals > 0,
    ),
    decarbonCard(
      decarbon.target
        ? `${decarbon.example ? 'Simulated example target' : 'Team target'}: cut ${decarbon.target.cutPct}% by ${decarbon.target.targetYear} · estimated series ${decarbon.progress?.estimated.onPath ? 'on the pathway' : 'over the pathway'} · ${decarbon.chosenTonnesPerYear} t a year of levers chosen`
        : 'No science-based target recorded yet · levers are priced on the cost curve either way',
      !decarbon.target || decarbon.progress?.estimated.onPath === false || decarbon.progress?.measured.onPath === false,
    ),
    categoryCard(catHealth.text, catHealth.attention),
    contractLifeCard(
      `${register.length} contracts on the register · ${overdue} obligation${overdue === 1 ? '' : 's'} overdue · ${notice} renewal${notice === 1 ? '' : 's'} needing notice or ended`,
      overdue > 0 || notice > 0,
    ),
    riskResilienceCard(
      `${riskFlags.byBand.extreme + riskFlags.byBand.high} high or extreme risks · ${riskFlags.overdueReviews.length} reviews overdue · ${riskFlags.uncovered.length} high risks with no playbook`,
      riskFlags.overdueReviews.length > 0 || riskFlags.uncovered.length > 0,
    ),
    soeCard(
      soeWeek
        ? `Week of ${soeWeek}: ${soeGaps} gap${soeGaps === 1 ? '' : 's'} past threshold · ${soeOpen} action${soeOpen === 1 ? '' : 's'} open · ${soe.decisions.size} decision${soe.decisions.size === 1 ? '' : 's'} logged`
        : 'No weekly plan recorded yet — the bridge starts with the week’s share of the IBP plan',
      soeGaps > 0,
    ),
    stockPolicyCard(
      `${adoptedCount} adopted target${adoptedCount === 1 ? '' : 's'} feeding the supply plan · ${waitingPolicies} polic${waitingPolicies === 1 ? 'y' : 'ies'} waiting for a decision`,
      waitingPolicies > 0,
    ),
    clientLifeCard(
      `${life.filter((v) => v.stage === 'run').length} clients in run · ${lifeOverdue} governance review${lifeOverdue === 1 ? '' : 's'} overdue · ${lifePending} change request${lifePending === 1 ? '' : 's'} waiting`,
      lifeOverdue > 0 || lifePending > 0,
    ),
    wmsCard(
      wms.customers.size
        ? `${wms.customers.size}${k.workspace === 'sandbox' ? ' practice' : ''} customer${wms.customers.size === 1 ? '' : 's'} · ${wms.pallets.size} pallets stored · ${wmsOpenPicks} pick list${wmsOpenPicks === 1 ? '' : 's'} open${k.workspace === 'sandbox' ? ' (simulated)' : ''}`
        : k.workspace === 'sandbox'
          ? 'Load the practice warehouse under Network to receive, pick and dispatch for two made-up customers'
          : 'No warehouse customers yet: set a site and a customer up under Network',
      false,
    ),
    dutyFinCard(
      k.workspace === 'sandbox' ? `${projectDutyFin(k.events).size} practice requests recorded (simulated; nothing sent, borrowed or paid)` : 'Simulated sandbox slice only; no regulated lender is connected',
      false,
    ),
    dataIndicesCard(
      k.workspace === 'sandbox' ? `${sampleDataIndices(k.now).length} simulated lane indices above the 5-team and 20-observation thresholds` : 'Simulated sandbox slice only; no live licensed index or API key yet',
      false,
    ),
    backhaulCard(
      backhaul.length
        ? `${backhaul.length} return-load suggestion${backhaul.length === 1 ? '' : 's'} on the Orders screen${k.workspace === 'sandbox' ? ' (simulated)' : ''} · about ${Math.round(backhaul.reduce((n, m) => n + m.emptyKmAvoided, 0)).toLocaleString('en-IN')} empty km avoided if every carrier confirms (estimate)`
        : 'No arriving truck matches a waiting order right now',
      backhaul.length > 0,
    ),
    departureCard(
      departure.length
        ? `${departure.length} waiting order${departure.length === 1 ? '' : 's'} advised on the Orders screen${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${departure.filter((a) => a.latestOnTime == null).length} cannot arrive by the required date · ${departure.filter((a) => a.leaveLaterSameArrival != null).length} could leave later and arrive at the same time (estimates)`
        : 'No waiting road order to advise on right now',
      departure.some((a) => a.latestOnTime == null),
    ),
    streetTurnCard(
      streetTurn.length
        ? `${streetTurn.length} street-turn suggestion${streetTurn.length === 1 ? '' : 's'} on the Orders screen${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${streetTurn.reduce((n, m) => n + m.emptyMovesAvoided, 0)} empty moves avoided if every line approves (counted)`
        : 'No arriving container matches a waiting export right now',
      streetTurn.length > 0,
    ),
    oversizeCard(
      oversizeFlagged || oversizeUnchecked
        ? `${oversizeFlagged} waiting road order${oversizeFlagged === 1 ? '' : 's'} flagged oversize on the Orders screen${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${oversizeUnchecked} not checked, because a package size is a guess`
        : 'No waiting road order is flagged oversize right now',
      oversizeFlagged > 0,
    ),
    creditExposureCard(
      exposure.length
        ? `${exposureOver} client${exposureOver === 1 ? '' : 's'} over the limit on record on Client billing${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${exposureNear} near it · ${exposureUnchecked} not checked, because no limit is on record`
        : 'No client owes or is about to owe anything right now',
      exposureOver > 0,
    ),
    recallTraceCard(
      lots.length
        ? `${lots.length} recorded SKU lot${lots.length === 1 ? '' : 's'} can be traced on the Tower under Stock at risk${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${lots.reduce((n, l) => n + l.qty, 0).toLocaleString('en-IN')} units on recorded-lot lines`
        : 'No SKU lot is recorded yet, so there is no lot to trace',
      false,
    ),
    connectionWatchCard(
      watch.rows.length || watch.differentPlace || watch.unreadable
        ? `${watch.missed} hand-over${watch.missed === 1 ? '' : 's'} missed as planned on the Shipments screen${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${watch.tight} tight under the assumed ${watch.tightH}-hour line · ${watch.ok} with room to spare`
        : 'No leg hand-over is still to come right now',
      watch.missed > 0,
    ),
    packagingCard(
      packaging.movements || packaging.unreadable
        ? `${packaging.balance.toLocaleString('en-IN')} returnable unit${packaging.balance === 1 ? '' : 's'} still out with ${packaging.holders} holder${packaging.holders === 1 ? '' : 's'} below Stock by site${k.workspace === 'sandbox' ? ' (simulated)' : ''} · ${packaging.unmatchedReturns} unmatched return${packaging.unmatchedReturns === 1 ? '' : 's'} counted apart`
        : 'No packaging movement recorded yet: not checked, not zero held',
      packaging.unmatchedReturns > 0,
    ),
  ];
  return (
    <section aria-label="Processes" className="border-b border-line px-5 py-3">
      <h2 className="text-section font-semibold">Processes</h2>
      <p className="text-[12px] text-muted">End-to-end processes the OS runs, each with its Academy track. More arrive as their modules merge (#728).</p>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        {cards.map((c) => (
          <article key={c.id} className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">{c.title}</span>
              <span className={c.attention ? 'text-amber' : 'text-muted'}>{c.attention ? 'Needs a person' : 'In hand'}</span>
            </div>
            <p className="mt-1">{c.what}</p>
            <p className="mt-1 text-muted">{c.framework}</p>
            <p className="mt-1 text-muted">{c.stages.join(' → ')}</p>
            <p className="mt-1">{c.health}</p>
            <div className="mt-2 flex gap-1">
              <Btn
                kind="solid"
                onClick={() => void openStageWith(ui.go, c.route, c.click?.slice(1), CARD_TAB[c.id])}
              >
                Open {c.click?.join(' → ') ?? c.title}
              </Btn>
              <Btn kind="line" onClick={() => ui.go('academy')}>Learn it in the Academy</Btn>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/** The paths delivered shipments actually took, drawn from the event log and set against the plan. */
export function ProcessMapView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const ui = useUi();
  const [lane, setLane] = useState('');
  const [carrier, setCarrier] = useState('');
  const [detail, setDetail] = useState<(typeof DETAIL)[number][0]>('main');
  const [colour, setColour] = useState<Colour>('time');
  const [sel, setSel] = useState<Sel | null>(null);
  const [allVariants, setAllVariants] = useState(false);
  const [allEdges, setAllEdges] = useState(false);
  const [table, setTable] = useState(false);

  const all = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads), [f, ships, k.exceptions, k.contractFor, k.orders, k.loads]);
  const lanes = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of all) m.set(DIMENSION.lane.key(r), (m.get(DIMENSION.lane.key(r)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const carriers = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of all) for (const id of new Set(r.s.legs.map((l) => l.partyId))) m.set(id, (m.get(id) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const rows = useMemo(() => all.filter((r) => (!lane || DIMENSION.lane.key(r) === lane) && (!carrier || r.s.legs.some((l) => l.partyId === carrier))), [all, lane, carrier]);
  const map = useMemo(() => processMap(rows), [rows]);
  // a selection made under one set of filters means nothing under another. The clock ticking does not
  // clear it: the map is redrawn from the same shipments and the selection is looked up again by its key.
  useEffect(() => {
    setSel(null);
  }, [lane, carrier, f.client, f.mode]);
  const mapRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // a path is chosen from the table underneath: bring the map, where it is traced, back into view
    if (sel?.kind === 'variant') mapRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [sel]);

  const minN = detail === 'all' ? 1 : detail === 'most' ? Math.max(1, Math.ceil(map.n * 0.01)) : Math.max(2, Math.ceil(map.n * 0.05));
  const selVariant = sel?.kind === 'variant' ? map.variants.find((v) => v.key === sel.key) : undefined;
  const onPath = useMemo(() => {
    if (!selVariant) return null;
    const s = new Set<string>();
    for (let i = 1; i < selVariant.nodes.length; i++) s.add(`${selVariant.nodes[i - 1]}>${selVariant.nodes[i]}`);
    return s;
  }, [selVariant]);
  const shown = useMemo(() => map.edges.filter((e) => e.n >= minN || onPath?.has(e.key) || (sel?.kind === 'edge' && sel.key === e.key)), [map, minN, onPath, sel]);
  const hidden = map.edges.length - shown.length;

  const picked: { title: string; ids: string[] } | null = useMemo(() => {
    if (!sel) return null;
    if (sel.kind === 'node') {
      const n = map.nodes.find((x) => x.id === sel.key);
      return n ? { title: nodeTitle(n.id), ids: n.ids } : null;
    }
    if (sel.kind === 'edge') {
      const e = map.edges.find((x) => x.key === sel.key);
      return e ? { title: `${nodeTitle(e.from)} → ${nodeTitle(e.to)}`, ids: e.ids } : null;
    }
    if (sel.kind === 'variant') return selVariant ? { title: `${selVariant.journey}: ${selVariant.note}`, ids: selVariant.ids } : null;
    const c = map.carriers.find((x) => x.partyId === sel.key);
    return c ? { title: `${c.name}: legs that left the plan`, ids: c.ids } : null;
  }, [sel, map, selVariant]);
  const idsKey = picked?.ids.join(',') ?? '';
  // kept the same object while the same shipments are picked, so the list does not jump back into view on every clock tick
  const group = useMemo(() => {
    if (!picked) return null;
    const s = new Set(picked.ids);
    return { key: sel!.key, label: picked.title, rows: rows.filter((r) => s.has(r.id)), cells: {} };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.kind, sel?.key, idsKey]);
  const drill = group && picked && (
    <Drill
      g={group}
      title={picked.title}
      onClose={() => setSel(null)}
      onOpenList={(ids) => {
        ui.setShipFilter({ ids: ids.join(','), idsLabel: `Process map: ${picked.title}` });
        ui.go('shipments');
      }}
    />
  );

  const field = 'h-7 max-w-[240px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
  const filters = (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2">
      <select aria-label="Lane" value={lane} onChange={(e) => setLane(e.target.value)} className={field}>
        <option value="">All lanes</option>
        {lanes.map(([key, n]) => (
          <option key={key} value={key}>
            {DIMENSION.lane.label(key)} ({n})
          </option>
        ))}
      </select>
      <select aria-label="Carrier" value={carrier} onChange={(e) => setCarrier(e.target.value)} className={field}>
        <option value="">All carriers</option>
        {carriers.map(([id, n]) => (
          <option key={id} value={id}>
            {PARTY[id]?.name ?? id} ({n})
          </option>
        ))}
      </select>
      {(lane || carrier) && (
        <Btn
          onClick={() => {
            setLane('');
            setCarrier('');
          }}
        >
          Clear
        </Btn>
      )}
      <span className="text-[12px] text-muted">Client and mode are set at the top of the page.</span>
    </div>
  );

  if (!map.n)
    return (
      <div className="h-full overflow-y-auto">
        <ProcessCards />
        {filters}
        <Empty title="No delivered shipments in this view">The map is drawn from shipments delivered in the period. Widen the period or clear a filter.</Empty>
      </div>
    );

  const top = map.variants.slice(0, 5).reduce((a, v) => a + v.n, 0);
  const slow = map.edges.filter((e) => e.planned && e.overH != null && e.n >= 6).sort((a, b) => b.overH! - a.overH!)[0];
  const variants = allVariants ? map.variants : map.variants.slice(0, 8);
  const head = 'border-b border-line px-3 py-1.5 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line px-3 py-1.5';
  const is = (kind: Sel['kind'], key: string) => sel?.kind === kind && sel.key === key;
  const toggle = (kind: Sel['kind'], key: string) => setSel(is(kind, key) ? null : { kind, key });

  return (
    <div className="h-full overflow-y-auto">
      <PageHead
        eyebrow={`Process map · ${plural(map.n, 'shipment')} delivered ${day(f.from)} to ${day(f.to)}`}
        title={
          <>
          {map.followed.n.toLocaleString('en-IN')} of {plural(map.n, 'shipment')} followed the planned steps from start to finish ({pct(map.followed.rate)}; range {rng(map.followed.lo, map.followed.hi)}).
          <Def name={OTHER_DEFINITIONS.followedPlan.name} text={OTHER_DEFINITIONS.followedPlan.definition} />
          </>
        }
        sub={
          <div className="max-w-[90ch]">
          They took {plural(map.variants.length, 'different path')}; the {Math.min(5, map.variants.length)} most common carry {pct(top / map.n)} of them.
          {slow && slow.overH! > 0.5 ? ` The planned step running furthest over is ${nodeTitle(slow.from).toLowerCase()} to ${nodeTitle(slow.to).toLowerCase()}: ${hrs(slow.overH!)} over plan on the middle shipment.` : ' No planned step is running meaningfully over its plan.'}
          {map.loops.length > 0 && ` Shipments came back to the same step ${plural(map.loops.reduce((a, l) => a + l.n, 0), 'time')}, most often ${nodeTitle(map.loops[0].node).toLowerCase()}.`}
          </div>
        }
      />
      {k.workspace === 'sandbox' && <p className="border-b border-line bg-amberbg px-5 py-1.5 text-[12px] text-amber">Sandbox: these shipments and their events are simulated.</p>}
      {filters}

      <section ref={mapRef} className="border-b border-line px-5 py-3">
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex items-center gap-1" role="group" aria-label="How many paths to draw">
            {DETAIL.map(([v, l]) => (
              <button key={v} onClick={() => setDetail(v)} aria-pressed={detail === v} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', detail === v ? 'bg-ink text-bg' : 'border border-line bg-raise hover:bg-hover')}>
                {l}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[12.5px]">
            <span className="text-muted">Colour shows</span>
            <select value={colour} onChange={(e) => setColour(e.target.value as Colour)} className={field} aria-label="What the colour of a connection shows">
              <option value="time">time between the two steps</option>
              <option value="over">time over plan</option>
            </select>
          </label>
          <span className="text-[12px] text-muted">
            {detail === 'all' ? 'Every connection is drawn.' : `Drawn: connections taken by at least ${plural(minN, 'shipment')}.`} {hidden > 0 && `${plural(hidden, 'rarer connection')} not drawn.`}
          </span>
        </div>
        <Diagram map={map} edges={shown} colour={colour} sel={sel} onPath={onPath} onSelect={(kind, key) => toggle(kind, key)} />
        <button className="mt-2 text-[12.5px] text-muted hover:text-ink hover:underline" onClick={() => setTable((v) => !v)} aria-expanded={table}>
          <Chevron open={table} className="align-[-1px]" /> The same connections as a table
        </button>
        {table && (
          <div className="mt-2 max-h-[360px] max-w-[1100px] overflow-auto">
            <table className="w-full border-collapse text-[12.5px]">
              <thead className="sticky top-0 bg-bg">
                <tr>
                  <th className={cx(head, 'text-left')}>From</th>
                  <th className={cx(head, 'text-left')}>To</th>
                  <th className={cx(head, 'text-right')}>Shipments</th>
                  <th className={cx(head, 'text-right')}>Middle shipment</th>
                  <th className={cx(head, 'text-right')}>Middle half</th>
                  <th className={cx(head, 'text-right')}>Planned</th>
                  <th className={cx(head, 'text-right')}>Against plan</th>
                </tr>
              </thead>
              <tbody>
                {(allEdges ? map.edges : map.edges.slice(0, 50)).map((e) => (
                  <tr key={e.key} className={cx('cursor-pointer hover:bg-raise', is('edge', e.key) && 'bg-sel')} {...rowOpen(() => toggle('edge', e.key))}>
                    <td className={cell}>{nodeTitle(e.from)}</td>
                    <td className={cell}>{nodeTitle(e.to)}</td>
                    <td className={cx(cell, 'tnum text-right')}>{e.n}</td>
                    <td className={cx(cell, 'tnum text-right')}>{hrs(e.medianH)}</td>
                    <td className={cx(cell, 'tnum text-right text-muted')}>
                      {hrs(e.p25)} to {hrs(e.p75)}
                    </td>
                    <td className={cx(cell, 'tnum text-right')}>{e.plannedH == null ? <span className="text-muted">not in any plan</span> : hrs(e.plannedH)}</td>
                    <td className={cx(cell, 'tnum text-right')}>{e.overH == null ? '—' : `${e.overH > 0 ? '+' : e.overH < 0 ? '−' : ''}${hrs(Math.abs(e.overH))}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {map.edges.length > 50 && (
              <div className="flex items-center gap-3 py-1.5 text-[12px] text-muted">
                <span>{allEdges ? `All ${map.edges.length} connections.` : `The first 50 of ${map.edges.length} connections.`}</span>
                <Btn onClick={() => setAllEdges((x) => !x)}>{allEdges ? 'Show fewer' : `Show all ${map.edges.length}`}</Btn>
              </div>
            )}
          </div>
        )}
      </section>

      {sel?.kind !== 'carrier' && drill}

      <section className="border-b border-line px-5 py-3">
        <h2 className="text-section font-semibold">The paths taken</h2>
        <p className="mt-0.5 max-w-[110ch] text-[12.5px] text-muted">Each row is one distinct sequence of steps. Select a row to trace it on the map and list its shipments under it. The time is from the first reported step to the last.</p>
        <div className="mt-2 max-w-[1100px] overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th className={cx(head, 'text-left')}>Journey</th>
                <th className={cx(head, 'text-left')}>Against the plan</th>
                <th className={cx(head, 'text-right')}>Shipments</th>
                <th className={cx(head, 'w-[250px] text-left')}>Share, with its range</th>
                <th className={cx(head, 'text-right')}>Middle shipment</th>
                <th className={cx(head, 'text-right')}>Middle half</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v) => (
                <VariantRow key={v.key} v={v} max={map.variants[0].hi} on={is('variant', v.key)} onClick={() => toggle('variant', v.key)} cell={cell} />
              ))}
            </tbody>
          </table>
        </div>
        {map.variants.length > 8 && (
          <div className="mt-1.5 flex items-center gap-3 text-[12px] text-muted">
            <span>{allVariants ? `All ${map.variants.length} paths.` : `The 8 most common of ${map.variants.length} paths, covering ${pct(variants.reduce((a, v) => a + v.n, 0) / map.n)} of shipments.`}</span>
            <Btn onClick={() => setAllVariants((x) => !x)}>{allVariants ? 'Show the top 8' : `Show all ${map.variants.length}`}</Btn>
          </div>
        )}
      </section>

      <section className="border-b border-line px-5 py-3">
        <h2 className="text-section font-semibold">
          Leaving the plan, by carrier
          <Def name={OTHER_DEFINITIONS.followedPlan.name} text={OTHER_DEFINITIONS.followedPlan.definition} />
        </h2>
        <p className="mt-0.5 max-w-[110ch] text-[12.5px] text-muted">Counted leg by leg against the carrier of that leg. A leg can appear under more than one reason. With few legs the range is wide: read the range, not the percentage.</p>
        <div className="mt-2 max-w-[1100px] overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                <th className={cx(head, 'text-left')}>Carrier</th>
                <th className={cx(head, 'text-right')}>Legs</th>
                <th className={cx(head, 'text-right')}>Left the plan</th>
                <th className={cx(head, 'w-[270px] text-left')}>Share of legs, with its range</th>
                <th className={cx(head, 'text-right')}>Step not reported</th>
                <th className={cx(head, 'text-right')}>Steps out of order</th>
                <th className={cx(head, 'text-right')}>
                  Further delay
                  <Def name={OTHER_DEFINITIONS.delayAnnounced.name} text={OTHER_DEFINITIONS.delayAnnounced.definition} align="right" />
                </th>
                <th className={cx(head, 'text-right')}>Disruption or intervention</th>
              </tr>
            </thead>
            <tbody>
              {map.carriers.map((c) => (
                <tr key={c.partyId} className={cx(c.off > 0 && 'cursor-pointer', 'hover:bg-raise', is('carrier', c.partyId) && 'bg-sel')} {...(c.off > 0 ? rowOpen(() => toggle('carrier', c.partyId)) : {})}>
                  <td className={cell}>{c.name}</td>
                  <td className={cx(cell, 'tnum text-right')}>{c.legs}</td>
                  <td className={cx(cell, 'tnum text-right')}>{c.off}</td>
                  <td className={cell}>
                    <RateBar rate={c.rate} lo={c.lo} hi={c.hi} max={1} faint={c.legs < 8} />
                  </td>
                  <td className={cx(cell, 'tnum text-right')}>{c.notReported || ''}</td>
                  <td className={cx(cell, 'tnum text-right')}>{c.outOfOrder || ''}</td>
                  <td className={cx(cell, 'tnum text-right')}>{c.delayed || ''}</td>
                  <td className={cx(cell, 'tnum text-right')}>{c.other || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {sel?.kind === 'carrier' && drill}
      <ProcessCards />
    </div>
  );
}

/** A share drawn against a common scale, with the range it could plausibly lie in. */
function RateBar({ rate, lo, hi, max, faint }: { rate: number; lo: number; hi: number; max: number; faint?: boolean }) {
  const x = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-[14px] min-w-0 flex-1">
        <div className="absolute inset-y-[2px] left-0" style={{ width: `${Math.max(x(rate), 0.6)}%`, background: 'var(--s1)', borderRadius: '0 4px 4px 0', opacity: faint ? 0.45 : 1 }} />
        <div className="absolute top-1/2 h-px -translate-y-1/2 bg-ink" style={{ left: `${x(lo)}%`, width: `${Math.max(0, x(hi) - x(lo))}%` }} />
      </div>
      <span className="tnum w-[118px] shrink-0 whitespace-nowrap text-[12px]">
        {pct(rate)} <span className="text-muted">({rng(lo, hi)})</span>
      </span>
    </div>
  );
}

function VariantRow({ v, max, on, onClick, cell }: { v: Variant; max: number; on: boolean; onClick: () => void; cell: string }) {
  return (
    <tr className={cx('cursor-pointer hover:bg-raise', on && 'bg-sel')} {...rowOpen(onClick)} aria-selected={on}>
      <td className={cx(cell, 'whitespace-nowrap')}>{v.journey}</td>
      <td className={cx(cell, v.asPlanned ? 'text-muted' : '')}>{v.note.charAt(0).toUpperCase() + v.note.slice(1)}</td>
      <td className={cx(cell, 'tnum text-right')}>{v.n}</td>
      <td className={cell}>
        <RateBar rate={v.share} lo={v.lo} hi={v.hi} max={max} />
      </td>
      <td className={cx(cell, 'tnum whitespace-nowrap text-right')}>{hrs(v.medianH)}</td>
      <td className={cx(cell, 'tnum whitespace-nowrap text-right text-muted')}>{v.n > 1 ? `${hrs(v.p25)} to ${hrs(v.p75)}` : '—'}</td>
    </tr>
  );
}

// ---------- the drawing ----------
const NODE_H = 46,
  ROW_H = 96,
  PAD_X = 10,
  PAD_Y = 30;
const wrap = (label: string): string[] => {
  if (label.length <= 13) return [label];
  const w = label.split(' ');
  let best = 1,
    gap = Infinity;
  for (let i = 1; i < w.length; i++) {
    const g = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length);
    if (g < gap) {
      gap = g;
      best = i;
    }
  }
  return w.length > 1 ? [w.slice(0, best).join(' '), w.slice(best).join(' ')] : [label];
};

function Diagram({ map, edges, colour, sel, onPath, onSelect }: { map: ProcessMap; edges: PEdge[]; colour: Colour; sel: Sel | null; onPath: Set<string> | null; onSelect: (kind: 'node' | 'edge', key: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1100);
  const [hover, setHover] = useState<Sel | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const visible = useMemo(() => new Set(edges.flatMap((e) => [e.from, e.to])), [edges]);
  const L = useMemo(() => layout(map, visible), [map, visible]);
  const nodes = useMemo(() => map.nodes.filter((n) => L.pos.has(n.id)), [map, L]);
  const colW = Math.max(104, Math.min(136, (width - 2 * PAD_X) / Math.max(1, L.cols)));
  const nodeW = colW - 22;
  const W = L.cols * colW + 2 * PAD_X,
    Ht = L.lanes * ROW_H - (ROW_H - NODE_H) + 2 * PAD_Y;
  const at = (id: string) => {
    const p = L.pos.get(id)!;
    return { x: PAD_X + p.col * colW + (colW - nodeW) / 2, y: PAD_Y + p.lane * ROW_H, col: p.col, lane: p.lane };
  };
  const maxN = Math.max(1, ...edges.map((e) => e.n));
  const scale = SCALE[colour];
  const stroke = (e: PEdge) => {
    const v = colour === 'time' ? e.medianH : e.overH;
    return v == null ? 'var(--faint)' : RAMP[bucket(v, scale.cuts)];
  };
  const focus = hover ?? (sel && (sel.kind === 'node' || sel.kind === 'edge') ? sel : null);
  const lit = (e: PEdge) => (onPath ? onPath.has(e.key) : !focus ? true : focus.kind === 'edge' ? focus.key === e.key : e.from === focus.key || e.to === focus.key);
  const nodeLit = (n: PNode) => (onPath ? [...onPath].some((key) => key.startsWith(`${n.id}>`) || key.endsWith(`>${n.id}`)) : !focus ? true : focus.kind === 'node' ? focus.key === n.id || edges.some((e) => (e.from === focus.key && e.to === n.id) || (e.to === focus.key && e.from === n.id)) : edges.some((e) => e.key === focus.key && (e.from === n.id || e.to === n.id)));

  const geometry = (e: PEdge) => {
    const a = at(e.from),
      b = at(e.to);
    const w = Math.max(1.25, (10 * e.n) / maxN);
    const ah = Math.max(6, w * 0.9 + 4); // arrowhead length
    const cxA = a.x + nodeW / 2,
      cxB = b.x + nodeW / 2;
    if (a.lane === b.lane && b.col === a.col + 1) {
      const y = a.y + NODE_H / 2;
      return { w, ah, d: `M${a.x + nodeW},${y} L${b.x - ah},${y}`, tip: [b.x, y], dir: 'right' as const };
    }
    if (a.lane === b.lane) {
      // skipping ahead arcs over the steps in between; going back arcs under them
      const fwd = b.col > a.col;
      const span = Math.abs(b.col - a.col);
      const y0 = fwd ? a.y : a.y + NODE_H;
      const bend = Math.min(40, 16 + 9 * span) * (fwd ? -1 : 1);
      const x0 = cxA + (fwd ? 14 : -14),
        x1 = cxB + (fwd ? -14 : 14);
      const yEnd = y0 + (fwd ? -ah : ah);
      return { w, ah, d: `M${x0},${y0} C${x0},${y0 + bend} ${x1},${yEnd + bend} ${x1},${yEnd}`, tip: [x1, y0], dir: fwd ? ('down' as const) : ('up' as const) };
    }
    // between rows: leave and arrive vertically, travelling through the gap between the rows
    const down = b.lane > a.lane;
    // each end leans toward the other; straight up and down keep to one side each, so a pair does not overlap
    const lean = b.col > a.col ? 14 : b.col < a.col ? -14 : 0;
    const x0 = cxA + (lean || (down ? -14 : 14)),
      x1 = cxB + (lean ? -lean : down ? -14 : 14);
    const y0 = down ? a.y + NODE_H : a.y,
      yT = down ? b.y : b.y + NODE_H;
    const y1 = yT + (down ? -ah : ah);
    const c = Math.max(16, Math.abs(y1 - y0) * 0.5);
    return { w, ah, d: `M${x0},${y0} C${x0},${y0 + (down ? c : -c)} ${x1},${y1 + (down ? -c : c)} ${x1},${y1}`, tip: [x1, yT], dir: down ? ('down' as const) : ('up' as const) };
  };
  const head = (g: ReturnType<typeof geometry>) => {
    const [x, y] = g.tip;
    const h = g.ah,
      s = Math.max(3.5, g.w * 0.5 + 2.5);
    return g.dir === 'right' ? `${x},${y} ${x - h},${y - s} ${x - h},${y + s}` : g.dir === 'down' ? `${x},${y} ${x - s},${y - h} ${x + s},${y - h}` : `${x},${y} ${x - s},${y + h} ${x + s},${y + h}`;
  };

  const he = hover?.kind === 'edge' ? edges.find((e) => e.key === hover.key) : undefined;
  const hn = hover?.kind === 'node' ? nodes.find((n) => n.id === hover.key) : undefined;
  const readout = he
    ? `${nodeTitle(he.from)} → ${nodeTitle(he.to)}: ${plural(he.n, 'shipment')} of ${map.n.toLocaleString('en-IN')}${he.times > he.n ? `, ${he.times} times` : ''}. Middle shipment ${hrs(he.medianH)} (middle half ${hrs(he.p25)} to ${hrs(he.p75)}). ${he.plannedH == null ? 'Not a step in any plan.' : `Planned ${hrs(he.plannedH)}: ${Math.abs(he.overH!) < 0.05 ? 'on plan' : `${hrs(Math.abs(he.overH!))} ${he.overH! > 0 ? 'over' : 'under'}`}.`}`
    : hn
      ? `${nodeTitle(hn.id)}: ${plural(hn.n, 'shipment')} of ${map.n.toLocaleString('en-IN')} pass through it${hn.visits > hn.n ? `, ${hn.visits} times in all (some come back to it)` : ''}. ${hn.planned ? '' : 'Not a step in any plan.'}`
      : 'Hover a step or a connection for its figures. Select one to list its shipments.';
  const sorted = useMemo(() => [...edges].sort((a, b) => b.n - a.n), [edges]); // thin ones on top, so they can be reached

  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
        <span className="flex items-center gap-1.5">
          <svg width="44" height="12" aria-hidden>
            <line x1="0" y1="6" x2="14" y2="6" stroke="var(--muted)" strokeWidth="1.25" />
            <line x1="20" y1="6" x2="44" y2="6" stroke="var(--muted)" strokeWidth="9" />
          </svg>
          thickness: shipments (1 to {maxN})
        </span>
        <span className="flex items-center gap-1.5">
          {scale.name.toLowerCase()}:
          {scale.labels.map((l, i) => (
            <span key={l} className="flex items-center gap-1">
              <span className="inline-block h-2.5 w-4 rounded-[2px]" style={{ background: RAMP[i] }} />
              {l}
            </span>
          ))}
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="26" height="12" aria-hidden>
            <line x1="0" y1="6" x2="26" y2="6" stroke={colour === 'over' ? 'var(--faint)' : 'var(--muted)'} strokeWidth="2" strokeDasharray="5 4" />
          </svg>
          dashed: not a step in any plan{colour === 'over' && ' (no plan to compare, so no colour)'}
        </span>
      </div>
      <div className="min-h-[34px] text-[12.5px] leading-[1.35]" aria-live="polite" data-testid="process-readout">
        {readout}
      </div>
      <div ref={box} className="overflow-x-auto rounded-[5px] border border-line bg-panel">
        <svg width={W} height={Ht} role="img" aria-label={`Process map: ${nodes.length} steps and ${edges.length} connections across ${map.n} delivered shipments. The same figures are in the table below.`} style={{ display: 'block' }}>
          <g fill="none">
            {sorted.map((e) => {
              const g = geometry(e);
              const on = lit(e);
              const chosen = sel?.kind === 'edge' && sel.key === e.key;
              const c = chosen || hover?.key === e.key ? 'var(--ink)' : stroke(e);
              return (
                <g key={e.key} opacity={on ? 1 : 0.12} data-edge={e.key} data-n={e.n} className="cursor-pointer" onMouseEnter={() => setHover({ kind: 'edge', key: e.key })} onMouseLeave={() => setHover(null)} onClick={() => onSelect('edge', e.key)}>
                  <path d={g.d} stroke="var(--panel)" strokeWidth={g.w + 3} strokeLinecap="butt" />
                  <path d={g.d} stroke={c} strokeWidth={g.w} strokeLinecap="butt" strokeDasharray={e.planned ? undefined : `${Math.max(5, g.w * 1.6)} ${Math.max(4, g.w * 1.1)}`} />
                  <polygon points={head(g)} fill={c} />
                  <path d={g.d} stroke="transparent" strokeWidth={Math.max(14, g.w + 8)} />
                </g>
              );
            })}
          </g>
          {nodes.map((n) => {
            const p = at(n.id);
            const lines = wrap(n.label);
            const chosen = sel?.kind === 'node' && sel.key === n.id;
            const on = nodeLit(n);
            return (
              <g key={n.id} transform={`translate(${p.x},${p.y})`} opacity={on ? 1 : 0.3} data-node={n.id} className="cursor-pointer" tabIndex={0} role="button" aria-label={`${nodeTitle(n.id)}, ${n.n} shipments`} onMouseEnter={() => setHover({ kind: 'node', key: n.id })} onMouseLeave={() => setHover(null)} onFocus={() => setHover({ kind: 'node', key: n.id })} onBlur={() => setHover(null)} onClick={() => onSelect('node', n.id)} onKeyDown={(ev) => (ev.key === 'Enter' || ev.key === ' ') && (ev.preventDefault(), onSelect('node', n.id))}>
                <rect width={nodeW} height={NODE_H} rx={5} fill={n.planned ? 'var(--raise)' : 'var(--bg)'} stroke={chosen || hover?.key === n.id ? 'var(--ink)' : 'var(--axis)'} strokeWidth={chosen ? 2 : 1} strokeDasharray={n.planned ? undefined : '4 3'} />
                <text x={7} y={13} fontSize="9.5" fill="var(--muted)">
                  {n.group}
                </text>
                <text x={nodeW - 7} y={13} fontSize="9.5" fill="var(--muted)" textAnchor="end" className="tnum">
                  {n.n}
                </text>
                {lines.map((l, i) => (
                  <text key={l} x={nodeW / 2} y={(lines.length === 1 ? 32 : 27) + i * 12.5} fontSize="11.5" fontWeight={500} fill="var(--ink)" textAnchor="middle">
                    {l}
                  </text>
                ))}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="mt-1.5 max-w-[120ch] text-[12px] text-muted">
        Boxes are steps, with the number of shipments that passed through each; a dashed box is something that happened that is in no plan. Columns follow the planned order. A connection means one step came straight after the other, by the time each happened.
      </p>
    </div>
  );
}

