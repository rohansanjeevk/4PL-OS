// The guided demo steers the apps from outside: it sends a command, and the app that owns the
// action carries it out. A command sent before its app has mounted waits for it; the demo clears
// anything unclaimed when it moves to another step or closes.
import { useEffect, useRef } from 'react';

type Cmd = 'twin-run' | 'globe-focus' | 'ops-convene' | 'analytics-tab';
const bus = new EventTarget();
let pending: { cmd: Cmd; detail: unknown } | null = null;

export function demoSend(cmd: Cmd, detail?: unknown) {
  pending = { cmd, detail };
  bus.dispatchEvent(new CustomEvent(cmd, { detail }));
}
export function demoClear() {
  pending = null;
}
export function useDemoCmd<T = unknown>(cmd: Cmd, fn: (detail: T) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const take = (d: unknown) => {
      if (pending?.cmd === cmd) pending = null;
      ref.current(d as T);
    };
    if (pending && pending.cmd === cmd) take(pending.detail);
    const h = (e: Event) => take((e as CustomEvent).detail);
    bus.addEventListener(cmd, h);
    return () => bus.removeEventListener(cmd, h);
  }, [cmd]);
}
