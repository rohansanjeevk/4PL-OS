import { test, expect } from './fixtures';
test('temporary: fails once', async ({ app }) => {
  await app.open();
  expect(test.info().retry).toBe(1);
});
