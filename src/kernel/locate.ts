// Finding a quoted passage in a document: the check behind every term or field read from one. On its own because the
// document rules use it at the start, and the contract reader (contract.ts) is not needed until someone reads one (#1392).
export const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
/** Where a passage occurs in the text, ignoring differences in spacing and case; -1 if it does not. */
export function locate(text: string, passage: string): number {
  const p = norm(passage).toLowerCase();
  if (!p) return -1;
  const flat: number[] = [];
  let out = '';
  let space = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (/\s/.test(c)) {
      if (!space && out) {
        out += ' ';
        flat.push(i);
      }
      space = true;
    } else {
      out += c.toLowerCase();
      flat.push(i);
      space = false;
    }
  }
  const j = out.indexOf(p);
  return j < 0 ? -1 : flat[j];
}
