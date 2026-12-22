// Carrier status messages in Indian languages (#735), without the network: a stand-in model answers each fact
// either in plain English, which the rule reader can read, or in Devanagari it cannot yet. Checks the scoring, the
// reasons given for a miss, the request cap and the issue section.
import { ok, done } from './_ok';
import { openRouter } from '../program/openrouter';
import { context, statusFacts } from '../program/aisuites';
import { LANGUAGES, diagnose, languagePrompt, languagesMarkdown, runLanguages } from '../program/languages';
import { miningMarkdown } from '../program/mine';
import { buildSynth4pl } from '../synth/synth4pl';
import { LOC } from '../../src/kernel/ref';

const reply = (content: string) => new Response(JSON.stringify({ model: 'stand-in/model', provider: 'test', choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status: 200 });
const english = (line: string) => line.replace(/^\d\. Carrier \S+, \S+, reference (\S+): (.+?) at (.+?), (.+?) local time;.*$/, 'Ref $1: $2 at $3 on $4.');
// Hindi messages for the stand-in: the first fact in English, the rest in Devanagari with no Latin reference
const fake = (prompt: string) => {
  const lines = prompt.split('\n').filter((l) => /^\d\. Carrier/.test(l));
  const hindi = prompt.includes('Devanagari script, the way a transporter');
  return lines.map((l, i) => `=== MESSAGE ${i + 1} ===\n${hindi && i > 0 ? 'गाड़ी पहुँच गई, माल उतर रहा है।' : english(l)}`).join('\n');
};

const s = buildSynth4pl({ seed: 5, now: Date.UTC(2026, 11, 19, 6, 30), scale: 0.5 });
const x = context(s);
const facts = statusFacts(x, 4, 3);
ok('the synthetic business has status facts to write from', facts.length > 0, String(facts.length));

// the prompt
const p = languagePrompt(LANGUAGES[0], facts, (f) => f.at + 36e6);
ok('the prompt asks for Devanagari digits in Hindi', p.includes('Devanagari numerals'));
ok('the prompt gives every fact with its reference and local time', facts.every((f) => p.includes(f.ref)));
ok('the prompt says when each message is sent, for relative dates', (p.match(/; the message is sent/g) ?? []).length === facts.length);
ok('four languages and styles', LANGUAGES.map((l) => l.id).join() === 'hi,mr,hinglish,whatsapp');

// what a miss is put down to
const f = facts[0];
const tz = LOC[f.locationId]?.tz ?? 'Asia/Kolkata';
const when = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(f.at));
ok('an English message with the facts is read right', diagnose(`Ref ${f.ref}: ${f.label} at ${f.place} on ${when}.`, f, f.at + 36e6) === null, diagnose(`Ref ${f.ref}: ${f.label} at ${f.place} on ${when}.`, f, f.at + 36e6) ?? '');
ok('a message the reader cannot read is "nothing read"', diagnose('गाड़ी पहुँच गई, माल उतर रहा है।', f, f.at + 36e6) === 'nothing read');

// a run against the stand-in model
const client = openRouter({ key: 'k', model: 'm:free', maxCalls: 30, minGapMs: 0, sleep: async () => {}, fetchImpl: (async (_u: string, init: RequestInit) => reply(fake(JSON.parse(String(init.body)).messages.at(-1).content))) as typeof fetch });
const results = await runLanguages(client, x, 7, 6);
ok('the run stops at its request cap', client.used() === 6, `${client.used()} requests`);
ok('every language was asked at least once', results.every((r) => r.asked > 0), results.map((r) => `${r.lang} ${r.asked}`).join(', '));
const hi = results.find((r) => r.lang === 'hi')!;
const hinglish = results.find((r) => r.lang === 'hinglish')!;
ok('messages the reader can read are scored right', hinglish.back > 0 && hinglish.right > 0, `${hinglish.right} of ${hinglish.back}`);
ok('Devanagari it cannot read is a miss, with the reason', hi.misses.some((m) => m.why === 'nothing read'), JSON.stringify(hi.misses.slice(0, 2)));
ok('each language records its model', client.calls.every((c) => c.model === 'stand-in/model'));

// the issue section
const md = languagesMarkdown(results);
ok('the section has a row per language that ran', LANGUAGES.every((l) => md.includes(`| ${l.label} |`)), md);
ok('it says these are leads, not regressions', /leads/.test(md) && /not regressions/.test(md));
ok('an example of a miss is quoted', md.includes('the reader read nothing'));
const full = miningMarkdown({ date: '2026-12-27', rows: 0, headers: 0, right: 0, tallies: [], languages: md, used: 6, budget: 200, note: 'test' });
ok('the mining issue carries the section before the request count', full.indexOf('Indian languages') > 0 && full.indexOf('Indian languages') < full.indexOf('OpenRouter requests'));
ok('nothing ran, no section', languagesMarkdown([]) === '');
done();
