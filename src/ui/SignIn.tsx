// Sign-in for the standalone app when the build carries a Supabase config (issue #8). In the Claude
// artifact, or in a build without that config, it renders the app straight away and nothing changes.
import React, { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Backend } from '@/kernel/store';
import { browserCache, clearDocCache, clientMemberships, memberships, supabaseBackend, teamKind, supabaseClient, supabaseConfig, type ClientMembership, type Membership } from '@/kernel/providers/supabase';
import { setSampleProvider } from '@/kernel/ai';
import { claudeProxy } from '@/kernel/providers/claude-proxy';
import { Btn } from './bits';
import { ClientPortal } from './ClientPortal';

type State =
  | { s: 'checking' }
  | { s: 'signed-out' }
  | { s: 'no-team'; email: string }
  | { s: 'portal'; email: string; members: ClientMembership[] }
  | { s: 'error'; message: string }
  | { s: 'ready'; backend: Backend };

const TEAM_KEY = 'fourpl.team';

async function open(sb: SupabaseClient): Promise<State> {
  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  if (!user) return { s: 'signed-out' };
  const ms = await memberships(sb);
  if (!ms.length) {
    // a client user (#12) is never a team member: they get the client portal, which reads only their client's copy
    const cms = await clientMemberships(sb);
    return cms.length ? { s: 'portal', email: user.email ?? '', members: cms } : { s: 'no-team', email: user.email ?? '' };
  }
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(TEAM_KEY);
  } catch {
    /* storage unavailable */
  }
  const picked: Membership = ms.find((x) => x.teamId === saved) ?? ms[0];
  const m: Membership = { ...picked, teamKind: await teamKind(sb, picked.teamId) };
  const { data: me } = await sb.from('memberships').select('display_name').eq('team_id', m.teamId).eq('user_id', user.id).maybeSingle();
  const backend = supabaseBackend(
    sb,
    m,
    {
      identity: async () => ({ id: user.id, name: (me?.display_name as string | null) ?? user.email ?? undefined, canWrite: m.role !== 'viewer', isAdmin: m.role === 'admin' }),
      signOut: async () => {
        await clearDocCache();
        await sb.auth.signOut();
        location.reload();
      },
    },
    // this person's copy of the team's documents in this browser (#368): the screen shows it at once, then catches up
    { cache: browserCache(user.id, m.teamId) },
  );
  // AI features go through the server proxy with this sign-in (issue #9); off there means rule-based answers
  setSampleProvider(claudeProxy(async () => (await sb.auth.getSession()).data.session?.access_token ?? null, m.teamId));
  return { s: 'ready', backend };
}

export function SignInGate({ children }: { children: (backend?: Backend) => React.ReactNode }) {
  // the artifact's own capabilities come first, exactly as before
  const cfg = useMemo(() => (window.claude?.use ? null : supabaseConfig()), []);
  const sb = useMemo(() => (cfg ? supabaseClient(cfg) : null), [cfg]);
  const [state, setState] = useState<State>({ s: 'checking' });

  useEffect(() => {
    if (!sb) return;
    let alive = true;
    const check = () =>
      open(sb)
        .then((st) => alive && setState((prev) => ((prev.s === 'ready' && st.s === 'ready') || (prev.s === 'portal' && st.s === 'portal') ? prev : st)))
        .catch((e) => alive && setState({ s: 'error', message: e?.message ?? String(e) }));
    void check();
    const { data } = sb.auth.onAuthStateChange((event) => {
      // the browser copy of the team's documents goes with the sign-in, whichever way it ended (#368)
      if (event === 'SIGNED_OUT') void clearDocCache();
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') void check();
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [sb]);

  if (!sb) return <>{children(undefined)}</>;
  if (state.s === 'ready') return <>{children(state.backend)}</>;
  if (state.s === 'portal')
    return (
      <ClientPortal
        sb={sb}
        members={state.members}
        email={state.email}
        onSignOut={() => {
          void sb.auth.signOut().then(() => location.reload());
        }}
      />
    );
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-6 text-ink">
      <div className="w-[min(420px,100%)] rounded-[6px] border border-line bg-raise p-5">
        <div className="mb-1 text-[15px] font-semibold">4PL OS</div>
        {state.s === 'checking' && <p className="text-[13px] text-muted">Checking your sign-in…</p>}
        {state.s === 'signed-out' && <EmailLink sb={sb} />}
        {state.s === 'no-team' && (
          <>
            <p className="mb-3 text-[13px]">
              You are signed in as {state.email}, but you are not on a team yet. Ask an admin of your team to add you.
            </p>
            <Btn kind="line" onClick={() => void sb.auth.signOut()}>
              Sign out
            </Btn>
          </>
        )}
        {state.s === 'error' && <p className="text-[13px] text-red">The data store could not be reached: {state.message}</p>}
      </div>
    </div>
  );
}

function EmailLink({ sb }: { sb: SupabaseClient }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (sent) return <p className="text-[13px]">We sent a sign-in link to {email}. Open it on this device to continue.</p>;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
        setBusy(false);
        if (error) setErr(/signups? not allowed|not found/i.test(error.message) ? 'That email is not on a team. Ask an admin of your team to invite you.' : error.message);
        else setSent(true);
      }}
    >
      <p className="mb-3 text-[13px] text-muted">Sign in with your work email. We will email you a link; there is no password.</p>
      <label className="mb-1 block text-[12px] text-muted" htmlFor="signin-email">
        Work email
      </label>
      <input
        id="signin-email"
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="mb-3 h-8 w-full rounded-[4px] border border-line bg-bg px-2 text-[13px]"
      />
      {err && <p className="mb-3 text-[12.5px] text-red">{err}</p>}
      <Btn kind="solid" type="submit" disabled={busy || !email.trim()}>
        {busy ? 'Sending…' : 'Email me a sign-in link'}
      </Btn>
    </form>
  );
}
