// Search by meaning (#315): shipments, exceptions and past cases found by what a query means, not only by the words
// it shares with them. A small sentence model (all-MiniLM-L6-v2, int8) turns each text into 384 numbers; texts that
// mean similar things get similar numbers, so "vessel held at the harbour" finds "ship stuck in port".
//
// This file holds the parts that need no model: the BERT tokenizer the model was trained with, mean pooling of its
// output, the texts that are indexed, and the keyword search that is used whenever the model is not loaded or fails.
// Loading the runtime and the model is in meaningload.ts, and happens only when a person asks for it.
import type { ExceptionState, ShipmentState, ShipmentStatus } from './types';
import type { Case } from './precedent';
import { CLIENT, LOC, MODE_LABEL, PARTY } from './ref';
import { RULES } from './rules';

// ---------- the tokenizer: BERT, uncased, WordPiece (as the model's tokenizer_config.json says) ----------
export const MAX_TOKENS = 256; // the model's max_seq_length
export interface Vocab {
  ids: Map<string, number>;
  cls: number;
  sep: number;
  unk: number;
  pad: number;
}
export function parseVocab(text: string): Vocab {
  const ids = new Map<string, number>();
  text.split('\n').forEach((w, i) => {
    const t = w.replace(/\r$/, '');
    if (t && !ids.has(t)) ids.set(t, i);
  });
  const need = (t: string) => {
    const v = ids.get(t);
    if (v == null) throw new Error(`The vocabulary has no ${t}.`);
    return v;
  };
  return { ids, cls: need('[CLS]'), sep: need('[SEP]'), unk: need('[UNK]'), pad: need('[PAD]') };
}
const isCjk = (c: number) =>
  (c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x20000 && c <= 0x2a6df) || (c >= 0x2a700 && c <= 0x2b81f) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0x2f800 && c <= 0x2fa1f);
const isPunct = (ch: string) => {
  const c = ch.codePointAt(0)!;
  return (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126) || /\p{P}/u.test(ch);
};
const isControl = (ch: string) => ch !== '\t' && ch !== '\n' && ch !== '\r' && /\p{Cc}|\p{Cf}/u.test(ch);

/** BERT's basic tokenizer: clean, space out CJK, lower-case, strip accents, split on punctuation. */
export function basicTokens(text: string): string[] {
  let clean = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c === 0 || c === 0xfffd || isControl(ch)) continue;
    clean += /\s/.test(ch) ? ' ' : isCjk(c) ? ` ${ch} ` : ch;
  }
  const out: string[] = [];
  for (const word of clean.trim().split(/ +/)) {
    if (!word) continue;
    const w = word.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '');
    let cur = '';
    for (const ch of w) {
      if (isPunct(ch)) {
        if (cur) out.push(cur);
        out.push(ch);
        cur = '';
      } else cur += ch;
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** WordPiece: the longest piece in the vocabulary first, continuations marked ##; a word that cannot be split is [UNK]. */
export function wordPiece(word: string, v: Vocab): number[] {
  const chars = [...word];
  if (chars.length > 100) return [v.unk];
  const out: number[] = [];
  let start = 0;
  while (start < chars.length) {
    let end = chars.length;
    let id: number | undefined;
    while (start < end) {
      const piece = (start > 0 ? '##' : '') + chars.slice(start, end).join('');
      id = v.ids.get(piece);
      if (id != null) break;
      end--;
    }
    if (id == null) return [v.unk];
    out.push(id);
    start = end;
  }
  return out;
}

/** Token ids for one text: [CLS] pieces [SEP], cut to MAX_TOKENS. */
export function encode(text: string, v: Vocab, max = MAX_TOKENS): number[] {
  const ids: number[] = [v.cls];
  for (const w of basicTokens(text)) {
    for (const id of wordPiece(w, v)) {
      if (ids.length >= max - 1) break;
      ids.push(id);
    }
    if (ids.length >= max - 1) break;
  }
  ids.push(v.sep);
  return ids;
}

/** A batch padded to its longest text, as the model's three inputs want it. */
export function batchInputs(texts: string[], v: Vocab) {
  const enc = texts.map((t) => encode(t, v));
  const len = Math.max(...enc.map((e) => e.length));
  const ids = new BigInt64Array(texts.length * len);
  const mask = new BigInt64Array(texts.length * len);
  const types = new BigInt64Array(texts.length * len); // all zero: one segment
  enc.forEach((e, b) => {
    for (let i = 0; i < len; i++) {
      ids[b * len + i] = BigInt(i < e.length ? e[i] : v.pad);
      mask[b * len + i] = i < e.length ? 1n : 0n;
    }
  });
  return { ids, mask, types, len, lengths: enc.map((e) => e.length) };
}

/** Mean of the token vectors over the real (unpadded) tokens, scaled to length 1: the sentence's vector. */
export function meanPool(hidden: Float32Array, batch: number, len: number, dim: number, lengths: number[]): Float32Array[] {
  const out: Float32Array[] = [];
  for (let b = 0; b < batch; b++) {
    const v = new Float32Array(dim);
    const n = lengths[b];
    for (let t = 0; t < n; t++) {
      const off = (b * len + t) * dim;
      for (let d = 0; d < dim; d++) v[d] += hidden[off + d];
    }
    let norm = 0;
    for (let d = 0; d < dim; d++) {
      v[d] /= n;
      norm += v[d] * v[d];
    }
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < dim; d++) v[d] /= norm;
    out.push(v);
  }
  return out;
}
/** Cosine similarity of two unit vectors. */
export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

