// Cargo sensor ingest keys (#239), under the team settings in Sim & data: an admin makes a key for a tracker
// platform, sees it once with the address to post readings to, lists the team's keys with when each was last used,
// and revokes one at once. Standalone app signed in to Supabase only; the key lives in this component's state until
// the admin closes it, and is never stored or shown again.
import { useCallback, useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { filterSensorKeys, keyNameErrors, SENSOR_KEY_SHOWN_ONCE, type SensorKey, type SensorKeyQueue } from '@/kernel/sensorlinks';
import { Btn } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SensorKeys() {
  const k = useKernel();
  const api = k.sensors;
  const [keys, setKeys] = useState<SensorKey[] | null>(null);
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [queue, setQueue] = useState<SensorKeyQueue>('all');
  const load = useCallback(async () => {
    if (!api) return;
    try {
      setKeys(await api.listKeys());
      setErr(null);
    } catch (e) {
      setErr(text(e));
    }
  }, [api]);
  useEffect(() => {
    if (api && k.isAdmin) void load();
  }, [api, k.isAdmin, load]);
  if (!api || !k.isAdmin) return null;
  const url = api.ingestUrl();
  const queueOptions: readonly QueueOption<SensorKeyQueue>[] = [
    ['active', 'Active', 'Queue: active sensor keys', keys ? filterSensorKeys(keys, 'active').length : 0],
    ['never', 'Never used', 'Queue: sensor keys never used', keys ? filterSensorKeys(keys, 'never').length : 0],
    ['revoked', 'Revoked', 'Queue: revoked sensor keys', keys ? filterSensorKeys(keys, 'revoked').length : 0],
    ['all', 'All keys', 'Queue: every sensor key', keys ? filterSensorKeys(keys, 'all').length : 0],
  ];
  const shown = keys ? queueShown(keys, filterSensorKeys(keys, queue), queueOptions.map(([, , , count]) => count)) : [];
  const make = async () => {
    const e = keyNameErrors(name);
    if (e.length) return setErr(e.join(' '));
    try {
      const key = await api.createKey(name);
      setMade({ key, name: name.trim() });
      setName('');
      await load();
    } catch (x) {
      setErr(text(x));
    }
  };
  return (
    <section className="mt-5" aria-label="Sensor ingest keys" data-testid="sensor-keys">
      <h3 className="text-[12.5px] font-semibold">Cargo sensor keys</h3>
      <p className="text-[12px] text-muted">One key per tracker platform. The platform posts each device&apos;s readings{url ? <> to <code className="break-all">{url}</code></> : null} with the key; a device linked to a shipment records them there, and one linked to nothing waits in Intake.</p>
      {made && (
        <div className="mt-2 rounded-[4px] border border-line bg-amberbg p-2 text-[12.5px]" role="status">
          <div className="font-medium">Key for {made.name}</div>
          <code className="block break-all">{made.key}</code>
          <p className="mt-1 text-muted">{SENSOR_KEY_SHOWN_ONCE}</p>
          <div className="mt-1 flex items-center gap-2">
            <Btn kind="line" onClick={() => navigator.clipboard?.writeText(made.key).then(() => setNote('Copied.')).catch(() => setNote('Copy was blocked here; select the key and copy it.'))}>
              Copy the key
            </Btn>
            <Btn kind="line" onClick={() => (setMade(null), setNote(null))}>
              I have saved it
            </Btn>
            {note && <span className="text-[12px] text-muted">{note}</span>}
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input aria-label="Tracker platform" className={field} value={name} maxLength={80} placeholder="Tracker platform" onChange={(e) => setName(e.target.value)} />
        <Btn kind="solid" onClick={make}>
          Make a key
        </Btn>
      </div>
      {err && <p className="mt-1 text-[12px] text-red">{err}</p>}
      {keys && keys.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={keys.length} shown={shown.length} groupLabel="Sensor keys queue" countTestId="sensor-keys-queue-count" />
      )}
      {keys && keys.length > 0 && shown.length === 0 && <p className="mt-1 text-[12px] text-muted">No keys in this queue.</p>}
      {shown.length > 0 && (
        <div className="scroll-x">
        <table className="mt-2 w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-muted">
              <th className="py-1">Platform</th>
              <th>Made</th>
              <th>Last used</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.id} className="border-t border-line2">
                <td className="py-1">{x.name}</td>
                <td>{abs(x.createdAt)}</td>
                <td>{x.lastUsedAt ? abs(x.lastUsedAt) : <span className="text-muted">never</span>}</td>
                <td className="text-right">
                  {x.revokedAt ? (
                    <span className="text-muted">Revoked {abs(x.revokedAt)}</span>
                  ) : (
                    <Btn
                      kind="line"
                      onClick={async () => {
                        try {
                          await api.revokeKey(x.id);
                          await load();
                        } catch (e) {
                          setErr(text(e));
                        }
                      }}
                    >
                      Revoke
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {keys && keys.length === 0 && <p className="mt-1 text-[12px] text-muted">No keys yet.</p>}
    </section>
  );
}
