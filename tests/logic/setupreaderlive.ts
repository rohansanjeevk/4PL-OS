// The one paid test of the reading step on 12 unread made-up clients (#1544). It makes real calls to Claude and spends real
// money, so it runs only from its workflow (.github/workflows/setup-reader-test.yml), once, with the owner's key.
// Without `SETUP_TEST_ANTHROPIC_KEY` it only says so. The key is read here and nowhere else, and never printed; the budget
// is in tests/synth/setuplive.ts. The switch in kernel/setupreader.ts stays off: this calls the reading step directly.
import Anthropic from '@anthropic-ai/sdk';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { MODEL, redact } from '../../server/ai/handler';
import { MOST_OUT } from '../../src/kernel/setupreader';
import { livePacks1 } from '../synth/liveclients1';
import { livePacks2 } from '../synth/liveclients2';
import { livePacks3 } from '../synth/liveclients3';
import { BUDGET, NotStarted, purse, report, runLive, TurnedAway, type Api, type LivePack } from '../synth/setuplive';

const SYSTEM = 'Reply with one JSON value and nothing else: no prose before or after it, no markdown code fence. Follow the shape the request asks for exactly.';
const OUT = 'setup-reader-live';

function claude(apiKey: string): Api {
  // no retries of the SDK's own: a call that is made twice is paid for twice, so the purse decides
  const client = new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com', maxRetries: 0, timeout: 300_000 });
  const plain = (e: unknown) => {
    const status = e instanceof Anthropic.APIError ? e.status : undefined;
    const said = redact(e instanceof Error ? e.message : String(e)).slice(0, 300);
    return !status ? new Error(said) : status === 408 || status === 429 || status >= 500 ? new NotStarted(said) : new TurnedAway(said);
  };
  return {
    count: async (prompt) => (await client.messages.countTokens({ model: MODEL, system: SYSTEM, messages: [{ role: 'user', content: prompt }] }).catch((e) => Promise.reject(plain(e)))).input_tokens,
    send: async (prompt) => {
      try {
        const m = await client.messages.stream({ model: MODEL, max_tokens: MOST_OUT, output_config: { effort: 'medium' }, system: SYSTEM, messages: [{ role: 'user', content: prompt }] }).finalMessage();
        return { text: m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''), input: m.usage.input_tokens + (m.usage.cache_read_input_tokens ?? 0) + (m.usage.cache_creation_input_tokens ?? 0), output: m.usage.output_tokens, stop: m.stop_reason };
      } catch (e) {
        throw plain(e);
      }
    },
  };
}

async function main() {
  const key = process.env.SETUP_TEST_ANTHROPIC_KEY?.trim();
  delete process.env.SETUP_TEST_ANTHROPIC_KEY;
  if (!key) {
    console.log('No key, so nothing was called and nothing was spent.');
    process.exitCode = 1;
    return;
  }
  const packs = [...livePacks1(), ...livePacks2(), ...livePacks3()] as unknown as LivePack[];
  // nothing is kept until a call has been paid for: the workflow takes a kept result as a sign that the test has been run
  const save = (name: string, x: unknown) => { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/${name}`, JSON.stringify(x, null, 1)); };
  const money = purse(claude(key), MODEL, BUDGET, (c, spent) => {
    save('calls.json', money.calls);
    console.log(`${c.client}: ${c.input} tokens read, ${c.output} written, $${(spent / 1e6).toFixed(2)} so far${c.error ? `, broke off: ${c.error}` : ''}`);
  });
  let rows;
  try {
    rows = await runLive(packs, money);
  } catch (e) {
    console.log(`Claude turned the call away: ${(e as Error).message}\n$${(money.spent() / 1e6).toFixed(2)} was spent.`);
    process.exitCode = 1;
    return;
  }
  if (!money.calls.length) {
    console.log(`No call got through, so nothing was spent. ${rows.find((r) => r.failed)?.failed ?? ''}`);
    process.exitCode = 1;
    return;
  }
  save('rows.json', rows);
  const text = report(rows, money, MODEL);
  writeFileSync(`${OUT}/report.md`, text);
  console.log(`\n${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}
void main();