// ---------- what is indexed ----------
export type DocKind = 'shipment' | 'exception' | 'case';
export interface Doc {
  id: string; // shipment id, exception id or case id
  kind: DocKind;
  sid: string; // the shipment it opens
  title: string;
  text: string; // what is shown and what keyword search reads
  /** what is embedded: the situation in a few words, without the references, names and places that every item has
   *  and that would otherwise swamp its meaning */
  sense: string;
}
const place = (id: string) => LOC[id]?.name ?? id;
const party = (id: string) => PARTY[id]?.name ?? id;
const words = (s: string) => s.replace(/_/g, ' ').toLowerCase();
/** A title without its hour or day counts ("running 2.2 d late" → "running late"), so its vector does not go stale. */
const noHours = (t: string) => t.replace(/\s*[\d.]+\s*(h|d|hours|days)\b/g, '').replace(/\s+for$/, '').replace(/\s+/g, ' ').trim();

/** Each status in a few plain words, so its meaning is there to be found (the status itself is recorded state). */
const STATUS_WORDS: Record<ShipmentStatus, string> = {
  Planned: 'Booked, not started yet',
  'In transit': 'On the move, in transit',
  'At origin': 'Waiting at origin to leave',
  'At port': 'Waiting at the port',
  'In customs': 'Held in customs, waiting for customs clearance',
  'In warehouse': 'Sitting in the warehouse',
  'Out for delivery': 'Out for delivery to the consignee',
  Delivered: 'Delivered',
};
/** Late or not, in words with no hour counts, so the text (and its vector) does not change as hours pass. */
const lateWords = (s: ShipmentState) => (s.actualDelivery ? '' : s.driftH >= 24 ? 'Running late.' : s.driftH >= 6 ? 'Running a little behind plan.' : '');
export function shipmentDoc(s: ShipmentState, openTitles: string[] = []): Doc {
  const carriers = [...new Set(s.legs.map((l) => party(l.partyId)))].join(', ');
  const modes = s.modes.map((m) => MODE_LABEL[m].toLowerCase()).join(' and ');
  const dis = [...new Set(s.disruptions.map((d) => words(d.kind)))].join(', ');
  const status = STATUS_WORDS[s.status] ?? s.status;
  const late = lateWords(s);
  const text = `${s.plan.ref}. ${CLIENT[s.plan.clientId]?.name ?? s.plan.clientId}: ${place(s.plan.origin)} to ${place(s.plan.destination)} by ${modes}, with ${carriers}. ${status}.${late ? ` ${late}` : ''}${dis ? ` Disruptions: ${dis}.` : ''}`;
  const sense = [`${status}.`, late, dis ? `Disruption: ${dis}.` : '', ...[...new Set(openTitles)].slice(0, 3).map((t) => `${noHours(t)}.`)].filter(Boolean).join(' ');
  return { id: s.id, kind: 'shipment', sid: s.id, title: `${s.plan.ref} · ${place(s.plan.origin)} → ${place(s.plan.destination)}`, text, sense };
}
export function exceptionDoc(x: ExceptionState, ref: string): Doc {
  const notes = x.comments.map((c) => c.text).join(' ');
  return { id: x.id, kind: 'exception', sid: x.shipmentId, title: `${ref} · ${x.title}`, text: `${x.title}. ${x.detail}${notes ? ` ${notes}` : ''}`, sense: `${noHours(x.title)}.${notes ? ` ${notes}` : ''}` };
}
export function caseDoc(c: Case): Doc {
  const rule = RULES.find((r) => r.id === c.rule)?.name ?? words(c.rule);
  const outcome = c.saved == null ? 'not yet delivered' : c.saved ? 'delivered on time' : 'delivered late';
  return { id: `case:${c.id}`, kind: 'case', sid: c.sid, title: `${c.ref} · ${rule} · ${c.action}`, text: `${rule} at ${place(c.place)} with ${party(c.carrier)} by ${MODE_LABEL[c.mode].toLowerCase()}. What was done: ${c.action}. Then ${outcome}.`, sense: `${rule}. What was done: ${c.action}. Then ${outcome}.` };
}

