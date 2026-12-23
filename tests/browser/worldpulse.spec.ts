// World pulse on the Globe (#534): GDELT matches written by the worker show as places in the news with their stories,
// labelled as real news on sample places in the sandbox, and the layer turns off and on.
import { test, expect, WITH_3D } from './fixtures';

test.use(WITH_3D);

const now = Date.now();
const base = (id: string, at = now) => ({ id, aggregateId: '_news', shipmentId: '_news', occurredAt: at, recordedAt: at, source: 'system', actor: 'system' });
const signal = (key: string, place: string, title: string, h: number) => ({
  ...base(`evt_gdelt_${key}`, now - h * 3600_000),
  type: 'NEWS_SIGNAL',
  signal: { key, kind: 'article', at: now - h * 3600_000, url: `https://news.example/${key}`, domain: 'news.example', title, places: [place], parties: [], tone: -5 },
});
const events = [
  { ...base('evt_gdelt_scan'), type: 'NEWS_SCAN', scan: { from: now - 7 * 3600_000, to: now - 3600_000, bytesEstimated: 4.5e7, bytesProcessed: 4.6e7, bytesBilled: 4.6e7, rows: 3 } },
  signal('a1', 'INNSA', 'truckers strike blocks jnpt road', 3),
  signal('a2', 'INNSA', 'jnpt truckers strike enters second day', 2),
  signal('a3', 'INMAA', 'heavy rain floods chennai port approach road', 5),
];

test('places in the news show on the globe with their stories, and the layer turns off', async ({ app }) => {
  const { page } = app;
  await page.addInitScript((evs) => {
    if (!localStorage.getItem('fourpl-os-local-v1')) localStorage.setItem('fourpl-os-local-v1', JSON.stringify({ 'events/bat_news_seed': { kind: 'batch', source: 'gdelt', label: 'GDELT', events: evs } }));
  }, events);
  await app.open('globe');
  const pulse = page.getByTestId('world-pulse');
  await expect(pulse).toContainText('2 places in the news');
  await expect(pulse).toContainText('the places are practice data, the news is real');
  await pulse.getByRole('button', { name: /Nhava Sheva/ }).click();
  const stories = page.getByTestId('world-pulse-stories');
  await expect(stories).toContainText('truckers strike');
  await expect(stories).toContainText('2 sources');
  await pulse.getByRole('switch').click();
  await expect(pulse.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await expect(stories).toBeHidden();
  expect(app.errors).toEqual([]);
});
