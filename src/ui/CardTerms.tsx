// Fuel clause and extra charges on a rate card (#387), and the weekly diesel prices behind the clauses.
// Shown in Freight audit: in the rate card editor, and as the Diesel prices tab.
import { useMemo, useState } from 'react';
import { rateMoney } from '@/kernel/intl';
import { useKernel } from '@/kernel/kernel';
import { CHARGE_LABEL, type ChargeCode, type RateCard } from '@/kernel/audit';
import { EXTRA_CODES, EXTRA_UNIT_LABEL, filterDieselWeeks, fuelErrors, weekLabel, weekStart, type DieselQueue, type ExtraCharge, type ExtraUnit } from '@/kernel/surcharges';
import { recoveryTermsErrors } from '@/kernel/recoveryterms';
import { Btn, cx, Intro, PageHead } from './bits';
import { NumberBox } from './NumberBox';
import { abs } from './format';
import { Later, SheetImport } from './screens';

const num = 'h-6 w-20 rounded-[3px] border border-line bg-raise px-1 text-right text-[12px]';
const sel = 'h-6 rounded-[3px] border border-line bg-raise px-1 text-[12px]';

/** The clause and the catalogue, one line each, for the rate card table. */
export function CardTermsText({ c }: { c: RateCard }) {
  if (!c.fuel && !c.extras?.length && !c.serviceCredit && !c.volumeTiers) return null;
  return (
    <>
      {c.fuel && (
        <div>
          Fuel clause: +{c.fuel.pctPerStep}% per ₹{c.fuel.stepInr}/L above ₹{c.fuel.baseInrPerL}/L
        </div>
      )}
      {c.extras?.map((x) => (
        <div key={x.code}>
          {CHARGE_LABEL[x.code]} {rateMoney(x.rate, x.ccy)} {EXTRA_UNIT_LABEL[x.unit]}
          {x.freeH != null ? `, ${x.freeH} h free` : ''}
        </div>
      ))}
      {c.serviceCredit && (
        <div>
          Guarantee: {c.serviceCredit.creditPct}% of base freight back past {c.serviceCredit.lateH} h late
        </div>
      )}
      {c.volumeTiers?.tiers.map((t) => (
        <div key={t.from}>
          {t.discountPct}% off base freight from {t.from} shipments a month
        </div>
      ))}
    </>
  );
}

const unitsFor = (code: ChargeCode): ExtraUnit[] => (code === 'DETENTION' ? ['hour'] : code === 'ETS' || code === 'FUELEU' ? ['container', 'shipment', 'tonne'] : ['shipment', 'container', 'stop', 'tonne']);

