// Reading EDI envelopes (issue #105): EDIFACT (UNA/UNB/UNH...UNT/UNZ) and X12 (ISA/GS/ST...SE/GE/IEA). Pure.
// A file is rejected with a reason naming the segment when its envelope does not add up: a wrong segment
// count, a control number that does not match its trailer, or a file that ends early.
//
// EDIFACT: delimiters come from UNA when present (component, element, decimal, release, repetition, segment);
// otherwise the defaults : + . ? * '. The release character escapes the next character.
// X12: delimiters come from the fixed-width ISA: element separator is character 4, the component separator is
// ISA16 (character 105), and the segment terminator is the character after it. Never assumed.

export type Seg = string[][]; // elements, each a list of components; seg[0][0] is the tag

export interface Message {
  type: string; // IFTSTA, INVOIC, 214, 210
  ref: string; // control number
  segs: Seg[];
}

export interface Interchange {
  syntax: 'edifact' | 'x12';
  sender: string;
  receiver: string;
  ref: string;
  messages: Message[];
}

export class EdiError extends Error {}

export const tag = (s: Seg) => s[0][0];
export const el = (s: Seg, i: number, c = 0) => (s[i]?.[c] ?? '').trim();

export function sniff(text: string): 'edifact' | 'x12' | null {
  const t = text.replace(/^﻿/, '').trimStart();
  if (t.startsWith('UNA') || t.startsWith('UNB')) return 'edifact';
  if (t.startsWith('ISA')) return 'x12';
  return null;
}

// ---------- EDIFACT ----------
function splitEdifact(text: string, comp: string, elem: string, rel: string, term: string): Seg[] {
  const segs: Seg[] = [];
  let seg: Seg = [];
  let element: string[] = [];
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === rel && i + 1 < text.length) {
      cur += text[++i];
      continue;
    }
    if (c === comp) {
      element.push(cur);
      cur = '';
    } else if (c === elem) {
      element.push(cur);
      seg.push(element);
      element = [];
      cur = '';
    } else if (c === term) {
      element.push(cur);
      seg.push(element);
      seg[0][0] = seg[0][0].replace(/^[\r\n\s]+/, '');
      if (seg[0][0]) segs.push(seg);
      seg = [];
      element = [];
      cur = '';
    } else cur += c;
  }
  if ((cur + element.join('') + seg.flat().join('')).trim()) throw new EdiError('The file ends in the middle of a segment: it looks cut off.');
  return segs;
}

export function readEdifact(raw: string): Interchange {
  let text = raw.replace(/^﻿/, '');
  let [comp, elem, , rel, , term] = [':', '+', '.', '?', '*', "'"];
  if (text.startsWith('UNA')) {
    const u = text.slice(3, 9);
    if (u.length < 6) throw new EdiError('UNA: the service string is incomplete.');
    [comp, elem, , rel, , term] = u.split('');
    text = text.slice(9);
  }
  const segs = splitEdifact(text, comp, elem, rel === ' ' ? '\u0000' : rel, term);
  if (!segs.length || tag(segs[0]) !== 'UNB') throw new EdiError('The file does not start with UNB.');
  const unb = segs[0];
  const ref = el(unb, 5);
  const last = segs[segs.length - 1];
  if (tag(last) !== 'UNZ') throw new EdiError('No UNZ at the end: the file looks cut off.');
  if (el(last, 2) !== ref) throw new EdiError(`UNZ control reference ${el(last, 2)} does not match UNB ${ref}.`);
  const messages: Message[] = [];
  let open: { start: number; ref: string; type: string } | null = null;
  for (let i = 1; i < segs.length - 1; i++) {
    const s = segs[i];
    if (tag(s) === 'UNH') {
      if (open) throw new EdiError(`UNH ${el(s, 1)} starts before message ${open.ref} has ended (no UNT).`);
      open = { start: i, ref: el(s, 1), type: el(s, 2, 0) };
    } else if (tag(s) === 'UNT') {
      if (!open) throw new EdiError('UNT without a UNH.');
      const count = i - open.start + 1;
      if (el(s, 2) !== open.ref) throw new EdiError(`UNT reference ${el(s, 2)} does not match UNH ${open.ref}.`);
      if (Number(el(s, 1)) !== count) throw new EdiError(`UNT says message ${open.ref} has ${el(s, 1)} segments; it has ${count}.`);
      messages.push({ type: open.type, ref: open.ref, segs: segs.slice(open.start, i + 1) });
      open = null;
    } else if (!open && tag(s) !== 'UNG' && tag(s) !== 'UNE') throw new EdiError(`${tag(s)} outside a message.`);
  }
  if (open) throw new EdiError(`Message ${open.ref} has no UNT.`);
  if (Number(el(last, 1)) !== messages.length) throw new EdiError(`UNZ says ${el(last, 1)} messages; the file has ${messages.length}.`);
  return { syntax: 'edifact', sender: el(unb, 2), receiver: el(unb, 3), ref, messages };
}