/** Shipments, exceptions and closed cases, newest first, capped so the first search by meaning takes seconds, not minutes (about 25 ms a text). */
export function corpus(ships: ShipmentState[], exceptions: ExceptionState[], cases: Case[], cap = 600): Doc[] {
  const ref = new Map(ships.map((s) => [s.id, s.plan.ref]));
  const byNew = <T,>(xs: T[], t: (x: T) => number) => [...xs].sort((a, b) => t(b) - t(a));
  const third = Math.floor(cap / 3);
  const ex = byNew(exceptions, (x) => x.openedAt).slice(0, third).map((x) => exceptionDoc(x, ref.get(x.shipmentId) ?? x.shipmentId));
  const cs = byNew(cases, (c) => c.closedAt).slice(0, third).map(caseDoc);
  const open = new Map<string, string[]>();
  for (const x of exceptions) if (x.state === 'open' || x.state === 'acknowledged') open.set(x.shipmentId, [...(open.get(x.shipmentId) ?? []), x.title]);
  const sh = byNew(ships, (s) => s.lastEventAt).slice(0, cap - ex.length - cs.length).map((s) => shipmentDoc(s, open.get(s.id)));
  return [...sh, ...ex, ...cs];
}

// ---------- keyword search: the fallback, and what meaning is compared with ----------
const STOP = new Set('a an and are as at be by for from has have in is it its of on or that the this to was were will with what which who where when how why all any our we us my me i you'.split(' '));
export const keywords = (s: string) => basicTokens(s).filter((t) => t.length > 1 && !STOP.has(t) && !isPunct(t));
export interface Hit {
  doc: Doc;
  score: number; // keyword: share of the query's words found; meaning: cosine similarity
  why: string;
}
/** Documents sharing words with the query, most shared words first. */
export function keywordSearch(q: string, docs: Doc[], max = 20): Hit[] {
  const want = [...new Set(keywords(q))];
  if (!want.length) return [];
  const out: Hit[] = [];
  for (const d of docs) {
    const have = new Set(keywords(d.text));
    const found = want.filter((w) => have.has(w));
    if (found.length) out.push({ doc: d, score: found.length / want.length, why: `shares ${found.map((w) => `“${w}”`).join(', ')}` });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}
/** The cosine floor below which a text is not called related: all-MiniLM-L6-v2 puts unrelated sentences near 0 to
 *  0.15, and a short search against a longer text that means something close at about 0.25 to 0.6. */
export const MIN_SIMILARITY = 0.2;
/** Documents ranked by how close their meaning is to the query's. Vectors are looked up by document id, or by the key of its sense (textKey). */
export function meaningSearch(qv: Float32Array, docs: Doc[], vecs: Map<string, Float32Array>, q: string, max = 20): Hit[] {
  const want = new Set(keywords(q));
  const out: Hit[] = [];
  for (const d of docs) {
    const v = vecs.get(d.id) ?? vecs.get(textKey(d.sense));
    if (!v) continue;
    const score = cosine(qv, v);
    if (score < MIN_SIMILARITY) continue;
    const shared = keywords(d.text).some((w) => want.has(w));
    out.push({ doc: d, score, why: `${Math.round(score * 100)}% similar in meaning${shared ? '' : ', no words in common'}` });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}
/** A short, stable key for a text, so a vector is worked out once per text. */
export function textKey(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${s.length}:${(h >>> 0).toString(36)}`;
}
