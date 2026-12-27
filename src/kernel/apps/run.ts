// Runs an app (#1388): its data in, the sandbox, and a checked screen or a reason in plain words out.
import { runModule } from '../sandbox';
import { APP_FN, readScreen, ScreenError, type AppDef, type Given, type Screen } from './contract';
import { appData, type AppFacts } from './feed';

/** How long one run may take, and the most it may send back. */
export const RUN_MS = 3000;
export const RUN_CHARS = 1_000_000;

export type AppRun = { ok: true; screen: Screen; given: Given; ms: number } | { ok: false; why: string; ms: number };

export async function runApp(def: AppDef, facts: AppFacts, filters: Record<string, string> = {}): Promise<AppRun> {
  const { data, given, left } = appData(def, facts, filters);
  const r = await runModule<unknown>(def.code, APP_FN, [data], RUN_MS, RUN_CHARS);
  if (!r.ok || !r.out?.[0]) {
    const why = /^Timed out/.test(r.error ?? '') ? `The app took longer than ${RUN_MS / 1000} seconds and was stopped.` : /more than the sandbox/.test(r.error ?? '') ? 'The app sent back more than a screen can hold and was stopped.' : (r.error ?? 'The app did not run.');
    return { ok: false, why, ms: r.ms };
  }
  const o = r.out[0];
  if (!o.ok) return { ok: false, why: `The app stopped with an error: ${o.e}`, ms: r.ms };
  try {
    const screen = readScreen(o.v, given, filters);
    return { ok: true, screen: { ...screen, cut: [...left, ...screen.cut] }, given, ms: r.ms };
  } catch (e) {
    return { ok: false, why: e instanceof ScreenError ? e.message : 'The app returned a screen that could not be read.', ms: r.ms };
  }
}