// ---------- X12 ----------
export function readX12(raw: string): Interchange {
  const text = raw.replace(/^﻿/, '').replace(/^\s+/, '');
  if (text.length < 106 || !text.startsWith('ISA')) throw new EdiError('ISA: the interchange header is incomplete.');
  const elem = text[3];
  const comp = text[104];
  const term = text[105];
  const segs: Seg[] = text
    .split(term)
    .map((x) => x.replace(/^[\r\n]+/, ''))
    .filter((x) => x.trim())
    .map((x) => x.split(elem).map((e) => e.split(comp)));
  const isa = segs[0];
  const ref = el(isa, 13);
  const last = segs[segs.length - 1];
  if (tag(last) !== 'IEA') throw new EdiError('No IEA at the end: the file looks cut off.');
  if (el(last, 2) !== ref) throw new EdiError(`IEA control number ${el(last, 2)} does not match ISA ${ref}.`);
  const messages: Message[] = [];
  let groups = 0;
  let gs: { ref: string; sets: number } | null = null;
  let st: { start: number; ref: string; type: string } | null = null;
  for (let i = 1; i < segs.length - 1; i++) {
    const s = segs[i];
    const t = tag(s);
    if (t === 'GS') {
      if (gs) throw new EdiError(`GS ${el(s, 6)} starts before group ${gs.ref} has ended (no GE).`);
      gs = { ref: el(s, 6), sets: 0 };
    } else if (t === 'GE') {
      if (!gs) throw new EdiError('GE without a GS.');
      if (el(s, 2) !== gs.ref) throw new EdiError(`GE control number ${el(s, 2)} does not match GS ${gs.ref}.`);
      if (Number(el(s, 1)) !== gs.sets) throw new EdiError(`GE says ${el(s, 1)} transaction sets; the group has ${gs.sets}.`);
      gs = null;
      groups++;
    } else if (t === 'ST') {
      if (!gs) throw new EdiError('ST outside a GS group.');
      if (st) throw new EdiError(`ST ${el(s, 2)} starts before set ${st.ref} has ended (no SE).`);
      st = { start: i, ref: el(s, 2), type: el(s, 1) };
    } else if (t === 'SE') {
      if (!st) throw new EdiError('SE without an ST.');
      const count = i - st.start + 1;
      if (el(s, 2) !== st.ref) throw new EdiError(`SE control number ${el(s, 2)} does not match ST ${st.ref}.`);
      if (Number(el(s, 1)) !== count) throw new EdiError(`SE says set ${st.ref} has ${el(s, 1)} segments; it has ${count}.`);
      messages.push({ type: st.type, ref: st.ref, segs: segs.slice(st.start, i + 1) });
      gs!.sets++;
      st = null;
    } else if (!st) throw new EdiError(`${t} outside a transaction set.`);
  }
  if (st) throw new EdiError(`Set ${st.ref} has no SE.`);
  if (gs) throw new EdiError(`Group ${gs.ref} has no GE.`);
  if (Number(el(last, 1)) !== groups) throw new EdiError(`IEA says ${el(last, 1)} groups; the file has ${groups}.`);
  return { syntax: 'x12', sender: el(isa, 6), receiver: el(isa, 8), ref, messages };
}

export function readInterchange(text: string): Interchange {
  const k = sniff(text);
  if (k === 'edifact') return readEdifact(text);
  if (k === 'x12') return readX12(text);
  throw new EdiError('Not an EDI file: it starts with neither UNA/UNB (EDIFACT) nor ISA (X12).');
}
