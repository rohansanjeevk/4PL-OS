import { readFileSync } from 'node:fs';
import { ok, done } from './_ok';
import { setSampleProvider } from '../../src/kernel/ai';
import { extractText } from '../../src/kernel/aitasks';
import { candidatesOf, readDocument } from '../../src/kernel/docread';

const golden = JSON.parse(readFileSync('tests/fixtures/ai/status-email-818.json', 'utf8'));
(globalThis as { window?: unknown }).window ??= {};
let prompt = '';
setSampleProvider(async () => ({ json: async (p: string) => { prompt = p; return golden.reply; } }));
try {
  const extracted = await extractText('email', golden.email);
  const ai = extracted.candidates[0];
  const rules = candidatesOf(readDocument(golden.email, { via: 'text', now: Date.UTC(2026, 11, 22, 12) }))[0];
  const agrees = (c: typeof ai | undefined) => !!c && c.code === golden.expected.code && c.classifier === golden.expected.classifier && c.at === Date.parse(golden.expected.at) && c.location === golden.expected.location;
  ok('status email gateway uses the golden message with the stand-in', prompt.includes(golden.email) && agrees(ai));
  ok('the rule fallback reads the same actual delivery', agrees(rules));
} finally { setSampleProvider(null); }
done();
