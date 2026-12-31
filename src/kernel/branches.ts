// Branches (#1380): the list of private copies kept in this browser, which one this tab is in, and moving a branch's
// clock on. A tab enters a branch by reloading with it open, so nothing from the original stays in memory; the branch
// open in a tab is kept for that tab only. Branches live in the browser for now: sharing them needs a database change.
import * as clock from './clock';
import { hash } from './ids';
import type { Backend } from './store';
import type { Workspace } from './work';
import { branchBackend, dropLayer, type BranchInfo } from './providers/branch';

export type { BranchInfo } from './providers/branch';

const LIST = 'fourpl-branches';
const OPEN = 'fourpl-branch-open';
const AHEAD = (id: string) => `fourpl-branch-ahead-${id}`;
const D = 864e5;

/** Colours a branch can carry on every screen, in the order they are given out. */
export const BRANCH_COLOURS = ['#7c3aed', '#0e7490', '#b45309', '#be185d', '#15803d', '#1d4ed8'];

const read = <T>(store: Storage | undefined, key: string, fallback: T): T => {
  try {
    const raw = store?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const write = (store: Storage | undefined, key: string, v: unknown) => {
  try {
    if (v === null) store?.removeItem(key);
    else store?.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
};
const local = () => (typeof localStorage === 'undefined' ? undefined : localStorage);
const session = () => (typeof sessionStorage === 'undefined' ? undefined : sessionStorage);

/** The branches kept in this browser, newest first. */
export const listBranches = (): BranchInfo[] => read<BranchInfo[]>(local(), LIST, []);

export type BranchQueue = 'live' | 'sandbox' | 'all';

/** The branch queue filter: live and sandbox use the same workspace each branch row states, so they
 *  partition the list. Order is kept. */
export function filterBranches(list: BranchInfo[], queue: BranchQueue): BranchInfo[] {
  if (queue === 'all') return list;
  return list.filter((b) => b.from === queue);
}

/** Make a branch of `from` as it stands at `leftAt` (now, unless an earlier moment is given). */
export function makeBranch(o: { name: string; maker: string; from: Workspace; leftAt?: number }): BranchInfo {
  const name = o.name.trim().slice(0, 60);
  if (!name) throw new Error('Give the branch a name.');
  const all = listBranches();
  const createdAt = clock.realTime();
  const b: BranchInfo = {
    id: `br_${hash(`${o.maker}:${name}:${createdAt}`).slice(0, 10)}`,
    name,
    maker: o.maker,
    leftAt: Math.min(o.leftAt ?? createdAt, createdAt),
    from: o.from,
    colour: BRANCH_COLOURS[all.length % BRANCH_COLOURS.length],
    createdAt,
  };
  write(local(), LIST, [b, ...all]);
  return b;
}

/** Throw a branch away, with everything done in it. */
export function removeBranch(id: string) {
  write(local(), LIST, listBranches().filter((b) => b.id !== id));
  write(local(), AHEAD(id), null);
  dropLayer(id);
  if (openId() === id) write(session(), OPEN, null);
}

const openId = () => read<string | null>(session(), OPEN, null);
/** The branch this tab is in, or null. */
export const currentBranch = (): BranchInfo | null => {
  const id = openId();
  return id ? (listBranches().find((b) => b.id === id) ?? null) : null;
};
export const inBranch = () => currentBranch() !== null;

/** Enter a branch, or leave for the original with null. The page reloads, so nothing of the other stays in memory. */
export function openBranch(id: string | null) {
  write(session(), OPEN, id);
  if (typeof location !== 'undefined') location.reload();
}

/** How far the branch's clock has been moved on, in milliseconds. */
export const aheadOf = (id: string): number => read<number>(local(), AHEAD(id), 0);

/** Move this tab's branch on by `days`: its clock runs that much ahead of the real one from now on. */
export function runForward(days: number): number {
  const b = currentBranch();
  if (!b) throw new Error('Only a branch can be moved on. The workspaces run on the real clock.');
  if (!(days > 0 && days <= 90)) throw new RangeError('Move a branch on by 1 to 90 days at a time.');
  const ahead = aheadOf(b.id) + Math.round(days * D);
  write(local(), AHEAD(b.id), ahead);
  clock.setClock(clock.realTime() + ahead);
  return ahead;
}

/** The backend this tab works on: the branch over `base` when one is open, else `base`. Sets the branch's clock. */
export function wrapBackend(base: Backend): Backend {
  const b = currentBranch();
  if (!b) return base;
  clock.clockWorkspace('sandbox'); // not the live workspace, even when made from it: its clock may be moved on
  const ahead = aheadOf(b.id);
  if (ahead > 0) clock.setClock(clock.realTime() + ahead);
  return branchBackend(base, b);
}
