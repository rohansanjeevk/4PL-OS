import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { groupNewsAi } from '../../src/kernel/aitasks';
import { groupStories, storiesFromAi, type NewsSignal } from '../../src/kernel/worldnews';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/news-goldens.json', 'utf8'));
const signals = golden.signals as NewsSignal[];
// One report may occur once, every id must have been supplied, and the practice strike is relevant.
function grade(raw: unknown) {
  const groups = (raw as { stories?: { ids?: unknown; relevant?: unknown }[] })?.stories;
  if (!Array.isArray(groups) || groups.length !== 1 || groups[0].relevant !== true || !Array.isArray(groups[0].ids)) return false;
  const ids = groups[0].ids as unknown[];
  const expected = signals.map(s => `${s.kind}:${s.key}`);
  return ids.length === expected.length && new Set(ids).size === ids.length && ids.every(id => typeof id === 'string' && expected.includes(id));
}
(globalThis as { window?: unknown }).window ??= {};
let reply: unknown = golden.good;
let prompt = '';
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return reply; } }));
try {
  const raw = await groupNewsAi(signals, () => 'Nhava Sheva');
  const checked = storiesFromAi(raw, signals);
  ok('news stand-in groups the supplied reports and passes the grader', prompt.includes('article:sample-a') && grade(raw) && checked?.stories[0]?.signals.length === 2);
  const rules = groupStories(signals);
  ok('news rule fallback groups the two same-event reports', rules.length === 1 && rules[0].signals.length === 2 && rules[0].by === 'rules');
  reply = golden.bad;
  const bad = await groupNewsAi(signals, () => 'Nhava Sheva');
  const safe = storiesFromAi(bad, signals);
  ok('a fabricated report fails the grader and is absent from checked stories', !grade(bad) && !!safe && [...safe.stories, ...safe.offTopic].every(s => s.signals.every(x => signals.some(y => y.key === x.key))));
} finally { setSampleProvider(null); }
done();
