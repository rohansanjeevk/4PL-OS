// The light half of the Evolution controller (#2123): what the first screen needs — the autonomous
// badge — without downloading the controller itself, which loads after the first paint at idle (or at
// once when a screen that uses it opens). The heavy half is src/kernel/evolution.tsx; it registers its
// API here, and screens read it through useEvolution, waiting (Suspense) until it arrives.
import React, { createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EvolutionApi } from './evolution';

interface Light {
  autonomous: boolean;
  api: EvolutionApi | null;
}

const Ctx = createContext<Light | null>(null);
// Registration lives in its own context whose value never changes: the controller hands over a fresh
// API object on every render, so if it also read the light context, registering would re-render it,
// which would register again — a loop that starves the page (#2123, Backend try.spec).
const RegisterCtx = createContext<((api: EvolutionApi) => void) | null>(null);

const AUTO_KEY = 'fourpl-evolve-auto';
const autoSaved = () => {
  try {
    return localStorage.getItem(AUTO_KEY) === '1';
  } catch {
    return false;
  }
};

let loading: Promise<unknown> | null = null;
const asked: (() => void)[] = [];
/** Ask for the controller now (a screen that uses it is opening); once only. Asking also mounts it:
 *  EvolutionHost hears the ask and mounts as soon as the module arrives, not at the next idle moment. */
export const loadEvolution = () => {
  if (!loading) {
    loading = import('./evolution');
    for (const f of asked.splice(0)) f();
  }
  return loading;
};

let ready: Promise<void> | null = null;
let resolveReady: (() => void) | null = null;
const whenRegistered = () => (ready ??= new Promise<void>((resolve) => (resolveReady = resolve)));

/** Mounts the controller beside the shell: at idle in the background, so its bench and autonomous
 *  effects run as before, only starting after the first paint instead of before it (#2123) — or at
 *  once when a screen asks for it through loadEvolution, whichever comes first. */
export function EvolutionHost() {
  const [Host, setHost] = useState<React.ComponentType | null>(null);
  useEffect(() => {
    let live = true;
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      void loadEvolution().then((m) => live && setHost(() => (m as typeof import('./evolution')).EvolutionController));
    };
    if (loading) start();
    else {
      asked.push(start);
      const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => void }).requestIdleCallback;
      if (idle) idle(start, { timeout: 2000 });
      else setTimeout(start, 1000);
    }
    return () => {
      live = false;
    };
  }, []);
  // Its own boundary, so the controller suspending while it starts cannot take the shell (or this
  // host, which is what mounts it) down with it.
  return Host ? (
    <Suspense fallback={null}>
      <Host />
    </Suspense>
  ) : null;
}

export function EvolutionLightProvider({ children }: { children: React.ReactNode }) {
  const [api, setApi] = useState<EvolutionApi | null>(null);
  const [autonomous, setAutonomous] = useState(autoSaved);
  const apiRef = useRef<EvolutionApi | null>(null);
  const register = useCallback((next: EvolutionApi) => {
    if (apiRef.current !== next) {
      apiRef.current = next;
      setApi(next);
    }
    setAutonomous((v) => (v === next.autonomous ? v : next.autonomous));
    resolveReady?.();
  }, []);
  const light = useMemo(() => ({ autonomous, api }), [autonomous, api]);
  return (
    <RegisterCtx.Provider value={register}>
      <Ctx.Provider value={light}>{children}</Ctx.Provider>
    </RegisterCtx.Provider>
  );
}

const useLight = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error('evolution missing');
  return v;
};

/** For the shell's badge: never waits for the controller. */
export const useEvolutionLight = () => useLight().autonomous;

/** For screens that use the controller: waits for it (Suspense), asking for it at once. */
export const useEvolution = (): EvolutionApi => {
  const { api } = useLight();
  if (!api) throw Promise.all([loadEvolution(), whenRegistered()]);
  return api;
};

/** The controller registers itself here on every render, so screens always read its latest state.
 *  A layout effect, synchronous with the render commit: a passive effect registers after paint, so a
 *  controlled control reading the API (the autonomous checkbox) snaps back before the click lands. */
export const useRegisterEvolution = (api: EvolutionApi) => {
  const register = useContext(RegisterCtx);
  if (!register) throw new Error('evolution missing');
  useLayoutEffect(() => register(api));
};
