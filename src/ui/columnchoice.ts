// A visitor's choice of column against the page's own guess (#1621). One column cannot be two things; where the page made the other
// choice by itself, the visitor's wins, and the page says what it had taken the column for.
import type { SheetMapping } from '@/kernel/sheets';

/** A guess that gave way: `column` was taken as `key`, and the visitor chose it for `to`. */
export interface GaveWay { key: string; column: string; to: string }
export interface Choice {
  map: SheetMapping;
  /** fields the visitor set */
  chosen?: string[];
  gave?: GaveWay[];
}
export function chooseColumn(was: Choice, next: SheetMapping): Choice {
  const map = { ...next };
  const mine = Object.keys(next).filter((k) => (next[k] ?? '') !== (was.map[k] ?? ''));
  const chosen = [...new Set([...(was.chosen ?? []), ...mine])];
  const gave = (was.gave ?? []).filter((g) => !mine.includes(g.key));
  for (const to of mine)
    for (const key of Object.keys(map))
      if (key !== to && map[to] && map[key] === map[to] && !chosen.includes(key)) {
        gave.push({ key, column: map[to], to });
        map[key] = '';
      }
  // the visitor let the column go again: the page's guess has its place back
  const left = gave.filter((g) => {
    const taken = Object.values(map).includes(g.column);
    if (!taken) map[g.key] = g.column;
    return taken;
  });
  return { map, chosen, gave: left };
}
