// What a client's letters say and no rule could place (#1463). The rules in setuptext.ts take a term or an instruction only
// when a passage says it plainly; everything they pass over used to be passed over in silence. This reads the same text a
// second time, sentence by sentence and with the sentences around it, and gives two things:
//
//   likely   a term or an instruction the words point at. It is always put to a person as a question, never taken
//   left     a sentence with a figure, a date, a time or a duty in it that nothing used, for a person to place or set aside
//
// Neither ever settles a value: a miss becomes a question here, not a guess.
import type { TermKey } from './clientcontract';
import { ABOUT_FEES, AI_NOTE, DATE, dateIn, figures, NOT_THE_CLIENT_PAYING, plainly, timesIn, wordNumber, words } from './setuptext';

export interface Line {
  /** the sentence with its numbers as figures, for the rules */
  s: string;
  /** the sentence in the document's own words */
  said: string;
  at: number;
  /** the one or two sentences before it in the same paragraph */
  near: string;
  /** the heading or the question it stands under */
  head: string;
  /** the page or its heading is about how goods are packed, loaded, moved or received */
  care: boolean;
  /** the title at the head of the page */
  top?: boolean;
}
export interface Likely {
  key: TermKey;
  /** absent when the words point at the term and give no plain figure for it */
  value?: number | string;
  said: string;
  at: number;
  why: string;
  /** the sentence itself names the subject, not only the ones around it */
  own: boolean;
}

// ---------------- sentences, with what stands around them ----------------
const CELLS = /[ \t]{3,}|\t|\s\|\s|\s*\.{4,}\s*/;
const ITEM = /^\s*(?:[-*•–]|\(?(?:\d{1,2}(?:\.\d{1,2})*|[a-z]|[ivx]{1,4})[.)]|\d{1,2}\.\d{1,2}|Q\.|A\.|Q:|A:)\s+/i;
const HEADER = /^\s*(?:from|to|cc|bcc|subject|date|sent|re|fwd?|attach\w*)\s*:/i;
const GREETING = /^(?:dear|hello|hi|good (?:morning|afternoon|day)|regards|best|kind|warm|thanks?|thank you|sincerely|yours|happy|merry|cheers|namaste)\b.{0,60}$/i;
const MADE_UP = /\bmade[\s-]?up\b|\bsimulated\b|\bfictional\b|\bfictitious\b|\binvented\b|\bnot a real\b|\bno such company\b/i;

