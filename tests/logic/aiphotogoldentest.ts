import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { AiError, setSampleProvider, suggestDamage } from '../../src/kernel/ai';
import { ruleSuggestion } from '../../src/kernel/damage';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/photo-goldens.json', 'utf8'));
// This checks reply handling, not image recognition: the bytes and model response are stand-ins.
const photo = new Blob(['synthetic test bytes'], { type: 'image/jpeg' });
const grade = (v: unknown) => { const x = v as { damaged?: unknown; confidence?: unknown; reason?: unknown } | null; return !!x && typeof x.damaged === 'boolean' && typeof x.confidence === 'number' && Number.isFinite(x.confidence) && x.confidence >= 0 && x.confidence <= 1 && typeof x.reason === 'string'; };
(globalThis as { window?: unknown }).window ??= {};
let answer: unknown = golden.good;
let sawImage = false;
setSampleProvider(async () => ({ limits: async () => ({ images: true }), json: async (_p: string, opts: { images?: Blob[] }) => { sawImage = opts.images?.[0] === photo; return answer; } }));
try {
  const suggestion = await suggestDamage(photo);
  ok('photo gateway sends the stand-in image and grades the suggestion', sawImage && grade(suggestion) && suggestion.damaged === true);
  ok('the rule fallback makes no visual claim or decision', ruleSuggestion().suggestion === null && /look at it and decide/.test(ruleSuggestion().text));
  answer = golden.bad;
  let bad = '';
  try { await suggestDamage(photo); } catch (e) { bad = e instanceof AiError ? e.code : 'other'; }
  ok('a non-boolean damage reply fails the grader and gateway', !grade(golden.bad) && bad === 'invalid_json');
} finally { setSampleProvider(null); }
done();
