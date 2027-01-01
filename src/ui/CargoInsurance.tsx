import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import { evidenceFor } from '@/kernel/claims';
import {
  GOODS_LABEL,
  NO_LIVE_PARTNER,
  bindEvent,
  claimEvent,
  commissionEvent,
  filterInsurancePolicies,
  laneRecord,
  laneText,
  partnerFor,
  projectInsurance,
  quoteEvent,
  requestFor,
  type GoodsType,
  type InsuranceQueue,
} from '@/kernel/insurance';
import { cargoInsuranceSummary } from '@/kernel/metrics';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
type Rec = { type: string } & Record<string, unknown>;

/** Cargo insurance on one shipment (#514): a quote from the partner, acceptance on the partner's page, the policy,
 *  and a damage or shortage claim sent with its evidence. Sandbox only until a licensed partner is set up. */
export default function CargoInsurance({ s }: { s: ShipmentState }) {
  const k = useKernel();
  const partner = partnerFor(k.canSimulate);
  const st = useMemo(() => projectInsurance(k.events).byShipment.get(s.id), [k.events, s.id]);
  const [value, setValue] = useState('');
  const [goods, setGoods] = useState<GoodsType>('general');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const ships = useMemo(() => [...k.archived.values(), ...k.shipments.values()], [k.archived, k.shipments]);
  const claims = k.claims.filter((c) => c.shipmentId === s.id && c.kind !== 'delay');
  const write = (e: object, key: string) => k.record(e as Rec, 'insurance', `${s.id}:${key}:${Date.now()}`);
  const run = async (f: () => Promise<string>) => {
    try {
      setMsg({ ok: true, t: await f() });
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };

  if (!partner)
    return (
      <section className="border-t border-line px-4 py-3 text-[12.5px]" aria-label="Cargo insurance">
        <h2 className="text-section font-semibold">Cargo insurance</h2>
        <p className="text-muted">{NO_LIVE_PARTNER}</p>
      </section>
    );
  const quote = st?.quotes[st.quotes.length - 1];
  const policy = st?.policy;
  return (
    <section className="border-t border-line px-4 py-3 text-[12.5px]" aria-label="Cargo insurance" data-testid="cargo-insurance">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-semibold">Cargo insurance</h3>
        <span className="text-[11.5px] text-amber">Practice: the partner, its prices and policies are simulated. The OS never underwrites, holds premium or settles claims.</span>
      </div>
      {msg && (
        <p className={cx('mt-1', msg.ok ? 'text-ok' : 'text-red')} role="status">
          {msg.t}
        </p>
      )}
      {policy ? (
        <div className="mt-1" data-testid="insurance-policy">
          Policy <b className="mono">{policy.number}</b> with {policy.partner}: cover {inr(policy.coverInr)}, premium {inr(policy.premiumInr)}, deductible {inr(policy.deductibleInr)}, {day(policy.from)} to {day(policy.to)}.
        </div>
      ) : (
        <>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <input className={cx(input, 'w-36')} aria-label="Cargo value in rupees" placeholder="Cargo value, ₹" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} />
            <select className={input} aria-label="Goods" value={goods} onChange={(e) => setGoods(e.target.value as GoodsType)}>
              {Object.entries(GOODS_LABEL).map(([g, l]) => (
                <option key={g} value={g}>
                  {l}
                </option>
              ))}
            </select>
            <Btn
              kind="line"
              disabled={!k.canWrite}
              onClick={() =>
                run(async () => {
                  const r = requestFor(s, Number(value.replace(/[,\s₹]/g, '')), goods);
                  await write(quoteEvent(k.canSimulate, r, laneRecord(ships, k.claims, r.from, r.to, r.mode), Date.now()), 'quote');
                  return `Quote received for ${laneText(r)}.`;
                })
              }
            >
              Get a quote
            </Btn>
          </div>
          {quote && (
            <div className="mt-1.5 rounded-[4px] border border-line px-3 py-2" data-testid="insurance-quote">
              <div>
                Premium <b>{inr(quote.premiumInr)}</b> for cover of {inr(quote.valueInr)} ({quote.ratePct.toFixed(2)}%), deductible {inr(quote.deductibleInr)}, valid until {day(quote.validTo)}.
              </div>
              <div className="text-[11.5px] text-muted">{quote.basis}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Btn
                  kind="line"
                  disabled={!k.canWrite || k.now > quote.validTo}
                  onClick={() =>
                    run(async () => {
                      const e = bindEvent(k.canSimulate, st, quote.id, Date.now());
                      await write(e, 'bind');
                      return `Policy ${e.policy.number} issued by the practice partner.`;
                    })
                  }
                >
                  Accept on the partner’s page (simulated)
                </Btn>
                <span className="text-[11.5px] text-muted">A real partner takes acceptance and payment on its own page and terms.</span>
              </div>
            </div>
          )}
        </>
      )}
      {policy && (
        <div className="mt-2">
          <div className="font-medium">Claims on this policy</div>
          {claims.length === 0 ? (
            <p className="text-muted">No damage or shortage claim is open on this shipment. Open one on the claims desk; it can then be sent here.</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {claims.map((c) => {
                const sent = st?.claims.find((x) => x.claimId === c.id);
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-2" data-testid="insurance-claim">
                    <span>
                      {c.kind} claim, {inr(c.amountInr)}
                    </span>
                    {sent ? (
                      <span className="text-ok">Sent to the insurer, reference {sent.ackRef}</span>
                    ) : (
                      <Btn
                        kind="line"
                        disabled={!k.canWrite}
                        onClick={() =>
                          run(async () => {
                            const e = claimEvent(k.canSimulate, st, c, evidenceFor(s, c.legSeq, c.kind), Date.now());
                            await write(e, `claim:${c.id}`);
                            return `Claim pack sent with ${e.evidence.length} pieces of evidence; reference ${e.ackRef}.`;
                          })
                        }
                      >
                        Send the claim pack to the insurer
                      </Btn>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Policies, claims sent and commission across shipments, on the claims desk. Commission comes only from the
 *  partner's statement and is internal. */
export function InsuranceLedger() {
  const k = useKernel();
  const ins = useMemo(() => projectInsurance(k.events), [k.events]);
  const policies = [...ins.byShipment.entries()].filter(([, x]) => x.policy);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [queue, setQueue] = useState<InsuranceQueue>('all');
  const queueOptions: readonly QueueOption<InsuranceQueue>[] = ([
    ['all', 'All', 'Queue: every cargo insurance policy'],
    ['in-force', 'In force', 'Queue: policies in force'],
    ['ended', 'Ended', 'Queue: ended policies'],
    ['claim-sent', 'Claim sent', 'Queue: policies with a claim sent'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterInsurancePolicies(policies, v, k.now).length]);
  const shown = queueShown(policies, filterInsurancePolicies(policies, queue, k.now), queueOptions.map((o) => o[3]));
  if (!k.canSimulate && !policies.length) return null;
  return (
    <section className="mt-6 text-[12.5px]" aria-label="Cargo insurance policies" data-testid="insurance-ledger">
      <h3 className="font-semibold">Cargo insurance</h3>
      <p className="text-muted">{k.canSimulate ? 'Practice: the partner and its policies are simulated.' : NO_LIVE_PARTNER}</p>
      {msg && <p className={msg.ok ? 'text-ok' : 'text-red'}>{msg.t}</p>}
      {ins.byShipment.size > 0 && (() => { const sum = cargoInsuranceSummary(ins.byShipment.values(), k.now); return (
        <p className="mt-1 text-muted" data-testid="insurance-summary">
          {sum.liveQuotes} live {sum.liveQuotes === 1 ? 'quote' : 'quotes'} unbound · {sum.inForce} {sum.inForce === 1 ? 'policy' : 'policies'} in force (cover {inr(sum.coverInr)}, premium {inr(sum.premiumInr)}) · {sum.ended} ended · {sum.claimsSent} {sum.claimsSent === 1 ? 'claim' : 'claims'} sent ({inr(sum.claimsSentInr)})
        </p>
      ); })()}
      {policies.length === 0 ? (
        <p className="text-muted">No shipment is insured yet. Ask for a quote from a shipment.</p>
      ) : (
        <>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={policies.length} shown={shown.length} groupLabel="Show policies" />
          {shown.length === 0 ? (
            <p className="mt-1 text-muted">No policy is in this queue.</p>
          ) : (
            <table className="mt-1 w-full">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-1 font-normal">Shipment</th>
                  <th className="font-normal">Policy</th>
                  <th className="text-right font-normal">Cover</th>
                  <th className="text-right font-normal">Premium</th>
                  <th className="font-normal">Claims sent</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(([sid, x]) => (
                  <tr key={sid} className="border-t border-line">
                    <td className="py-1">{(k.shipments.get(sid) ?? k.archived.get(sid))?.plan.ref ?? sid}</td>
                    <td className="mono">{x.policy!.number}</td>
                    <td className="text-right">{inr(x.policy!.coverInr)}</td>
                    <td className="text-right">{inr(x.policy!.premiumInr)}</td>
                    <td>{x.claims.length ? x.claims.map((c) => `${inr(c.amountInr)} (${c.ackRef})`).join(', ') : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {k.canSimulate && policies.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn
            kind="line"
            disabled={!k.canWrite}
            onClick={async () => {
              try {
                const e = commissionEvent(k.canSimulate, policies.map(([, x]) => x.policy!), Date.now());
                await k.record(e as unknown as Rec, 'insurance', `statement:${e.statementRef}`);
                setMsg({ ok: true, t: `Statement ${e.statementRef} recorded.` });
              } catch (x) {
                setMsg({ ok: false, t: (x as Error).message });
              }
            }}
          >
            Record the partner’s statement
          </Btn>
          {ins.commission.map((c) => (
            <span key={c.statementRef} className="text-muted">
              {c.statementRef}: commission {inr(c.totalInr)} (internal{c.simulated ? ', simulated' : ''})
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
