// The sealed past (#1405). Replaying a company's history only means something if, on each day, the rules see what was known
// that day and no more. So the facts go in here and nobody else holds them: the day loop gets a reader that hands over the
// facts known by a moment, and the outcomes stay shut until the reader has been read to its end.
//
// Two things are allowed to be asked before the end, because neither says anything about a shipment: the first moment, and
// whether more facts are to come (the loop has to know when to stop).

export interface Known {
  /** when the company knew it */
  recordedAt: number;
}
export interface DayReader<F extends Known> {
  /** the moment the first fact was known, or null when there are none */
  readonly first: number | null;
  /** facts not handed over yet, known by `t`, oldest first. `t` may not go back */
  next(t: number): readonly F[];
  /** whether any fact is still to come */
  more(): boolean;
}
export interface Vault<F extends Known> {
  reader: DayReader<F>;
  /** everything, for scoring: refused until the reader has handed over the last fact */
  outcomes(): readonly F[];
}

const freeze = <T,>(x: T): T => {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) freeze(v);
  }
  return x;
};

/** Takes the facts in: copied and frozen, so neither the caller nor the loop can change or reach one through another. */
export function sealPast<F extends Known>(facts: readonly F[]): Vault<F> {
  for (const f of facts) if (!Number.isFinite(f.recordedAt)) throw new RangeError('Every fact needs the time it was known.');
  const all = facts.map((f) => freeze(structuredClone(f))).sort((a, b) => a.recordedAt - b.recordedAt);
  let i = 0;
  let at = -Infinity;
  return {
    reader: Object.freeze({
      first: all.length ? all[0].recordedAt : null,
      next(t: number) {
        if (!Number.isFinite(t) || t < at) throw new RangeError('The past is read forwards, one moment after another.');
        at = t;
        const from = i;
        while (i < all.length && all[i].recordedAt <= t) i++;
        return Object.freeze(all.slice(from, i));
      },
      more: () => i < all.length,
    }),
    outcomes() {
      if (i < all.length) throw new Error('The outcomes stay shut until every day has been read.');
      return all;
    },
  };
}
