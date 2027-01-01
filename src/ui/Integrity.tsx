import { useState } from 'react';
import { RetentionSettings } from './Retention';
import { useKernel } from '@/kernel/kernel';
import { filterVerdicts, logExport, proofOf, verify, verifyProof, type Verdict, type VerdictQueue } from '@/kernel/chain';
import type { KernelEvent, ShipmentState } from '@/kernel/types';
import { useUi } from './Shell';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';
import { saveFile } from './savefile';

// saveFile lives in savefile.ts (#386); kept exported here for the screens that import it from this file
export { saveFile };

const when = (t?: number) => (t ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '');

/** Sim & data: seal every shipment's history and verify it, and see what a tampered copy looks like. */
export function HistoryIntegrity() {
  const k = useKernel();
  const ui = useUi();
  const [busy, setBusy] = useState<string | null>(null);
  const [res, setRes] = useState<Verdict[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [demo, setDemo] = useState<string | null>(null);
  const [queue, setQueue] = useState<VerdictQueue>('all');
  const all = (): ShipmentState[] => [...k.archived.values(), ...k.shipments.values()];
  const verifyAll = async () => {
    setBusy('Verifying…');
    try {
      const out: Verdict[] = [];
      for (const s of all()) out.push(await verify(s.id, s.events));
      setRes(out);
    } finally {
      setBusy(null);
    }
  };
  const broken = res ? filterVerdicts(res, 'broken') : [];
  const intact = res?.filter((v) => v.status === 'intact') ?? [];
  const unsealed = res ? filterVerdicts(res, 'unsealed') : [];
  const pending = res?.reduce((a, v) => a + v.since, 0) ?? 0;
  const queueOptions: readonly QueueOption<VerdictQueue>[] = [
    ['attention', 'Needs attention', 'Queue: histories needing attention', filterVerdicts(res ?? [], 'attention').length],
    ['broken', 'Broken', 'Queue: broken histories', filterVerdicts(res ?? [], 'broken').length],
    ['unsealed', 'Never sealed', 'Queue: histories never sealed', filterVerdicts(res ?? [], 'unsealed').length],
    ['since', 'Events since seal', 'Queue: histories with events since their seal', filterVerdicts(res ?? [], 'since').length],
    ['covered', 'Fully covered', 'Queue: histories fully covered', filterVerdicts(res ?? [], 'covered').length],
    ['all', 'All histories', 'Queue: every history', filterVerdicts(res ?? [], 'all').length],
  ];
  const shown = queueShown(res ?? [], filterVerdicts(res ?? [], queue), queueOptions.map(([, , , count]) => count));
  return (
    <section className="space-y-3 bg-bg p-5" aria-label="History integrity">
      <h2 className="text-[14px] font-semibold">History integrity</h2>
      <p className="max-w-[70ch] text-muted">
        Each shipment's events are chained with SHA-256: every link covers its event and the link before it, so changing, removing, reordering or back-dating any event changes every link after it. A seal records the links as they stood; verifying recomputes them and names the first one that no longer matches. Chains are per shipment because the store has several writers.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Btn
          kind="solid"
          disabled={!!busy || !k.canWrite}
          onClick={async () => {
            setBusy('Sealing…');
            try {
              const n = await k.sealHistories();
              setMsg(n ? `Sealed ${n} shipment histor${n === 1 ? 'y' : 'ies'}.` : 'Nothing new to seal.');
              setRes(null);
            } finally {
              setBusy(null);
            }
          }}
        >
          Seal every history
        </Btn>
        <Btn kind="line" disabled={!!busy} onClick={verifyAll}>
          Verify every history
        </Btn>
        {busy && <span className="text-[12.5px] text-ai">{busy}</span>}
        {msg && !busy && <span className="text-[12.5px] text-ok">{msg}</span>}
      </div>
      {res && (
        <div className="text-[12.5px]">
          <p>
            <span className={cx(broken.length ? 'font-medium text-red' : 'text-ok')}>{broken.length ? `${broken.length} broken` : 'None broken'}</span> · {intact.length} intact · {unsealed.length} never sealed{pending ? ` · ${pending} events recorded since their last seal, not yet covered` : ''}.
          </p>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={res.length} shown={shown.length} groupLabel="History integrity queue" countTestId="history-integrity-queue-count" className="mt-2" />
          {!shown.length && <p className="mt-2 text-muted">No histories in this queue.</p>}
          {shown.length > 0 && (
            <ul className="mt-1 space-y-1">
              {shown.slice(0, 25).map((v) => (
                <li key={v.shipmentId} className="rounded-[4px] border border-line bg-raise px-2.5 py-1.5">
                  <button className="mono min-h-[36px] hover:underline sm:min-h-0" onClick={() => ui.select(v.shipmentId)}>
                    {k.shipments.get(v.shipmentId)?.plan.ref ?? k.archived.get(v.shipmentId)?.plan.ref ?? v.shipmentId}
                  </button>{' '}
                  {v.status === 'broken' ? (
                    <>
                      <span className="text-red">{v.firstBreak?.what}</span> <span className="text-muted">Sealed {when(v.sealedAt)}.</span>
                    </>
                  ) : v.status === 'unsealed' ? (
                    <span className="text-muted">
                      Never sealed · {v.since} event{v.since === 1 ? '' : 's'} not yet covered.
                    </span>
                  ) : (
                    <span className="text-muted">
                      Intact · {v.covered} event{v.covered === 1 ? '' : 's'} {v.covered === 1 ? 'matches' : 'match'} the seal of {when(v.sealedAt)}
                      {v.since ? `; ${v.since} recorded since, not yet covered` : ''}.
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {shown.length > 25 && <p className="mt-1 text-muted">First 25 in this queue are listed.</p>}
        </div>
      )}
      <div className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
        <div className="font-medium">See it catch a change</div>
        <p className="text-muted">Verifies a copy of one sealed history, in memory, with one event altered. Nothing in the store is changed.</p>
        <Btn
          className="mt-1.5"
          kind="line"
          disabled={!!busy}
          onClick={async () => {
            const s = all().find((x) => x.events.some((e) => e.type === 'CHAIN_SEALED') && x.events.filter((e) => e.type === 'MILESTONE').length > 2);
            if (!s) return setDemo('Seal the histories first, then try again.');
            const ms = s.events.filter((e) => e.type === 'MILESTONE');
            const target = ms[Math.floor(ms.length / 2)] as Extract<KernelEvent, { type: 'MILESTONE' }>;
            const copy = s.events.map((e) => (e.id === target.id ? { ...target, at: target.at - 6 * 36e5 } : e));
            const v = await verify(s.id, copy);
            setDemo(`${s.plan.ref}: moved one milestone six hours earlier. ${v.status === 'broken' ? `Verification says: ${v.firstBreak?.what}` : 'Verification did not catch it (the event was recorded after the last seal).'}`);
          }}
        >
          Alter a copy and verify it
        </Btn>
        {demo && <p className="mt-1.5">{demo}</p>}
      </div>
      <ProofCheck />
      <LogExport all={all} />
      <RetentionSettings />
    </section>
  );
}

/** The whole log in one file for an auditor (#150), with the digest to send separately. Admins only. */
function LogExport({ all }: { all: () => ShipmentState[] }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ digest: string; file: string; said: string; n: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const practice = k.workspace === 'sandbox';
  return (
    <div className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]" aria-label="Log export for an auditor">
      <div className="font-medium">Give the log to an auditor</div>
      <p className="max-w-[70ch] text-muted">
        One file with every shipment’s chained history and its seals, and a digest of the whole file. The auditor checks it with a short script that uses none of this app’s code.
        {practice ? ' This workspace holds practice data, and the file name says so.' : ''}
      </p>
      <Btn busy={!!busy}
        className="mt-1.5"
        kind="line"
        disabled={busy || !k.isAdmin}
        title={k.isAdmin ? undefined : 'Only an admin can export the whole log'}
        onClick={async () => {
          setBusy(true);
          setCopied(false);
          try {
            const ships = all();
            const x = await logExport(practice ? 'Sandbox (practice data)' : 'Live workspace', ships.map((s) => ({ id: s.id, ref: s.plan.ref, events: s.events })));
            const file = `4pl-os log export ${new Date(x.exportedAt).toISOString().slice(0, 10)}${practice ? ' (practice data)' : ''}.json`;
            const said = await saveFile(file, JSON.stringify(x, null, 1), 'application/json');
            setOut({ digest: x.digest, file, said, n: ships.length });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Building the export…' : 'Export the log for an auditor'}
      </Btn>
      {!k.isAdmin && <span className="ml-2 text-muted">Needs admin access.</span>}
      {out && (
        <div className="mt-2 space-y-1.5" data-testid="log-export">
          <div>
            {out.said} It holds {out.n} shipment histor{out.n === 1 ? 'y' : 'ies'}
            {practice ? ' of practice data' : ''}.
          </div>
          <div>
            Digest: <span className="mono break-all" data-testid="log-digest">{out.digest}</span>{' '}
            <button className="text-ai hover:underline" onClick={() => navigator.clipboard?.writeText(out.digest).then(() => setCopied(true)).catch(() => setCopied(false))}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="max-w-[70ch]">Send this digest separately from the file, in the email or the ticket, so the auditor can tell the file is the one you sent.</div>
          <div className="max-w-[70ch] text-muted">
            To check it, with Node 18 or later and <span className="mono">tools/verify-log.mjs</span> from this repository: <span className="mono">node tools/verify-log.mjs "{out.file}"</span>. Histories never sealed, and events recorded after a shipment’s latest seal, are reported as not yet protected: seal every history first.
          </div>
        </div>
      )}
    </div>
  );
}

/** Check an exported proof file, as a client or auditor would. */
function ProofCheck() {
  const [out, setOut] = useState<{ ok: boolean; what: string } | null>(null);
  return (
    <div className="text-[12.5px]">
      <label className="inline-flex cursor-pointer items-center gap-2 text-ai hover:underline">
        Check a proof file
        <input
          type="file"
          accept=".json,application/json"
          className="hidden"
          aria-label="Proof file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              setOut(await verifyProof(JSON.parse(await f.text())));
            } catch {
              setOut({ ok: false, what: 'This is not a proof file the OS can read.' });
            }
          }}
        />
      </label>
      {out && <span className={cx('ml-2', out.ok ? 'text-ok' : 'font-medium text-red')}>{out.what}</span>}
    </div>
  );
}

/** On a shipment's event log: verify its history, seal what is new, and export it with its proof. */
export function VerifyHistory({ s }: { s: ShipmentState }) {
  const k = useKernel();
  const [v, setV] = useState<Verdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-[12.5px]">
      <Btn
        kind="line"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setV(await verify(s.id, s.events));
          } finally {
            setBusy(false);
          }
        }}
      >
        Verify this history
      </Btn>
      <Btn
        disabled={busy || !k.canWrite}
        onClick={async () => {
          setBusy(true);
          try {
            await k.sealHistories([s.id]);
            setV(null);
          } finally {
            setBusy(false);
          }
        }}
      >
        Seal it
      </Btn>
      <Btn
        disabled={busy}
        onClick={async () => {
          const p = await proofOf(s.id, s.plan.ref, s.events);
          setLink(await saveFile(`${s.plan.ref} history proof.json`, JSON.stringify(p, null, 1), 'application/json'));
        }}
      >
        Export with proof
      </Btn>
      {link && <span className="text-muted">{link}</span>}
      {v && (
        <span className={cx(v.status === 'broken' ? 'font-medium text-red' : v.status === 'intact' ? 'text-ok' : 'text-muted')}>
          {v.status === 'intact'
            ? `Intact: ${v.covered} events match the seal of ${abs(v.sealedAt!)}${v.since ? `; ${v.since} recorded since, not yet sealed` : ''}.`
            : v.status === 'broken'
              ? v.firstBreak?.what
              : 'Never sealed: seal it to be able to show later that it was not changed.'}
        </span>
      )}
    </div>
  );
}
