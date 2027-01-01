// The light half of the Evolution controller (#2123): what the first screen needs — the autonomous
// badge — without downloading the controller itself, which loads after the first paint at idle (or at
// once when a screen that uses it opens). The heavy half is src/kernel/evolution.tsx; it registers its
// API here, and screens read it through useEvolution, waiting (Suspense) until it arrives.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { EvolutionApi } from './evolution';

interface Light {
  autonomous: boolean;
  api: EvolutionApi | null;
  register: (api: EvolutionApi) => void;
}

const Ctx = createContext<Light | null>(null);

const AUTO_KEY = 'fourpl-evolve-auto';
const autoSaved = () => {
  try {
    return localStorage.getItem(AUTO_KEY) === '1';
  } catch {
    return false;
  }
};

let loading: Promise<unknown> | null = null;
/** Ask for the controller now (a screen that uses it is opening); once only. */
export const loadEvolution = () => (loading ??= import('./evolution'));

/** Mounts the controller beside the shell once the browser is idle, so its bench and autonomous
 *  effects run as before, only starting after the first paint instead of before it (#2123). */
export function EvolutionHost() {
  const [Host, setHost] = useState<React.ComponentType | null>(null);
  useEffect(() => {
    let live = true;
    const start = () => void loadEvolution().then((m) => live && setHost(() => (m as typeof import('./evolution')).EvolutionController));
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(start, { timeout: 2000 });
    else setTimeout(start, 1000);
    return () => {
      live = false;
    };
  }, []);
  return Host ? <Host /> : null;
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
  }, []);
  return <Ctx.Provider value={{ autonomous, api, register }}>{children}</Ctx.Provider>;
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
  if (!api) throw loadEvolution();
  return api;
};

/** The controller registers itself here on every render, so screens always read its latest state. */
export const useRegisterEvolution = (api: EvolutionApi) => {
  const { register } = useLight();
  useEffect(() => register(api));
};
