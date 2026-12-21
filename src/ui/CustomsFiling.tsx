// A shipment's Documents → Customs filing (#560): the declaration prepared from its documents, a person's approval,
// the broker, and what the broker says. Clearance is staged in intake as a milestone for a person to post.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import { approveEvent, brokersFor, clearanceCandidate, customsKey, declarationFile, filingId, filingsFor, prepareDeclaration, preparedEvent, projectFilings, sentEvent, statusEvent, STATUS_WORD, type FilingState, type FilingStatus } from '@/kernel/customsfiling';
import { Btn, cx } from './bits';

type Rec = { type: string } & Record<string, unknown>;
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');

export function CustomsFiling({ s, canWrite }: { s: ShipmentState; canWrite: boolean }) {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const docs = k.docs.get(s.id) ?? [];
  const prep = useMemo(() => prepareDeclaration(s, docs), [s, docs]);
  const all = useMemo(() => projectFilings(k.events), [k.events]);
  const filings = filingsFor(all, s.id);
  const broker = brokersFor(k.canSimulate)[0];
  const open = filings.find((f) => f.status !== 'cleared');
  const rec = (e: Rec, key: string) => k.record(e, 'customs', key);
  const act = async (f: () => Promise<unknown>, done: string) => {
    try {
      await f();
      setMsg(done);
    } catch (x) {
      setMsg((x as Error).message);
    }
  };
  if (!docs.length && !filings.length) return null;
  return (
    <section className="space-y-2 rounded-[6px] border border-line bg-raise p-3 text-[12.5px]" data-testid="customs-filing">
      <h3 className="text-[12.5px] font-semibold">Customs filing through a broker</h3>
      <p className="text-muted">
        The declaration is prepared from this shipment&apos;s documents and goes to a licensed broker only after a person approves it; the OS never files directly. {broker ? 'Practice: the broker and its messages are simulated.' : 'No broker is connected yet: download the declaration for your broker and record what it says.'}
      </p>
      {!open && (
        <div className="space-y-1">
          {prep.declaration ? (
            <>
              <p>
                {prep.declaration.system} at {prep.declaration.port}: {prep.declaration.importer}, HS {prep.declaration.hsCodes.join(', ')}, {prep.declaration.value.ccy} {prep.declaration.value.amount.toLocaleString('en-IN')}, origin {prep.declaration.origin}, invoice {prep.declaration.invoiceNo}. Read from {prep.declaration.sources.join(', ')}.
              </p>
              <Btn kind="line" disabled={!canWrite} onClick={() => act(() => rec(preparedEvent({ id: filingId(s.id, filings.length + 1), brokerId: broker?.id ?? 'download', declaration: prep.declaration! }) as unknown as Rec, customsKey(filingId(s.id, filings.length + 1), 'prepared')), 'Prepared. A person approves it before it goes to the broker.')}>
                Prepare the declaration
              </Btn>
            </>
          ) : (
            <p className="text-amber">Not ready to file: the documents do not give {prep.missing.join(', ')}.</p>
          )}
        </div>
      )}
      {filings.map((f) => (
        <FilingCard key={f.id} f={f} s={s} canWrite={canWrite} act={act} rec={rec} />
      ))}
      {msg && <p className="text-muted">{msg}</p>}
    </section>
  );
}

