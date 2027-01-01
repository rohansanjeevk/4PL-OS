// Feed keys (#191), under the team settings in Sim & data: an admin makes a long-lived key for Power BI's
// scheduled refresh of the analytics feed (#173), sees it once, lists the team's keys with when each was last used,
// and revokes one at once. Only in the standalone app signed in to Supabase, and only for admins; the key itself
// lives in this component's state until the admin closes it, and is never stored or shown again.
import { useCallback, useEffect, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS } from '@/kernel/ref';
import {
  DAY_CHOICES,
  DEFAULT_DAYS,
  FEED_KEY_SCOPES,
  SCOPE_LABEL,
  SCOPE_TEXT,
  SHOWN_ONCE,
  STATE_LABEL,
  TEAM_KEY_WARNING,
  daysLeft,
  filterFeedKeys,
  keyState,
  newKeyErrors,
  type FeedKey,
  type FeedKeyQueue,
  type FeedKeyScope,
} from '@/kernel/feedkeys';
import { Btn, cx, Waiting } from './bits';
import { abs } from './format';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const dayWords = (d: number) => (d % 365 === 0 ? `${d / 365} year${d === 365 ? '' : 's'}` : `${d} days`);
const clientName = (id: string | null) => (id ? (CLIENTS.find((c) => c.id === id)?.name ?? id) : '');

function Copy({ text, label }: { text: string; label: string }) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <>
      <Btn kind="line" onClick={() => navigator.clipboard?.writeText(text).then(() => setNote('Copied.')).catch(() => setNote('Copy was blocked here; select the text and copy it.'))}>
        {label}
      </Btn>
      {note && <span className="text-[12px] text-muted">{note}</span>}
    </>
  );
}

