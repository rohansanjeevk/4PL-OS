// Settings → Connectors (#550): connections to ERP, TMS and WMS systems, their field mapping, a test run, syncs and
// the sync log. In this build the only connector is the simulated ERP, in the sandbox; real ones run on the server.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { practiceShipperPlanning } from '@/kernel/practiceshipper';
import { importBatches, productMaster } from '@/kernel/product';
import {
  connectionErrors,
  connectionId,
  connectorsFor,
  ENTITY_WORD,
  fetchWithRetry,
  fieldsOf,
  filterSyncRuns,
  guessConnectionMapping,
  mappingErrors,
  projectConnections,
  readRecords,
  recordFields,
  runText,
  syncKey,
  syncLog,
  type Connection,
  type Connector,
  type ConnectorEntity,
  type ExternalRecord,
  type SyncQueue,
  type SyncRun,
} from '@/kernel/connectors';
import { Btn, cx } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { locationChoices, resolveLocation } from '@/kernel/intake';
import { LOC } from '@/kernel/ref';

type Rec = { type: string } & Record<string, unknown>;
const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');

export function Connectors() {
  const k = useKernel();
  const list = connectorsFor(k.canSimulate);
  const connections = useMemo(() => projectConnections(k.events), [k.events]);
  return (
    <div className="mt-5 space-y-3 text-[12.5px]" data-testid="connectors">
      <h3 className="text-[13px] font-semibold">Connectors to ERP, TMS and WMS systems</h3>
      <p className="text-muted">A connection reads a system&apos;s orders or items through a field mapping, with the same checks as a spreadsheet import: a record that does not fit is refused with its reason, never guessed, and a repeat sync adds nothing twice. Every sync is logged.</p>
      {!list.length && <p className="text-muted">No connector is available here yet. Real ERP, TMS and WMS connectors run on the server, with their credentials kept there; the simulated ERP is in the sandbox for practice.</p>}
      {list.map((con) => (
        <div key={con.id} className="space-y-2 rounded-[6px] border border-line bg-raise p-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-medium">{con.name}</span>
            <span className="text-muted">
              {con.kind} · reads {con.reads.map((r) => ENTITY_WORD[r]).join(' and ')}
              {con.simulated ? ' · simulated: practice records, not a real system' : ''}
            </span>
          </div>
          {con.reads.map((entity) => {
            const c = [...connections.values()].find((x) => x.connectorId === con.id && x.entity === entity);
            return c ? <ConnectionView key={entity} con={con} c={c} /> : <NewConnection key={entity} con={con} entity={entity} />;
          })}
        </div>
      ))}
    </div>
  );
}

