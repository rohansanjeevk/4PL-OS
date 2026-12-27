// Runs the agents while the app is open (#1181). Draws nothing. One tab works at a time (a browser lock), and a stamp
// kept in this browser stops several tabs, or a reload, from doing the same round again. What a round may do is decided
// by the kernel (`runAgents`, agents/gate.ts), not here.
import { useEffect, useRef } from 'react';
import { useKernel } from '@/kernel/kernel';
import { DUTIES, DUTY_IDS } from '@/kernel/agents/registry';
import { taughtToRun } from '@/kernel/agents/taughtlist';

export const EVERY_MS = 5 * 60_000;
const GAP_MS = 30 * 60_000;
export interface LastRun {
  at: number;
  /** how long nothing had run before the last catch-up, and when that was */
  gap?: { ms: number; at: number };
}
const keyOf = (ws: string) => `fourpl.agentsRun.${ws}`;
export function lastRun(ws: string): LastRun | null {
  try {
    const x = JSON.parse(localStorage.getItem(keyOf(ws)) ?? 'null');
    return typeof x?.at === 'number' ? x : null;
  } catch {
    return null;
  }
}
/** Record a round, whoever started it. */
export function stampRun(ws: string, now = Date.now()) {
  const was = lastRun(ws);
  const gap = was && now - was.at > GAP_MS ? { ms: now - was.at, at: now } : was?.gap;
  try {
    localStorage.setItem(keyOf(ws), JSON.stringify({ at: now, ...(gap ? { gap } : {}) }));
  } catch {
    /* no storage: every tab then works to its own clock */
  }
}
const BUILT = DUTY_IDS.filter((d) => DUTIES[d].load);

export function AgentRuns() {
  const k = useKernel();
  const now = useRef(k);
  now.current = k;
  const on = k.status === 'ready' && k.role !== 'viewer' && BUILT.length > 0;
  useEffect(() => {
    if (!on) return;
    const round = async () => {
      const c = now.current;
      if (Date.now() - (lastRun(c.workspace)?.at ?? 0) < EVERY_MS - 5000) return;
      stampRun(c.workspace);
      await c.runAgents([...BUILT, ...taughtToRun(c.events, c.agentBook)]).catch((e) => console.warn('The agents could not finish this round.', e));
    };
    const start = () => {
      const locks = globalThis.navigator?.locks;
      void (locks ? locks.request('fourpl-agents', { ifAvailable: true }, async (l) => (l ? round() : undefined)) : round());
    };
    const first = setTimeout(start, 15_000); // after the first screen has settled
    const every = setInterval(start, EVERY_MS);
    return () => (clearTimeout(first), clearInterval(every));
  }, [on, k.workspace]);
  return null;
}
