// The receipt for one thing an agent did or proposed (#1383), a carrier booking and an ops room move included (#1451): read it, save
// it, print it, or save a client's copy of it. The proof and the rule on what a client may see are in kernel/receipt.ts, what goes
// into a booking's or a move's in kernel/receiptspend.ts; tools/verify-receipt.mjs checks the saved file.
import { useEffect, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { clientCopy, clientOfReceipt, LINE_LABEL, lineWords, otherNames, receiptOf } from '@/kernel/receipt';
import { bookingReceipt, moveReceipt, type SpendReceipt } from '@/kernel/receiptspend';
import { Btn, cx, useDialog } from './bits';
import { saveFile } from './savefile';
import { printRecord } from './printrecord';

export type ReceiptFor = { proposalId: string } | { bookingId: string } | { planId: string; moveId: string };
/** The receipt and its client's copy, from what the kernel holds now. */
async function make(of: ReceiptFor, k: ReturnType<typeof useKernel>): Promise<SpendReceipt> {
  const x = { events: k.events, shipments: k.shipments, archived: k.archived, workspace: k.workspace, nameOf: k.nameOf, now: k.now };
  if ('bookingId' in of) return bookingReceipt(of.bookingId, x);
  if ('planId' in of) return moveReceipt(of.planId, of.moveId, x);
  const receipt = await receiptOf({ ...x, proposalId: of.proposalId, invoices: k.invoices, contractFor: k.contractFor });
  const shipOf = (id: string) => k.shipments.get(id) ?? k.archived.get(id);
  const who = clientOfReceipt(receipt, shipOf);
  if ('no' in who) return { receipt, client: who };
  const s = shipOf((receipt.lines[0].data as { shipments: { id: string }[] }).shipments[0].id)!;
  return { receipt, client: { copy: clientCopy(receipt, s, otherNames(s, [...k.shipments.values(), ...k.archived.values()])) } };
}

export function Receipt({ of, title, onClose }: { of: ReceiptFor; title: string; onClose: () => void }) {
  const k = useKernel();
  const dialog = useDialog(onClose);
  const paper = useRef<HTMLDivElement>(null);
  const [made, setMade] = useState<SpendReceipt | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [client, setClient] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // while a seal is on its way: how many seals its histories had before
  const [sealing, setSealing] = useState<number | null>(null);
  const [round, setRound] = useState(0);
  const now = useRef(k);
  now.current = k;
  // made once when it opens, and again after a seal: each making has new salts, so a receipt must not change under the reader
  useEffect(() => {
    let on = true;
    setMade(null);
    setErr(null);
    make(of, now.current).then(
      (r) => on && setMade(r),
      (e) => on && setErr((e as Error)?.message ?? 'The receipt could not be made.'),
    );
    return () => void (on = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(of), round]);
  const full = made?.receipt;

  const shipOf = (id: string) => k.shipments.get(id) ?? k.archived.get(id);
  const about = full?.lines[0].data as { reference: string; shipments: { id: string }[] } | undefined;
  const ids = about?.shipments.map((x) => x.id) ?? [];
  const seals = ids.reduce((n, id) => n + (shipOf(id)?.events.filter((e) => e.type === 'CHAIN_SEALED').length ?? 0), 0);
  // the seal is written before it is back in the shipment read here, so the receipt is made again only once it shows
  useEffect(() => {
    if (sealing == null || seals <= sealing) return;
    setSealing(null);
    setRound((n) => n + 1);
  }, [sealing, seals]);
  const who = made?.client;
  const r = client && who && 'copy' in who ? who.copy : full;
  const left = r?.lines.filter((l) => !l.data).length ?? 0;
  const loose = full?.lines.filter((l) => l.kind === 'fact' && l.data!.place && !l.data!.sealed).length ?? 0;
  const name = `Receipt ${(about?.reference ?? '').replace(/[^\w-]+/g, ' ').trim()}${client ? ' client copy' : ''}.json`;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-3 sm:p-8" onClick={onClose}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={`Receipt: ${title}`} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="flex max-h-full w-full max-w-[720px] flex-col rounded-card border border-line bg-raise shadow-float">
        <div className="flex items-start gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-section font-semibold">Receipt</h2>
            <p className="text-small text-muted">What the agent knew, why it was allowed, who decided and how it turned out.</p>
          </div>
          <Btn onClick={onClose}>Close</Btn>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {err && <p role="alert" className="text-body text-red">{err}</p>}
          {!err && !r && <p role="status" className="text-body text-muted">Making the receipt…</p>}
          {r && (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <div role="group" aria-label="Which copy" className="flex overflow-hidden rounded-control border border-line">
                  {([false, true] as const).map((c) => (
                    <button key={String(c)} type="button" aria-pressed={client === c} disabled={c && !!who && 'no' in who} onClick={() => setClient(c)} className={cx('min-h-8 px-3 text-small disabled:opacity-50', client === c ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                      {c ? 'Client’s copy' : 'Full, for us'}
                    </button>
                  ))}
                </div>
                <span className="text-small text-muted">{who && 'no' in who ? `No client’s copy. ${who.no}` : client ? `${left} of ${r.lines.length} lines left out, each with its reason. Read it before you send it.` : 'It holds costs, limits and names. Do not send it to a client.'}</span>
              </div>
              {loose > 0 && (
                <p className="mt-2 text-small text-amber">
                  {loose === 1 ? 'One fact is' : `${loose} facts are`} not sealed yet, so a later change to {loose === 1 ? 'it' : 'them'} would not show.{' '}
                  {k.canWrite && ids.length > 0 && (
                    <Btn
                      kind="line"
                      busy={sealing != null}
                      disabled={sealing != null}
                      onClick={async () => {
                        setSealing(seals);
                        setSaid(null);
                        try {
                          if (await k.sealHistories(ids)) return;
                          setSealing(null);
                          setRound((n) => n + 1); // already sealed, by somebody else
                        } catch (e) {
                          setSealing(null);
                          setSaid((e as Error)?.message ?? 'It could not be sealed. Try again.');
                        }
                      }}
                    >
                      Seal the history
                    </Btn>
                  )}
                </p>
              )}
              <div ref={paper} className="mt-3">
                <h3 className="text-body font-semibold">{title}</h3>
                <p className="text-small text-muted">{client ? 'Numbers missing below are raw records. The file has those a client may see.' : 'Numbers missing below are raw records, kept in the file.'}</p>
                <dl aria-label="Lines of the receipt" className="mt-1">
                  {r.lines.filter((l) => l.kind !== 'event' && l.kind !== 'sealrest').map((l) => (
                    <div key={l.n} className="border-t border-line2 py-1.5">
                      <dt className="text-small text-muted">
                        {l.n}. {LINE_LABEL[l.kind]}
                      </dt>
                      <dd className={cx('text-body [overflow-wrap:anywhere]', !l.data && 'text-muted')}>{lineWords(l)}</dd>
                    </div>
                  ))}
                </dl>
                <h3 className="mt-3 text-body font-semibold">Digest</h3>
                <p className="text-small text-muted">Send this apart from the file. It is the same for both copies, and changes if any line does.</p>
                <code className="mt-1 block text-small [overflow-wrap:anywhere]">{r.digest}</code>
                <h3 className="mt-3 text-body font-semibold">What it does not prove</h3>
                <ul className="list-disc pl-4 text-small text-muted">
                  {r.notProved.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
              <h3 className="mt-3 text-body font-semibold">How to check it</h3>
              <p className="text-small text-muted">Save the file, then run this with Node 18 or later. It needs nothing else from this app.</p>
              <code className="mt-1 block text-small [overflow-wrap:anywhere]">node tools/verify-receipt.mjs receipt.json {r.digest}</code>
            </>
          )}
        </div>
        {r && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-4 py-3">
            <Btn kind="line" onClick={async () => setSaid(await saveFile(name, JSON.stringify(r, null, 1), 'application/json'))}>
              Save the file
            </Btn>
            <Btn onClick={() => paper.current && printRecord(paper.current, 'Print receipt')}>Print</Btn>
            <Btn
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(r.digest);
                  setSaid('Digest copied.');
                } catch {
                  setSaid('Copying is not available here. Select the digest and copy it.');
                }
              }}
            >
              Copy the digest
            </Btn>
            {said && <span role="status" className="text-small text-muted">{said}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
