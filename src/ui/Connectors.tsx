// Connectors (#550), under Sim & data: ERP, TMS and WMS systems plug into one framework. Each connection
// has a field mapping, a schedule or webhook choice, a pause switch and the name of its server-side
// credential (never the secret). A test run maps sample records and writes nothing; a sync writes orders,
// items and milestones as events and logs what came in, what was refused and why. The providers here are
// simulated and sync only in the sandbox; a live provider runs on the server, where its credential is held.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { sources } from '@/kernel/sources';
import {
  MAPPED_READS,
  OS_FIELDS,
  READ_LABEL,
  WRITE_LABEL,
  cleanConnection,
  connectionErrors,
  newConnection,
  planSync,
  projectConnectors,
  providerById,
  type Connection,
  type ConnectorMapping,
  type ReadKind,
  type Schedule,
  type SyncRecord,
} from '@/kernel/connectors';
import { Btn, cx } from './bits';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const SCHEDULES: { id: Schedule; label: string }[] = [
  { id: 'manual', label: 'By hand' },
  { id: 'hourly', label: 'Every hour (server)' },
  { id: 'daily', label: 'Daily (server)' },
  { id: 'webhook', label: 'Webhook in (server)' },
];

function SyncCounts({ s }: { s: SyncRecord }) {
  return (
    <span className="tnum">
      {s.counts.read} read · {s.counts.written} written · {s.counts.unchanged} unchanged · {s.counts.refused} refused
      {s.retries ? ` · ${s.retries} ${s.retries === 1 ? 'retry' : 'retries'}` : ''}
    </span>
  );
}

function RefusedList({ s }: { s: SyncRecord }) {
  if (!s.refused.length) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-[12px] text-muted" data-testid="connector-refused">
      {s.refused.map((r, i) => (
        <li key={i}>
          <span className="font-medium text-ink">
            {READ_LABEL[r.read]} {r.externalId}
          </span>{' '}
          refused: {r.reasons.join('; ')}
        </li>
      ))}
    </ul>
  );
}

