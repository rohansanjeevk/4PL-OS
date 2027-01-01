// Alert settings (#160), under the team settings in Sim & data: the team's Slack or Teams channel for drafted ops
// plans (admins add, replace or remove it; everyone sees which are set and how the last post went) and each
// person's own alert settings. Only in the standalone app signed in to Supabase.
import { useCallback, useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { ALERT_STATUS, CHANNEL_CONTENT, CHANNEL_LABEL, DEFAULT_PREFS, channelUrlError, filterMyAlerts, lastPostText, prefsErrors, quietText, type ChannelKind, type ChannelStatus, type MyAlert, type MyAlertQueue, type NotifyPrefs } from '@/kernel/alertsettings';
import { Btn, cx, Waiting } from './bits';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const KINDS: ChannelKind[] = ['slack', 'teams'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ChannelRow({ kind, status, admin, onChange }: { kind: ChannelKind; status: ChannelStatus | undefined; admin: boolean; onChange: () => Promise<void> }) {
  const k = useKernel();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; t: string } | null>(null);
  const label = CHANNEL_LABEL[kind];
  const run = async (u: string | null) => {
    if (!k.alerts) return;
    if (u !== null) {
      const err = channelUrlError(kind, u);
      if (err) return setNote({ ok: false, t: err });
    }
    setBusy(true);
    setNote(null);
    try {
      await k.alerts.setChannel(kind, u);
      setUrl('');
      setNote({ ok: true, t: u === null ? `${label} channel removed.` : `${label} channel saved. The address is kept on the server and cannot be read back.` });
      await onChange();
    } catch (e) {
      setNote({ ok: false, t: msg(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="space-y-1 border-t border-line2 py-2" data-testid={`channel-${kind}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
        <span className="font-medium">{label}</span>
        <span className="text-muted">{status ? `Set since ${abs(status.addedAt)}` : 'Not set'}</span>
      </div>
      {status && (
        <p className={cx('text-[12px]', status.last?.status === 'failed' ? 'text-red' : 'text-muted')} data-testid={`channel-${kind}-last`}>
          {lastPostText(status)}
          {status.last && status.last.status !== 'waiting' ? ` ${abs(status.last.at)}.` : ''}
        </p>
      )}
      {admin && (
        <form
          aria-label={`${label} channel`}
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(url);
          }}
        >
          <input aria-label={`${label} webhook address`} type="url" autoComplete="off" spellCheck={false} placeholder={kind === 'slack' ? 'https://hooks.slack.com/services/…' : 'https://….logic.azure.com/…'} className={cx(field, 'min-w-0 flex-1')} value={url} onChange={(e) => setUrl(e.target.value)} />
          <Btn kind="solid" disabled={busy || !url.trim()}>
            {status ? `Replace ${label} channel` : `Add ${label} channel`}
          </Btn>
          {status && (
            <Btn kind="line" disabled={busy} onClick={() => void run(null)}>
              Remove
            </Btn>
          )}
        </form>
      )}
      {note && (
        <p role="status" className={cx('text-[12px]', note.ok ? 'text-muted' : 'text-red')}>
          {note.t}
        </p>
      )}
    </li>
  );
}

function MyAlerts() {
  const k = useKernel();
  const [prefs, setPrefs] = useState<NotifyPrefs | null>(null);
  const [alerts, setAlerts] = useState<MyAlert[]>([]);
  const [queue, setQueue] = useState<MyAlertQueue>('all');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    if (!k.alerts) return;
    let off = false;
    Promise.all([k.alerts.myPrefs(), k.alerts.myAlerts(5)]).then(
      ([p, a]) => {
        if (off) return;
        setPrefs(p ?? DEFAULT_PREFS);
        setAlerts(a);
      },
      (e) => !off && setNote({ ok: false, t: msg(e) }),
    );
    return () => {
      off = true;
    };
  }, [k.alerts]);
  if (!prefs) return note ? <p className="text-[12px] text-red">{note.t}</p> : <Waiting className="text-[12px]">Reading your alert settings…</Waiting>;
  const errors = prefsErrors(prefs);
  const shown = filterMyAlerts(alerts, queue);
  const set = (p: Partial<NotifyPrefs>) => setPrefs({ ...prefs, ...p });
  const hourSelect = (name: string, v: number | null, on: (h: number | null) => void) => (
    <select aria-label={name} className={field} value={v ?? ''} onChange={(e) => on(e.target.value === '' ? null : Number(e.target.value))}>
      <option value="">None</option>
      {HOURS.map((h) => (
        <option key={h} value={h}>
          {String(h).padStart(2, '0')}:00
        </option>
      ))}
    </select>
  );
  return (
    <div className="space-y-2">
      {k.role === 'viewer' && <p className="text-[12px] text-muted">Plan alerts go to contributors and admins, who can decide plans. As a viewer you get none, whatever is set here.</p>}
      <form
        aria-label="My alerts"
        className="space-y-2 text-[12.5px]"
        onSubmit={async (e) => {
          e.preventDefault();
          if (errors.length || !k.alerts) return;
          setBusy(true);
          setNote(null);
          try {
            await k.alerts.savePrefs({ ...prefs, tz: prefs.tz.trim() });
            setNote({ ok: true, t: 'Your alert settings are saved.' });
          } catch (er) {
            setNote({ ok: false, t: msg(er) });
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={prefs.plans} onChange={(e) => set({ plans: e.target.checked })} />
          Tell me when the ops room drafts a plan
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={prefs.radar} onChange={(e) => set({ radar: e.target.checked })} />
          Tell me when the radar raises warnings (one message per run)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">Quiet from</span>
          {hourSelect('Quiet from', prefs.quietFrom, (h) => set({ quietFrom: h }))}
          <span className="text-muted">to</span>
          {hourSelect('Quiet to', prefs.quietTo, (h) => set({ quietTo: h }))}
          <label className="flex items-center gap-1">
            <span className="text-muted">Time zone</span>
            <input aria-label="Time zone" className={cx(field, 'w-[160px]')} value={prefs.tz} onChange={(e) => set({ tz: e.target.value })} />
          </label>
        </div>
        <p className="text-[12px] text-muted">{prefs.plans || prefs.radar ? quietText(prefs) : 'No alerts for you. The team channel, if set, still gets each plan and warning.'}</p>
        {errors.map((t) => (
          <p key={t} className="text-[12px] text-red">
            {t}
          </p>
        ))}
        <Btn kind="solid" disabled={busy || errors.length > 0}>
          Save my alerts
        </Btn>
      </form>
      <p className="text-[12px] text-muted">Email sending is not switched on yet (no email provider has been chosen), so your alerts are recorded here as held and not sent.</p>
      {note && (
        <p role="status" className={cx('text-[12px]', note.ok ? 'text-muted' : 'text-red')}>
          {note.t}
        </p>
      )}
      {alerts.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['failed', 'Failed', 'Queue: my latest alerts that failed'],
                ['held', 'Held', 'Queue: my latest alerts held, not sent'],
                ['waiting', 'Waiting', 'Queue: my latest alerts waiting for quiet hours'],
                ['sent', 'Sent', 'Queue: my latest alerts that were sent'],
                ['all', 'All alerts', 'Queue: every one of my latest alerts'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              {shown.length} of {alerts.length} shown
            </span>
          </div>
          {shown.length === 0 && <p className="text-[12px] text-muted">No alert in this queue.</p>}
          <ul aria-label="My latest alerts" className="space-y-1 text-[12px]">
            {shown.map((a, i) => (
              <li key={i} className="border-t border-line2 pt-1">
                <div>{a.subject}</div>
                <div className="text-muted">
                  {abs(a.createdAt)} · {ALERT_STATUS[a.status]}
                  {a.status === 'waiting' ? ` (until ${abs(a.sendAfter)})` : ''}
                  {a.status === 'failed' && a.detail ? `: ${a.detail}` : ''}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function AlertSettings() {
  const k = useKernel();
  const [channels, setChannels] = useState<ChannelStatus[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!k.alerts) return;
    try {
      setChannels(await k.alerts.channels());
      setErr(null);
    } catch (e) {
      setErr(msg(e));
    }
  }, [k.alerts]);
  useEffect(() => {
    if (!k.alerts) return;
    let off = false;
    k.alerts.channels().then(
      (c) => !off && setChannels(c),
      (e) => !off && setErr(msg(e)),
    );
    return () => {
      off = true;
    };
  }, [k.alerts]);
  if (!k.alerts) return null;
  return (
    <section aria-label="Alerts" className="mt-5">
      <h2 className="text-[13px] font-semibold">Alerts</h2>
      <h3 className="mt-2 text-[12.5px] font-semibold">Team channel</h3>
      <p className="mt-0.5 max-w-[860px] text-[12px] text-muted">
        When the scheduled worker drafts an ops plan, one message goes to each channel set here. {CHANNEL_CONTENT}
        {k.isAdmin ? ' Paste the channel\u2019s incoming-webhook address to add or replace it.' : ' Only an admin can add, replace or remove a channel.'}
      </p>
      {err && <p className="mt-1 text-[12px] text-red">{err}</p>}
      {channels ? (
        <ul className="mt-1">
          {KINDS.map((kind) => (
            <ChannelRow key={kind} kind={kind} status={channels.find((c) => c.kind === kind)} admin={k.isAdmin} onChange={load} />
          ))}
        </ul>
      ) : (
        !err && <Waiting className="mt-1 text-[12px]">Reading the team channels…</Waiting>
      )}
      <h3 className="mt-3 text-[12.5px] font-semibold">My alerts</h3>
      <MyAlerts />
    </section>
  );
}