function FilingCard({ f, s, canWrite, act, rec }: { f: FilingState; s: ShipmentState; canWrite: boolean; act: (f: () => Promise<unknown>, done: string) => Promise<void>; rec: (e: Rec, key: string) => Promise<void> }) {
  const k = useKernel();
  const broker = brokersFor(k.canSimulate).find((b) => b.id === f.brokerId);
  const [status, setStatus] = useState<FilingStatus>('acknowledged');
  const [note, setNote] = useState('');
  const d = f.declaration;
  const stageClearance = async (at: number) => {
    const c = clearanceCandidate(f, s, at);
    if (c) await k.stage({ source: broker ? 'sim' : 'edi', label: `Customs cleared: ${d.ref} (${d.system}${broker ? ', simulated' : ''})`, candidates: [c], raw: { snippet: `${d.system} cleared ${d.ref}${f.sent?.brokerRef ? `, broker ref ${f.sent.brokerRef}` : ''}` } });
  };
  const checkBroker = () =>
    act(async () => {
      const seen = new Set(f.statuses.map((x) => x.status));
      const got = broker!.messages(d, f.sent!.brokerRef ?? '', f.sent!.at, Date.now() + 24 * 3600_000).filter((m) => !seen.has(m.status));
      let cur = f;
      for (const m of got) {
        await rec(statusEvent(cur, m.status, m.at, m.message, true) as unknown as Rec, customsKey(f.id, m.status));
        cur = { ...cur, statuses: [...cur.statuses, { ...m, simulated: true }] };
        if (m.status === 'cleared') await stageClearance(m.at);
      }
    }, 'The broker’s messages are in. Clearance, once given, waits in intake for a person to post.');
  return (
    <div className="space-y-1 border-t border-line2 pt-2" data-testid="customs-filing-card">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="font-medium">
          {d.system} declaration, invoice {d.invoiceNo}
        </span>
        <span className={cx('text-[11.5px]', f.status === 'cleared' ? 'text-ok' : f.status === 'queried' || f.status === 'held' ? 'text-red' : 'text-amber')}>{f.status === 'prepared' ? 'Waiting for approval' : f.status === 'approved' ? `Approved by ${k.nameOf(f.approved!.by)}` : f.status === 'sent' ? `Sent ${stamp(f.sent!.at)}` : STATUS_WORD[f.status as FilingStatus]}</span>
        {f.sent?.brokerRef && <span className="mono text-muted">{f.sent.brokerRef}</span>}
      </div>
      {f.status === 'prepared' && (
        <Btn kind="solid" disabled={!canWrite} onClick={() => act(() => rec(approveEvent(f) as unknown as Rec, customsKey(f.id, 'approved')), 'Approved.')}>
          Approve the declaration
        </Btn>
      )}
      {f.status === 'approved' &&
        (broker ? (
          <Btn
            kind="solid"
            onClick={() =>
              act(async () => {
                const r = await broker.send(d);
                await rec(sentEvent(f, 'simulated', r.brokerRef, true) as unknown as Rec, customsKey(f.id, 'sent'));
              }, 'Sent to the simulated broker.')
            }
          >
            Send to the broker (simulated)
          </Btn>
        ) : (
          <Btn
            kind="solid"
            onClick={() =>
              act(async () => {
                const a = document.createElement('a');
                a.href = URL.createObjectURL(new Blob([declarationFile(d)], { type: 'application/json' }));
                a.download = `declaration-${d.ref}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                await rec(sentEvent(f, 'download', undefined, false) as unknown as Rec, customsKey(f.id, 'sent'));
              }, 'Downloaded for your broker. Record what the broker says below.')
            }
          >
            Download for the broker
          </Btn>
        ))}
      {f.sent && f.status !== 'cleared' && (
        <div className="flex flex-wrap items-center gap-2">
          {broker ? (
            <Btn kind="line" onClick={checkBroker}>
              Check the broker&apos;s messages
            </Btn>
          ) : (
            <>
              <select className="h-6 rounded-[4px] border border-line bg-bg px-1 text-[16px] sm:text-[12px]" aria-label="Broker status" value={status} onChange={(e) => setStatus(e.target.value as FilingStatus)}>
                {(Object.keys(STATUS_WORD) as FilingStatus[]).map((x) => (
                  <option key={x} value={x}>
                    {STATUS_WORD[x]}
                  </option>
                ))}
              </select>
              <input className="h-6 w-[220px] rounded-[4px] border border-line bg-bg px-1.5 text-[16px] sm:text-[12px]" aria-label="What the broker said" placeholder="What the broker said" value={note} onChange={(e) => setNote(e.target.value)} />
              <Btn
                kind="line"
                disabled={!canWrite || !note.trim()}
                onClick={() =>
                  act(async () => {
                    const at = Date.now();
                    await rec(statusEvent(f, status, at, note, false) as unknown as Rec, customsKey(f.id, `${status}:${at}`));
                    if (status === 'cleared') await stageClearance(at);
                  }, 'Recorded.')
                }
              >
                Record it
              </Btn>
            </>
          )}
        </div>
      )}
      {f.statuses.length > 0 && (
        <ul className="text-[12px]">
          {f.statuses.map((x, i) => (
            <li key={i}>
              {stamp(x.at)} · {STATUS_WORD[x.status]}: {x.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
