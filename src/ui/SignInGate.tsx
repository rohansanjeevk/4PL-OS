// The first thing the app renders. In the Claude artifact, or in a build without a Supabase config, it renders the app
// straight away, and so does the practice copy at `/?try` (#1625). Only a standalone build with that config loads the sign-in page and the Supabase client (#1165).
import React, { useEffect, useMemo, useState } from 'react';
import type { Backend } from '@/kernel/store';
import { inPractice, TRY_URL } from '@/kernel/practice';
import { supabaseConfig } from '@/kernel/providers/backendconfig';
import { Btn, Waiting } from './bits';

export function SignInCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-6 text-ink">
      <div className="w-[min(420px,100%)] rounded-[6px] border border-line bg-raise p-5">
        <div className="mb-1 text-[15px] font-semibold">4PL OS</div>
        {children}
      </div>
    </div>
  );
}

/** The way in without an account: the page opens afresh on practice data, and nothing here is sent anywhere. */
export const TryIt = () => (
  <div className="mt-4 border-t border-line2 pt-3 text-body">
    <Btn kind="line" onClick={() => location.assign(TRY_URL)}>
      Try it without an account
    </Btn>
    <p className="mt-1.5 text-muted">Opens a practice copy with made-up shipments, kept in this browser only.</p>
  </div>
);

/** Shown while the sign-in file arrives and while the sign-in is checked: one card, so nothing jumps between the two. */
export const CheckingSignIn = () => (
  <SignInCard>
    <Waiting className="text-[13px]">Checking your sign-in…</Waiting>
  </SignInCard>
);

export function SignInGate({ children }: { children: (backend?: Backend) => React.ReactNode }) {
  // the artifact's own capabilities come first
  const cfg = useMemo(() => (window.claude?.use || inPractice ? null : supabaseConfig()), []);
  // held in state rather than lazy(): a Suspense boundary here would sit above the whole app
  const [page, setPage] = useState<typeof import('./SignIn') | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!cfg) return;
    let alive = true;
    import('./SignIn').then(
      (m) => alive && setPage(m),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, [cfg]);

  if (!cfg) return <>{children(undefined)}</>;
  if (page) return <page.SignIn cfg={cfg}>{children}</page.SignIn>;
  if (!failed) return <CheckingSignIn />;
  return (
    <SignInCard>
      <p role="alert" className="mb-3 text-[13px]">
        The sign-in page could not load. Check your connection, then reload.
      </p>
      <Btn kind="line" onClick={() => location.reload()}>
        Reload
      </Btn>
      <TryIt />
    </SignInCard>
  );
}
