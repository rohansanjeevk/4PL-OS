// Opens a process stage where it is worked (#728): its screen, then the tab or list its definition names.
import type { AppId } from '@/kernel/paths';
import { findTarget, press } from './guideTarget';
import { openTab } from './paths';
import type { Route } from './Shell';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (spec: string, ms = 3000) => {
  const t = Date.now();
  for (;;) {
    const el = findTarget(spec);
    if (el || Date.now() - t > ms) return el;
    await wait(100);
  }
};

export async function openStageWith(go: (r: Route) => void, route: string, click?: string[], tab?: string) {
  // a tab id opens the tab even where the path in view keeps it behind "More"; the labels then click any sub-tab
  if (tab) openTab(route as AppId, tab);
  go(route as Route);
  await wait(120);
  for (const c of click ?? []) {
    press(await waitFor(c), c);
    await wait(120);
  }
}
