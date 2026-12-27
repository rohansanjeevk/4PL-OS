// What Claude answered on Client setup, and what the rules sent back (#1525). Shown only once the owner opens the switch in
// kernel/setupreader.ts: with it off nothing here renders.
import { createContext, useContext } from 'react';
import type { Item } from '@/kernel/setupcrew';
import type { Checked } from '@/kernel/setupreader';

/** Claude's answers by question, the taken and the refused; empty while it has not read. */
export const Readings = createContext<ReadonlyMap<string, Checked>>(new Map());

/** Beside a question: the lines an answer of Claude's rests on, or what it suggested and why the question stays yours. */
export function ReadingNote({ i, given }: { i: Item; given?: string }) {
  const c = useContext(Readings).get(i.id);
  if (!c || given) return null;
  const lines = c.src.map((s, n) => <span key={n} className="block text-small text-muted [overflow-wrap:anywhere]"><b className="font-medium">{s.file}, {s.where}</b>: “{s.passage}”</span>);
  return i.read ? (
    <div className="mt-1.5 text-small"><span className="text-ai">Read by Claude from {lines.length === 1 ? 'this line' : 'these lines'}, and checked by the rules. Yours to change.</span>{lines}</div>
  ) : (
    <div className="mt-1.5 text-small"><span className="text-muted">Claude suggested <b className="font-medium">{c.text}</b>, and it was not taken. {c.why}</span>{lines}</div>
  );
}
export const readingLine = (checked: Checked[]) => {
  const took = checked.filter((c) => c.ok).length;
  const q = (n: number) => `${n} ${n === 1 ? 'question' : 'questions'}`;
  return !checked.length ? 'Claude found no line that settles an open question.' : `Claude answered ${q(took)}, each with its line. ${checked.length > took ? `${checked.length - took} more of its answers failed a check and stay yours.` : ''}`.trim();
};
