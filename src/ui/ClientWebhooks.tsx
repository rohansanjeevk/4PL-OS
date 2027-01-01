// Client webhooks (#383), under Team in Sim & data: an admin adds a client's own URL and what it receives, sees the
// signing secret once, pauses nothing by hand but resumes a webhook the worker paused, removes one, and reads the
// last attempts. Only in the standalone app signed in to Supabase, and only for admins; the database refuses anyone
// else. The worker sends every 15 minutes: steps, arrival changes, lateness and proof of delivery, client-safe only.
import { useCallback, useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS, CLIENT } from '@/kernel/ref';
import { HOOK_KIND_WORDS, HOOK_KINDS, filterWebhooks, hookState, webhookErrors, type HookAttempt, type HookKind, type WebhookQueue, type WebhookRow } from '@/kernel/webhooks';
import { Btn, cx, Intro } from './bits';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const clientName = (id: string) => CLIENT[id]?.name ?? id;

export function ClientWebhooks() {
  const k = useKernel();
  const api = k.webhooks;
  const show = !!api && k.isAdmin && k.workspace === 'live';
  const [rows, setRows] = useState<WebhookRow[] | null>(null);
  const [tries, setTries] = useState<HookAttempt[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [client, setClient] = useState('');
  const [url, setUrl] = useState('');
  const [kinds, setKinds] = useState<HookKind[]>(['milestone', 'eta', 'pod']);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<WebhookQueue>('all');
  const load = useCallback(async () => {
    if (!api) return;
    try {
      const [w, a] = await Promise.all([api.list(), api.attempts(30)]);
      setRows(w);
      setTries(a);
      setErr(null);
    } catch (e) {
      setErr(msg(e));
    }
  }, [api]);
  useEffect(() => {
    if (show) void load();
  }, [show, load]);
  if (!show || !api) return null;
  const act = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await f();
      setErr(null);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
      await load();
    }
  };
  const add = () =>
    act(async () => {
      const e = webhookErrors({ clientId: client, url, kinds });
      if (e.length) throw new Error(e.join(' '));
      const r = await api.create(client, url, kinds);
      setSecret(r.secret);
      setUrl('');
    });
  const urlOf = new Map((rows ?? []).map((w) => [w.id, w]));
  const shown = rows ? filterWebhooks(rows, queue) : [];
  const th = 'py-1 pr-3 text-left font-normal text-muted';
  return (
    <section aria-label="Client webhooks" className="mt-5">
      <h2 className="text-[13px] font-semibold">Client webhooks</h2>
      <Intro className="mt-0.5 max-w-[860px] text-[12px] text-muted" more={<>Each message is signed with a secret shown once: give it to the client. The worker sends every 15 minutes, tries again with growing waits, and pauses a webhook after 10 failures in a row.</>}>
        Send a client's steps, arrival time changes, lateness and proof of delivery to their own system, at an https address they give you. Adding it is your approval to send them these facts; nothing else goes out, never prices, notes or other clients.
      </Intro>
      <form
        aria-label="Add a webhook"
        className="mt-2 flex flex-wrap items-end gap-2 text-[12.5px]"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
          Client
          <select className={field} value={client} onChange={(e) => setClient(e.target.value)}>
            <option value="">Choose…</option>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5 text-[11.5px] text-muted">
          Address
          <input className={cx(field, 'w-80')} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://erp.example.com/hooks/4pl" />
        </label>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="text-[11.5px] text-muted">Sends</legend>
          {HOOK_KINDS.map((x) => (
            <label key={x} className="flex items-center gap-1">
              <input type="checkbox" checked={kinds.includes(x)} onChange={(e) => setKinds(e.target.checked ? [...kinds, x] : kinds.filter((y) => y !== x))} />
              {HOOK_KIND_WORDS[x]}
            </label>
          ))}
        </fieldset>
        <Btn kind="line" disabled={busy}>
          Add webhook
        </Btn>
      </form>
      {secret && (
        <div role="status" className="mt-2 max-w-[860px] rounded-[4px] border border-line bg-raise p-2 text-[12px]">
          <p>Signing secret, shown only now. The client checks the header x-4pl-signature (t=time,v1=HMAC-SHA256 of "time.body") with it.</p>
          <input aria-label="Signing secret" readOnly className="mono mt-1 h-7 w-full rounded-[4px] border border-line bg-bg px-1 text-[11.5px]" value={secret} onFocus={(e) => e.currentTarget.select()} />
          <button className="mt-1 rounded-[3px] border border-line px-1.5 py-0.5" onClick={() => setSecret(null)}>
            Done
          </button>
        </div>
      )}
      {err && (
        <p role="alert" className="mt-2 text-[12px] text-red">
          {err}
        </p>
      )}
      {rows && rows.length > 0 && (
        <>
          <div className="mt-3 flex max-w-[860px] flex-wrap items-center gap-1" role="group" aria-label="Webhook queue">
            {(
              [
                ['attention', 'Needs attention', 'Queue: hooks needing a look'],
                ['paused', 'Paused', 'Queue: stopped hooks'],
                ['failing', 'Failing', 'Queue: hooks with failures in a row'],
                ['working', 'Working', 'Queue: healthy hooks'],
                ['all', 'All webhooks', 'Queue: every hook'],
              ] as [WebhookQueue, string, string][]
            ).map(([val, label, aria]) => (
              <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="webhooks-queue-count">
              {shown.length} of {rows.length} shown
            </span>
          </div>
          {shown.length === 0 ? (
            <p className="mt-2 text-[12px] text-muted">No webhooks in this queue.</p>
          ) : (
            <div className="scroll-x max-w-[860px]">
              <table aria-label="Webhooks" className="mt-2 w-full text-[12.5px]">
          <thead>
            <tr>
              <th className={th}>Client</th>
              <th className={th}>Address</th>
              <th className={th}>Sends</th>
              <th className={th}>State</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody>
            {shown.map((w) => (
              <tr key={w.id} className="border-t border-line2 align-top">
                <td className="py-1 pr-3">{clientName(w.clientId)}</td>
                <td className="mono break-all py-1 pr-3 text-[11.5px]">{w.url}</td>
                <td className="py-1 pr-3">{w.kinds.map((x) => HOOK_KIND_WORDS[x]).join('; ')}</td>
                <td className="py-1 pr-3">
                  {hookState(w) === 'paused' ? <span className="text-red">Paused {abs(w.pausedAt!)}: {w.pausedReason}</span> : w.failures ? `Working, ${w.failures} failed in a row` : 'Working'}
                </td>
                <td className="whitespace-nowrap py-1">
                  {hookState(w) === 'paused' && (
                    <Btn kind="line" disabled={busy} onClick={() => void act(() => api.update(w.id, { resume: true }))}>
                      Resume
                    </Btn>
                  )}{' '}
                  <Btn kind="line" disabled={busy} onClick={() => void act(() => api.remove(w.id))}>
                    Remove
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {tries.length > 0 && (
        <details className="mt-2 max-w-[860px] text-[12px]">
          <summary className="cursor-pointer text-muted">Last {tries.length} attempts</summary>
          <ul aria-label="Webhook attempts" className="mt-1 space-y-0.5">
            {tries.map((a, i) => (
              <li key={`${a.deliveryId}-${i}`}>
                {abs(a.at)} · {clientName(urlOf.get(a.webhookId)?.clientId ?? '')} · {a.code != null && a.code >= 200 && a.code < 300 ? `delivered (${a.code})` : <span className="text-red">{a.error ?? `failed (${a.code})`}</span>} · {a.ms} ms
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
