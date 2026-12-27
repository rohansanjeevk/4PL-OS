// Carrier rate cards after duplicates are merged (#744). A card is one carrier's price on one lane, and its id says so,
// so two cards become one when their carriers (or places) are merged. The card that stays is the one an approved rate
// merge kept, else the surviving carrier's own; it reads under the surviving carrier and lane, and it alone prices
// from then on. The other card's terms are kept as `earlier`: they still price a leg from a time the card that stayed
// says nothing about, because they were what was agreed then. A card published after the merge, under either id, is the
// next version of the one that stayed.
import type { CardState } from './audit';
import { MergedMap, cardKey, type MergedIds } from './mergedids';

type Version = NonNullable<CardState['versions']>[number];

export function foldCards(cards: Map<string, CardState>, ids: MergedIds): Map<string, CardState> {
  if (ids.none) return cards;
  const keyOf = cardKey(ids);
  const read = <T extends { id: string; partyId: string; from: string; to: string }>(v: T, id: string): T => ({ ...v, id, partyId: ids.carrier(v.partyId), from: ids.place(v.from), to: ids.place(v.to) });
  const groups = new Map<string, CardState[]>();
  for (const c of cards.values()) {
    const key = keyOf(c.id);
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(c);
  }
  const out: [string, CardState][] = [];
  for (const [key, group] of groups) {
    if (group.length === 1) {
      out.push([key, moved(group[0], key, read)]);
      continue;
    }
    const cutoff = Math.max(ids.since('rates', group.map((c) => c.id)), ids.since('parties', group.map((c) => c.partyId), 'carrier'), ids.since('places', group.flatMap((c) => [c.from, c.to])));
    const versions = (c: CardState): Version[] => c.versions ?? [c];
    const before = group.map((c) => ({ c, vs: versions(c).filter((v) => v.publishedAt <= cutoff) })).filter((x) => x.vs.length);
    const kept =
      before.find((x) => before.some((o) => o !== x && ids.rate(o.c.id) === x.c.id)) ??
      before.find((x) => x.c.id === key) ??
      [...before].sort((a, b) => b.c.publishedAt - a.c.publishedAt)[0];
    // a card of another mode on the same lane is another price, not a duplicate: it cannot stand in for the one kept
    const main = [...(kept?.vs ?? []), ...group.flatMap((c) => versions(c).filter((v) => v.publishedAt > cutoff))].map((v) => read(v, key)).sort((a, b) => a.version - b.version || a.publishedAt - b.publishedAt);
    const mode = main[main.length - 1].mode;
    const earlier = before.filter((x) => x !== kept).flatMap((x) => x.vs.map((v) => read(v, key))).filter((v) => v.mode === mode);
    const top = main[main.length - 1];
    out.push([key, {
      ...top,
      history: group.flatMap((c) => c.history).sort((a, b) => a.publishedAt - b.publishedAt),
      versions: main.filter((v, i) => main[i + 1]?.version !== v.version), // the same version published twice: the later one, as in the audit
      ...(earlier.length ? { earlier } : {}),
      mergedFrom: group.map((c) => c.id).filter((id) => id !== (kept?.c.id ?? key)),
    }]);
  }
  return new MergedMap(out, keyOf);
}

/** One card whose carrier or place was merged: the same terms, under the record that stayed. */
function moved(c: CardState, key: string, read: <T extends { id: string; partyId: string; from: string; to: string }>(v: T, id: string) => T): CardState {
  if (c.id === key) return c;
  return { ...read(c, key), versions: c.versions?.map((v) => read(v, key)), mergedFrom: [c.id] };
}