/** The sentences of a text. A table's cells come with the heading they stand under, a list with its lead. */
export function linesOf(text: string): Line[] {
  const src = text.replace(/\r\n/g, ' \n').replace(/\r/g, '\n');
  // a full stop that ends no sentence is taken out; every change keeps the length
  const t = src.replace(/(?<=[a-z])( +)\.(?= +\d)/g, (_m, g: string) => `${g} `).replace(/\b(Rs|Pvt|Ltd|Inc|Corp|Co|No|Nos|Art|Cl|Sec|approx|incl|excl|e\.g|i\.e|St|Mr|Mrs|Ms|Dr|viz|etc|a\.m|p\.m|vs|Fig|w\.e\.f)\.(?!\s*\n)/gi, (_m, w: string) => `${w} `).replace(/(?<![\d°]\s?)\b([A-Z])\.(?=\s?[A-Z]\.|\s[A-Z][a-z])/g, '$1 ');
  const out: Line[] = [];
  const title = t.split('\n').find((r) => r.trim())?.trim().slice(0, 90) ?? '';
  let at0 = 0;
  const rows = t.split('\n').map((s) => { const r = { s, at: at0, cells: s.trim().split(CELLS).filter((c) => c.trim()).length }; at0 += s.length + 1; return r; });
  let head = title.length < 90 && CARE_HEAD.test(title) && !HEADER.test(title) ? words(title) : '', asked = '', top: { s: string; at: number }[] | null = null;
  let near: string[] = [];
  const put = (s: string, at: number, said: string) => {
    const one = words(s).replace(ITEM, '').replace(/\s*\((?:an?\s+)?(?:made[\s-]?up|simulated|fictional)\b.*$/i, '').replace(/[\s,;:([*–-]*\b(?:made[\s-]?up|simulated|fictional)\b[^.:]*$/i, (m, at: number) => (at > 5 ? '' : m)).trim();
    if (one.length < 4 || HEADER.test(one) || AI_NOTE.test(one)) return;
    const f = plain(one);
    out.push({ s: f, said: words(said).replace(ITEM, ''), at, near: near.slice(-2).join(' '), head: asked || head, care: CARE_HEAD.test(head) || CARE_HEAD.test(title), ...(title && src.slice(0, at).trim() === '' && !/[.!?]\s*$/.test(title) ? { top: true } : {}) });
   
    near.push(f);
  };
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r.s.trim()) { near = []; top = null; continue; }
    if (HEADER.test(r.s)) continue;
    if (r.cells >= 2 && !/[.!?]\s*$/.test(r.s.split(CELLS)[0])) {
      const cells = [...r.s.matchAll(/\S+(?:[ ]{1,2}\S+)*/g)].map((m) => ({ s: m[0].replace(/^\|\s*|\s*\|$/g, ''), at: m.index! }));
      if (!/\d/.test(r.s) && rows[i + 1]?.cells >= 2) { top = cells; continue; }
      const said = r.s;
      if (cells.length >= 3 && top) {
        // "Counted in hours" over a table of bare numbers
        const unit = /\b(?:counted|given|measured|times?|figures|all|stated)\b[^.\n]{0,30}\bin (hours|days|minutes)\b|\((hours|days|minutes)\)/i.exec(rows.slice(Math.max(0, i - 8), i).map((x) => x.s).join('\n'));
        const word = unit?.[1] ?? unit?.[2];
        for (const c of cells.slice(1)) {
          const over = [...top].sort((a, b) => Math.abs(a.at - c.at) - Math.abs(b.at - c.at))[0];
          put(`${cells[0].s}: ${over?.s ?? ''}: ${c.s}${word && /^\d+(?:\.\d+)?$/.test(c.s.trim()) ? ` ${word}` : ''}`, r.at, said);
        }
      } else put(`${cells[0].s}: ${cells.slice(1).map((c) => c.s).join(', ')}`, r.at, said);
      continue;
    }
    // a line that runs on: the next one is part of it
    let s = r.s, end = i;
    while (end + 1 < rows.length) {
      const n = rows[end + 1];
      const cur = s.trimEnd();
      if (!n.s.trim() || n.cells >= 2 || ITEM.test(n.s) || HEADER.test(n.s) || /[.:;!?]$/.test(cur)) break;
      if (!(rows[end].s.trim().length >= 55 || /^\s*(?:[a-z(]|\d)/.test(n.s))) break;
      s = `${s} ${n.s}`; // the line end becomes a space, so places still match
      end++;
    }
    i = end;
    const bare = s.trim().replace(ITEM, '');
    if (/^\s*Q[.:]\s/i.test(s) || (/\?\s*$/.test(bare) && bare.length < 90 && !REQUEST.test(bare))) { asked = plain(words(bare)); near = []; continue; }
    if (GREETING.test(bare)) continue;
    // a short line on its own, or "2. Payment." in front of its sentence, is a heading
    if (bare.length < 60 && !/\d/.test(bare.replace(/^\d+/, '')) && !/[.!?;,]$/.test(bare) && bare.split(/\s+/).length <= 7) { [head, asked] = [bare.replace(/:$/, ''), '']; near = []; continue; }
    const lead = /^\s*(?:\(?\d{1,2}(?:\.\d+)*[.)]\s+)?([A-Z][A-Za-z ]{2,28}[.:])\s+(?=[A-Z\d[(])/.exec(s);
    const heads = lead && !/\b(?:is|are|we|you|must|please|never|hours?|days?|minutes?|months?|critical|high|medium|low)\b/i.test(lead[1]) && (/:$/.test(lead[1]) || /^\s*\(?\d/.test(s) || lead[1] === lead[1].toUpperCase());
    if (lead && heads) { [head, asked] = [lead[1].replace(/[.:]$/, ''), '']; near = []; }
    else if (ITEM.test(s) && /^\s*\(?\d/.test(s)) near = near.slice(-1);
    const from = lead && heads ? lead[0].length : 0;
    for (const m of s.slice(from).matchAll(/[^.!?;]+(?:[.](?=\d|\S)[^.!?;]*)*(?:[.!?;]+["”')\]]*|$)/g)) {
      const one = m[0];
      const at = r.at + from + m.index! + (one.length - one.trimStart().length);
      if (one.trim()) put(one, at, src.slice(at, at + one.trim().length));
    }
  }
  return out;
}
const NUMS = '(?:(?:fifty|sixty|seventy|eighty|ninety)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?)';
const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
/** The sentence said plainly: figures for words, shares of a hundred as per cent, the last day of a month as its date. */
export function plain(raw: string): string {
  const s = raw
    .replace(new RegExp(`\\b(?:the )?first (?:day )?of (${MONTHS}),? (\\d{4})`, 'gi'), '1 $1 $2')
    .replace(new RegExp(`\\b(?:the )?(?:last day|end) of (${MONTHS}),? (\\d{4})`, 'gi'), (_m, mo: string, y: string) => { const d = new Date(Date.UTC(Number(y), new Date(`1 ${mo} 2000 UTC`).getUTCMonth() + 1, 0)); return `${d.getUTCDate()} ${mo} ${y}`; })
    .replace(/\bhalf an hour\b/gi, '30 minutes')
    .replace(/\b(?:a )?quarter of an hour\b/gi, '15 minutes')
    // "nine shipments in ten" is a share
    .replace(/\b(six|seven|eight|nine|[6-9])((?:\s+[a-z]+)?)\s+(?:out of|in|of)\s+(?:every |each )?(?:ten|10)\b/gi, (_m, n: string, w: string) => `${(Number(n) || ['six', 'seven', 'eight', 'nine'].indexOf(n.toLowerCase()) + 6) * 10}% of${w || ' them'}`)
    .replace(/\ba (day|week|month)(?='s?\b| notice| before| ahead)/gi, '1 $1')
    .replace(/\bthe same (day|evening|night)\b/gi, 'the same $1');
  const n = `(\\d{1,3}|${NUMS})`;
  const share = s
    // "of every hundred trips, at least ninety-five", "ninety-seven orders in a hundred", "nine boxes in ten", "a tenth of the bill"
    .replace(new RegExp(`\\b(?:out )?of (?:every|each|any|a) (?:100|hundred)\\s+([a-z]+)([^.]{0,40}?)\\b${n}\\b(?!\\s*(?:hours?|days?|%))`, 'gi'), (_m, w: string, mid: string, x: string) => `${mid} ${wordNumber(x) || x}% of ${w}`)
    .replace(new RegExp(`\\b${n}\\s+([a-z]+\\s+)?(?:out of|in|of|from)\\s+(?:every |each |a |any |the )?(?:100|hundred)\\b`, 'gi'), (_m, x: string, w?: string) => `${wordNumber(x) || x}% of ${w ?? 'them'}`)
    .replace(/\ba (tenth|fifth|quarter|twentieth) of\b/gi, (_m, w: string) => `${{ tenth: 10, fifth: 20, quarter: 25, twentieth: 5 }[w.toLowerCase()]}% of`);
  return plainly(figures(share).s)
    .replace(/\b(\d{1,3}(?:\.\d+)?)\s+(?:[a-z]+\s+){0,2}?(?:out\s+)?(?:of|in|from)\s+(?:every |each |a |any )?(?:100|hundred)\b/gi, '$1%');
}

// ---------------- what a sentence is about ----------------
const PAYC = /\b(?:pay\w*|paid|invoices?|money|credit (?:period|days|terms?)|days of credit|clear(?:s|ed|ing)?|settle\w*|remit\w*|transfer\w*|leaves our bank|funds)\b/i;
const ENDC = /\b(?:notice|stop(?:ping)? (?:sooner|earlier|before)|sooner|come out of|leave earlier|to leave|leav(?:e|ing) (?:it|us|the (?:agreement|contract))|terminat\w*|cancel (?:the|this)|end(?:s|ing)? (?:it|the (?:agreement|contract|arrangement)|this|early)|part ways|not satisfied|does not work out|quit|withdraw\w*|walk away|get out|before that date|warning|break (?:it|the) off)\b/i;
const PODC = /\b(?:proof of delivery|POD|challan|delivery (?:note|paper|slip|receipt|proof)|gate[- ]?out slip|LR|CMR|signed (?:acknowledge?ment|receipt|copy|paper|note|slip|sheet)|receipt signed|stamped|stamp|acknowledge?ment|e-?pod)\b/i;
const LATEC = /\b(?:late(?:ness)?|behind|past|delay\w*|toleran\w*|grace|overdue|off plan|beyond|(?:after|from) (?:the |its )?(?:plan\w*|slot|schedule\w*|appointment|time))\b/i;
const ONT = /\b(?:on[- ]time\w*|on (?:the |its )?(?:planned|agreed|promised|right|given) (?:day|date|time)|punctual\w*|as planned|to plan|in (?:the |its |their )?(?:slots?|window)|on schedule|in time|(?:meet|keep|hit|make)\w* the (?:planned|agreed|promised|given) (?:time|date|day|slot)s?|OTIF|OTD|not (?:be|arrive|run|come) late)\b/i;
const CUT = /\b(?:deduct\w*|credits?|cuts?|hold back|held back|with(?:hold|held)\w*|off (?:the|one|that|your)|penalt\w*|fine[sd]?|damages|compensat\w*|gives? (?:us|back)|costs?|takes? off|refund\w*|rebate|discount|less|forfeit\w*|reduc\w*)\b/i;
const CAP = /\b(?:stops? at|never\b[^.]{0,30}\b(?:more|above|over|exceed\w*|beyond)|not\b[^.]{0,20}\b(?:above|more than|over|exceed\w*|beyond)|maximum|max|ceiling|cap(?:ped)?|at (?:the )?most|up to|limit(?:ed)?|aggregate|no more than)\b/i;
const ACK = /\b(?:acknowledg\w*|respon[ds]\w*|repl(?:y|ies|ied)|answers?(?:ed)?|rings?|call(?:s|ed)? back|picks? up|react\w*|first (?:answer|reply|response|call|word)|hear from|confirm\w*|attend\w*|speak\w*|come back to)\b/i;
const RES = /\b(?:resol\w*|solv\w*|clos(?:e|es|ed|ing|ure)|fix\w*|put (?:it |things )?right|finish\w*|over|settl\w*|cured?|sort(?:s|ed)?|repair\w*|done|clear(?:s|ed)?|end(?:s|ed)?)\b/i;
const MODES: [RegExp, 'ocean' | 'air' | 'road'][] = [[/\b(?:ocean|sea|ships?|vessels?|berth\w*|sailings?)\b/i, 'ocean'], [/\b(?:air|planes?|flights?|flown|landing|airport|airfreight)\b/i, 'air'], [/\b(?:road|trucks?|lorr(?:y|ies)|surface|trailers?|vehicles?|vans?|trips?)\b/i, 'road']];
/** Sentences about the company, its past or its own affairs: a figure in one of them sets nothing up. */
export const FACT = /\b(?:employ\w*|people|persons|staff|workers|tailors|turnover|revenue|founded|(?:we|company|business|family|works) started|started (?:in|as|with|by)|since (?:18|19|20)\d\d|in (?:19|20)\d\d\b(?! *(?:to|until))|sold|exported|shipped (?:over|about|some)|last (?:year|season|month|audit|quarter)|this year|insur\w*|(?:own|transit|marine) cover|polic(?:y|ies)|licen[cs]\w*|certif\w*|accredit\w*|square (?:met\w*|feet)|sq\.? ?ft|million|crore|lakh (?:vials|pieces|metres|tonnes)|holidays?|wedding|cricket|match|guarantee|GST|VAT|tax\w*|inspector|audit\w*|records|courts?|law|bonus|wages|old transporter|anniversary|grand(?:father|mother)|capacity|machines|installed|record for|visitors|canteen|lunch|birthday|office)\b/i;
const OTHERS = /\b(?:our (?:own )?(?:buyers?|customers?|last|previous|former|suppliers?|agents?)|previous(?:ly)? (?:transporter|carrier|partner)|old (?:transporter|carrier|partner)|growers?|farmers?|sub-?contractors?|landlord|discount|early payment|disput\w*|claims?\b|interest)\b/i;
const NOT_LATE = /\b(?:nobody|not (?:be )?(?:late|counted|called)|nuisance|no one)\b/i;
const num = (s: string) => Number(s.replace(/,/g, ''));
const hours = (n: string, unit: string) => +(Number(n) * (/^mi/i.test(unit) ? 1 / 60 : /^d/i.test(unit) ? 24 : /^w/i.test(unit) ? 168 : 1)).toFixed(4);
const SPAN = /\b(\d+(?:\.\d+)?)\s*(calendar |working |business |clear )?(minutes?|mins?|hours?|hrs?|days?|weeks?|months?)\b/gi;
export const spansIn = (s: string) => [...s.matchAll(SPAN)].map((m) => ({ n: m[1], work: /work|busi/i.test(m[2] ?? ''), unit: m[3], at: m.index!, h: hours(m[1], m[3]) }));
/** Why a likely term is asked. The screen offers one press for all that say this and nothing more. */
export const READ = 'It was read from the words around it.';

/** Terms the sentences point at without saying them in a way the plain rules take. Each is a question for a person. */
export function likelyTerms(lines: Line[], known: { refs: Set<string>; paper: boolean }): Likely[] {
  const out: Likely[] = [];
  lines.forEach((l) => {
    const { s } = l;
    const add = (key: TermKey, value: number | string | undefined, own: boolean, why = READ) => void (out.some((x) => x.key === key && x.value === value && x.at === l.at) || out.push({ key, ...(value === undefined ? {} : { value }), said: l.said, at: l.at, why, own }));
    if (MADE_UP.test(s) && s.length < 90) return;
    const around = `${l.head}. ${l.near}`;
    const cue = `${around} ${s}`;
    const spans = spansIn(s);
    const fact = FACT.test(s);

    // ---- a level of trouble, with one time to answer and one to solve
    const level = (/\b(critical|high|medium|low)\b/i.exec(s) ?? (/^(?:it|such|this|that|these|then|here|for (?:it|this|these))\b/i.test(s) ? /\b(critical|high|medium|low)\b/i.exec(l.near) : null) ?? /^(critical|high|medium|low)\b/i.exec(l.head))?.[1].toLowerCase();
    const vague = /\b(?:same|next)(?: working| business)? day\b|\bwithin the (?:day|week)\b|\bsame evening\b|\bby the end of (?:the|that) (?:day|week)\b|\b(?:straight|right) away\b|\bat once\b|\bimmediately\b/gi;
    // "a critical alert within 1 hour and a high alert within 4": each time belongs to the level before it
    const levels = [...s.matchAll(/\b(critical|high|medium|low)\b/gi)];
    if (new Set(levels.map((m) => m[1].toLowerCase())).size > 1) {
      const verb = ACK.test(s) !== RES.test(s) ? (ACK.test(s) ? 'ackH' : 'resolveH') : '';
      if (verb && spans.length === levels.length) spans.forEach((x) => { const of = levels.filter((m) => m.index! < x.at).pop(); if (of) add(`${verb}.${of[1].toLowerCase()}` as TermKey, x.work ? undefined : x.h, true, x.work ? 'It counts working time, and the deadline is kept in plain hours.' : READ); });
      if (spans.length) return;
    }
    if (level && !fact && (spans.length || vague.test(s)) && (ACK.test(s) || RES.test(s))) {
      vague.lastIndex = 0;
      const all = [...spans.map((x) => ({ at: x.at, h: x.work ? undefined : x.h, why: x.work ? 'It counts working time, and the deadline is kept in plain hours.' : READ })), ...[...s.matchAll(vague)].map((m) => ({ at: m.index!, h: undefined, why: 'It is not a number of hours.' }))].sort((a, b) => a.at - b.at);
      const used = new Set<string>();
      all.forEach((x, i) => {
        // the verb that belongs to a time stands between it and the time before, or right after it
        const before = s.slice(i ? all[i - 1].at + 4 : 0, x.at), after = s.slice(x.at, all[i + 1]?.at ?? s.length);
        const v = ACK.test(before) && !RES.test(before) ? 'ackH' : RES.test(before) && !ACK.test(before) ? 'resolveH' : ACK.test(after) && !RES.test(after) ? 'ackH' : RES.test(after) && !ACK.test(after) ? 'resolveH' : all.length === 2 ? (i ? 'resolveH' : 'ackH') : '';
        if (!v || used.has(v)) return;
        used.add(v);
        add(`${v}.${level}` as TermKey, x.h, true, x.why);
      });
      return;
    }

    // ---- money taken off for being late
    const inr = [...s.matchAll(/\bINR\s?(\d[\d,]*(?:\.\d+)?)(\s*(?:lakhs?|crores?))?/gi)];
    const other = /(?:\b(?:USD|EUR|GBP|AED|SAR|QAR|OMR|KES|MYR|RM|SGD|THB|VND|IDR|LKR|BDT|ZAR|TZS|UGX|NGN|euros?|dollars?|dirhams?|shillings?)\s?\d[\d.,]*|[$€£]\s?\d[\d.,]*|\d[\d.,]*\s?(?:USD|EUR|GBP|AED|SAR|KES|euros?|dollars?|dirhams?))/i.exec(s);
    const share = /\d+(?:\.\d+)?\s*%/.exec(s);
    const fined = !fact && !OTHERS.test(s) && LATEC.test(cue) && CUT.test(cue) && (LATEC.test(s) || CUT.test(s) || CAP.test(s));
    if (fined && (inr.length || other || (share && !ONT.test(s)))) {
      const own = LATEC.test(s) || CUT.test(s);
      const key = (at: number): TermKey => (CAP.test(s.slice(Math.max(0, at - 60), at + 6)) || (CAP.test(s) && inr.length < 2) ? 'penalty.cap' : /\b(?:each|every|per|a|full)\s+(?:\w+\s+)?day\b|\bdaily\b|\bper day\b/i.test(s) ? 'penalty.perDay' : 'penalty.perLate');
      for (const m of inr) if (!m[2]) add(key(m.index!), num(m[1]), own); else add(key(m.index!), num(m[1]) * (/^\s*l/i.test(m[2]) ? 1e5 : 1e7), own);
      if (!inr.length) add(key((other ?? share)!.index), undefined, own, other ? 'It is not in rupees, and the setup keeps penalties in rupees.' : 'It is a share of the freight, and the setup keeps penalties in rupees.');
      return;
    }

    // ---- the share that has to be on time
    const pct = [...s.matchAll(/(\d{2,3}(?:\.\d+)?)\s*%/g)].map((m) => Number(m[1])).filter((n) => n >= 50 && n <= 100);
    if (!fact && (ONT.test(s) || (/\d\s*%/.test(s) && ONT.test(around))) && !/\b(?:was|were|stood|reached|achieved|came)\b/i.test(s)) {
      const range = /\bbetween (\d{2}) and (\d{2})\b/i.exec(s);
      if (range) add('onTimeTarget', undefined, true, 'It gives a range, not one target.');
      else if (new Set(pct).size === 1) add('onTimeTarget', pct[0] / 100, ONT.test(s) || /\btarget\b/i.test(s));
      else {
        const bare = [...s.matchAll(/\b(\d{2})\b(?!\s*(?:%|minutes?|hours?|days?|[/.-]\d))/g)].map((m) => Number(m[1])).filter((n) => n >= 70);
        if (pct.length > 1 || bare.length) add('onTimeTarget', undefined, true, 'It names more than one figure, or none as a share.');
      }
      if (pct.length || range) return;
    }

    // ---- a number of hours, days or months
    if (spans.length && !fact && !OTHERS.test(s)) {
      const pick = (c: string): 'pod' | 'late' | 'end' | 'pay' | '' => (PODC.test(c) && !PAYC.test(c.replace(PODC, '')) ? 'pod' : LATEC.test(c) && spans.some((x) => !/^(?:w|m(?!i))/i.test(x.unit)) && !/\b(?:pay|invoice|notice)\b/i.test(c) ? 'late' : ENDC.test(c) && spans.some((x) => /^(?:d|w|mo)/i.test(x.unit)) ? 'end' : PAYC.test(c) && !NOT_THE_CLIENT_PAYING.test(s) && spans.some((x) => /^d/i.test(x.unit)) ? 'pay' : '');
      const mine = pick(s);
      const what = mine || pick(l.near.split(/(?<=[.;!?])\s+/).pop() ?? '') || pick(l.head) || pick(l.near);
      const own = !!mine;
      if (!own && (isDuty(s) || spans.every((x) => /^mi/i.test(x.unit)))) return;
      if (/\bif the (?:journey|trip|transit|drive)\b/i.test(s)) return;
      const why = (x: (typeof spans)[number]) => (x.work ? 'It counts working time, not the hours on a clock.' : READ);
      if (what === 'pod') for (const x of spans.slice(0, 1)) add('podH', x.work ? undefined : x.h, own, why(x));
      else if (what === 'late' && !NOT_LATE.test(s)) {
        const x = spans.find((y) => /^h/i.test(y.unit)) ?? spans[0];
        const modes = [s, l.head, l.near].map((c) => MODES.filter(([re]) => re.test(c)).map((m) => m[1])).find((m) => m.length) ?? [];
        // "by air more than 6 hours, by road more than 4": one time each, where a way of moving stands before each time
        const each = spans.length > 1 ? spans.flatMap((y, i) => { const part = s.slice(i ? spans[i - 1].at + 4 : 0, y.at); const m = MODES.filter(([re]) => re.test(part)).map((z) => z[1]); return m.length === 1 && /^h/i.test(y.unit) ? [{ y, mode: m[0] }] : []; }) : [];
        if (each.length > 1 && new Set(each.map((e) => e.mode)).size === each.length) for (const e of each) add(`late.${e.mode}` as TermKey, e.y.work ? undefined : e.y.h, own, why(e.y));
        else if (modes.length === 1) add(`late.${modes[0]}` as TermKey, x.work ? undefined : x.h, own, why(x));
      } else if (what === 'end') for (const x of spans.filter((y) => /^(?:d|w|mo)/i.test(y.unit)).slice(0, 2)) add('noticeDays', /^mo/i.test(x.unit) ? Number(x.n) * 30 : x.h / 24, own, /^mo/i.test(x.unit) ? 'It is written in months, and the notice is kept in days.' : why(x));
      else if (what === 'pay') for (const x of spans.filter((y) => /^d/i.test(y.unit)).slice(0, 2)) add('paymentDays', Number(x.n), own, why(x));
    }
    if (!spans.length && PODC.test(s) && /\b(?:same|next) (?:day|evening|morning|night|working day)\b|\bimmediately\b|\bat once\b/i.test(s)) add('podH', undefined, true, 'It is not a number of hours.');

    // ---- when it begins and ends, and what it is called
    if (known.paper && !/\b(?:signed|dated|copies|holiday|updated|printed|hands? on)\b/i.test(s) && !fact) {
      for (const m of s.matchAll(new RegExp(DATE, 'g'))) {
        const d = dateIn(m[0]);
        if (!d.t) continue;
        const before = s.slice(Math.max(0, m.index! - 45), m.index!);
        const ends = [...before.matchAll(/\b(?:end\w*|until|till|to|over|expir\w*|clos\w*|last day|runs? out|finish\w*|through|valid)\b/gi)].pop();
        const starts = [...before.matchAll(/\b(?:begin\w*|start\w*|commenc\w*|effect\w*|in(?:to)? force|opened|opens|from|since|with you on)\b/gi)].pop();
        if (!ends && !starts) continue;
        add((ends?.index ?? -1) > (starts?.index ?? -1) ? 'renewalAt' : 'startAt', d.t, true);
      }
    }
    if (known.paper) {
      const code = /\b(?=[A-Z0-9/-]*\d)(?=[A-Z0-9/-]*[A-Z])[A-Z0-9]{1,}(?:[/-][A-Z0-9]+)+\b/.exec(s)?.[0] ?? /\b[A-Z]{2,}[A-Za-z0-9]*(?:[/-][A-Za-z0-9]+)*[/-][A-Za-z0-9]*\d[A-Za-z0-9]*\b/.exec(s)?.[0] ?? /\b(?=[A-Z]*\d)[A-Z]{2,}\d{3,}\b/.exec(s)?.[0] ?? /\b(?:order|agreement|contract|ref(?:erence)?|file|letter)\s*(?:no|number|ref)?\s*[.:]?\s*:?\s*(\d{5,14})\b/i.exec(s)?.[1];
      if (code && !known.refs.has(code.toLowerCase()) && /\b(?:number|no|paper no|ref(?:erence)?|file|quote|bearing|letter|agreement|contract|order no)\b/i.test(cue) && !/\b(?:IATF|ISO|certificate|licen[cs]e|GST|PAN|vendor code|annex\w*|schedule|not mix)\b/i.test(s.slice(0, s.indexOf(code) + code.length))) add('ref', code, true);
    }
  });
  return out;
}

// ---------------- a duty nobody placed ----------------
const GOODS = /\b(?:pallets?|cartons?|box(?:es)?|crates?|bags?|sacks?|rolls?|bales?|drums?|cans?|cylinders?|parcels?|containers?|reefers?|trucks?|lorr(?:y|ies)|vehicles?|trailers?|vans?|drivers?|helpers?|loads?|goods|cargo|consignments?|deliver(?:y|ies)|forklifts?|tarpaulins?|gates?|docks?|doors?|yard|sheds?|site|seals?|floor|unload\w*|loading|loaded|stack\w*|garments|frames?|sheets|tiles|tops|chairs|motors|panels|bottles|vials|plants|machines? (?:must|shall)|logger|straps?|ramp|labels?|barcode|bins?|totes?|cradles?|racks?|trolleys?|dunnage|packaging|hooks?|stopp?ers?|skids?|coils?)\b/i;
const VERB = 'hang|stack|lay|put|place|strap|lash|tie|wrap|cover|line|load|unload|keep|carry|lift|move|open|close|shut|check|clean|sweep|wash|dry|count|weigh|photograph|take|bring|leave|ring|call|phone|ask|tell|show|report|wait|park|reverse|switch|turn|use|wear|avoid|hand|give|send|apply|book|secure|fix|seal|mark|label|separate|drive|handle|deliver|collect|store|protect|pack|remove|refuse|inspect|record|scan|note|bring|return|announce|register|pre-?cool|set|let|make sure|ensure|start|stop|pass|sign|fill|empty|position|tighten|offload|cool|heat|warm|insert|attach|pad|block|chock|brace|stow|fold|roll|drain|loosen|spread|insulate';
const ORDER = new RegExp(`(?:^|[;:,] (?:so |and |then )?)(?:(?:please|pls|kindly|also|then|and|but|always|first|at [a-z ]{3,20}|on (?:site|arrival)|in [a-z ]{3,20}|for [a-z ]{3,24}|before [a-z ]{3,40}|after [a-z ]{3,40}|until [a-z ]{3,40}|if [^,]{3,60}),?\\s+)*(?:to\\s+)?(?:do not|don['’]t|never|no\\s+\\w+|only|nobody|nothing|${VERB})\\b`, 'i');
const MUST = new RegExp(`\\b(?:must|shall|should|may not|can ?not|has to|have to|had better|is (?:not )?to|are (?:not )?to|needs?|never|not allowed|forbidden|not accepted|only|always|do not|don['’]t|tell (?:the )?drivers?|please|pls|kindly)\\b`, 'i');
const DONE = /\b(?:is|are|gets?|goes|go|rides?|travels?|stands?|comes?|lies?|sits?|hangs?|be)\s+(?:\w+ ){0,2}?(?:\w{3,}ed|put|hung|kept|laid|tied|bound|shut|sent|left|swept|set|driven|taken|given|held|built|broken|on|inside|in|into|under|between|upright|flat|first|last|back|standing|lying|(?:\w+ )?up|to the (?:bottom|top|front|back))\b/i;
/** How goods are held or placed, and what is forbidden or the most allowed: a duty whatever the goods are called. */
const HELD = /\b(?:strapped|lashed|wedged|chocked|(?:shrink-?)?wrapped|padded|tied (?:down|up)|bolted|secured|upright|face (?:up|down)|not allowed|not permitted|forbidden|prohibited|is the (?:maximum|limit|most))\b/i;
const REQUEST = /\b(?:could|would|can|will) (?:you|your|the|somebody|someone)\b/i;
/** A sentence that tells somebody what to do with the goods, the truck or the door. */
/** "We want kraft paper on the floor", "Sacks: eight high and not one more", "When it rains, loading stops". */
const WISH = /^(?:we (?:want|expect|like|insist|ask)|(?:when|if|while) it (?:rains?|is (?:raining|wet|hot)|snows?))\b/i;
const STACKED = /\b(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+high|not one more|and no (?:more|higher))\b/i;
export const isDuty = (s: string) => !ABOUT_FEES.test(s) && (!/\?\s*$/.test(s) || REQUEST.test(s)) && (HELD.test(s) || /\ballow (?:\d|half|an? |one|extra|some)|\bcarr(?:y|ies)\b[^.]*\b(?:originals?|papers?|permits?|list|documents?|copy|copies|certificates?)\b/i.test(s) || (GOODS.test(s) && (REQUEST.test(s) || WISH.test(s) || STACKED.test(s))) || (GOODS.test(s) && (ORDER.test(s) || MUST.test(s) || DONE.test(s))) || (new RegExp(`^(?:please |pls |kindly )?(?:do not|don['’]t|never|no\\s+\\w+ing|${VERB})\\b`, 'i').test(s) && s.split(' ').length > 3) || /\b(?:safety (?:shoes|vests?|boots)|helmets?|vests?|gloves|ramp|tail[- ]?lift|crane|gate ?pass|dry ice|blankets?)\b/i.test(s));
/** Headings over notes for the people who load, move and deliver. */
const CARE_HEAD = /\b(?:pack\w*|load\w*|unload\w*|handling|on the road|care of|cargo|drivers?|warehouse|site rules?|storage|stowage|transport notes|cold chain|at the (?:gate|dock|store|site)|goods|do'?s)\b/i;
const QUIET = /\b(?:invoices?|payments?|rates?|quotations?|agreement|contract|parties|party|meeting|e-?mail|courts?|law|tell me|call me|let me know|see you|attached|enclosed|find attached|sheet you|which one|do you have|not know|argue|verify|asking them)\b/i;
export const likelyDuty = (l: Line) => !l.top && (isDuty(l.s) || (l.care && !/\?\s*$/.test(l.s) && !new RegExp(DATE).test(l.s) && !/\b(?:confirm\w*|question)\b/i.test(l.s) && l.s.split(' ').length > 4 && !/^(?:from|for|to|by|questions?)\b.{0,60}$/i.test(l.s))) && !FACT.test(l.s.replace(/\b(?:people|persons|staff|lunch|canteen|match|office|holidays?)\b/gi, '')) && !QUIET.test(l.s) && !(MADE_UP.test(l.s) && l.s.length < 90) && l.said.length <= 240;

/** A sentence with something in it that could belong to the setup: an amount, a time, a share, a date, a clock or a duty. */
export const weighs = (l: Line) => {
  const s = l.s;
  if (MADE_UP.test(s) && s.length < 110) return false;
  if (GREETING.test(s) || /^(?:signed|for side|made in|in witness|date[d:]|page \d)/i.test(s)) return false;
  return spansIn(s).length > 0 || /\d\s*%|\bINR\s?\d|(?:USD|EUR|[$€£])\s?\d|\d\s?(?:USD|EUR|dollars|euros?|rupees)\b|\b(?:dollars|euros|rupees)\b.*\boff\b/i.test(s) || timesIn(s).length > 0 || new RegExp(DATE).test(s) || (likelyDuty(l) && s.length > 14) || /\b\d{1,3}(?:,\d{2,3})+\b/.test(s);
};

/** The one time of day in a sentence about when a door or a load closes, as HH:MM; undefined when there is none or more than one. */
export const lastTime = (s: string) => { const t = [...new Set(timesIn(s))]; return t.length === 1 && /\b(?:till|until|by|before|after|later|latest|last|shuts?|clos\w*|up to|not later|stops?|ends?|locked|from)\b/i.test(s) ? t[0] : undefined; };
/** Something in it that a person has to weigh, said by the quantities it holds: "36 hours", "95%", "Rs 6,000". */
export const quantities = (s: string) => [...[...s.matchAll(new RegExp(DATE, 'g'))].flatMap((m) => { const t = dateIn(m[0]).t; return t ? [{ v: t, h: NaN }] : []; }), ...spansIn(s).map((x) => ({ v: Number(x.n), h: x.h })), ...[...s.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((m) => ({ v: Number(m[1]) / 100, h: NaN })), ...[...s.matchAll(/\bINR\s?(\d[\d,]*)/gi)].map((m) => ({ v: Number(m[1].replace(/,/g, '')), h: NaN }))];