export function Connectors() {
  const k = useKernel();
  const state = useMemo(() => projectConnectors(k.events, sources.connectors), [k.events]);
  const connections = [...state.connections.values()];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = connections.find((c) => c.id === selectedId) ?? connections[0];
  const provider = selected ? providerById(sources.connectors, selected.providerId) : undefined;
  const [draft, setDraft] = useState<{ id: string; mapping: ConnectorMapping } | null>(null);
  const mapping = draft && selected && draft.id === selected.id ? draft.mapping : selected?.mapping;
  const [test, setTest] = useState<SyncRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const canEdit = k.can('CONNECTOR_CONNECTION_SET') && k.canWrite;
  const sandbox = k.workspace !== 'live';

  const run = async (f: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg(await f());
    } catch (e) {
      setMsg(`That didn't work: ${(e as { message?: string })?.message ?? String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  const save = (c: Connection, done: string) =>
    run(async () => {
      const clean = cleanConnection(c);
      const errs = connectionErrors(clean, sources.connectors);
      if (errs.length) throw new Error(errs.join(' '));
      await k.record({ type: 'CONNECTOR_CONNECTION_SET', connection: clean }, 'connector', `${clean.id}:${Date.now()}`);
      return done;
    });

  const add = (providerId: string) => {
    const p = providerById(sources.connectors, providerId);
    if (!p) return;
    const c = newConnection(p, state.connections);
    setSelectedId(c.id);
    setDraft(null);
    setTest(null);
    void save(c, `${p.label} connection added with its starting mapping. Test it, then sync.`);
  };

  const testRun = () => {
    if (!selected || !provider || !mapping) return;
    const now = Date.now();
    const records = Object.fromEntries(provider.reads.map((r) => [r, provider.sample(r, now)]));
    const plan = planSync({ connection: { ...selected, mapping }, provider, records, existing: k.events, now, by: k.me, trigger: 'test' });
    setTest(plan.sync);
    setMsg('Test run on sample records: nothing was written.');
  };

  const syncNow = () => {
    if (!selected) return;
    void run(async () => {
      const s = await k.syncConnector(selected.id);
      setTest(null);
      return `Sync done: ${s.counts.written} written, ${s.counts.unchanged} unchanged, ${s.counts.refused} refused. Syncing again writes nothing twice.`;
    });
  };

  const setMap = (read: ReadKind, os: string, ext: string) => {
    if (!selected || !mapping) return;
    const next: ConnectorMapping = { ...mapping, [read]: { ...(mapping[read] ?? {}) } };
    if (ext) next[read]![os] = ext;
    else delete next[read]![os];
    setDraft({ id: selected.id, mapping: next });
    setTest(null);
  };

  return (
    <section className="border-t border-line bg-bg p-5" data-testid="connectors">
      <h2 className="text-[14px] font-semibold">Connectors</h2>
      <p className="mt-1 max-w-[86ch] text-muted">
        An ERP, TMS or WMS plugs into one framework: it declares what it reads and writes, its fields are mapped to the OS below, and each sync turns records into events with fixed ids, so syncing twice writes nothing twice. A record that cannot be mapped is refused and listed with its reason; nothing is guessed.
      </p>
      <p className="mt-2 max-w-[86ch] rounded-[4px] bg-raise px-3 py-2 text-[12.5px]">
        <b>Simulated today.</b> The ERP and TMS here are fake systems with sample records, and they sync only in the sandbox. A live connector runs on the server, where its credential is held; the secret never reaches this page or the log, only its name. Schedules and webhooks are recorded here and run on the server once a live provider is connected.
      </p>
      {!sandbox && <p className="mt-2 max-w-[86ch] rounded-[4px] bg-okbg px-3 py-2 text-ok">You are in the live workspace: simulated connectors do not sync here. Switch to Sandbox at the top right to try them.</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {sources.connectors.map((p) => (
          <Btn key={p.id} kind="line" disabled={busy || !canEdit || !sandbox} title={!canEdit ? 'Adding a connection needs admin access' : !sandbox ? 'Simulated connectors are added in the sandbox' : undefined} onClick={() => add(p.id)}>
            Add {p.label.toLowerCase()} connection
          </Btn>
        ))}
        {connections.map((c) => (
          <button
            key={c.id}
            className={cx('h-7 rounded-[4px] border px-2.5 text-[12.5px] font-medium', selected?.id === c.id ? 'border-ink bg-ink text-bg' : 'border-line bg-raise hover:bg-hover')}
            onClick={() => {
              setSelectedId(c.id);
              setDraft(null);
              setTest(null);
              setMsg(null);
            }}
          >
            {c.name}
            {c.paused ? ' (paused)' : ''}
          </button>
        ))}
      </div>
      {msg && <div className="mt-2 text-[12.5px]">{msg}</div>}
      {!selected && <p className="mt-2 text-[12.5px] text-muted">No connections yet. Add the simulated ERP to see orders and items sync into the sandbox.</p>}

      {selected && provider && mapping && (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            <div>
              <div className="font-semibold">
                {selected.name} <span className="font-normal text-muted">· {provider.label} · simulated</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-1.5 text-[11.5px]">
                {provider.reads.map((r) => (
                  <span key={r} className="rounded-[3px] bg-hover px-1.5 py-0.5">
                    Reads {READ_LABEL[r].toLowerCase()}
                    {MAPPED_READS.includes(r) ? '' : ' (not mapped yet)'}
                  </span>
                ))}
                {provider.writes.map((w) => (
                  <span key={w} className="rounded-[3px] bg-hover px-1.5 py-0.5">
                    Writes {WRITE_LABEL[w].toLowerCase()}
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Btn kind="solid" disabled={busy || !k.canWrite || !sandbox || selected.paused} title={selected.paused ? 'Resume the connection first' : !sandbox ? 'Simulated connectors sync only in the sandbox' : undefined} onClick={syncNow}>
                  Sync now
                </Btn>
                <Btn kind="line" disabled={busy} onClick={testRun}>
                  Test run on sample records
                </Btn>
                <Btn kind="line" disabled={busy || !canEdit} onClick={() => void save({ ...selected, paused: !selected.paused }, selected.paused ? 'Connection resumed.' : 'Connection paused. Syncs are refused until it is resumed.')}>
                  {selected.paused ? 'Resume' : 'Pause'}
                </Btn>
                <Btn kind="ghost" disabled={busy || !canEdit} onClick={() => void save({ ...selected, removed: true }, 'Connection removed. Past syncs stay in the log.')}>
                  Remove
                </Btn>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-[12.5px]">
                <label className="flex items-center gap-2">
                  Sync
                  <select className={field} aria-label="Schedule" value={selected.schedule} disabled={!canEdit || busy} onChange={(e) => void save({ ...selected, schedule: e.target.value as Schedule }, 'Schedule saved. It runs on the server for a live provider.')}>
                    {SCHEDULES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2">
                  Credential name (server-side)
                  <input
                    className={cx(field, 'w-44')}
                    aria-label="Credential name"
                    placeholder="none for a simulated system"
                    defaultValue={selected.credentialRef ?? ''}
                    key={selected.id}
                    disabled={!canEdit || busy}
                    onBlur={(e) => {
                      const v = e.target.value.trim();
                      if (v !== (selected.credentialRef ?? '')) void save({ ...selected, credentialRef: v || undefined }, 'Credential name saved. The secret itself stays on the server.');
                    }}
                  />
                </label>
              </div>
              {test && (
                <div className="mt-3 rounded-[4px] border border-line bg-raise px-3 py-2 text-[12.5px]" data-testid="connector-test">
                  <div className="font-medium">Test run: nothing written</div>
                  <SyncCounts s={test} />
                  {test.written.length > 0 && <div className="mt-1 text-muted">Would write: {test.written.map((w) => `${READ_LABEL[w.read]} ${w.externalId}`).join(', ')}</div>}
                  <RefusedList s={test} />
                </div>
              )}
            </div>

            <div>
              <h3 className="text-[13px] font-semibold">Sync log</h3>
              {state.syncs.filter((s) => s.connectionId === selected.id).length === 0 && <p className="mt-1 text-[12.5px] text-muted">No syncs yet for this connection.</p>}
              <ul className="mt-1 space-y-2 text-[12.5px]" data-testid="connector-log">
                {state.syncs
                  .filter((s) => s.connectionId === selected.id)
                  .slice(0, 8)
                  .map((s) => (
                    <li key={s.id} className="border-t border-line2 pt-2">
                      <div>
                        {abs(s.at)} · {s.trigger}
                        {s.simulated ? ' · simulated' : ''} — <SyncCounts s={s} />
                      </div>
                      {s.written.length > 0 && <div className="text-muted">Written: {s.written.map((w) => `${READ_LABEL[w.read]} ${w.externalId}`).join(', ')}</div>}
                      <RefusedList s={s} />
                    </li>
                  ))}
              </ul>
            </div>
          </div>

          <div>
            <h3 className="text-[13px] font-semibold">Field mapping</h3>
            <p className="mt-1 max-w-[62ch] text-[12.5px] text-muted">Which external field fills each OS field. A required field left unmapped refuses every record of that kind. Test the mapping on sample records before saving it.</p>
            {provider.reads
              .filter((r) => MAPPED_READS.includes(r))
              .map((read) => (
                <div key={read} className="mt-3">
                  <div className="text-[12.5px] font-medium">{READ_LABEL[read]}</div>
                  <table className="mt-1 w-full text-[12.5px]">
                    <tbody>
                      {(OS_FIELDS[read] ?? []).map((f) => (
                        <tr key={f.key} className="border-t border-line2">
                          <td className="py-1 pr-3">
                            {f.label}
                            {f.optional ? <span className="text-muted"> (optional)</span> : ''}
                          </td>
                          <td className="py-1 text-right">
                            <select className={field} aria-label={`${READ_LABEL[read]} ${f.label}`} value={mapping[read]?.[f.key] ?? ''} disabled={!canEdit || busy} onChange={(e) => setMap(read, f.key, e.target.value)}>
                              <option value="">Not mapped</option>
                              {(provider.fields[read] ?? []).map((ext) => (
                                <option key={ext} value={ext}>
                                  {ext}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            {provider.reads
              .filter((r) => !MAPPED_READS.includes(r))
              .map((read) => (
                <p key={read} className="mt-3 text-[12.5px] text-muted">
                  {READ_LABEL[read]} are declared by this connector but are not mapped into the OS yet; records are refused and listed in the sync log.
                </p>
              ))}
            <div className="mt-3 flex gap-2">
              <Btn kind="solid" disabled={busy || !canEdit || !draft} onClick={() => void save({ ...selected, mapping }, 'Mapping saved. The next sync uses it.').then(() => setDraft(null))}>
                Save mapping
              </Btn>
              <Btn
                kind="line"
                disabled={busy || !draft}
                onClick={() => {
                  setDraft(null);
                  setTest(null);
                }}
              >
                Discard changes
              </Btn>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
