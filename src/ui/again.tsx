// A part that loads on demand and did not arrive can be asked for again without a reload (#2205, #2297). React's `lazy` keeps a failure
// for as long as the page is open, so a part made with `lazyAgain` is made anew when a person asks. Small, with no store and no error
// reports: the public pages use it as the app does.
import { Component, createRef, lazy, type ComponentProps, type ComponentType, type ReactNode } from 'react';
import { Btn } from './bits';

/** For a part whose file did not arrive, by its error: what makes its next showing ask for the file again. */
const askAgain = new WeakMap<object, () => void>();
export const canAskAgain = (e: unknown): boolean => e instanceof Object && askAgain.has(e);
export const askForAgain = (e: unknown): void => void (e instanceof Object && askAgain.get(e)?.());

/** As React's `lazy`, for a part that can be tried again. */
export function lazyAgain<C extends ComponentType<any>>(load: () => PromiseLike<{ default: C }>): ComponentType<ComponentProps<C>> {
  const fresh = (): ComponentType<any> =>
    lazy(async () => {
      try {
        return await load();
      } catch (e) {
        // only when the person asks: a new one made here would be shown, and fail, without end
        if (e instanceof Object) askAgain.set(e, () => void (Part = fresh()));
        throw e;
      }
    });
  let Part = fresh();
  return (p) => <Part {...p} />;
}

/** Whether an error is a file that did not arrive, in the words of any browser. */
export function isLoadFailure(e: unknown): boolean {
  const m = String((e as { message?: unknown } | null)?.message ?? e);
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to load module script|Loading chunk|preload CSS/i.test(m);
}

interface Said {
  /** the plain sentence: what did not load */
  what: string;
  /** what the person need not worry about */
  kept?: string;
  /** the part takes the place of the page's own work, so any other error is caught here too and not left to blank the page */
  last?: boolean;
  /** a press elsewhere that needs the part: it is asked for again, and what happened is brought to the person */
  turn?: number;
  /** where the focus goes when the button it was on is gone */
  onAgain?: () => void;
  children: ReactNode;
}
/** Says so in place when a part did not load, with a way to try again. */
export class LoadAgain extends Component<Said, { error: unknown }> {
  state: { error: unknown } = { error: null };
  private at = createRef<HTMLDivElement>();
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  componentDidUpdate(was: Said, before: { error: unknown }) {
    if (was.turn !== this.props.turn && this.state.error) return this.again();
    if (this.state.error && !before.error && this.props.turn) {
      this.at.current?.scrollIntoView({ block: 'center' });
      this.at.current?.focus({ preventScroll: true });
    }
  }
  private again = () => {
    askForAgain(this.state.error);
    this.setState({ error: null });
  };
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const load = isLoadFailure(error) && canAskAgain(error);
    if (!load && !this.props.last) throw error;
    const said = (
      <div ref={this.at} role="alert" tabIndex={-1} className="mx-auto max-w-[1000px] rounded-card border border-line bg-amberbg px-4 py-3 outline-none" data-testid="load-failed">
        <p className="text-body font-semibold">{load ? this.props.what : 'This part of the page stopped with an error.'}</p>
        <p className="mt-1 max-w-[70ch] text-body">
          {load ? `Your connection may have dropped. ${this.props.kept ? `${this.props.kept} ` : ''}Try again. If it still does not load, reload the page.` : 'Reload the page to start again. Nothing was sent anywhere.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {load && (
            <Btn kind="solid" className="max-sm:!min-h-11" onClick={() => (this.props.onAgain?.(), this.again())}>
              Try again
            </Btn>
          )}
          <Btn kind="line" className="max-sm:!min-h-11" onClick={() => location.reload()}>
            Reload the page
          </Btn>
        </div>
      </div>
    );
    return this.props.last ? <div className="px-5 pb-6">{said}</div> : said;
  }
}