function MappingTable({ entity, fields, mapping, onChange }: { entity: ConnectorEntity; fields: string[]; mapping: Record<string, string>; onChange?: (m: Record<string, string>) => void }) {
  return (
    <table className="w-full text-[12px]" aria-label={`Field mapping for ${ENTITY_WORD[entity]}`}>
      <thead>
        <tr className="text-left text-muted">
          <th className="py-0.5">OS field</th>
          <th>Connector field</th>
        </tr>
      </thead>
      <tbody>
        {fieldsOf(entity).map((f) => (
          <tr key={f.key} className="border-t border-line2">
            <td className="py-0.5">
              {f.label}
              {f.required ? ' *' : ''}
            </td>
            <td>
              {onChange ? (
                <select className="h-6 rounded-[4px] border border-line bg-bg px-1 text-[16px] sm:text-[12px]" aria-label={`Connector field for ${f.label}`} value={mapping[f.key] ?? ''} onChange={(e) => onChange({ ...mapping, [f.key]: e.target.value })}>
                  <option value="">Not mapped</option>
                  {fields.map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </select>
              ) : (
                (mapping[f.key] ?? <span className="text-muted">not mapped</span>)
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function useRunner() {
  const k = useKernel();
  return async (con: Connector, c: Connection, test: boolean, preset?: ExternalRecord[]): Promise<SyncRun> => {
    const now = Date.now();
    const runs = syncLog(k.events, c.id).length;
    const got = preset ? { records: preset, attempts: 1 } : await fetchWithRetry(con, c, { now, run: runs, shipper: practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind }) });
    const ctx = { orders: k.orders, master: productMaster(k.events, k.canSimulate) };
    const res = got.error ? { run: { connectionId: c.id, entity: c.entity, test, fetched: 0, taken: 0, already: 0, refused: [], attempts: got.attempts, error: got.error }, orders: [], products: [] } : readRecords(c, got.records, ctx, test, got.attempts);
    if (!test) {
      if (res.orders.length) await k.createOrders(res.orders, con.simulated ? 'sim' : 'csv');
      for (const b of importBatches(res.products, `Connector: ${c.name}`)) await k.record(b.event as unknown as Rec, 'products', `${b.key}:${now}`);
    }
    await k.record({ type: 'CONNECTOR_SYNCED', ...res.run } as Rec, 'connectors', syncKey(c.id, now));
    return res.run;
  };
}

function NewConnection({ con, entity }: { con: Connector; entity: ConnectorEntity }) {
  const k = useKernel();
  const run = useRunner();
  const [records, setRecords] = useState<ExternalRecord[] | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [dateStyle, setDateStyle] = useState<'' | 'dmy' | 'mdy'>('');
  const [msg, setMsg] = useState('');
  const name = `${con.name} ${ENTITY_WORD[entity]}`;
  const draft: Connection = { id: connectionId(con.id, entity, name), connectorId: con.id, name, entity, mapping, paused: false, ...(dateStyle ? { dateStyle } : {}) };
  const fields = records ? recordFields(records) : [];
  const bad = records ? mappingErrors(mapping, entity, fields) : [];
  const admin = k.can('CONNECTION_SET');
  return (
    <div className="space-y-2 border-t border-line2 pt-2" data-testid={`connect-${entity}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span>{ENTITY_WORD[entity][0].toUpperCase() + ENTITY_WORD[entity].slice(1)}: not connected</span>
        {!records && (
          <Btn
            kind="line"
            disabled={!admin}
            onClick={async () => {
              try {
                const r = await con.fetch(entity, { now: Date.now(), attempt: 1, run: 0, shipper: practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind }) });
                setRecords(r);
                setMapping(guessConnectionMapping(r, entity));
              } catch (x) {
                setMsg((x as Error).message);
              }
            }}
          >
            Set up a connection
          </Btn>
        )}
        {!admin && <span className="text-muted">An admin sets up connections.</span>}
      </div>
      {records && (
        <>
          <p className="text-muted">
            {records.length} sample record{records.length === 1 ? '' : 's'} read. Check the mapping the OS guessed, then try it on them before saving.
          </p>
          <MappingTable entity={entity} fields={fields} mapping={mapping} onChange={setMapping} />
          {entity === 'orders' && <label>Date order when the records do not settle it <select value={dateStyle} onChange={e => setDateStyle(e.target.value as '' | 'dmy' | 'mdy')}><option value="">Ask in the sync result</option><option value="dmy">Day first</option><option value="mdy">Month first</option></select></label>}
          {bad.length > 0 && <p className="text-red">{bad.join('. ')}.</p>}
          <div className="flex flex-wrap gap-2">
            <Btn kind="line" disabled={bad.length > 0} onClick={() => run(con, draft, true, records).then((r) => setMsg(runText(r)), (x) => setMsg((x as Error).message))}>
              Test run on the sample records
            </Btn>
            <Btn
              kind="solid"
              disabled={bad.length > 0 || connectionErrors(draft).length > 0}
              onClick={() => k.record({ type: 'CONNECTION_SET', connection: draft } as Rec, 'connectors', `con:${draft.id}:${Date.now()}`).then(() => setMsg('Saved.'), (x) => setMsg((x as Error).message))}
            >
              Save the connection
            </Btn>
          </div>
        </>
      )}
      {msg && <p className="text-muted">{msg}</p>}
    </div>
  );
}

function ConnectionView({ con, c }: { con: Connector; c: Connection & { by: string; at: number } }) {
  const k = useKernel();
  const run = useRunner();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(false);
  const [dateStyle, setDateStyle] = useState<'' | 'dmy' | 'mdy'>(c.dateStyle ?? '');
  const [placeText, setPlaceText] = useState('');
  const [placeCode, setPlaceCode] = useState('');
  const log = useMemo(() => syncLog(k.events, c.id), [k.events, c.id]);
  const [queue, setQueue] = useState<SyncQueue>('all');
  const queueOptions: readonly QueueOption<SyncQueue>[] = [
    ['attention', 'Needs attention', 'Queue: sync runs needing attention', filterSyncRuns(log, 'attention').length],
    ['failed', 'Failed', 'Queue: sync runs that failed', filterSyncRuns(log, 'failed').length],
    ['refused', 'Records refused', 'Queue: sync runs with records refused', filterSyncRuns(log, 'refused').length],
    ['test', 'Test runs', 'Queue: test sync runs', filterSyncRuns(log, 'test').length],
    ['real', 'Real syncs', 'Queue: real sync runs', filterSyncRuns(log, 'real').length],
    ['all', 'All runs', 'Queue: every sync run', log.length],
  ];
  const inQueue = queueShown(log, filterSyncRuns(log, queue), queueOptions.map((o) => o[3]));
  const shownLog = inQueue.slice(0, 12);
  const canSync = k.can('CONNECTOR_SYNCED') && k.canWrite;
  const admin = k.can('CONNECTION_SET');
  return (
    <div className="space-y-2 border-t border-line2 pt-2" data-testid={`connection-${c.entity}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{c.name}</span>
        <span className={cx('text-[11.5px]', c.paused ? 'text-amber' : 'text-muted')}>{c.paused ? 'Paused' : `Saved ${stamp(c.at)}`}</span>
        <Btn
          kind="solid"
          disabled={busy || c.paused || !canSync}
          onClick={async () => {
            setBusy(true);
            try {
              setMsg(runText(await run(con, { ...c, dateStyle: dateStyle || undefined }, false)));
            } catch (x) {
              setMsg((x as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Sync now
        </Btn>
        <Btn kind="line" disabled={!admin} onClick={() => k.record({ type: 'CONNECTION_SET', connection: { ...c, by: undefined, at: undefined, paused: !c.paused } } as unknown as Rec, 'connectors', `con:${c.id}:${Date.now()}`).catch((x) => setMsg((x as Error).message))}>
          {c.paused ? 'Resume' : 'Pause'}
        </Btn>
        <Btn kind="line" onClick={() => setOpen(!open)}>
          {open ? 'Hide the mapping' : 'Show the mapping'}
        </Btn>
      </div>
      {c.entity === 'orders' && <label>Date order when the records do not settle it <select value={dateStyle} onChange={e => setDateStyle(e.target.value as '' | 'dmy' | 'mdy')}><option value="">Ask in the sync result</option><option value="dmy">Day first</option><option value="mdy">Month first</option></select></label>}
      {c.entity === 'orders' && <div className="flex flex-wrap items-end gap-2"><label>Place text in the source <input value={placeText} onChange={e => setPlaceText(e.target.value)} /></label>
        {locationChoices(placeText).length > 0 && <label>Possible place <select value="" onChange={e => setPlaceCode(e.target.value)}><option value="">Choose a place</option>{locationChoices(placeText).map(id => <option key={id} value={id}>{LOC[id].name} ({LOC[id].code})</option>)}</select></label>}
        <label>Confirmed place code <input value={placeCode} onChange={e => setPlaceCode(e.target.value)} /></label>
        <Btn kind="line" disabled={!admin || !k.canWrite || !placeText.trim() || !resolveLocation(placeCode)} onClick={() => {
          const id = resolveLocation(placeCode), raw = placeText.trim().toLowerCase();
          if (!id || !raw) return;
          const connection = { ...c, by: undefined, at: undefined, placeAliases: { ...c.placeAliases, [raw]: id } };
          if (connectionErrors(connection).length) return setMsg(connectionErrors(connection).join(' '));
          void k.record({ type: 'CONNECTION_SET', connection } as unknown as Rec, 'connectors', `con:${c.id}:${Date.now()}`).then(() => { setPlaceText(''); setPlaceCode(''); setMsg('Place alias saved for this connection.'); }, x => setMsg((x as Error).message));
        }}>Save place alias</Btn></div>}
      {open && <MappingTable entity={c.entity} fields={[]} mapping={c.mapping} />}
      {msg && <p className="text-muted">{msg}</p>}
      {!!log.length && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={log.length} shown={inQueue.length} groupLabel="Sync log queue" countTestId="connectors-sync-queue-count" className="" />
      )}
      {inQueue.length > shownLog.length && <p className="text-[12px] text-muted">Showing the first {shownLog.length}.</p>}
      {!!log.length && !inQueue.length && <p className="text-muted">No runs in this queue.</p>}
      <div className="overflow-x-auto">
      <table className="w-full text-[12px]" aria-label={`Sync log for ${c.name}`}>
        <thead>
          <tr className="text-left text-muted">
            <th className="py-0.5">When</th>
            <th>What happened</th>
          </tr>
        </thead>
        <tbody>
          {shownLog.map((r) => (
            <tr key={`${r.at}-${r.test}`} className="border-t border-line2 align-top">
              <td className="whitespace-nowrap py-0.5 pr-2">{stamp(r.at)}</td>
              <td>
                {runText(r)}
                {r.refused.length > 0 && (
                  <ul className="text-[11.5px] text-muted">
                    {r.refused.slice(0, 6).map((x, i) => (
                      <li key={i}>
                        Record {x.row - 1}
                        {x.ref ? ` (${x.ref})` : ''}: {x.msg}
                      </li>
                    ))}
                    {r.refused.length > 6 && <li>and {r.refused.length - 6} more</li>}
                  </ul>
                )}
              </td>
            </tr>
          ))}
          {!log.length && (
            <tr>
              <td colSpan={2} className="py-1 text-muted">
                No syncs yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
    </div>
  );
}
