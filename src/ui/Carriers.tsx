import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { carrierName, DEFAULT_WEIGHTS, filterCarrierScores, PART_LABEL, PARTS, scoreCarriers, suggestSplits, type CarrierScore, type CarrierScoreQueue, type Part } from '@/kernel/carrierscore';
import { createClaudeDoc, AiError } from '@/kernel/ai';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import type { Filter } from '@/kernel/analytics';
import type { Mode } from '@/kernel/types';
import { useUi } from './Shell';
import { Btn, Chevron, cx, Empty, ModeIcon, PageHead, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { FirstData } from './FirstData';
import { day } from './format';
import { projectReported, reportedRange, type ReportedScore, type SheetSpec } from '@/kernel/sheets';
import { ExportXlsx } from './xlsx';
import { CarrierReviewPanel } from './CarrierReview';
import { CarrierLaneExposure } from './CarrierLaneExposure';

const n0 = (v: number | null | undefined) => (v == null ? '—' : String(Math.round(v)));
const pct = (v: number | null) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);

/** Carrier scorecards with visible, adjustable weights; a review pack per carrier; a suggested split by lane. */
export function CarriersView({ f }: { f: Filter }) {
  const k = useKernel();
  const ui = useUi();
  const [w, setW] = useState<Record<Part, number>>(DEFAULT_WEIGHTS);
  const [open, setOpen] = useState<string | null>(null);
  const [queue, setQueue] = useState<CarrierScoreQueue>('all');
  const [msg, setMsg] = useState<{ ok: boolean; t: string; url?: string } | null>(null);
  const ships = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    return all.filter((s) => (!f.client || s.plan.clientId === f.client) && (!f.mode || s.modes.includes(f.mode)));
  }, [k.archived, k.shipments, f.client, f.mode]);
  const scores = useMemo(() => scoreCarriers({ ships, invoices: k.invoices, tenders: k.tenders, from: f.from, to: f.to, weights: w }), [ships, k.invoices, k.tenders, f.from, f.to, w]);
  const splits = useMemo(() => suggestSplits({ ships, scores, cards: k.rateCards, loads: k.loads, from: f.from, to: f.to }), [ships, scores, k.rateCards, k.loads, f.from, f.to]);
  const reported = useMemo(() => projectReported(k.events), [k.events]);
  const queueOptions: QueueOption<CarrierScoreQueue>[] = (
    [
      ['attention', 'Needs attention', 'Queue: scorecards needing a look'],
      ['no-score', 'No score', 'Queue: scorecards with no score'],
      ['some-parts', 'Some parts', 'Queue: scorecards resting on some parts'],
      ['all-parts', 'All five parts', 'Queue: scorecards resting on all five parts'],
      ['scored', 'Scored', 'Queue: scored scorecards'],
      ['all', 'All carriers', 'Queue: every scorecard'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterCarrierScores(scores, v).length]);
  const shown = queueShown(scores, filterCarrierScores(scores, queue), queueOptions.map((o) => o[3]));
  const modes = [...new Set(shown.map((s) => s.mode))] as Mode[];
  const sim = k.workspace === 'sandbox';
  if (!scores.some((s) => s.score != null)) return <div className="scroll-y h-full"><CarrierLaneExposure f={f} /><Empty title="No carrier activity in this range">Scores need delivered legs. <FirstData practice="Widen the date range, or let the simulator run." widen="Widen the date range" /></Empty></div>;
  const wsum = PARTS.reduce((a, p) => a + w[p], 0);
  return (
    <div className="scroll-y h-full">
      <PageHead
        title={`Carrier scorecards, ${day(f.from)} to ${day(f.to)}`}
        sub={
          <>
            <div>Each score is a weighted average of the parts below. Change the weights to see the order move.</div>
            {sim && <div className="text-small text-amber">Practice data: carrier figures, invoices and emissions here are simulated.</div>}
          </>
        }
      >
        <ExportXlsx spec={() => scoreSheet(scores, reported, f, sim)} />
      </PageHead>
      <CarrierLaneExposure f={f} />
      <div className="border-b border-line px-5 py-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px]" aria-label="Weights">
          <span className="text-muted">Weights</span>
          {PARTS.map((p) => (
            <label key={p} className="flex items-center gap-1.5">
              {PART_LABEL[p]}
              <input type="range" min={0} max={50} step={5} value={w[p]} onChange={(e) => setW({ ...w, [p]: Number(e.target.value) })} aria-label={`Weight of ${PART_LABEL[p]}`} className="w-20" />
              <span className="tnum w-8 text-muted">{wsum ? Math.round((100 * w[p]) / wsum) : 0}%</span>
            </label>
          ))}
          <button className="text-[12px] text-muted hover:text-ink" onClick={() => setW(DEFAULT_WEIGHTS)}>
            Reset
          </button>
        </div>
      </div>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={scores.length} shown={shown.length} groupLabel="Filter carrier scorecards by queue" countTestId="carrier-queue-count" className="border-b border-line px-5 py-2" />
      {!shown.length && <p className="px-5 py-3 text-[12.5px] text-muted">No carriers in this queue.</p>}
      {modes.map((m) => (
        <section key={m} className="border-b border-line bg-bg px-5 py-3">
          <h2 className="mb-1 flex items-center gap-1.5 text-section font-semibold">
            <ModeIcon m={m} /> {MODE_LABEL[m]}
          </h2>
          <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]" aria-label={`${MODE_LABEL[m]} carrier scores`}>
            <thead className="text-left text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Carrier</th>
                <th className="text-right font-normal">Score</th>
                {PARTS.map((p) => (
                  <th key={p} className="text-right font-normal">
                    {PART_LABEL[p]}
                  </th>
                ))}
                <th className="text-right font-normal" title="The carrier's own on-time figure for its latest period, from an imported scorecard. Not part of the score.">Carrier&apos;s own on time</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown
                .filter((s) => s.mode === m)
                .map((s) => (
                  <Fragment key={s.partyId}>
                    <tr className="tnum cursor-pointer border-b border-line hover:bg-hover" {...rowOpen(() => setOpen(open === s.partyId ? null : s.partyId))} aria-expanded={open === s.partyId}>
                      <td className="py-1.5">
                        <Chevron open={open === s.partyId} className="mr-1 align-[-1px]" />
                        {carrierName(s.partyId)}
                      </td>
                      <td className="text-right text-[13px] font-semibold">{n0(s.score)}</td>
                      {PARTS.map((p) => (
                        <td key={p} className={cx('text-right', s.parts[p].value == null && 'text-faint')} title={s.parts[p].note}>
                          {n0(s.parts[p].value)}
                        </td>
                      ))}
                      <td className="text-right text-muted" title={reported.get(s.partyId)?.[0] ? `Reported by the carrier for ${day(reported.get(s.partyId)![0].from)} to ${day(reported.get(s.partyId)![0].to)}` : 'No scorecard imported'}>
                        {ownOnTime(reported.get(s.partyId)?.[0])}
                      </td>
                      <td className="pl-2 text-right text-[11px] text-muted">{s.restsOn.length < PARTS.length && s.score != null ? `rests on ${s.restsOn.length} of ${PARTS.length}` : ''}</td>
                    </tr>
                    {open === s.partyId && (
                      <tr className="border-b border-line bg-panel">
                        <td colSpan={PARTS.length + 4} className="px-3 py-2">
                          <Breakdown s={s} onShips={(ids, label) => (ui.setShipFilter({ ids: ids.join(','), idsLabel: label }), ui.go('shipments'))} />
                          <Reported list={reported.get(s.partyId) ?? []} />
                          <div className="mt-2 flex items-center gap-2">
                            <Btn
                              kind="line"
                              onClick={async () => {
                                setMsg(null);
                                try {
                                  const r = await createClaudeDoc(`${carrierName(s.partyId)} review ${day(f.from)} to ${day(f.to)}`, reviewPack(s, splits, f, sim));
                                  setMsg({ ok: true, t: 'Review pack created in Claude Docs.', url: r.url });
                                } catch (e) {
                                  try {
                                    await navigator.clipboard.writeText(reviewPack(s, splits, f, sim));
                                    setMsg({ ok: true, t: `${e instanceof AiError ? e.message : 'Claude Docs is not available here.'} The review pack was copied as text instead.` });
                                  } catch {
                                    setMsg({ ok: false, t: 'Could not create or copy the review pack here.' });
                                  }
                                }
                              }}
                            >
                              Make a review pack
                            </Btn>
                            {msg && (
                              <span className={cx('text-[12px]', msg.ok ? 'text-muted' : 'text-amber')}>
                                {msg.t}{' '}
                                {msg.url && (
                                  <a className="underline" href={msg.url} target="_blank" rel="noreferrer">
                                    Open
                                  </a>
                                )}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
            </tbody>
          </table>
          </div>
        </section>
      ))}
      <CarrierReviewPanel ships={ships} carriers={scores.filter((s) => s.score != null).map((s) => s.partyId)} initial={open && scores.some((s) => s.partyId === open) ? open : (scores.find((s) => s.score != null)?.partyId ?? '')} />
      <section className="bg-bg px-5 py-3">
        <h2 className="text-section font-semibold">Suggested split by lane</h2>
        <p className="mb-2 mt-0.5 text-[12px] text-muted">Advice for a person: shares lean towards higher scores (in proportion to the square of the score) among carriers with a rate card on the lane. Cost is the period&apos;s legs priced at each card; on time is each carrier&apos;s overall rate. Both are estimates. Nothing is booked from here.</p>
        {!splits.length ? (
          <p className="text-[12.5px] text-muted">No lane has two or more scored carriers with rate cards and at least 4 legs in this range.</p>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {splits.slice(0, 8).map((sp) => (
              <div key={sp.lane + sp.mode} className="rounded-[4px] border border-line p-2.5" aria-label={`Split for ${sp.lane}`}>
                <div className="flex items-baseline gap-2 text-[12.5px]">
                  <ModeIcon m={sp.mode} />
                  <span className="font-medium">
                    {LOC[sp.from]?.name} → {LOC[sp.to]?.name}
                  </span>
                  <span className="text-muted">{sp.legs} legs</span>
                </div>
                <table className="mt-1 w-full text-[12px]">
                  <thead className="text-left text-[11px] text-muted">
                    <tr>
                      <th className="font-normal">Carrier</th>
                      <th className="text-right font-normal">Now</th>
                      <th className="text-right font-normal">Suggested</th>
                      <th className="text-right font-normal">Per leg</th>
                      <th className="text-right font-normal">On time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sp.rows.map((r) => (
                      <tr key={r.partyId} className="tnum">
                        <td>{carrierName(r.partyId)}</td>
                        <td className="text-right">{pct(r.now)}</td>
                        <td className="text-right font-medium">{pct(r.suggested)}</td>
                        <td className="text-right">{r.costPerLegInr != null ? inr(r.costPerLegInr) : '—'}</td>
                        <td className="text-right">{pct(r.onTime)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-1 text-[12px] text-muted">
                  {sp.costSuggestedInr != null && sp.costNowInr != null ? `Estimated cost ${inr(sp.costNowInr)} now, ${inr(sp.costSuggestedInr)} suggested (${sp.costSuggestedInr <= sp.costNowInr ? `${inr(sp.costNowInr - sp.costSuggestedInr)} less` : `${inr(sp.costSuggestedInr - sp.costNowInr)} more`}). ` : 'Some legs went with carriers outside these cards, so cost now is not compared. '}
                  {sp.onTimeSuggested != null && sp.onTimeNow != null ? `On time ${pct(sp.onTimeNow)} now, ${pct(sp.onTimeSuggested)} suggested.` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Breakdown({ s, onShips }: { s: CarrierScore; onShips: (ids: string[], label: string) => void }) {
  return (
    <ul className="grid gap-x-6 gap-y-1 text-[12.5px] md:grid-cols-2">
      {PARTS.map((p) => {
        const x = s.parts[p];
        return (
          <li key={p}>
            <span className="font-medium">{PART_LABEL[p]}</span> <span className="tnum">{n0(x.value)}</span>
            {x.lo != null && x.n > 0 && p !== 'emissions' && (
              <span className="tnum text-muted">
                {' '}
                (range {n0(x.lo)}–{n0(x.hi)})
              </span>
            )}
            <span className="text-muted"> · {x.note}</span>
            {x.shipments.length > 0 && (
              <button className="ml-1.5 text-[12px] text-ai hover:underline" onClick={() => onShips(x.shipments, `${carrierName(s.partyId)}: ${PART_LABEL[p]}`)}>
                open the {x.shipments.length} shipments
              </button>
            )}
            {x.invoices.length > 0 && (
              <span className="ml-1.5 text-[12px] text-muted">
                {x.invoices
                  .slice(0, 6)
                  .map((i) => `${i.number} (${i.status}${i.overbilledInr > 0 ? `, ${inr(i.overbilledInr)} over` : ''})`)
                  .join(', ')}
                {x.invoices.length > 6 ? ` and ${x.invoices.length - 6} more in Freight audit` : ''}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function reviewPack(s: CarrierScore, splits: ReturnType<typeof suggestSplits>, f: Filter, sim: boolean) {
  const L: string[] = [`# ${carrierName(s.partyId)}: performance review, ${day(f.from)} to ${day(f.to)}`, ''];
  if (sim) L.push('_Practice data: every figure in this pack is simulated._', '');
  L.push(`Overall score: **${n0(s.score)} / 100**${s.restsOn.length < PARTS.length ? ` (from ${s.restsOn.map((p) => PART_LABEL[p].toLowerCase()).join(', ')})` : ''}.`, '');
  L.push('| Part | Score | Basis |', '| --- | --- | --- |');
  for (const p of PARTS) L.push(`| ${PART_LABEL[p]} | ${n0(s.parts[p].value)}${s.parts[p].lo != null && s.parts[p].n ? ` (${n0(s.parts[p].lo)}–${n0(s.parts[p].hi)})` : ''} | ${s.parts[p].note} |`);
  const inv = s.parts.invoices.invoices.filter((i) => i.overbilledInr > 0);
  if (inv.length) {
    L.push('', '## Invoices with lines over contract', '', '| Invoice | Status | Over contract |', '| --- | --- | --- |');
    for (const i of inv) L.push(`| ${i.number} | ${i.status} | ${inr(i.overbilledInr)} |`);
  }
  const mine = splits.filter((sp) => sp.rows.some((r) => r.partyId === s.partyId));
  if (mine.length) {
    L.push('', '## Volume by lane', '', '| Lane | Share now | Suggested share |', '| --- | --- | --- |');
    for (const sp of mine) {
      const r = sp.rows.find((x) => x.partyId === s.partyId)!;
      L.push(`| ${LOC[sp.from]?.name} → ${LOC[sp.to]?.name} | ${pct(r.now)} | ${pct(r.suggested)} |`);
    }
  }
  L.push('', '## How the score is made', '', 'Each part is a share out of 100 over the period; a part with no records is left out and the other weights scaled up. On time: legs whose last step came within the mode\'s grace of plan. Honest ETAs: estimates sent a day or more ahead that landed within 12 hours. Invoice accuracy: invoices with no line over contract. Tender response: tenders accepted of those answered or expired. Emissions: fleet intensity against the mode average, 0.85 times scoring 100 and 1.2 times scoring 0.');
  return L.join('\n');
}

/** A reported share with its range from the carrier's own count (rule 9). */
function share(pct: number | undefined, n: number | undefined) {
  if (pct == null) return '–';
  const r = reportedRange(pct, n);
  return r ? `${pct}% (likely ${Math.round(r.lo)}% to ${Math.round(r.hi)}%)` : `${pct}%`;
}
function ownOnTime(r: ReportedScore | undefined) {
  if (r?.onTimePct == null) return '—';
  const g = reportedRange(r.onTimePct, r.shipments);
  return (
    <>
      {r.onTimePct}%{g ? <span className="text-[11px] text-faint"> {Math.round(g.lo)}–{Math.round(g.hi)}</span> : <span className="text-[11px] text-faint"> no range</span>}
    </>
  );
}

/** The carrier's own figures from imported scorecards: shown beside the computed parts, never added to them. */
function Reported({ list }: { list: ReportedScore[] }) {
  if (!list.length) return <p className="mt-2 text-[12px] text-muted">No scorecard from this carrier has been imported. Intake → Orders, rates and scorecards takes one from a spreadsheet.</p>;
  return (
    <div className="mt-2 text-[12px]">
      <div className="font-medium">The carrier&apos;s own figures (imported, not part of the score)</div>
      <ul className="text-muted">
        {list.slice(0, 4).map((r) => (
          <li key={r.id} className="tnum">
            {day(r.from)} to {day(r.to)}: on time {share(r.onTimePct, r.shipments)}, invoice accuracy {share(r.invoicePct, r.shipments)}, tender acceptance {share(r.tenderPct, r.shipments)}
            {r.shipments != null ? `; ${r.shipments} shipments` : '; no count given, so no range'} · from {r.source}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The scorecard table as a workbook for the team (internal: carrier figures are not for clients). */
function scoreSheet(scores: CarrierScore[], reported: Map<string, ReportedScore[]>, f: Filter, sim: boolean): SheetSpec {
  return {
    title: 'Carrier scorecards',
    note: `Scores out of 100 from delivered legs, estimates, invoices, tenders and fleet emissions, ${day(f.from)} to ${day(f.to)}. The carrier's own on-time figure is from an imported scorecard, with a range from the count it gave, and is not part of the score.`,
    audience: 'internal',
    simulated: sim,
    columns: [
      { key: 'carrier', label: 'Carrier' },
      { key: 'mode', label: 'Mode' },
      { key: 'score', label: 'Score', type: 'number', dp: 1 },
      ...PARTS.flatMap((p) => [
        { key: p, label: PART_LABEL[p], type: 'number' as const, dp: 1 },
        ...(p === 'emissions' ? [] : [{ key: `${p}Lo`, label: `${PART_LABEL[p]} low`, type: 'number' as const, dp: 1 }, { key: `${p}Hi`, label: `${PART_LABEL[p]} high`, type: 'number' as const, dp: 1 }, { key: `${p}N`, label: `${PART_LABEL[p]} records`, type: 'number' as const }]),
      ]),
      { key: 'restsOn', label: 'Parts the score rests on', type: 'number' },
      { key: 'ownOnTime', label: "Carrier's own on time", type: 'percent', dp: 1 },
      { key: 'ownOnTimeLo', label: "Carrier's own on time low", type: 'percent', dp: 1 },
      { key: 'ownOnTimeHi', label: "Carrier's own on time high", type: 'percent', dp: 1 },
      { key: 'ownCount', label: "Carrier's own shipment count", type: 'number' },
      { key: 'ownPeriod', label: "Carrier's own period" },
    ],
    rows: scores.map((s) => {
      const r = reported.get(s.partyId)?.[0];
      const g = reportedRange(r?.onTimePct, r?.shipments);
      const row: Record<string, unknown> = { carrier: carrierName(s.partyId), mode: MODE_LABEL[s.mode], score: s.score, restsOn: s.restsOn.length, ownOnTime: r?.onTimePct ?? null, ownOnTimeLo: g?.lo ?? null, ownOnTimeHi: g?.hi ?? null, ownCount: r?.shipments ?? null, ownPeriod: r ? `${day(r.from)} to ${day(r.to)}` : null };
      for (const p of PARTS) Object.assign(row, { [p]: s.parts[p].value, [`${p}Lo`]: s.parts[p].lo ?? null, [`${p}Hi`]: s.parts[p].hi ?? null, [`${p}N`]: s.parts[p].n });
      return row;
    }),
  };
}
