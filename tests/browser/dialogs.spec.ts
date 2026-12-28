// Dialogs and the keyboard (#347): focus moves inside when a dialog opens, Tab and Shift+Tab stay inside, Escape
// closes it, and focus goes back to the control that opened it.
import type { Locator, Page } from '@playwright/test';
import { test, expect, loadDemo } from './fixtures';

const focusInside = (dlg: Locator) => dlg.evaluate((el) => el.contains(document.activeElement));

async function tabsStayInside(page: Page, dlg: Locator, presses: number) {
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press('Tab');
    expect(await focusInside(dlg), `focus inside after Tab ${i + 1}`).toBe(true);
  }
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusInside(dlg), `focus inside after Shift+Tab ${i + 1}`).toBe(true);
  }
}

test('keyboard shortcuts: focus inside, Tab stays inside, Escape closes', async ({ app }) => {
  const { page } = app;
  await app.open();
  await page.locator('body').press('?');
  const dlg = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dlg).toBeVisible();
  await expect(dlg).toHaveAttribute('aria-modal', 'true');
  expect(await focusInside(dlg)).toBe(true);
  await tabsStayInside(page, dlg, 3);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('new shipment and open a claim: focus is held, Escape closes, focus returns to the opener', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'shipments'));
  const main = page.locator('main');

  const create = main.getByRole('button', { name: 'New shipment' });
  await create.click();
  const form = page.getByRole('dialog', { name: 'New shipment' });
  await expect(form).toBeVisible();
  await expect(form).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => focusInside(form)).toBe(true);
  // more presses than the form has fields, so focus has to wrap round
  await tabsStayInside(page, form, 60);
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  await expect(create).toBeFocused();

  await page.evaluate(() => (location.hash = 'exceptions'));
  const claim = main.getByRole('button', { name: 'Open a claim against the carrier' }).first();
  await claim.click();
  const dlg = page.getByRole('dialog', { name: 'Open a claim' });
  await expect(dlg).toBeVisible();
  await expect.poll(() => focusInside(dlg)).toBe(true);
  await tabsStayInside(page, dlg, 25);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(claim).toBeFocused();
  expect(app.errors).toEqual([]);
});

test('enter a carrier invoice: by keyboard alone, every box named, focus held, Escape closes (#1548)', async ({ app }) => {
  const { page } = app;
  await loadDemo(app);
  await page.evaluate(() => (location.hash = 'audit'));
  const main = page.locator('main');
  const invoices = main.getByRole('button', { name: /^Invoices/ }).or(main.getByRole('tab', { name: /^Invoices/ })).first();
  await invoices.click();
  const enter = main.getByRole('button', { name: 'Enter invoice' }).first();
  await enter.focus();
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('dialog', { name: 'Enter a carrier invoice' });
  await expect(dlg).toHaveAttribute('aria-modal', 'true');
  await expect.poll(() => focusInside(dlg)).toBe(true);
  for (const box of ['Line 1 description', 'Line 1 container, AWB, LR or reference', 'Line 1 amount']) await expect(dlg.getByRole('textbox', { name: box })).toBeVisible();
  await expect(dlg.getByRole('combobox', { name: 'Line 1 charge type' })).toBeVisible();
  await tabsStayInside(page, dlg, 20);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await expect(enter).toBeFocused();

  // once something is typed, Escape and a click outside ask first, and Keep typing goes back to the same box
  await page.keyboard.press('Enter');
  const number = dlg.getByLabel('Invoice number');
  await number.fill('VRL/7781');
  const ask = page.getByRole('alertdialog', { name: 'Discard what you typed?' });
  await page.keyboard.press('Escape');
  await expect(ask.getByRole('button', { name: 'Keep typing' })).toBeFocused();
  await tabsStayInside(page, ask, 4);
  await page.keyboard.press('Escape'); // a second Escape keeps the text too
  await expect(ask).toHaveCount(0);
  await expect(number).toBeFocused();
  await expect(number).toHaveValue('VRL/7781');
  await page.mouse.click(5, 300);
  await ask.getByRole('button', { name: 'Keep typing' }).click();
  await expect(number).toBeFocused();
  await expect(number).toHaveValue('VRL/7781');
  // a line that is removed takes its button with it: the focus stays in the dialog, so Escape is still heard
  await dlg.getByRole('button', { name: 'Remove line 1' }).click();
  await expect(dlg).toBeFocused();
  await page.keyboard.press('Escape');
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(enter).toBeFocused();
  // nothing typed: a click outside closes at once
  await page.keyboard.press('Enter');
  await expect(dlg).toBeVisible();
  await page.mouse.click(5, 300);
  await expect(dlg).toHaveCount(0);
  await expect(ask).toHaveCount(0);
  expect(app.errors).toEqual([]);
});