function NewKey({ onMade }: { onMade: (key: string, scope: FeedKeyScope, client: string | null, name: string) => Promise<void> }) {
  const k = useKernel();
  const [name, setName] = useState('');
  const [scope, setScope] = useState<FeedKeyScope>('client');
  const [client, setClient] = useState<string>('');
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (!k.feedKeys) return;
    const input = { name, scope, client: scope === 'client' ? client || null : null, days };
    const e = newKeyErrors(input);
    setErrs(e);
    if (e.length) return;
    setBusy(true);
    try {
      const key = await k.feedKeys.create(input);
      setName('');
      await onMade(key, scope, input.client, name.trim());
    } catch (x) {
      setErrs([msg(x)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Make a feed key"
      className="mt-2 space-y-2 text-[12.5px]"
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          <span className="text-muted">Name</span>
          <input aria-label="Key name" className={cx(field, 'w-56')} maxLength={80} placeholder="Weekly Power BI report" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted">Reads</span>
          <select aria-label="What the key reads" className={field} value={scope} onChange={(e) => setScope(e.target.value as FeedKeyScope)}>
            {FEED_KEY_SCOPES.map((s) => (
              <option key={s} value={s}>
                {SCOPE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {scope === 'client' && (
          <label className="flex items-center gap-1">
            <span className="text-muted">Client</span>
            <select aria-label="Client" className={field} value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="">Choose…</option>
              {CLIENTS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-1">
          <span className="text-muted">Lasts</span>
          <select aria-label="How long the key lasts" className={field} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {DAY_CHOICES.map((d) => (
              <option key={d} value={d}>
                {dayWords(d)}
              </option>
            ))}
          </select>
        </label>
        <Btn kind="solid" type="submit" disabled={busy}>
          Make key
        </Btn>
      </div>
      <p className="text-[12px] text-muted">{SCOPE_TEXT[scope]}</p>
      {scope !== 'client' && <p className="text-[12px] text-amber">{TEAM_KEY_WARNING}</p>}
      {errs.map((t) => (
        <p key={t} className="text-[12px] text-red">
          {t}
        </p>
      ))}
    </form>
  );
}

function KeyRow({ fk, now, onChange }: { fk: FeedKey; now: number; onChange: () => Promise<void> }) {
  const k = useKernel();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const state = keyState(fk, now);
  const left = daysLeft(fk, now);
  const revoke = async () => {
    if (!k.feedKeys) return;
    setBusy(true);
    setErr(null);
    try {
      await k.feedKeys.revoke(fk.id);
      setConfirm(false);
      await onChange();
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <tr className="border-t border-line2 align-top" data-testid={`feed-key-${fk.id}`}>
      <td className="py-1 pr-3">{fk.name}</td>
      <td className="py-1 pr-3">{fk.scope === 'client' ? `${SCOPE_LABEL.client}: ${clientName(fk.clientId)}` : SCOPE_LABEL[fk.scope]}</td>
      <td className="py-1 pr-3 text-muted">{abs(fk.createdAt)}</td>
      <td className="py-1 pr-3 text-muted">
        {abs(fk.expiresAt)}
        {left !== null && left <= 30 ? <span className="text-amber">{left === 0 ? ' (today)' : ` (in ${left} day${left === 1 ? '' : 's'})`}</span> : ''}
      </td>
      <td className="py-1 pr-3 text-muted">{fk.lastUsedAt === null ? 'Never' : abs(fk.lastUsedAt)}</td>
      <td className={cx('py-1 pr-3', state === 'live' ? '' : 'text-muted')}>{state === 'revoked' && fk.revokedAt !== null ? `${STATE_LABEL.revoked} ${abs(fk.revokedAt)}` : STATE_LABEL[state]}</td>
      <td className="py-1 text-right">
        {state === 'live' &&
          (confirm ? (
            <span className="inline-flex flex-wrap items-center justify-end gap-2">
              <span className="text-[12px]">Power BI stops refreshing with this key at once.</span>
              <Btn kind="solid" disabled={busy} onClick={() => void revoke()}>
                Revoke {fk.name}
              </Btn>
              <Btn kind="line" disabled={busy} onClick={() => setConfirm(false)}>
                Keep
              </Btn>
            </span>
          ) : (
            <Btn kind="line" onClick={() => setConfirm(true)}>
              Revoke
            </Btn>
          ))}
        {err && <p className="text-[12px] text-red">{err}</p>}
      </td>
    </tr>
  );
}

export function FeedKeys() {
  const k = useKernel();
  const [keys, setKeys] = useState<FeedKey[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ key: string; name: string; url: string | null } | null>(null);
  const [queue, setQueue] = useState<FeedKeyQueue>('all');
  const fks = k.feedKeys;
  const show = !!fks && k.isAdmin;
  const load = useCallback(async () => {
    if (!fks) return;
    try {
      setKeys(await fks.list());
      setErr(null);
    } catch (e) {
      setErr(msg(e));
    }
  }, [fks]);
  useEffect(() => {
    if (!show || !fks) return;
    let off = false;
    fks.list().then(
      (l) => !off && setKeys(l),
      (e) => !off && setErr(msg(e)),
    );
    return () => {
      off = true;
    };
  }, [show, fks]);
  if (!show || !fks) return null;
  const teamUrl = fks.feedUrl();
  const shown = keys ? filterFeedKeys(keys, queue, k.now) : [];
  return (
    <section aria-label="Feed keys" className="mt-5">
      <h2 className="text-[13px] font-semibold">Feed keys for Power BI</h2>
      <p className="mt-0.5 max-w-[860px] text-[12px] text-muted">
        Power BI’s scheduled refresh reads the analytics feed with no one signed in, so it needs a feed key in place of a sign-in that lasts an hour. Make one key per report or person, so each can be revoked on its own. Send it as <span className="mono">Authorization: Bearer fk_…</span>.
      </p>
      {teamUrl && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px]">
          <span className="text-muted">Feed address</span>
          <span className="mono break-all" data-testid="feed-url">
            {teamUrl}
          </span>
          <Copy text={teamUrl} label="Copy address" />
        </div>
      )}
      {made ? (
        <div role="status" className="mt-2 space-y-1 rounded-[4px] border border-line bg-raise p-2 text-[12.5px]" data-testid="new-feed-key">
          <p className="font-medium">
            Key made: {made.name}. {SHOWN_ONCE}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="New feed key" readOnly className={cx(field, 'mono min-w-0 flex-1')} value={made.key} onFocus={(e) => e.currentTarget.select()} />
            <Copy text={made.key} label="Copy key" />
          </div>
          {made.url && (
            <p className="text-[12px] text-muted">
              Use it with <span className="mono break-all">{made.url}</span>
            </p>
          )}
          <Btn kind="solid" onClick={() => setMade(null)}>
            I have stored it
          </Btn>
        </div>
      ) : (
        <NewKey
          onMade={async (key, _scope, client, name) => {
            setMade({ key, name, url: fks.feedUrl(client) });
            await load();
          }}
        />
      )}
      {err && <p className="mt-1 text-[12px] text-red">{err}</p>}
      {keys ? (
        keys.length ? (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-1" role="group" aria-label="Feed key queue">
              {(
                [
                  ['working', 'Working', 'Queue: still valid'],
                  ['expiring', 'Expiring soon', 'Queue: ending within a month'],
                  ['never', 'Never used', 'Queue: untouched'],
                  ['expired', 'Expired', 'Queue: lapsed'],
                  ['revoked', 'Revoked', 'Queue: withdrawn'],
                  ['all', 'All keys', 'Queue: every entry'],
                ] as [FeedKeyQueue, string, string][]
              ).map(([val, label, aria]) => (
                <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted" data-testid="feed-keys-queue-count">
                {shown.length} of {keys.length} shown
              </span>
            </div>
            {shown.length === 0 ? (
              <p className="mt-2 text-[12px] text-muted">No feed keys in this queue.</p>
            ) : (
              <div className="scroll-x">
                <table className="mt-2 w-full text-[12.5px]" aria-label="Feed keys">
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 pr-3 font-normal">Name</th>
                <th className="py-1 pr-3 font-normal">Reads</th>
                <th className="py-1 pr-3 font-normal">Made</th>
                <th className="py-1 pr-3 font-normal">Expires</th>
                <th className="py-1 pr-3 font-normal">Last used</th>
                <th className="py-1 pr-3 font-normal">State</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {shown.map((fk) => (
                <KeyRow key={fk.id} fk={fk} now={k.now} onChange={load} />
              ))}
            </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <p className="mt-2 text-[12px] text-muted">No feed keys yet.</p>
        )
      ) : (
        !err && <Waiting className="mt-2 text-[12px]">Reading the team’s feed keys…</Waiting>
      )}
    </section>
  );
}
