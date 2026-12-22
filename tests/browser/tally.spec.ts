import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

test('sandbox Tally XML reads and round-trips ledgers and vouchers safely', async ({ page }) => {
  const bundle = await build({ entryPoints: ['src/kernel/tally.ts'], bundle: true, format: 'iife', globalName: 'tallyPractice', write: false });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const fixture = readFileSync('tests/fixtures/tally/practice.xml', 'utf8');
  const result = await page.evaluate((xml) => {
    const tally = (window as unknown as { tallyPractice: typeof import('../../src/kernel/tally') }).tallyPractice;
    const read = tally.readTallyXml(xml, false);
    const files = tally.writeTallyXml(read.book, false);
    return {
      read,
      ledgers: tally.readTallyXml(files.ledgers, false),
      vouchers: tally.readTallyXml(files.vouchers, false),
      invalid: tally.readTallyXml(xml.replace('20261222', '20260230'), false),
      dtd: tally.readTallyXml('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><ENVELOPE/>', false),
      malformed: tally.readTallyXml('<ENVELOPE>', false),
      live: tally.readTallyXml(xml, true), files,
    };
  }, fixture);
  expect(result.read.book.ledgers[0].name).toBe('Harbour & Co');
  expect(result.read.book.vouchers[0].lines[0].amount).toBe('-118.00');
  expect(result.ledgers.book.ledgers).toEqual(result.read.book.ledgers);
  expect(result.vouchers.book.vouchers).toEqual(result.read.book.vouchers);
  expect(result.invalid.refused).toHaveLength(1);
  expect(result.dtd.error).toBeTruthy();
  expect(result.malformed.error).toBeTruthy();
  expect(result.live.error).toBeTruthy();
  expect(result.files.vouchers).toContain('SIMULATED');
  expect(result.files.vouchers).toContain('<ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>');
});
