// How a look's scene gets on a screen (#1506): only in its look, from a file of its own, and never at the cost of what it
// stands for. If the file is slow, does not come, or the scene stops with an error, the screen shows what it has without it.
import { Component, useEffect, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { reportError } from '@/kernel/errorreport';

// read from the page, not from look.ts: somebody on Current never loads that file
const follow = (f: () => void) => {
  const o = new MutationObserver(f);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-look'] });
  return () => o.disconnect();
};
export const useLookName = () => useSyncExternalStore(follow, () => document.documentElement.dataset.look ?? 'current');
export const hasWater = (look: string) => look === 'waterline' || look === 'mix';

export class OrElse extends Component<{ instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('A scene stopped, so the screen goes on without it:', error);
    reportError('render', error);
  }
  render() {
    return this.state.failed ? this.props.instead : this.props.children;
  }
}

export interface SceneFile<P> {
  load: () => Promise<{ default: ComponentType<P> }>;
  ready: ComponentType<P> | null; // kept between visits
}
export const sceneFile = <P,>(load: SceneFile<P>['load']): SceneFile<P> => ({ load, ready: null });

const SLOW = 2000;
/** The scene once its file is here. Until then `waiting`, and `none` when it failed or took over two seconds. A late one still
 *  comes on, unless `late` is false: where it would push down what somebody has started to read, it waits for the next visit. */
export function useScene<P>(file: SceneFile<P>, wanted: boolean, late = true): ComponentType<P> | 'waiting' | 'none' {
  const [at, setAt] = useState<ComponentType<P> | 'waiting' | 'none'>(() => file.ready ?? 'waiting');
  useEffect(() => {
    if (!wanted || file.ready) return;
    let on = true;
    let slow = false;
    // a page busy with other work runs this late, with the file already here: one more short wait lets the file go first
    let timer = setTimeout(() => {
      timer = setTimeout(() => {
        slow = true;
        if (on) setAt('none');
      }, 100);
    }, SLOW);
    file.load().then(
      (m) => {
        file.ready = m.default;
        clearTimeout(timer);
        if (on && (late || !slow)) setAt(() => m.default);
      },
      (e) => {
        clearTimeout(timer);
        console.warn('A scene did not load, so the screen goes on without it:', e);
        if (on) setAt('none');
      },
    );
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [file, wanted, late]);
  return at;
}
