import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, PARTIES } from '@/kernel/ref';
import { indexErrors, volumeRebates } from '@/kernel/findings';
import {
  contractRecordErrors, contractRegister, filterContracts, missedValue, obligationErrors, practiceContract,
  projectContractLife, renewalCalendar,
  type ContractKind, type ContractQueue, type ContractRecord, type Obligation,
} from '@/kernel/contractlife';
import { Btn, cx, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

// Contract lifecycle (#722): one register across client, carrier and warehouse contracts, the renewal
// calendar, obligations on both sides, version history, and missed value flagged from the recovery
// detectors (read, never recomputed, counted once) plus expired rates and indexation not passed on.
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const day = (at?: number) => (at == null ? '—' : new Date(at).toISOString().slice(0, 10));
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const KIND_LABEL: Record<ContractKind, string> = { client: 'Client', carrier: 'Carrier', warehouse: 'Warehouse' };

export function ContractLife() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [queue, setQueue] = useState<ContractQueue>('all');
  const state = useMemo(() => projectContractLife(k.events), [k.events]);
  const register = useMemo(
    () => contractRegister({ clientContracts: k.clientContracts, rateCards: [...k.rateCards.values()], state, now: k.now }),
    [k.clientContracts, k.rateCards, state, k.now],
  );
  const ships = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const missed = useMemo(() => {
    const findings = [
      ...volumeRebates({ ships, invoices: k.invoices, cards: k.rateCards, contractFor: k.contractFor, sandbox: k.workspace === 'sandbox' }),
      ...indexErrors({ ships, invoices: k.invoices, cards: k.rateCards, contractFor: k.contractFor, fx: k.fxEntries, sandbox: k.workspace === 'sandbox' }),
    ];
    return missedValue({
      register, findings, invoices: k.invoices, ships, rateCards: [...k.rateCards.values()],
      clientRates: k.clientRates, now: k.now, sandbox: k.workspace === 'sandbox',
    });
  }, [register, ships, k.invoices, k.rateCards, k.contractFor, k.fxEntries, k.clientRates, k.now, k.workspace]);
  const calendar = renewalCalendar(register);
  const overdue = register.flatMap((r) => r.obligations.filter((o) => o.state === 'overdue').map((o) => ({ r, o })));
  const missedIds = new Set(missed.flags.map((f) => f.contractId));
  const queueOptions: readonly QueueOption<ContractQueue>[] = (
    [
      ['action', 'Needs action', 'Queue: contracts needing action'],
      ['overdue', 'Overdue obligations', 'Queue: contracts with overdue obligations'],
      ['renewal', 'Renewal notice', 'Queue: contracts with a renewal notice due'],
      ['missed', 'Missed value', 'Queue: contracts with missed-value flags'],
      ['all', 'All contracts', 'Queue: every contract'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterContracts(register, v, missedIds).length]);
  const shown = queueShown(register, filterContracts(register, queue, missedIds), queueOptions.map((o) => o[3]));
  const chosen = shown.find((r) => r.id === sel) ?? shown[0] ?? register.find((r) => r.id === sel) ?? register[0];
  const canRecord = k.canWrite && k.can('CONTRACT_RECORD_SET');
  const canOblige = k.canWrite && k.can('CONTRACT_OBLIGATION_SET');

  const addPractice = async () => {
    const { record, obligation } = practiceContract(k.now);
    await k.record({ type: 'CONTRACT_RECORD_SET', record }, 'contracts', `${record.id}:${Date.now()}`);
    await k.record({ type: 'CONTRACT_OBLIGATION_SET', obligation }, 'contracts', `${obligation.id}:${Date.now()}`);
    setSel('client:KES');
    setMsg('Practice contract added in the sandbox: notice deadline passed, an obligation of theirs overdue, and 5% indexation that has not reached the client rates. All three are flagged below.');
  };
  const saveRecord = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const date = (n: string) => (get(n) ? Date.parse(`${get(n)}T00:00:00Z`) : undefined);
    const kind = get('kind') as ContractKind;
    const partyId = get('partyId');
    const record: ContractRecord = {
      id: `contract-${kind}-${partyId}`.toLowerCase(), kind, partyId,
      title: get('title'), ref: get('ref') || undefined,
      startAt: date('startAt'), renewalAt: date('renewalAt'),
      noticeDays: get('noticeDays') ? Number(get('noticeDays')) : undefined,
      paymentDays: get('paymentDays') ? Number(get('paymentDays')) : undefined,
      sla: get('sla') || undefined,
      indexation: get('indexPct') && date('indexAt')
        ? { kind: 'annual', pct: Number(get('indexPct')), effectiveAt: date('indexAt')!, note: get('indexNote') || undefined }
        : undefined,
      ...(k.workspace === 'sandbox' ? { simulated: true } : {}),
    };
    const errs = contractRecordErrors(record);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'CONTRACT_RECORD_SET', record }, 'contracts', `${record.id}:${Date.now()}`);
    setSel(`${kind}:${partyId}`);
    setMsg(`Contract recorded for ${partyId}. It is in the register below, with its version history.`);
    form.reset();
  };
  const saveObligation = async (form: HTMLFormElement) => {
    if (!chosen) return;
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const obligation: Obligation = {
      id: `obl-${Date.now().toString(36)}`, contractId: chosen.id,
      side: get('side') as Obligation['side'], title: get('title'),
      dueAt: Date.parse(`${get('dueAt')}T00:00:00Z`),
      ...(k.workspace === 'sandbox' ? { simulated: true } : {}),
    };
    const errs = obligationErrors(obligation);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'CONTRACT_OBLIGATION_SET', obligation }, 'contracts', obligation.id);
    setMsg(`Obligation added to ${chosen.title}.`);
    form.reset();
  };
  const markDone = async (o: Obligation) => {
    await k.record({ type: 'CONTRACT_OBLIGATION_SET', obligation: { ...o, doneAt: k.now } }, 'contracts', `${o.id}:done:${Date.now()}`);
    setMsg(`Marked done: ${o.title}.`);
  };

  return (
    <div className="scroll-y h-full text-body">
      <PageHead
        title="Contracts"
        sub={
          <>
            <Intro className="" more={<>One register for client, carrier and warehouse contracts: parties, terms, rates, SLAs, indexation, renewal and notice dates, versions and change history. Obligations on both sides are tracked, and missed value — expired rates still billed, volume tiers not applied, indexation not passed on — is flagged with its evidence, counted once, feeding recovery findings.</>}>
              One register for client, carrier and warehouse contracts, with what each side owes and when. A flag is not a claim: a person decides what to raise.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">You are in the sandbox: practice data only.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      {msg && <p role="status" className="mt-2 rounded-[4px] border border-line bg-raise px-2 py-1.5">{msg}</p>}
      {k.canSimulate && (
        <div className="mt-2">
          <Btn kind="line" disabled={!canRecord} title={canRecord ? undefined : 'Needs an admin'} onClick={addPractice}>
            Add a practice contract (sandbox)
          </Btn>
        </div>
      )}

      <div className="mt-3 grid gap-2 md:grid-cols-3">
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Renewal calendar">
          <h2 className="text-section font-semibold">Renewal calendar</h2>
          {calendar.length === 0 ? <p className="mt-1 text-muted">No contract has an end date yet.</p> : (
            <ul className="mt-1 space-y-1">
              {calendar.slice(0, 8).map((r) => (
                <li key={r.id}>
                  <button className="text-left hover:underline" onClick={() => setSel(r.id)}>{r.title}</button>
                  <span className="block text-muted">Ends {day(r.renewalAt)} · notice by {day(r.renewal!.noticeBy)} · {r.renewal!.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Overdue obligations">
          <h2 className="text-section font-semibold">Overdue obligations ({overdue.length})</h2>
          {overdue.length === 0 ? <p className="mt-1 text-muted">None overdue.</p> : (
            <ul className="mt-1 space-y-1">
              {overdue.slice(0, 8).map(({ r, o }) => (
                <li key={o.id}>{o.title} <span className="text-muted">({o.side === 'ours' ? 'ours' : 'theirs'}, {r.partyName}, due {day(o.dueAt)}, {-o.days} days overdue)</span></li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Missed value">
          <h2 className="text-section font-semibold">Missed value ({missed.flags.length} flag{missed.flags.length === 1 ? '' : 's'})</h2>
          <p className="mt-1">
            {missed.recoverableInr > 0 ? `${inr(missed.recoverableInr)} priced by the detectors` : 'Nothing priced yet'}
            <span className="text-muted"> · flags without a price claim no figure</span>
          </p>
          <ul className="mt-1 space-y-1">
            {missed.flags.slice(0, 6).map((f) => (
              <li key={f.id}>{f.title}{f.amountInr != null && <span className="font-medium"> · {inr(f.amountInr)}</span>}</li>
            ))}
          </ul>
        </section>
      </div>

      <h2 className="mt-4 text-section font-semibold">Register ({register.length})</h2>
      {register.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={register.length} shown={shown.length} groupLabel="Filter contracts by queue" countTestId="contract-queue-count" className="mt-1" />
      )}
      {register.length === 0 ? (
        <p className="mt-1 text-muted">No contracts yet. Client contracts and carrier rate cards appear here by themselves; record a carrier or warehouse agreement below.</p>
      ) : (
        <div className="mt-1 grid gap-2 lg:grid-cols-2">
          <ul className="space-y-1">
            {shown.map((r) => (
              <li key={r.id}>
                <button
                  onClick={() => setSel(r.id)}
                  className={cx('w-full rounded-[4px] border px-2 py-1.5 text-left', chosen?.id === r.id ? 'border-ink bg-raise' : 'border-line bg-raise hover:bg-hover')}
                >
                  <span className="font-medium">{r.title}</span>{' '}
                  <span className="text-muted">{KIND_LABEL[r.kind]} · {r.partyName} · v{r.version} · {r.source}{r.simulated ? ' · practice data' : ''}</span>
                  <span className="block text-muted">
                    {r.renewal ? `Ends ${day(r.renewalAt)} · ${r.renewal.text}` : 'No end date recorded'}
                    {r.obligations.some((o) => o.state === 'overdue') && ` · ${r.obligations.filter((o) => o.state === 'overdue').length} obligation(s) overdue`}
                    {missed.flags.some((f) => f.contractId === r.id) && ` · ${missed.flags.filter((f) => f.contractId === r.id).length} missed-value flag(s)`}
                  </span>
                </button>
              </li>
            ))}
            {!shown.length && <li className="text-muted">No contract in this queue.</li>}
          </ul>
          {chosen && (
            <section className="rounded-[4px] border border-line bg-raise p-3" aria-label={chosen.title}>
              <h3 className="font-semibold">{chosen.title}</h3>
              <dl className="mt-1 grid grid-cols-[130px_1fr] gap-y-0.5">
                <dt className="text-muted">Party</dt><dd>{chosen.partyName} ({chosen.partyId})</dd>
                <dt className="text-muted">Reference</dt><dd>{chosen.ref ?? '—'}</dd>
                <dt className="text-muted">Term</dt><dd>{day(chosen.startAt)} to {day(chosen.renewalAt)}{chosen.noticeDays != null ? `, ${chosen.noticeDays} days' notice` : ''}</dd>
                <dt className="text-muted">Renewal</dt><dd>{chosen.renewal ? `${chosen.renewal.text} (notice by ${day(chosen.renewal.noticeBy)})` : 'No end date recorded'}</dd>
                <dt className="text-muted">Payment terms</dt><dd>{chosen.paymentDays != null ? `${chosen.paymentDays} days` : '—'}</dd>
                <dt className="text-muted">SLA / rates</dt><dd>{chosen.sla ?? '—'}</dd>
                <dt className="text-muted">Indexation</dt>
                <dd>{chosen.indexation ? `${chosen.indexation.kind}${chosen.indexation.pct ? ` ${chosen.indexation.pct}%` : ''} from ${day(chosen.indexation.effectiveAt)}${chosen.indexation.note ? ` · ${chosen.indexation.note}` : ''}` : '—'}</dd>
                <dt className="text-muted">Source</dt><dd>{chosen.source}</dd>
              </dl>
              <h5 className="mt-3 font-semibold">Obligations</h5>
              {chosen.obligations.length === 0 ? <p className="text-muted">None tracked yet.</p> : (
                <ul className="mt-1 space-y-1">
                  {chosen.obligations.map((o) => (
                    <li key={o.id} className="flex flex-wrap items-center gap-2">
                      <span>{o.title}</span>
                      <span className="text-muted">
                        {o.side === 'ours' ? 'Ours' : 'Theirs'} · due {day(o.dueAt)} · {o.state === 'done' ? `done ${day(o.doneAt)}` : o.state === 'overdue' ? `${-o.days} days overdue` : `in ${o.days} days`}
                      </span>
                      {o.state !== 'done' && <Btn kind="line" disabled={!canOblige} onClick={() => markDone(o)}>Mark done</Btn>}
                    </li>
                  ))}
                </ul>
              )}
              <form className="mt-2 flex flex-wrap items-end gap-1" onSubmit={(e) => { e.preventDefault(); saveObligation(e.currentTarget); }}>
                <label className="text-muted">Side
                  <select name="side" className={cx(field, 'mt-0.5 block')}><option value="theirs">Theirs</option><option value="ours">Ours</option></select>
                </label>
                <label className="text-muted">Obligation
                  <input name="title" required className={cx(field, 'mt-0.5 block w-56')} placeholder="What must happen" />
                </label>
                <label className="text-muted">Due
                  <input name="dueAt" type="date" required className={cx(field, 'mt-0.5 block')} />
                </label>
                <Btn kind="solid" type="submit" disabled={!canOblige}>Add obligation</Btn>
              </form>
              <h5 className="mt-3 font-semibold">Missed value on this contract</h5>
              {missed.flags.filter((f) => f.contractId === chosen.id).length === 0 ? (
                <p className="text-muted">No flags. Expired rates, missed tiers and indexation are checked continuously.</p>
              ) : (
                <ul className="mt-1 space-y-1">
                  {missed.flags.filter((f) => f.contractId === chosen.id).map((f) => (
                    <li key={f.id}>
                      <span className="font-medium">{f.title}</span>
                      {f.amountInr != null && <span> · {inr(f.amountInr)}</span>}
                      {f.evidence.map((e) => <span key={e} className="block text-muted">{e}</span>)}
                    </li>
                  ))}
                </ul>
              )}
              <h5 className="mt-3 font-semibold">Version history</h5>
              {chosen.history.length === 0 ? <p className="text-muted">No versions recorded.</p> : (
                <ul className="mt-1 space-y-0.5 text-muted">
                  {chosen.history.map((h, i) => (
                    <li key={`${h.at}:${i}`}>v{h.version} · {day(h.at)} · {h.note} · by {k.nameOf(h.by)}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      <h2 className="mt-4 text-section font-semibold">Record a contract</h2>
      <p className="text-muted">For agreements the rate cards and client terms do not describe — a warehouse agreement, a carrier framework, indexation on a client contract. Admins only.</p>
      <form className="mt-1 flex flex-wrap items-end gap-1" onSubmit={(e) => { e.preventDefault(); saveRecord(e.currentTarget); }}>
        <label className="text-muted">Kind
          <select name="kind" className={cx(field, 'mt-0.5 block')}>
            <option value="carrier">Carrier</option><option value="warehouse">Warehouse</option><option value="client">Client</option>
          </select>
        </label>
        <label className="text-muted">Party
          <select name="partyId" className={cx(field, 'mt-0.5 block')}>
            {PARTIES.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id})</option>)}
            {CLIENTS.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.id})</option>)}
          </select>
        </label>
        <label className="text-muted">Title<input name="title" required className={cx(field, 'mt-0.5 block w-52')} placeholder="Framework agreement" /></label>
        <label className="text-muted">Reference<input name="ref" className={cx(field, 'mt-0.5 block w-28')} /></label>
        <label className="text-muted">Starts<input name="startAt" type="date" className={cx(field, 'mt-0.5 block')} /></label>
        <label className="text-muted">Ends unless renewed<input name="renewalAt" type="date" className={cx(field, 'mt-0.5 block')} /></label>
        <label className="text-muted">Notice days<input name="noticeDays" type="number" min="0" max="730" className={cx(field, 'mt-0.5 block w-24')} /></label>
        <label className="text-muted">Payment days<input name="paymentDays" type="number" min="0" max="365" className={cx(field, 'mt-0.5 block w-24')} /></label>
        <label className="text-muted">SLA in words<input name="sla" className={cx(field, 'mt-0.5 block w-44')} placeholder="95% on time" /></label>
        <label className="text-muted">Annual indexation %<input name="indexPct" type="number" step="0.1" min="0" max="50" className={cx(field, 'mt-0.5 block w-24')} /></label>
        <label className="text-muted">Indexation from<input name="indexAt" type="date" className={cx(field, 'mt-0.5 block')} /></label>
        <Btn kind="solid" type="submit" disabled={!canRecord} title={canRecord ? undefined : 'Needs an admin'}>Record contract</Btn>
      </form>
      </div>
    </div>
  );
}
