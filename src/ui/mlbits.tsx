// Parts shared by the ML bench's questions (#935): the numbered steps, the practice-history button and small wording.
import { useState } from 'react';
import type { useKernel } from '@/kernel/kernel';
import type { Verdict } from '@/kernel/metrics';
import type { WatchRecipe } from '@/kernel/mlwatch';
import type { VolumeKind } from '@/kernel/mlvolume';
import type { Mode } from '@/kernel/types';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import { Btn, cx } from './bits';

export const PRACTICE_N = 400;
export const BAR_MODEL = '#257de0';
export const BAR_SIMPLE = '#f47230';
export const FIELD = 'h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const ships_ = (n: number) => `${n.toLocaleString('en-IN')} shipment${n === 1 ? '' : 's'}`;
export const DIFFERENCE: Record<Verdict, string> = { better: 'Clearly better', worse: 'Clearly worse', changed: 'Different', unclear: 'No clear difference', few: 'Too few to say', untested: 'Not tested' };

export type Question = 'risk' | 'volume' | 'invoice';
/** What every question gets: which one is asked, and how to ask another. */
export interface Asked {
  question: Question;
  ask: (q: Question) => void;
  /** the person just switched, so the new screen takes the focus the old one had */
  moved: boolean;
  /** the person's watches, shown on the first step */
  watches: React.ReactNode;
  /** a watch being opened: its settings are the ones chosen */
  start?: WatchRecipe;
}
/** the same data gives the same answer, on the screen and in a watch */
export const ML_SEED: Record<Question, number> = { risk: 936, volume: 938, invoice: 939 };
const place = (id: string) => LOC[id]?.name ?? id;
export function seriesName(kind: VolumeKind, key: string): string {
  if (kind === 'client') return CLIENT[key]?.short ?? key;
  if (kind === 'site') return place(key);
  const [m, from, to] = key.split('|');
  return `${place(from)} → ${place(to)}, ${(MODE_LABEL[m as Mode] ?? m).toLowerCase()}`;
}
const QUESTIONS: { id: Question; title: string; body: string }[] = [
  { id: 'risk', title: 'Late shipments', body: 'Which open shipments are likely to arrive late, and why' },
  { id: 'volume', title: 'Shipment volume', body: 'How many shipments to expect on a lane, for a client or into a site' },
  { id: 'invoice', title: 'Unusual invoices', body: 'Which carrier invoices do not look like others for the same lane' },
];
export function Questions({ question, ask, moved }: Pick<Asked, 'question' | 'ask' | 'moved'>) {
  return (
    <fieldset className="mt-4">
      <legend className="font-medium">What do you want to predict?</legend>
      <div className="mt-1.5 grid max-w-[960px] gap-2 sm:grid-cols-3">
        {QUESTIONS.map((q) => (
          <label key={q.id} className={cx('flex cursor-pointer items-start gap-2 rounded-card border p-3', q.id === question ? 'border-ink bg-raise' : 'border-line hover:bg-hover')}>
            <input type="radio" name="ml-question" className="mt-1" checked={q.id === question} autoFocus={moved && q.id === question} onChange={() => ask(q.id)} />
            <span>
              <span className="block font-medium">{q.title}</span>
              <span className="block text-muted">{q.body}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Six months of simulated shipments, sandbox only. `after` runs once they are in. */
export function usePractice(k: ReturnType<typeof useKernel>, setNote: (s: string | null) => void, after: () => void) {
  const [adding, setAdding] = useState(false);
  const add = async () => {
    setAdding(true);
    setNote(null);
    try {
      await k.simScale(PRACTICE_N, 180);
      setNote(`${PRACTICE_N} practice shipments added. Look at the data again to use them.`);
      after();
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The practice history could not be added.');
    } finally {
      setAdding(false);
    }
  };
  const button = (main: boolean, busy: boolean) =>
    k.canSimulate ? (
      <Btn kind={main ? 'solid' : 'line'} disabled={busy || adding || !k.canWrite} onClick={add}>
        {adding ? 'Adding practice history…' : `Add ${PRACTICE_N} practice shipments over 6 months`}
      </Btn>
    ) : null;
  return { adding, button };
}

export function Steps({ steps, at, reach, go }: { steps: readonly string[]; at: number; reach: number; go: (i: number) => void }) {
  return (
    <ol aria-label="Steps" className="flex flex-wrap gap-1 border-b border-line bg-panel px-5 py-2">
      {steps.map((s, i) => (
        <li key={s}>
          <button
            type="button"
            disabled={i > reach}
            aria-current={i === at ? 'step' : undefined}
            onClick={() => go(i)}
            className={cx('inline-flex min-h-7 items-center gap-1.5 rounded-control px-2.5 text-body font-medium', i === at ? 'bg-ink text-bg' : i > reach ? 'text-faint' : 'hover:bg-hover')}
          >
            <span className="tnum">{i + 1}.</span> {s}
          </button>
        </li>
      ))}
    </ol>
  );
}

export const Foot = ({ children }: { children: React.ReactNode }) => <div className="mt-5 flex flex-wrap items-center gap-2">{children}</div>;
