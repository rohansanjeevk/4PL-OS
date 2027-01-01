// Freight audit → EU carbon (#1034): the ETS and FuelEU lines carriers billed, checked against the contract and then
// against an estimate; allowance prices with their date and source; totals; and the dated rules it all rests on.
import { useMemo, useState } from 'react';
import { conv, money } from '@/kernel/audit';
import { ASSUMPTION_TEXT, carbonFindings, carbonLegs, carbonLines, EU_CARBON_RULES, estimateText, euaErrors, filterCarbonLines, projectEua, questionDraft, SCHEME_LABEL, VERDICT_LABEL, type CarbonLine, type CarbonQueue, type EuaPrice, type Verdict } from '@/kernel/eucarbon';
import { caseFromFinding, takenLines } from '@/kernel/findings';
import { hash } from '@/kernel/ids';
import { useKernel } from '@/kernel/kernel';
import { euCarbonTotals, OTHER_DEFINITIONS } from '@/kernel/metrics';
import { projectRecoveries } from '@/kernel/recovery';
import { CLIENT, PARTY } from '@/kernel/ref';
import { guessMapping, sheetDate, sheetNum, toRecords } from '@/kernel/sheets';
import { Btn, cx, Empty, Intro, PageHead, Stat } from './bits';
import { day } from './format';
import { readFileRows } from './xlsx';

const inr = (v: number) => money(Math.round(v), 'INR');
const field = 'h-8 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const TONE: Record<Verdict, string> = { finding: 'text-red', question: 'text-amber', ok: 'text-ok', accepted: 'text-ok', audit: 'text-muted' };
const YEAR = 365 * 864e5;
const PRICE_FIELDS = [
  { key: 'date', label: 'Date', required: true, aliases: ['day', 'quote date', 'trade date'] },
  { key: 'price', label: 'Price', required: true, aliases: ['eur', 'price eur', 'eua', 'eua price', 'close', 'settlement', 'settlement price', 'eur per tonne'] },
];