/** Editing the clause and the catalogue inside the rate card editor. */
export function CardTermsEditor({ draft, setDraft }: { draft: RateCard; setDraft: (c: RateCard) => void }) {
  const f = draft.fuel;
  const extras = draft.extras ?? [];
  const free = EXTRA_CODES.filter((c) => !extras.some((x) => x.code === c));
  const setX = (i: number, p: Partial<ExtraCharge>) => setDraft({ ...draft, extras: extras.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const fErr = f ? fuelErrors(f) : [];
  return (
    <>
      <div>
        <div className="mb-1 font-medium">Fuel clause</div>
        {f ? (
          <>
            {(
              [
                ['baseInrPerL', 'Base diesel ₹/L'],
                ['stepInr', 'Step ₹/L'],
                ['pctPerStep', '% per step'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="mb-1 flex items-center gap-2">
                <span className="w-28 text-muted">{label}</span>
                <NumberBox className={num} aria-label={label} value={f[key]} onValue={(v) => setDraft({ ...draft, fuel: { ...f, [key]: v } })} />
              </label>
            ))}
            {fErr.map((e) => (
              <div key={e} className="text-[11.5px] text-red">
                {e}
              </div>
            ))}
            <button className="text-[12px] text-muted hover:underline" onClick={() => setDraft({ ...draft, fuel: undefined })}>
              Remove the clause
            </button>
            {draft.charges.some((x) => x.code === 'FUEL') && <div className="max-w-[220px] text-[11.5px] text-muted">The clause replaces the flat fuel charge above.</div>}
          </>
        ) : (
          <button className="text-[12px] text-ai hover:underline" onClick={() => setDraft({ ...draft, fuel: { baseInrPerL: 90, stepInr: 1, pctPerStep: 0.5 } })}>
            Add a fuel clause
          </button>
        )}
      </div>
      <div>
        <div className="mb-1 font-medium">Extra charges</div>
        {extras.map((x, i) => (
          <div key={x.code} className="mb-1 flex flex-wrap items-center gap-2">
            <span className="w-28 text-muted">{CHARGE_LABEL[x.code]}</span>
            <NumberBox className={num} aria-label={`${CHARGE_LABEL[x.code]} rate`} value={x.rate} onValue={(rate) => setX(i, { rate })} />
            <span className="text-muted">{x.ccy}</span>
            <select className={sel} aria-label={`${CHARGE_LABEL[x.code]} unit`} value={x.unit} onChange={(e) => setX(i, { unit: e.target.value as ExtraUnit })}>
              {unitsFor(x.code).map((u) => (
                <option key={u} value={u}>
                  {EXTRA_UNIT_LABEL[u]}
                </option>
              ))}
            </select>
            {x.code === 'DETENTION' && (
              <label className="flex items-center gap-1 text-muted">
                free h
                <NumberBox className={cx(num, 'w-12')} aria-label="Detention free hours" placeholder="site" optional value={x.freeH} onValue={(freeH) => setX(i, { freeH })} />
              </label>
            )}
            <button className="text-[12px] text-muted hover:underline" aria-label={`Remove ${CHARGE_LABEL[x.code]}`} onClick={() => setDraft({ ...draft, extras: extras.filter((_, j) => j !== i) })}>
              Remove
            </button>
          </div>
        ))}
        {free.length > 0 && (
          <select
            className={sel}
            aria-label="Add an extra charge"
            value=""
            onChange={(e) => {
              const code = e.target.value as ChargeCode;
              if (code) setDraft({ ...draft, extras: [...extras, { code, unit: unitsFor(code)[0], rate: 0, ccy: code === 'ETS' || code === 'FUELEU' ? 'EUR' : 'INR', ...(code === 'DETENTION' ? { freeH: 4 } : {}) }] });
            }}
          >
            <option value="">Add an extra charge…</option>
            {free.map((c) => (
              <option key={c} value={c}>
                {CHARGE_LABEL[c]}
              </option>
            ))}
          </select>
        )}
        <div className="mt-1 max-w-[320px] text-[11.5px] text-muted">Detention runs from gate arrival to release in the dock’s gate times; with free hours blank, the site’s own free time applies. An extra stop is each stop after the first.</div>
      </div>
      <RecoveryTermsEditor draft={draft} setDraft={setDraft} />
    </>
  );
}

/** The carrier's guaranteed service and volume tiers (#567): what the recovery detectors check legs and invoices against. */
function RecoveryTermsEditor({ draft, setDraft }: { draft: RateCard; setDraft: (c: RateCard) => void }) {
  const g = draft.serviceCredit;
  const t = draft.volumeTiers?.tiers[0];
  const err = recoveryTermsErrors(draft);
  const tier = (p: Partial<{ from: number; discountPct: number }>) => setDraft({ ...draft, volumeTiers: { unit: 'shipments', period: 'month', tiers: [{ from: t?.from ?? 50, discountPct: t?.discountPct ?? 2, ...p }] } });
  return (
    <div>
      <div className="mb-1 font-medium">Service guarantee and volume tier</div>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        {g ? (
          <>
            <span className="text-muted">credit</span>
            <NumberBox className={num} aria-label="Guarantee credit percent" value={g.creditPct} onValue={(creditPct) => setDraft({ ...draft, serviceCredit: { ...g, creditPct } })} />
            <span className="text-muted">% of base freight past</span>
            <NumberBox className={num} aria-label="Guarantee hours late" value={g.lateH} onValue={(lateH) => setDraft({ ...draft, serviceCredit: { ...g, lateH } })} />
            <span className="text-muted">h late</span>
            <button className="text-[12px] text-muted hover:underline" onClick={() => setDraft({ ...draft, serviceCredit: undefined })}>
              Remove
            </button>
          </>
        ) : (
          <button className="text-[12px] text-ai hover:underline" onClick={() => setDraft({ ...draft, serviceCredit: { lateH: 24, creditPct: 10 } })}>
            Add a service guarantee
          </button>
        )}
      </div>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        {t ? (
          <>
            <NumberBox className={num} aria-label="Tier discount percent" value={t.discountPct} onValue={(discountPct) => tier({ discountPct })} />
            <span className="text-muted">% off base freight from</span>
            <input className={num} inputMode="numeric" aria-label="Tier shipments a month" value={t.from} onChange={(e) => tier({ from: Math.round(Number(e.target.value) || 0) })} />
            <span className="text-muted">shipments a month</span>
            <button className="text-[12px] text-muted hover:underline" onClick={() => setDraft({ ...draft, volumeTiers: undefined })}>
              Remove
            </button>
          </>
        ) : (
          <button className="text-[12px] text-ai hover:underline" onClick={() => tier({})}>
            Add a volume tier
          </button>
        )}
      </div>
      {err.map((x) => (
        <div key={x} className="text-[11.5px] text-red">
          {x}
        </div>
      ))}
      <div className="mt-1 max-w-[320px] text-[11.5px] text-muted">Recoveries → Findings checks late legs against the guarantee (the carrier’s own delay) and each month’s base freight against the tier.</div>
    </div>
  );
}

/** The Diesel prices tab: one price a week, typed in or imported from a sheet. */
export function DieselPrices() {
  const k = useKernel();
  const [week, setWeek] = useState('');
  const [price, setPrice] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const admin = k.can('DIESEL_PRICE_SET') && k.canWrite;
  const rows = useMemo(() => [...k.diesel.values()].sort((a, b) => b.weekStart - a.weekStart), [k.diesel]);
  const [queue, setQueue] = useState<DieselQueue>('all');
  const shownRows = filterDieselWeeks(rows, queue);
  const clauses = [...k.rateCards.values()].filter((c) => c.fuel).length;
  const thisWeek = k.diesel.get(weekStart(Date.now()));
  return (
    <div className="scroll-y h-full">
      <PageHead
        title={thisWeek ? `Diesel is ₹${thisWeek.inrPerL.toFixed(2)} a litre this week` : 'No diesel price for this week yet'}
        sub={
          <Intro className="" more="The surcharge comes from the diesel price in the week a leg was picked up; a week starts on Monday. With no price for that week, a fuel charge waits for one.">
            {clauses} rate card{clauses === 1 ? ' sets its' : 's set their'} fuel surcharge from these prices, and freight audit checks each fuel charge against {clauses === 1 ? 'it' : 'them'}.
          </Intro>
        }
      />
      <div className="max-w-[760px] space-y-4 px-5 py-4">
        {admin ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const d = week ? Date.parse(`${week}T12:00:00+05:30`) : NaN;
              const v = Number(price);
              if (!Number.isFinite(d)) return setMsg({ ok: false, t: 'Pick a date in the week.' });
              if (!(v >= 1 && v <= 1000)) return setMsg({ ok: false, t: 'Enter the price in ₹ per litre, between 1 and 1,000.' });
              try {
                await k.setDieselPrices([{ weekStart: weekStart(d), inrPerL: v }], 'Typed in');
                setMsg({ ok: true, t: `Saved ₹${v} per litre for the week of ${weekLabel(weekStart(d))}.` });
                setPrice('');
              } catch (err) {
                setMsg({ ok: false, t: err instanceof Error ? err.message : String(err) });
              }
            }}
          >
            <label className="text-[12.5px] text-muted">
              A day in the week
              <input type="date" value={week} onChange={(e) => setWeek(e.target.value)} aria-label="A day in the week" className="mt-0.5 block h-8 rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[13px]" />
            </label>
            <label className="text-[12.5px] text-muted">
              ₹ per litre
              <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="e.g. 92.40" aria-label="Diesel ₹ per litre" className="mt-0.5 block h-8 w-28 rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[13px]" />
            </label>
            <Btn kind="solid" type="submit">
              Save the price
            </Btn>
            <Btn kind="line" onClick={() => setImporting((x) => !x)}>
              {importing ? 'Close the import' : 'Import from a sheet'}
            </Btn>
          </form>
        ) : (
          <p className="text-[12.5px] text-muted">Only an admin can enter diesel prices.</p>
        )}
        {msg && <div className={msg.ok ? 'text-ok' : 'text-red'}>{msg.t}</div>}
        {importing && admin && (
          <div className="rounded-[6px] border border-line">
            <Later>
              <SheetImport kinds={['diesel']} initial="diesel" />
            </Later>
          </div>
        )}
        {rows.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Diesel prices queue">
              {(
                [
                  ['rose', 'Rose', 'Queue: diesel weeks dearer than the previous recorded week'],
                  ['fell', 'Fell', 'Queue: diesel weeks cheaper than the previous recorded week'],
                  ['steady', 'Steady or first', 'Queue: diesel weeks level with the previous recorded week, or the first recorded'],
                  ['all', 'All weeks', 'Queue: every recorded diesel week'],
                ] as [DieselQueue, string, string][]
              ).map(([val, label, aria]) => (
                <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-2 text-[12px] text-muted" data-testid="diesel-queue-count">
                {shownRows.length} of {rows.length} shown
              </span>
            </div>
            {shownRows.length === 0 ? (
              <p className="text-[12.5px] text-muted">No week in this queue.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-[12.5px]" aria-label="Diesel prices by week">
                  <thead>
                    <tr className="text-left text-[11.5px] text-muted">
                      <th className="py-1 font-medium">Week of</th>
                      <th className="py-1 text-right font-medium">₹ per litre</th>
                      <th className="py-1 pl-4 font-medium">Entered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownRows.map((r) => (
                      <tr key={r.weekStart} className="border-t border-line2">
                        <td className="py-1.5">{weekLabel(r.weekStart)}</td>
                        <td className="tnum py-1.5 text-right">{r.inrPerL.toFixed(2)}</td>
                        <td className="py-1.5 pl-4 text-muted">
                          {r.source} · {k.nameOf(r.by)} · {abs(r.at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <p className="text-[12.5px] text-muted">No diesel prices yet.</p>
        )}
      </div>
    </div>
  );
}
