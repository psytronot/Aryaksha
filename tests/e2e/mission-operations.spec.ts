import { expect, test } from '@playwright/test';

test('Operations & Resources plans the sample mission and finds a workable orbit plane', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Plan the days in orbit.' })).toBeVisible();

  const imaging = page.locator('.ops-checks .verification-row').filter({ hasText: 'OPS-IMAGING' });
  await expect(imaging).toContainText('FAIL');
  await page.getByRole('button', { name: 'Find a better orbit plane' }).click();
  await page.getByRole('button', { name: /^Use RAAN/ }).click();
  await expect(page.getByText('No image is possible in this plan.')).toHaveCount(0);
  await expect(imaging).toContainText('PASS');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export plan (CSV)' }).click();
  expect((await download).suggestedFilename()).toBe('AgriWatch-01-operations-plan.csv');
  expect(pageErrors).toEqual([]);
});

test('Operations & Resources explains bad input and recovers', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  const tilt = page.getByLabel('MAXIMUM TILT');
  await tilt.fill('');
  await expect(page.getByRole('alert')).toContainText('Maximum tilt must be');
  await tilt.fill('45');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Activity schedule' })).toBeVisible();
});

test('Operations & Resources fits a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  await expect(page.locator('.ops-timeline svg')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('Operations & Resources says when the satellite comes down', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Operations & Resources', exact: true }).click();
  const card = page.getByRole('region', { name: 'Coming back to Earth' });
  await expect(card).toContainText('Mission endsJan 2028');
  await expect(card.locator('.pass-text')).toHaveText('PASS');
  await page.getByLabel('DISPOSAL PERIGEE').fill('600');
  await expect(card.locator('.fail-text')).toHaveText('FAIL');
});
