import { expect, test } from '@playwright/test';
import { signIn } from './session';

test.use({ baseURL: process.env.AIELTS_E2E_BASE_URL });

test('the tutor keeps permissions beside the model and saves the choice', async ({ page }) => {
  await signIn(page);
  await page.goto('/teacher');
  const select = page.locator('.toolbar button.agent + label.tutor-permissions select');
  await expect(select).toHaveValue('no');
  await select.selectOption('yes');
  await page.reload();
  await expect(select).toHaveValue('yes');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await expect(select).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await select.selectOption('no');
  const response = await page.request.get('/api/v1/decks');
  expect(response.status()).toBe(404);
});
