// Carrier status messages in Indian languages (#735), part of the weekly format-mining run (mining.ts).
//
// A free model writes invented status messages, in Hindi and Marathi in Devanagari, in Hinglish, and as WhatsApp
// shorthand, from facts of the synthetic business (`statusFacts`). The OS's rule reader (`readDocument`, no AI) is
// scored on each, and each miss says what it lost: the event, the time, the place or the reference. The reader is
// expected to miss most of these at first, so they are leads for reading plain status messages without AI (#530
// item 4), not regressions: this never runs in the nightly or after-merge jobs.
import { readDocument, candidatesOf } from '../../src/kernel/docread';
import { LOC } from '../../src/kernel/ref';
import { clean, hitsFact, local, split, statusFacts, type Ctx, type Fact } from './aisuites';
import type { Client } from './openrouter';

const H = 3600_000;

export interface Language {
  id: string;
  label: string;
  /** how the messages are written, completing "Write each message …" */
  style: string;
}

export const LANGUAGES: Language[] = [
  {
    id: 'hi',
    label: 'Hindi (Devanagari)',
    style:
      'in Hindi, in Devanagari script, the way a transporter\'s dispatcher would type it. Write the digits of the date and time in Devanagari numerals (०१२३४५६७८९) in at least one message',
  },
  { id: 'mr', label: 'Marathi (Devanagari)', style: 'in Marathi, in Devanagari script, the way a transporter\'s office in Maharashtra would write it' },
  {
    id: 'hinglish',
    label: 'Hinglish (Latin script)',
    style: 'in Hinglish: Hindi written in Latin letters, mixed with English words, as in "gaadi Bhiwandi pahunch gayi, unloading chal raha hai"',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp shorthand',
    style: 'as WhatsApp messages from a driver or broker: one or two short lines, Hinglish or Indian English shorthand with abbreviations such as "veh", "dlvd", "rchd" and "unldng"',
  },
];

/** Why the rule reader missed a message, or null when it read it right. */
export type Miss = 'nothing read' | 'event' | 'time' | 'place' | 'reference';

export function diagnose(text: string, f: Fact, sentAt: number): Miss | null {
  const cands = candidatesOf(readDocument(text, { now: sentAt }));
  if (hitsFact(cands, f)) return cands.some((c) => c.ref) ? null : 'reference';
  if (!cands.some((c) => c.code)) return 'nothing read';
  const same = cands.filter((c) => c.code === f.code);
  if (!same.length) return 'event';
  if (!same.some((c) => c.at != null && Math.abs(c.at - f.at) <= 2 * H)) return 'time';
  return 'place';
}

/** The prompt for one language: the facts, each to be written as one message, sent the morning after the event. */
export function languagePrompt(lang: Language, facts: Fact[], sentAt: (f: Fact) => number): string {
  return (
    `You help test a logistics control tower with invented data. Write one short status message from an Indian carrier for each event below. Write each message ${lang.style}. ` +
    'Each must state the reference number exactly as given, what happened, where, and when. Give the local date and time; in one message you may instead say the day relative to when the message is sent (for example "last night" in that language). ' +
    'Do not add other events. Start each with a line "=== MESSAGE n ===", no commentary.\n\n' +
    facts
      .map((f, i) => `${i + 1}. Carrier ${f.carrier}, ${f.mode}, reference ${f.ref}: ${f.label} at ${f.place}, ${local(f.at, LOC[f.locationId]?.tz)} local time; the message is sent ${local(sentAt(f), LOC[f.locationId]?.tz)}`)
      .join('\n')
  );
}

export interface LanguageResult {
  lang: string;
  label: string;
  asked: number;
  back: number;
  right: number;
  misses: { why: Miss; event: string; text: string }[];
}

/** Sent the next morning: late enough that "last night" means the event's day. */
const sentAtOf = (f: Fact) => f.at + 10 * H;

/** Rounds over the languages until `maxRequests` are used or the client stops. One request a round per language. */
export async function runLanguages(c: Client, x: Ctx, seed: number, maxRequests: number, deadline = Infinity): Promise<LanguageResult[]> {
  const out = new Map<string, LanguageResult>(LANGUAGES.map((l) => [l.id, { lang: l.id, label: l.label, asked: 0, back: 0, right: 0, misses: [] }]));
  const start = c.used();
  for (let round = 0; ; round++) {
    for (const [i, lang] of LANGUAGES.entries()) {
      if (c.used() - start >= maxRequests || c.left() < 1 || c.stopped() || Date.now() > deadline) return [...out.values()];
      const facts = statusFacts(x, 4, seed + round * LANGUAGES.length + i);
      if (!facts.length) return [...out.values()];
      const reply = await c.text(languagePrompt(lang, facts, sentAtOf), { suite: `languages.${lang.id}`, purpose: `status messages, round ${round + 1}`, maxTokens: 3000 });
      const r = out.get(lang.id)!;
      r.asked += facts.length;
      if (reply == null) continue;
      const msgs = split(reply, 'MESSAGE');
      facts.forEach((f, k) => {
        const t = msgs.get(k + 1);
        if (!t) return;
        r.back++;
        const why = diagnose(t, f, sentAtOf(f));
        if (!why) r.right++;
        else r.misses.push({ why, event: `${f.mode} ${f.label}`, text: clean(t, 160) });
      });
    }
  }
}

/** The section for the mining issue. */
export function languagesMarkdown(results: LanguageResult[]): string {
  const ran = results.filter((r) => r.back);
  if (!ran.length) return '';
  const lines = [
    '### Carrier status messages in Indian languages',
    '',
    'Invented messages, read by the rule reader with no AI. Expected to be low for now: leads for reading plain status messages without AI (#530 item 4), not regressions.',
    '',
    '| Language | Read right | Missed: nothing read | event | time | place | reference |',
    '|---|---|---|---|---|---|---|',
  ];
  const n = (r: LanguageResult, w: Miss) => r.misses.filter((m) => m.why === w).length;
  for (const r of ran) lines.push(`| ${r.label} | ${r.right} of ${r.back} | ${n(r, 'nothing read')} | ${n(r, 'event')} | ${n(r, 'time')} | ${n(r, 'place')} | ${n(r, 'reference')} |`);
  const said: Record<Miss, string> = { 'nothing read': 'read nothing', event: 'took the wrong event', time: 'took the wrong time', place: 'took the wrong place', reference: 'found no reference' };
  const examples = ran.flatMap((r) => r.misses.slice(0, 2).map((m) => `- ${r.label}, ${m.event}: the reader ${said[m.why]}. "${m.text}"`));
  if (examples.length) lines.push('', 'Examples (invented):', '', ...examples);
  return lines.join('\n');
}