export function EuCarbon() {
  const k = useKernel();
  const sandbox = k.workspace === 'sandbox';
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<CarbonQueue>('all');
  const ships = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const prices = useMemo(() => projectEua(k.events), [k.events]);
  const lines = useMemo(() => carbonLines({ ships, invoices: k.invoices, contractFor: k.contractFor, prices }), [ships, k.invoices, k.contractFor, prices]);
  const to = k.now;
  const legs = useMemo(() => carbonLegs(ships.values(), prices, to - YEAR, to), [ships, prices, Math.floor(to / 36e5)]); // eslint-disable-line react-hooks/exhaustive-deps
  const taken = useMemo(() => takenLines(projectRecoveries(k.events, k.now)), [k.events, k.now]);
  const n = (v: Verdict) => lines.filter((x) => x.verdict === v).length;
  const flagged = filterCarbonLines(lines, 'outside').length;
  const shown = filterCarbonLines(lines, queue);
  const cur = shown.find((x) => x.key === sel) ?? shown[0];
  const practice = async () => {
    setBusy(true);
    try {
      const made = await k.addPracticeCarbon();
      setMsg({ ok: true, t: made ? 'Practice case added: three invoices, made-up allowance prices and made-up contract amounts.' : 'The practice case is already here.' });
    } catch (e) {
      setMsg({ ok: false, t: `The practice case could not be added: ${(e as Error).message}` });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-testid="eu-carbon">
      <PageHead
        title={lines.length ? `${n('finding')} outside the contract, ${n('question')} to ask about` : 'EU carbon surcharges'}
        sub={
          <Intro className="" more="The contract decides what can be claimed: the carrier’s published tariff or the agreed amount, entered on the rate card as an extra charge. The estimate is a range, and a charge above it is only a question. Nothing is sent from here.">
            What ocean carriers bill for the EU Emissions Trading System and FuelEU Maritime, checked against the contract, then against an estimate.
          </Intro>
        }
      >
        {k.canSimulate && (
          <Btn kind="line" disabled={busy || !k.canWrite} onClick={practice}>
            Add a practice case
          </Btn>
        )}
      </PageHead>
      {msg && <p role="status" className={cx('px-5 py-2 text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</p>}
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Lines billed" value={lines.length} sub="EU ETS and FuelEU" />
        <Stat label="Outside the contract" value={n('finding')} tone={n('finding') ? 'red' : undefined} sub="can become a recovery case" />
        <Stat label="To ask the carrier" value={n('question')} tone={n('question') ? 'amber' : undefined} sub="a question, not a claim" />
        <Stat label="On a leg outside the EU" value={flagged} tone={flagged ? 'amber' : undefined} sub="by loading and discharge port" />
      </div>
      {sandbox && <p className="px-5 pt-3 text-[12px] text-amber">Sandbox: every shipment, invoice and practice price here is simulated.</p>}
      <section className="px-5 py-4">
        <h2 className="mb-2 text-[14px] font-semibold">Billed lines</h2>
        {!lines.length ? (
          <Empty title="No carbon surcharges billed">
            Invoice lines named EU ETS, emissions surcharge or FuelEU appear here.
          </Empty>
        ) : (
          <>
          <div className="mb-2 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: carbon lines needing a look'],
                ['finding', 'Outside the contract', 'Queue: carbon lines outside the contract'],
                ['question', 'Ask the carrier', 'Queue: carbon lines to ask the carrier about'],
                ['outside', 'Leg outside the EU', 'Queue: carbon lines on a leg outside the EU'],
                ['settled', 'Nothing to claim here', 'Queue: carbon lines with nothing to claim here'],
                ['all', 'All lines', 'Queue: every billed carbon line'],
              ] as [CarbonQueue, string, string][]
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              Showing {shown.length} of {lines.length}
            </span>
          </div>
          {!shown.length ? (
            <p className="text-[12.5px] text-muted">No lines in this queue.</p>
          ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <ul className="border-t border-line">
              {shown.slice(0, 200).map((x) => (
                <li key={x.key}>
                  <button aria-pressed={cur?.key === x.key} onClick={() => setSel(x.key)} className={cx('w-full border-b border-line2 px-2 py-2 text-left text-[12.5px]', cur?.key === x.key ? 'bg-sel' : 'hover:bg-hover')}>
                    <div className="flex flex-wrap gap-x-2">
                      <span className="font-medium">{SCHEME_LABEL[x.scheme]}</span>
                      <span className={TONE[x.verdict]}>{VERDICT_LABEL[x.verdict]}</span>
                      <span className="tnum ml-auto">{money(x.billed, x.ccy)}</span>
                    </div>
                    <div className="text-[12px] text-muted">
                      {PARTY[x.partyId]?.name ?? x.partyId} · <span className="mono">{x.number}</span>
                      {x.lane ? ` · ${x.lane}` : ''}
                    </div>
                    {x.outsideEu && <div className="text-[12px] text-amber">Leg outside the EU</div>}
                  </button>
                </li>
              ))}
              {shown.length > 200 && <li className="px-2 py-1 text-muted">And {shown.length - 200} older lines in this queue.</li>}
            </ul>
            {cur && <LineDetail key={cur.key} x={cur} taken={taken.has(cur.key)} onMsg={setMsg} />}
          </div>
          )}
          </>
        )}
      </section>
      <Totals lines={lines} legs={legs} from={to - YEAR} to={to} />
      <Prices prices={prices} />
      <Rules />
    </div>
  );
}

function LineDetail({ x, taken, onMsg }: { x: CarbonLine; taken: boolean; onMsg: (m: { ok: boolean; t: string }) => void }) {
  const k = useKernel();
  const [draft, setDraft] = useState(false);
  const f = carbonFindings([x], k.workspace === 'sandbox')[0];
  const open = async () => {
    try {
      const c = caseFromFinding(f);
      await k.record({ type: 'RECOVERY_RAISED', case: c }, 'recovery', `${c.id}:raise`);
      onMsg({ ok: true, t: `Recovery case opened for ${money(x.ask, x.ccy)}. Chase it under Recoveries.` });
    } catch (e) {
      onMsg({ ok: false, t: (e as Error).message });
    }
  };
  const e = x.estimate;
  return (
    <div className="min-w-0 space-y-3 text-[12.5px]" data-testid="carbon-detail">
      <div>
        <div className={cx('text-[14px] font-semibold', TONE[x.verdict])}>{VERDICT_LABEL[x.verdict]}</div>
        <p>{x.why}</p>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
        <dt className="text-muted">Billed</dt>
        <dd className="tnum">{money(x.billed, x.ccy)}</dd>
        <dt className="text-muted">Contract</dt>
        <dd>
          <span className="tnum">{x.contract != null ? money(x.contract, x.ccy) : 'No amount'}</span> <span className="text-muted">{x.contractWhy}</span>
        </dd>
        <dt className="text-muted">Estimate</dt>
        <dd>
          <span className="tnum">{e.ok ? `${estimateText(e)} (${money(conv(e.lowEur, 'EUR', x.ccy), x.ccy)} to ${money(conv(e.highEur, 'EUR', x.ccy), x.ccy)})` : 'None'}</span>{' '}
          <span className="text-muted">{e.ok ? `for this shipment${e.practice ? ', from practice prices' : ''}` : e.why}</span>
        </dd>
        <dt className="text-muted">Shipment</dt>
        <dd>
          {x.ref ?? 'None on record'}
          {x.departedAt ? `, departed ${day(x.departedAt)}` : ''}
        </dd>
      </dl>
      {e.ok && (
        <details>
          <summary className="cursor-pointer font-medium">How the estimate was worked out</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted">
            {e.working.map((w) => <li key={w}>{w}</li>)}
          </ul>
          <div className="mt-2 font-medium">What it assumes</div>
          <ul className="list-disc space-y-0.5 pl-5 text-muted">
            {e.assumptions.map((w) => <li key={w}>{w}</li>)}
          </ul>
        </details>
      )}
      {x.verdict === 'finding' &&
        (taken ? (
          <p className="text-muted">Already in a recovery case.</p>
        ) : (
          f && (
            <Btn kind="solid" disabled={!k.canWrite || !k.can('RECOVERY_RAISED')} onClick={open}>
              Open a recovery case for {money(x.ask, x.ccy)}
            </Btn>
          )
        ))}
      {x.verdict === 'question' && (
        <>
          <Btn kind="line" onClick={() => setDraft((d) => !d)}>
            {draft ? 'Hide the question' : 'Draft the question'}
          </Btn>
          {draft && <textarea readOnly rows={11} aria-label="Question to the carrier" className="w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[12.5px]" value={questionDraft(x, k.workspace === 'sandbox')} />}
        </>
      )}
    </div>
  );
}

type By = 'clientId' | 'lane' | 'partyId';
function Totals({ lines, legs, from, to }: { lines: CarbonLine[]; legs: ReturnType<typeof carbonLegs>; from: number; to: number }) {
  const [by, setBy] = useState<By>('clientId');
  const name = (g: string) => (by === 'clientId' ? (CLIENT[g]?.name ?? g) : by === 'partyId' ? (PARTY[g]?.name ?? g) : g);
  const rows = euCarbonTotals(
    lines.filter((x) => x.departedAt != null && x.departedAt >= from && x.departedAt < to).map((x) => ({ group: String(x[by] ?? 'Not known'), inr: x.billedInr })),
    legs.map((l) => {
      const es = Object.values(l.estimates);
      const sum = (f: 'lowEur' | 'highEur') => es.reduce((a, e) => a + (e.ok ? conv(e[f], 'EUR', 'INR') : 0), 0);
      return { group: l[by], lowInr: sum('lowEur'), highInr: sum('highEur'), missing: es.some((e) => !e.ok) };
    }),
  );
  return (
    <section className="border-t border-line px-5 py-4" data-testid="carbon-totals">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="text-[14px] font-semibold">Totals, last 12 months of departures</h2>
        <div className="flex gap-1">
          {([['clientId', 'By client'], ['lane', 'By lane'], ['partyId', 'By carrier']] as const).map(([v, l]) => (
            <button key={v} aria-pressed={by === v} onClick={() => setBy(v)} className={cx('h-[26px] rounded-[4px] px-2.5 text-[12px]', by === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-2 max-w-[760px] text-[12px] text-muted">Billed is what carriers invoiced. Estimated is a range for every leg that touches the EU, billed or not. They are different things and are never added.</p>
      {!rows.length ? (
        <p className="text-[12.5px] text-muted">No ocean leg touched the EU or EEA, and no surcharge was billed.</p>
      ) : (
        <div className="scroll-x">
          <table className="w-full min-w-[520px] text-[12.5px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 font-medium">{by === 'clientId' ? 'Client' : by === 'lane' ? 'Lane' : 'Carrier'}</th>
                <th className="text-right font-medium" title={OTHER_DEFINITIONS.euCarbonBilled.definition}>Billed</th>
                <th className="text-right font-medium">Lines</th>
                <th className="text-right font-medium" title={OTHER_DEFINITIONS.euCarbonEstimate.definition}>Estimated range</th>
                <th className="text-right font-medium">Legs</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.group} className="border-t border-line2">
                  <td className="py-1.5">{name(r.group)}</td>
                  <td className="tnum text-right">{r.lines ? inr(r.billedInr) : '—'}</td>
                  <td className="tnum text-right">{r.lines}</td>
                  <td className="tnum text-right">{r.legs ? `${inr(r.lowInr)} to ${inr(r.highInr)}` : '—'}</td>
                  <td className="tnum text-right">
                    {r.legs}
                    {r.missing ? ` (${r.missing} incomplete)` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.some((r) => r.missing) && <p className="mt-1 text-[12px] text-muted">Incomplete: no allowance price on record in the 120 days before departure, so only FuelEU is estimated.</p>}
    </section>
  );
}

function Prices({ prices }: { prices: ReturnType<typeof projectEua> }) {
  const k = useKernel();
  const [date, setDate] = useState('');
  const [price, setPrice] = useState('');
  const [via, setVia] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const admin = k.can('EUA_PRICE_SET') && k.canWrite;
  const save = async (ps: EuaPrice[], from: string) => {
    const e = euaErrors(ps, from, Date.now());
    if (e.length) return setMsg({ ok: false, t: e.join(' ') });
    try {
      await k.record({ type: 'EUA_PRICE_SET', prices: ps, via: from.trim().slice(0, 120) }, 'eua', `${hash(JSON.stringify([ps, from]))}:${Date.now()}`);
      setMsg({ ok: true, t: `Saved ${ps.length} price${ps.length === 1 ? '' : 's'}.` });
      setPrice('');
    } catch (err) {
      setMsg({ ok: false, t: (err as Error).message });
    }
  };
  const read = async (f: File) => {
    try {
      const { headers, records } = toRecords(await readFileRows(f));
      const m = guessMapping(headers, PRICE_FIELDS);
      if (!m.date || !m.price) return setMsg({ ok: false, t: 'The file needs a Date column and a Price column, in € per tonne.' });
      const ps: EuaPrice[] = [];
      let skipped = 0;
      for (const { r } of records) {
        const t = sheetDate(r[m.date] ?? '', 'UTC');
        const v = sheetNum(r[m.price]);
        if (t == null || !(v > 0)) skipped++;
        else ps.push({ date: new Date(t).toISOString().slice(0, 10), eur: v });
      }
      if (skipped) return setMsg({ ok: false, t: `${skipped} row${skipped === 1 ? ' has' : 's have'} no readable date or price. Nothing was saved: fix the file and import it again.` });
      await save(ps, via.trim() ? `${via.trim()} (${f.name})` : `File ${f.name}`);
    } catch (e) {
      setMsg({ ok: false, t: `The file could not be read: ${(e as Error).message}` });
    }
  };
  return (
    <section className="border-t border-line px-5 py-4" data-testid="eua-prices">
      <h2 className="mb-1 text-[14px] font-semibold">Allowance prices</h2>
      <p className="mb-2 max-w-[760px] text-[12px] text-muted">What one EU allowance (one tonne) cost on a day, in €. Enter it from the source you trust; none comes with the app.</p>
      {admin ? (
        <form
          className="flex flex-wrap items-end gap-2 text-[12.5px]"
          onSubmit={(e) => {
            e.preventDefault();
            void save([{ date, eur: Number(price) }], via);
          }}
        >
          <label className="text-muted">
            Date
            <input type="date" aria-label="Price date" className={cx(field, 'mt-0.5 block')} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="text-muted">
            € per tonne
            <input inputMode="decimal" aria-label="€ per tonne" className={cx(field, 'mt-0.5 block w-24')} value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <label className="text-muted">
            Source
            <input aria-label="Price source" placeholder="Where you read it" className={cx(field, 'mt-0.5 block w-52')} value={via} onChange={(e) => setVia(e.target.value)} />
          </label>
          <Btn kind="solid" type="submit">
            Save the price
          </Btn>
          <label className="text-muted">
            Or import a sheet
            <input type="file" aria-label="Allowance price file" accept=".xlsx,.xls,.csv,.ods" className="mt-0.5 block max-w-[220px] text-[12px]" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
          </label>
        </form>
      ) : (
        <p className="text-[12.5px] text-muted">Only an admin can enter allowance prices.</p>
      )}
      {msg && <p role="status" className={cx('mt-2 text-[12.5px]', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</p>}
      {prices.length > 0 ? (
        <details className="mt-2 text-[12.5px]">
          <summary className="cursor-pointer">
            {prices.length} on record, latest {money(prices[0].eur, 'EUR')} on {prices[0].date}
            {prices[0].sample ? ' (practice)' : ''}
          </summary>
          <ul className="mt-1 text-muted">
            {prices.slice(0, 60).map((p) => (
              <li key={p.date}>
                <span className="tnum">{p.date} · {money(p.eur, 'EUR')}</span> · {p.via}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="mt-2 text-[12.5px] text-muted">No price on record, so there is no ETS estimate yet. The contract check works without it.</p>
      )}
    </section>
  );
}

function Rules() {
  return (
    <section className="border-t border-line px-5 py-4" data-testid="carbon-rules">
      <h2 className="mb-1 text-[14px] font-semibold">The rules used</h2>
      <p className="max-w-[760px] text-[12px] text-muted">Read from the EU’s own pages on the date shown. The Commission proposed changes to the shipping rules in July 2026; they are not law and are not used here. Legs are judged {ASSUMPTION_TEXT.ports.charAt(0).toLowerCase() + ASSUMPTION_TEXT.ports.slice(1)}. An estimate, not legal advice.</p>
      <details className="mt-2 text-[12.5px]">
        <summary className="cursor-pointer">Show {EU_CARBON_RULES.length} dated rules and their sources</summary>
        <div className="scroll-x">
          <table className="mt-1 w-full min-w-[640px]">
            <thead>
              <tr className="text-left text-muted">
                {['Scheme', 'From', 'To', 'Rule', 'Source', 'Read'].map((h) => <th key={h} className="py-1 pr-3 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {EU_CARBON_RULES.map((r) => (
                <tr key={`${r.scheme}${r.kind}${r.from}`} className="border-t border-line2 align-top">
                  <td className="py-1 pr-3">{SCHEME_LABEL[r.scheme]}</td>
                  <td className="tnum whitespace-nowrap pr-3">{r.from}</td>
                  <td className="tnum whitespace-nowrap pr-3">{r.to ?? 'in force'}</td>
                  <td className="pr-3">{r.says}{r.kind === 'transhipment-ports' ? `: ${r.list!.join(', ')}` : ''}</td>
                  <td className="pr-3"><a className="underline decoration-dotted" href={r.url} target="_blank" rel="noreferrer">{r.source}</a></td>
                  <td className="tnum whitespace-nowrap">{r.read}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
