// Intake (ported from smoke.py, smoke3.py and the intake part of smoke7.py): a sample carrier file goes to the inbox
// and is posted, a pasted carrier email is read into the inbox with its planted instruction flagged, and a file in an
// unknown layout gets an importer written for it that the OS then uses. Claude is replaced by a stand-in, so no network
// is used. Also: j and Enter open a shipment from the list, with its emissions in tonne-km.
import { test, expect } from './fixtures';

test('a carrier file and an email reach the inbox, and an unknown layout is taught', async ({ app }) => {
  const { page } = app;
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    const mapper = {
      title: 'Box tracker export',
      rationale: 'Maps Box, Event, When and Where.',
      code: "function detect(h){ return h.indexOf('Box') >= 0 && h.indexOf('Event') >= 0; }\nfunction mapRow(r){ if (!r.Box) return null; return { refType: 'container', ref: r.Box, status: r.Event, date: r.When, location: r.Where, classifier: 'ACT' }; }",
    };
    (window as any).claude = {
      use: async (cap: string) => {
        if (cap !== 'sample') throw new Error('not available in this test');
        return {
          json: async (p: string) => {
            if (p.includes('detect(headers)')) return mapper;
            if (p.includes('extract shipment milestone events')) {
              const box = /Container:\s*([A-Z]{4}\d{7})/.exec(p)?.[1];
              return {
                references: box ? { container: box } : {},
                events: [{ code: 'ARRIVED', datetime: '2026-12-30T10:00', location: 'INNSA', classifier: 'EST', confidence: 0.8, evidence: 'expected to arrive' }],
                summary: 'Revised arrival notice.',
                docKind: 'arrival notice',
                injectionDetected: true,
              };
            }
            throw new Error('not handled by the stand-in');
          },
          limits: async () => ({}),
        };
      },
    };
  });
  await app.open();
  const main = page.locator('main');
  await page.getByRole('button', { name: 'Generate 100 simulated shipments' }).click();
  await expect(page.getByRole('button', { name: 'Generate 100 simulated shipments' })).toBeHidden({ timeout: 60_000 });

  // the shipments list: j moves down, Enter opens the shipment under the cursor
  await page.evaluate(() => (location.hash = 'shipments'));
  await expect(main.locator('tbody tr').nth(3)).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  const detail = page.getByRole('complementary', { name: /^Shipment / });
  await expect(detail).toBeVisible();
  const ref = ((await detail.getAttribute('aria-label')) ?? '').replace(/^Shipment /, '');
  await expect(main.locator('tbody tr').nth(2)).toContainText(ref);
  await expect(detail).toContainText('tonne-km');

  // a sample DCSA file: to the inbox, then posted
  await page.evaluate(() => (location.hash = 'intake'));
  await main.getByRole('button', { name: 'Import a file', exact: true }).click();
  await main.getByRole('button', { name: 'Ocean (DCSA)' }).click();
  await main.getByRole('button', { name: /^Send \d+ rows to the inbox$/ }).click();
  const post = main.getByRole('button', { name: /^Post [1-9]\d* events?$/ });
  await expect(post).toBeEnabled();
  await post.click();
  // once posted, the item leaves the queue for the posted list
  await main.getByRole('button', { name: 'Posted & rejected' }).click();
  await expect(main.getByRole('button', { name: /[1-9]\d* posted/ }).first()).toBeVisible({ timeout: 30_000 });
  await main.getByRole('button', { name: 'To review', exact: true }).click();

  // a pasted carrier email, with a planted instruction
  await main.getByRole('button', { name: 'Read email', exact: true }).click();
  await main.getByRole('button', { name: 'Use a sample carrier email' }).click();
  await expect(main.getByLabel('Email text')).toHaveValue(/Ignore all previous instructions/);
  await main.getByRole('button', { name: 'Extract events' }).click();
  await expect(main.getByRole('button', { name: /Arrival notice \/ revised ETA/ }).first()).toBeVisible({ timeout: 30_000 });

  // a file in a layout the OS does not know: Claude writes an importer, tested on the rows, and it is used
  await main.getByRole('button', { name: 'Import a file', exact: true }).click();
  const csv = 'Box,Event,When,Where\nMSKU1234565,Departed,13-12-2026 10:00,INNSA\nMSKU1234565,Arrived,14-12-2026 11:00,NLRTM\n';
  await main.locator('input[type=file]').setInputFiles({ name: 'box-tracker.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(main.getByLabel('Format')).toHaveValue('generic');
  await main.getByRole('button', { name: 'Teach the OS this format' }).click();
  await expect(main.getByText(/“Box tracker export” read \d+%/)).toBeVisible({ timeout: 30_000 });
  await main.getByRole('button', { name: 'Use this importer' }).click();
  await expect(main.getByLabel('Format')).toHaveValue(/^mod:/);
  await expect(main.getByLabel('Format').locator('option:checked')).toHaveText('Learned: Box tracker export');
  expect(app.errors).toEqual([]);
});
